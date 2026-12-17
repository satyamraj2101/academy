// Concept mastery and the "what should I practise next" rule. Pure functions (no database, no clock unless passed in), so the maths is unit-tested
// and the same rule is explained, word for word, in docs/mastery.md. Used by the student endpoints (both builds), never by a model.

export const HALF_LIFE_DAYS = 30;       // an answer counts half as much after 30 days
export const MIN_ATTEMPTS = 3;          // fewer answers than this on a concept is always "Learning", whatever the score
export const PRACTICE_XP_PER_CORRECT = 1;
export const PRACTICE_XP_DAILY_CAP = 10;

export type MasteryLevel = 'not_started' | 'learning' | 'familiar' | 'proficient' | 'mastered';
export const LEVELS: MasteryLevel[] = ['not_started', 'learning', 'familiar', 'proficient', 'mastered'];
export const LEVEL_LABEL: Record<MasteryLevel, string> = { not_started: 'Not started', learning: 'Learning', familiar: 'Familiar', proficient: 'Proficient', mastered: 'Mastered' };

/** Minimum decayed score and minimum decayed evidence (n_eff) for each level above Learning. */
export const LEVEL_RULES: { level: MasteryLevel; minScore: number; minEvidence: number }[] = [
  { level: 'mastered', minScore: 0.9, minEvidence: 6 },
  { level: 'proficient', minScore: 0.75, minEvidence: 4 },
  { level: 'familiar', minScore: 0.55, minEvidence: 2 },
];

export interface ConceptEvent { concept: string; correct: boolean; at: string | number | Date }
export interface ConceptMastery {
  concept: string;
  attempts: number;       // raw number of answers
  correct: number;        // raw number right
  score: number | null;   // decayed correct-rate, 0..1; null before the first answer
  evidence: number;       // decayed number of answers (n_eff)
  level: MasteryLevel;
}

/** The concept as a person typed it, tidied: single spaces, at most 60 characters. Empty means "no concept". */
export function cleanConcept(v: unknown): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
}
/** Two spellings of one concept ("Renewal terms", "renewal  terms") are the same concept. */
export const conceptKey = (v: unknown) => cleanConcept(v).toLowerCase();

/** Weight of one answer given its age: 1 now, 0.5 after HALF_LIFE_DAYS, 0.25 after twice that. */
export function decayWeight(ageDays: number): number {
  return Math.pow(0.5, Math.max(0, ageDays) / HALF_LIFE_DAYS);
}

/** Level from the decayed score and evidence. See docs/mastery.md for the table. */
export function levelFor(attempts: number, score: number | null, evidence: number): MasteryLevel {
  if (attempts <= 0 || score === null) return 'not_started';
  if (attempts < MIN_ATTEMPTS) return 'learning';
  for (const r of LEVEL_RULES) if (score >= r.minScore && evidence >= r.minEvidence) return r.level;
  return 'learning';
}

/** Mastery of one concept from that concept's answers. */
export function conceptMastery(concept: string, events: ConceptEvent[], now: Date | number = Date.now()): ConceptMastery {
  const t = now instanceof Date ? now.getTime() : now;
  let w = 0, wc = 0, correct = 0;
  for (const e of events) {
    const at = e.at instanceof Date ? e.at.getTime() : typeof e.at === 'number' ? e.at : Date.parse(e.at);
    const weight = decayWeight(Number.isFinite(at) ? (t - at) / 86_400_000 : 0);
    w += weight;
    if (e.correct) { wc += weight; correct++; }
  }
  const score = events.length ? wc / w : null;
  return { concept, attempts: events.length, correct, score, evidence: w, level: levelFor(events.length, score, w) };
}

