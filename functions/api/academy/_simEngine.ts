// CLM practice simulator engine. Pure rules only (no I/O, no React), shared by the API and unit tests.
//
// A simulator is content, not code: a world (a fictional company, its playbook) plus missions inside it.
// The engine does four things with that content:
//   1. renders a mission for one attempt, with a seeded variant (party names, numbers) so answers don't transfer;
//   2. strips the answer key before anything goes to the browser;
//   3. rebuilds the learner's decisions from the attempt's append-only event log;
//   4. grades those decisions against the planted ground truth and rolls the result up into skills.
//
// Phase 1 ships one mission kind, "redline": review counterparty paper clause by clause against the playbook.

export type SimMode = 'practice' | 'assessment';
export const SIM_MODES: SimMode[] = ['practice', 'assessment'];

export type RedlineAction = 'accept' | 'revise' | 'strike' | 'escalate';
export const REDLINE_ACTIONS: RedlineAction[] = ['accept', 'revise', 'strike', 'escalate'];

export type Severity = 'critical' | 'major' | 'minor';
export const SEVERITY_WEIGHT: Record<Severity, number> = { critical: 3, major: 2, minor: 1 };

export interface PlaybookFallback { id: string; text: string }
export interface PlaybookTopic {
  id: string;
  title: string;
  standard: string;        // the company's preferred position
  fallbacks: PlaybookFallback[]; // wording the reviewer may propose without escalating
  escalate: string;        // when to send it to the General Counsel instead
}

export interface World {
  id: string;
  company: string;
  tagline: string;
  about: string;
  reviewer: string;        // who the learner plays
  playbook: PlaybookTopic[];
  skills: Record<string, string>; // skill id -> label
}

export type ClauseTruth =
  | { kind: 'clean'; skill: string; why: string }
  | { kind: 'issue'; skill: string; severity: Severity; accepted: RedlineAction[]; bestFallback?: string; why: string };

export interface Clause {
  id: string;
  heading: string;
  text: string;            // may contain {{token}} placeholders filled by the variant
  topicId: string;
  truth: ClauseTruth;      // the answer key: never sent to the browser
}

export interface VariantSpec { [token: string]: string[] }

export interface RedlineMission {
  id: string;
  kind: 'redline';
  worldId: string;
  title: string;
  summary: string;
  level: 'Foundation' | 'Practitioner' | 'Expert';
  minutes: number;          // suggested time; the hard limit in assessment mode
  documentTitle: string;
  brief: string;            // the ask from the business, may contain tokens
  variants: VariantSpec;
  clauses: Clause[];
}

export type Mission = RedlineMission;

// ---------- seeded variants ----------

// FNV-1a then mulberry32: small, deterministic, no dependencies.
export function seedFrom(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pickVariant(spec: VariantSpec, seed: string): Record<string, string> {
  const next = rng(seedFrom(seed));
  const out: Record<string, string> = {};
  for (const key of Object.keys(spec).sort()) {
    const options = spec[key];
    out[key] = options.length ? options[Math.floor(next() * options.length)] : '';
  }
  return out;
}

export function fill(text: string, values: Record<string, string>): string {
  return text.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in values ? values[k] : m));
}

// ---------- what the browser sees ----------

export interface PublicClause { id: string; number: number; heading: string; text: string; topicId: string }
export interface PublicMission {
  id: string; kind: 'redline'; title: string; summary: string; level: string; minutes: number;
  documentTitle: string; brief: string; counterparty: string;
  world: { id: string; company: string; tagline: string; about: string; reviewer: string; playbook: PlaybookTopic[] };
  clauses: PublicClause[];
}

export function renderMission(mission: Mission, world: World, seed: string): PublicMission {
  const values = pickVariant(mission.variants, seed);
  const topicIds = new Set(mission.clauses.map(c => c.topicId));
  return {
    id: mission.id, kind: mission.kind, title: mission.title, summary: mission.summary, level: mission.level, minutes: mission.minutes,
    documentTitle: fill(mission.documentTitle, values), brief: fill(mission.brief, values), counterparty: values.cp ?? '',
    world: {
      id: world.id, company: world.company, tagline: world.tagline, about: world.about, reviewer: world.reviewer,
      playbook: world.playbook.filter(t => topicIds.has(t.id)),
    },
    clauses: mission.clauses.map((c, i) => ({ id: c.id, number: i + 1, heading: c.heading, text: fill(c.text, values), topicId: c.topicId })),
  };
}

export interface MissionCard { id: string; kind: string; title: string; summary: string; level: string; minutes: number; clauses: number; company: string }
export function missionCard(mission: Mission, world: World): MissionCard {
  return { id: mission.id, kind: mission.kind, title: mission.title, summary: mission.summary, level: mission.level, minutes: mission.minutes, clauses: mission.clauses.length, company: world.company };
}

// ---------- the event log ----------

export interface Decision { action: RedlineAction; fallbackId?: string; note?: string }
export type SimEvent =
  | { type: 'decide'; clauseId: string; decision: Decision }
  | { type: 'clear'; clauseId: string }
  | { type: 'hint'; clauseId: string };
export const EVENT_TYPES = ['decide', 'clear', 'hint'] as const;
export const MAX_NOTE = 600;
export const MAX_EVENTS_PER_ATTEMPT = 2000;

// Checks one event from the browser against the mission. Returns a clean copy or an error.
export function validateEvent(raw: unknown, mission: Mission, world: World): { ok: true; event: SimEvent } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Event must be an object' };
  const e = raw as any;
  const clause = mission.clauses.find(c => c.id === e.clauseId);
  if (!clause) return { ok: false, error: 'Unknown clause' };
  if (e.type === 'clear' || e.type === 'hint') return { ok: true, event: { type: e.type, clauseId: clause.id } };
  if (e.type !== 'decide') return { ok: false, error: 'Unknown event type' };
  const d = e.decision || {};
  if (!REDLINE_ACTIONS.includes(d.action)) return { ok: false, error: 'Unknown action' };
  const decision: Decision = { action: d.action };
  if (d.action === 'revise') {
    const topic = world.playbook.find(t => t.id === clause.topicId);
    if (!topic || !topic.fallbacks.some(f => f.id === d.fallbackId)) return { ok: false, error: 'Pick one of the playbook fallbacks to revise this clause' };
    decision.fallbackId = d.fallbackId;
  }
  if (typeof d.note === 'string' && d.note.trim()) decision.note = d.note.trim().slice(0, MAX_NOTE);
  return { ok: true, event: { type: 'decide', clauseId: clause.id, decision } };
}

export interface SimState { decisions: Record<string, Decision>; hints: Record<string, true> }
export function reduceEvents(events: SimEvent[]): SimState {
  const state: SimState = { decisions: {}, hints: {} };
  for (const e of events) {
    if (e.type === 'decide') state.decisions[e.clauseId] = e.decision;
    else if (e.type === 'clear') delete state.decisions[e.clauseId];
    else if (e.type === 'hint') state.hints[e.clauseId] = true;
  }
  return state;
}

// A practice-mode hint says whether the clause needs work and which playbook topic to read. It costs half that clause's credit.
export function hintFor(clause: Clause, world: World): string {
  const topic = world.playbook.find(t => t.id === clause.topicId);
  const where = topic ? ` Read "${topic.title}" in the playbook.` : '';
  return clause.truth.kind === 'clean'
    ? `This clause is within the playbook.${where}`
    : `This clause departs from the playbook and needs action.${where}`;
}

// ---------- grading ----------

export type Outcome = 'correct' | 'partial' | 'missed' | 'false_alarm' | 'clean_ok' | 'unanswered';
export interface ClauseResult {
  clauseId: string; number: number; heading: string; outcome: Outcome;
  earned: number; possible: number; penalty: number;
  yourAction: RedlineAction | null; yourFallback: string | null; usedHint: boolean;
  expected: RedlineAction[]; bestFallback: string | null; severity: Severity | null; why: string; skill: string;
}
export interface SkillResult { id: string; label: string; earned: number; possible: number; pct: number }
export type PassLevel = 'not_yet' | 'practitioner' | 'expert';
export interface Report {
  score: number; level: PassLevel; levelLabel: string;
  issuesFound: number; issuesTotal: number; criticalMissed: number; falseAlarms: number; hintsUsed: number; unanswered: number;
  clauses: ClauseResult[]; skills: SkillResult[];
}

export const LEVEL_LABEL: Record<PassLevel, string> = { not_yet: 'Not yet', practitioner: 'Practitioner', expert: 'Expert' };
export const PASS_SCORE = 60, EXPERT_SCORE = 85;