/** Mastery of every concept that has answers, weakest first (lowest score; ties by fewer answers). */
export function masteryByConcept(events: ConceptEvent[], now: Date | number = Date.now()): ConceptMastery[] {
  const groups = new Map<string, { name: string; list: ConceptEvent[] }>();
  for (const e of events) {
    const k = conceptKey(e.concept);
    if (!k) continue;
    const g = groups.get(k) || { name: cleanConcept(e.concept), list: [] };
    g.list.push(e); groups.set(k, g);
  }
  return [...groups.values()].map(g => conceptMastery(g.name, g.list, now))
    .sort((a, b) => (a.score ?? -1) - (b.score ?? -1) || a.attempts - b.attempts || a.concept.localeCompare(b.concept));
}

/** What a student needs to reach the next level, in a plain sentence, or null at the top. */
export function nextLevelHint(m: ConceptMastery): string | null {
  if (m.level === 'mastered') return null;
  if (m.level === 'not_started') return 'Answer a few questions on this to start.';
  if (m.attempts < MIN_ATTEMPTS) return `Answer ${MIN_ATTEMPTS - m.attempts} more to get a level.`;
  const target = LEVEL_RULES.slice().reverse().find(r => LEVELS.indexOf(r.level) > LEVELS.indexOf(m.level));
  if (!target) return null;
  const pct = Math.round(target.minScore * 100);
  return m.score !== null && m.score < target.minScore ? `Get about ${pct}% right, recently, to reach ${LEVEL_LABEL[target.level]}.` : `Keep practising: ${LEVEL_LABEL[target.level]} needs more recent answers.`;
}

// ---- next question for practice --------------------------------------------------------------------------------------------------------------

export interface PoolQuestion { id: string; concept: string | null }
export interface PickInput {
  pool: PoolQuestion[];
  /** Mastery score (0..1) per concept key, for concepts the student has answered. A concept missing here is "not started". */
  scores: Map<string, number>;
  /** Question ids the student answered most recently, newest first. */
  recent: string[];
  /** How many times this student has practised each question (missing = never). */
  seen?: Map<string, number>;
  rand?: () => number;
}
export const NO_CONCEPT = '(general)';
export const NOT_STARTED_SCORE = 0.4;   // an untouched concept sorts after failed ones and before well-known ones
export const WEAKEST_SHARE = 0.8;       // 4 questions in 5 come from the weakest concept; the rest are variety
export const RECENT_BLOCK = 3;          // the last 3 questions never come straight back

/** Picks the next practice question, or null when the pool is empty. */
export function pickNextQuestion({ pool, scores, recent, seen = new Map(), rand = Math.random }: PickInput): PoolQuestion | null {
  if (!pool.length) return null;
  const block = new Set(recent.slice(0, Math.min(RECENT_BLOCK, Math.max(0, pool.length - 1))));
  const fresh = pool.filter(q => !block.has(q.id));
  const candidates = fresh.length ? fresh : pool;

  const byConcept = new Map<string, PoolQuestion[]>();
  for (const q of candidates) {
    const k = conceptKey(q.concept) || NO_CONCEPT;
    (byConcept.get(k) || byConcept.set(k, []).get(k)!).push(q);
  }
  const score = (k: string) => scores.get(k) ?? NOT_STARTED_SCORE;
  const keys = [...byConcept.keys()].sort((a, b) => score(a) - score(b) || a.localeCompare(b));
  const weakest = keys[0];
  const chosenKey = keys.length === 1 || rand() < WEAKEST_SHARE ? weakest : keys[1 + Math.floor(rand() * (keys.length - 1))];

  const list = byConcept.get(chosenKey)!;
  const fewest = Math.min(...list.map(q => seen.get(q.id) ?? 0));
  const least = list.filter(q => (seen.get(q.id) ?? 0) === fewest);
  return least[Math.floor(rand() * least.length)];
}

/** Practice points for one answer, given the points already given today. */
export function practiceXp(correct: boolean, xpToday: number): number {
  if (!correct) return 0;
  return Math.max(0, Math.min(PRACTICE_XP_PER_CORRECT, PRACTICE_XP_DAILY_CAP - xpToday));
}