// Per planted issue (weight w by severity):
//   spotting it (any action but accept)                 50% of w
//   an acceptable action                                30% of w
//   the right fallback when revising, or an acceptable
//   action that needs no wording (strike, escalate)     20% of w
// A hint halves that clause's credit. Each false alarm on a clean clause costs 1 point of weight.
// A clause left undecided counts as accepted.
export function gradeRedline(mission: Mission, world: World, state: SimState): Report {
  const results: ClauseResult[] = [];
  let earnedTotal = 0, possibleTotal = 0, penaltyTotal = 0;
  const skillAcc = new Map<string, { earned: number; possible: number }>();
  const addSkill = (id: string, e: number, p: number) => {
    const s = skillAcc.get(id) || { earned: 0, possible: 0 };
    s.earned += e; s.possible += p; skillAcc.set(id, s);
  };

  mission.clauses.forEach((clause, i) => {
    const d = state.decisions[clause.id];
    const usedHint = !!state.hints[clause.id];
    const action: RedlineAction = d?.action ?? 'accept';
    const t = clause.truth;
    const base = {
      clauseId: clause.id, number: i + 1, heading: clause.heading, yourAction: d?.action ?? null, yourFallback: d?.fallbackId ?? null,
      usedHint, why: t.why, skill: t.skill,
    };
    if (t.kind === 'clean') {
      const ok = action === 'accept';
      const penalty = ok ? 0 : 1;
      penaltyTotal += penalty;
      addSkill(t.skill, 0, 0);
      results.push({ ...base, outcome: !d ? 'unanswered' : ok ? 'clean_ok' : 'false_alarm', earned: 0, possible: 0, penalty, expected: ['accept'], bestFallback: null, severity: null });
      return;
    }
    const w = SEVERITY_WEIGHT[t.severity];
    let earned = 0;
    if (action !== 'accept') {
      earned += 0.5 * w;
      if (t.accepted.includes(action)) {
        earned += 0.3 * w;
        if (action === 'revise') { if (!t.bestFallback || d?.fallbackId === t.bestFallback) earned += 0.2 * w; }
        else earned += 0.2 * w;
      }
    }
    if (usedHint) earned /= 2;
    earned = Math.round(earned * 100) / 100;
    earnedTotal += earned; possibleTotal += w;
    addSkill(t.skill, earned, w);
    const outcome: Outcome = action === 'accept' ? 'missed' : earned >= w * (usedHint ? 0.5 : 1) - 1e-9 ? 'correct' : 'partial';
    results.push({ ...base, outcome, earned, possible: w, penalty: 0, expected: t.accepted, bestFallback: t.bestFallback ?? null, severity: t.severity });
  });

  const raw = possibleTotal ? Math.max(0, earnedTotal - penaltyTotal) / possibleTotal : 0;
  const score = Math.round(raw * 100);
  const issues = results.filter(r => r.severity);
  const criticalMissed = issues.filter(r => r.severity === 'critical' && r.outcome === 'missed').length;
  let level: PassLevel = score >= EXPERT_SCORE ? 'expert' : score >= PASS_SCORE ? 'practitioner' : 'not_yet';
  if (level === 'expert' && criticalMissed > 0) level = 'practitioner'; // nobody is an expert who lets a critical issue through

  const skills: SkillResult[] = [...skillAcc.entries()]
    .filter(([, s]) => s.possible > 0)
    .map(([id, s]) => ({ id, label: world.skills[id] || id, earned: s.earned, possible: s.possible, pct: Math.round((s.earned / s.possible) * 100) }))
    .sort((a, b) => a.pct - b.pct);

  return {
    score, level, levelLabel: LEVEL_LABEL[level],
    issuesFound: issues.filter(r => r.outcome !== 'missed').length, issuesTotal: issues.length, criticalMissed,
    falseAlarms: results.filter(r => r.outcome === 'false_alarm').length,
    hintsUsed: results.filter(r => r.usedHint).length,
    unanswered: results.filter(r => r.yourAction === null).length,
    clauses: results, skills,
  };
}

// ---------- content checks ----------

// Run by the unit tests over every pack, so a broken pack fails CI instead of a learner's attempt.
export function validatePack(world: World, missions: Mission[]): string[] {
  const errors: string[] = [];
  const topics = new Map(world.playbook.map(t => [t.id, t]));
  const missionIds = new Set<string>();
  for (const m of missions) {
    if (missionIds.has(m.id)) errors.push(`Duplicate mission id ${m.id}`);
    missionIds.add(m.id);
    if (m.worldId !== world.id) errors.push(`${m.id}: belongs to world ${m.worldId}, not ${world.id}`);
    const clauseIds = new Set<string>();
    let issues = 0;
    for (const c of m.clauses) {
      if (clauseIds.has(c.id)) errors.push(`${m.id}: duplicate clause id ${c.id}`);
      clauseIds.add(c.id);
      const topic = topics.get(c.topicId);
      if (!topic) errors.push(`${m.id}/${c.id}: unknown playbook topic ${c.topicId}`);
      if (!world.skills[c.truth.skill]) errors.push(`${m.id}/${c.id}: unknown skill ${c.truth.skill}`);
      for (const tok of c.text.match(/\{\{(\w+)\}\}/g) || []) {
        const k = tok.slice(2, -2);
        if (!m.variants[k]?.length) errors.push(`${m.id}/${c.id}: token ${k} has no variant values`);
      }
      const t = c.truth;
      if (t.kind === 'issue') {
        issues++;
        if (!t.accepted.length) errors.push(`${m.id}/${c.id}: an issue needs at least one accepted action`);
        if (t.accepted.includes('accept')) errors.push(`${m.id}/${c.id}: accept cannot fix an issue`);
        const best = t.bestFallback;
        if (t.accepted.includes('revise') && topic) {
          if (!best) errors.push(`${m.id}/${c.id}: revise is accepted but no bestFallback is set`);
          else if (!topic.fallbacks.some(f => f.id === best)) errors.push(`${m.id}/${c.id}: bestFallback ${best} is not in topic ${topic.id}`);
        }
      }
    }
    if (!issues) errors.push(`${m.id}: plants no issues`);
    if (!m.variants.cp?.length) errors.push(`${m.id}: needs a cp (counterparty) variant`);
  }
  return errors;
}
