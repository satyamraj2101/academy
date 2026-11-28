// Interactive lesson exercises (the "exercise" lesson section). One block type, four kinds:
//   order    put the steps in the right order
//   redflag  tap the risky phrases in a realistic clause
//   match    pair each situation with the right answer
//   leak     a calculator for renewal notice windows and unclaimed discounts
// Pure rules only (no I/O, no React), shared by the admin editor, the student player and the progress endpoint, and unit-tested.
// The answer key travels with the lesson, so exercises are practice: quizzes and the final exam stay server-graded.

export type ExerciseKind = 'order' | 'redflag' | 'match' | 'leak';
export const EXERCISE_KINDS: ExerciseKind[] = ['order', 'redflag', 'match', 'leak'];

export const LIMITS = {
  title: 120, prompt: 600, explanation: 1200, itemText: 200, why: 400,
  orderItems: 10, matchPairs: 8, distractors: 4, redflagSource: 4000, redflagChunks: 40,
} as const;

export interface OrderItem { id: string; text: string; why?: string }
export interface MatchPair { id: string; situation: string; answer: string; why?: string }
export interface RedFlagChunk { id: string; text: string; risky: boolean; why: string }
export type RedFlagPart = { type: 'text'; text: string } | { type: 'chunk'; chunk: RedFlagChunk };

export interface RenewalSetup { mode: 'renewal'; annualValue: number; termMonths: number; noticeDays: number; upliftPct: number; daysToRenewal: number }
export interface DiscountSetup { mode: 'discount'; threshold: number; discountPct: number; spend: number }
export type LeakSetup = RenewalSetup | DiscountSetup;

interface Base { v: 1; exerciseId: string; title: string; prompt: string; explanation: string; required: boolean }
export type Exercise = Base & (
  | { kind: 'order'; items: OrderItem[] }
  | { kind: 'redflag'; source: string }
  | { kind: 'match'; pairs: MatchPair[]; distractors: string[] }
  | { kind: 'leak'; setup: LeakSetup }
);

const str = (x: unknown, max: number) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
const num = (x: unknown, fallback: number) => (typeof x === 'number' && Number.isFinite(x) ? x : fallback);

// ---- red-flag markup -------------------------------------------------------------------------------------------------
// {{a tappable phrase that is fine}}   {{!a risky phrase|why it is a problem}}   {{a phrase|why it is fine}}
// Everything outside {{ }} is plain context the learner cannot tap.
export function parseRedFlag(source: string): { parts: RedFlagPart[]; chunks: RedFlagChunk[]; errors: string[] } {
  const errors: string[] = [], parts: RedFlagPart[] = [], chunks: RedFlagChunk[] = [];
  const text = String(source || '');
  if (text.length > LIMITS.redflagSource) errors.push(`The clause is longer than ${LIMITS.redflagSource} characters.`);
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('{{', i);
    if (open === -1) { parts.push({ type: 'text', text: text.slice(i) }); break; }
    if (open > i) parts.push({ type: 'text', text: text.slice(i, open) });
    const close = text.indexOf('}}', open + 2);
    if (close === -1) { errors.push('A {{ is never closed with }}.'); parts.push({ type: 'text', text: text.slice(open) }); break; }
    let inner = text.slice(open + 2, close);
    if (inner.includes('{{')) { errors.push('{{ }} cannot be nested.'); inner = inner.replace(/\{\{/g, ''); }
    const risky = inner.startsWith('!');
    if (risky) inner = inner.slice(1);
    const bar = inner.indexOf('|');
    const phrase = (bar === -1 ? inner : inner.slice(0, bar)).trim();
    const why = (bar === -1 ? '' : inner.slice(bar + 1)).trim().slice(0, LIMITS.why);
    if (!phrase) errors.push('A {{ }} has no phrase in it.');
    else {
      const chunk: RedFlagChunk = { id: `c${chunks.length + 1}`, text: phrase, risky, why };
      chunks.push(chunk); parts.push({ type: 'chunk', chunk });
      if (risky && !why) errors.push(`Explain why "${phrase.slice(0, 40)}" is a problem (add |why after it).`);
    }
    i = close + 2;
  }
  if (chunks.length > LIMITS.redflagChunks) errors.push(`Use at most ${LIMITS.redflagChunks} tappable phrases.`);
  if (chunks.length > 0 && !chunks.some(c => c.risky)) errors.push('Mark at least one risky phrase with {{!phrase|why}}.');
  if (chunks.length === 0 && !errors.length) errors.push('Add tappable phrases with {{ }} and mark the risky ones with {{!...|why}}.');
  if (chunks.length > 0 && chunks.every(c => c.risky)) errors.push('Add at least one fine phrase so there is something to leave alone.');
  return { parts, chunks, errors };
}

// ---- validation ------------------------------------------------------------------------------------------------------
export type Validation = { ok: true; exercise: Exercise; errors?: undefined } | { ok: false; errors: string[]; exercise?: undefined };

const uniqueIds = (ids: string[]) => new Set(ids).size === ids.length;

export function validateExercise(raw: unknown): Validation {
  const errors: string[] = [];
  const x = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const kind = x.kind as ExerciseKind;
  if (!EXERCISE_KINDS.includes(kind)) return { ok: false, errors: ['Pick what kind of exercise this is.'] };
  const base: Base = {
    v: 1,
    exerciseId: str(x.exerciseId, 64) || '',
    title: str(x.title, LIMITS.title),
    prompt: str(x.prompt, LIMITS.prompt),
    explanation: str(x.explanation, LIMITS.explanation),
    required: true, // every exercise must be completed before the lesson can be (a stored false is ignored on purpose)
  };
  if (!base.exerciseId) errors.push('The exercise has no id.');
  if (!base.title) errors.push('Give the exercise a title.');
  if (!base.prompt) errors.push('Tell the learner what to do.');

  if (kind === 'order') {
    const items: OrderItem[] = (Array.isArray(x.items) ? x.items : []).map((it: any, n: number) => ({ id: str(it?.id, 32) || `i${n + 1}`, text: str(it?.text, LIMITS.itemText), why: str(it?.why, LIMITS.why) || undefined }));
    if (items.length < 2) errors.push('Add at least 2 steps.');
    if (items.length > LIMITS.orderItems) errors.push(`Use at most ${LIMITS.orderItems} steps.`);
    if (items.some(i => !i.text)) errors.push('Every step needs text.');
    if (!uniqueIds(items.map(i => i.id))) errors.push('Step ids must be different.');
    if (items.length >= 2 && uniqueTexts(items.map(i => i.text))) errors.push('Two steps have the same text.');
    return errors.length ? { ok: false, errors } : { ok: true, exercise: { ...base, kind, items } };
  }
  if (kind === 'redflag') {
    const source = typeof x.source === 'string' ? x.source : '';
    const parsed = parseRedFlag(source);
    errors.push(...parsed.errors);
    return errors.length ? { ok: false, errors } : { ok: true, exercise: { ...base, kind, source } };
  }
  if (kind === 'match') {
    const pairs: MatchPair[] = (Array.isArray(x.pairs) ? x.pairs : []).map((p: any, n: number) => ({ id: str(p?.id, 32) || `p${n + 1}`, situation: str(p?.situation, LIMITS.itemText), answer: str(p?.answer, 80), why: str(p?.why, LIMITS.why) || undefined }));
    const distractors: string[] = (Array.isArray(x.distractors) ? x.distractors : []).map((d: unknown) => str(d, 80)).filter(Boolean);
    if (pairs.length < 2) errors.push('Add at least 2 situations.');
    if (pairs.length > LIMITS.matchPairs) errors.push(`Use at most ${LIMITS.matchPairs} situations.`);
    if (pairs.some(p => !p.situation || !p.answer)) errors.push('Every situation needs text and an answer.');
    if (!uniqueIds(pairs.map(p => p.id))) errors.push('Situation ids must be different.');
    if (distractors.length > LIMITS.distractors) errors.push(`Use at most ${LIMITS.distractors} extra wrong choices.`);
    if (distractors.some(d => pairs.some(p => p.answer.toLowerCase() === d.toLowerCase()))) errors.push('An extra wrong choice repeats a real answer.');
    return errors.length ? { ok: false, errors } : { ok: true, exercise: { ...base, kind, pairs, distractors } };
  }
  // leak
  const s = (x.setup && typeof x.setup === 'object' ? x.setup : {}) as Record<string, any>;
  if (s.mode === 'discount') {
    const setup: DiscountSetup = { mode: 'discount', threshold: clamp(num(s.threshold, 100000), 1, 1e9), discountPct: clamp(num(s.discountPct, 5), 0, 100), spend: clamp(num(s.spend, 90000), 0, 1e9) };
    return { ok: true, exercise: { ...base, kind, setup } };
  }
  const setup: RenewalSetup = {
    mode: 'renewal', annualValue: clamp(num(s.annualValue, 120000), 1, 1e9), termMonths: clamp(Math.round(num(s.termMonths, 12)), 1, 120),
    noticeDays: clamp(Math.round(num(s.noticeDays, 90)), 0, 730), upliftPct: clamp(num(s.upliftPct, 5), 0, 100), daysToRenewal: clamp(Math.round(num(s.daysToRenewal, 60)), -365, 1460),
  };
  return { ok: true, exercise: { ...base, kind, setup } };
}

const uniqueTexts = (xs: string[]) => new Set(xs.map(t => t.toLowerCase())).size !== xs.length;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** The stored section content, read leniently. Null when it is not a usable exercise. */
export function parseExercise(content: string | null | undefined): Exercise | null {
  if (!content) return null;
  try { const v = validateExercise(JSON.parse(content)); return v.ok ? v.exercise : null; } catch { return null; }
}

export const newExercise = (kind: ExerciseKind): Exercise => {
  const base = { v: 1 as const, exerciseId: crypto.randomUUID(), title: '', prompt: '', explanation: '', required: true };
  if (kind === 'order') return { ...base, kind, items: [{ id: 'i1', text: '' }, { id: 'i2', text: '' }, { id: 'i3', text: '' }] };
  if (kind === 'redflag') return { ...base, kind, source: '' };
  if (kind === 'match') return { ...base, kind, pairs: [{ id: 'p1', situation: '', answer: '' }, { id: 'p2', situation: '', answer: '' }], distractors: [] };
  return { ...base, kind, setup: { mode: 'renewal', annualValue: 120000, termMonths: 12, noticeDays: 90, upliftPct: 5, daysToRenewal: 60 } };
};

// ---- deterministic shuffles (so a learner sees a stable arrangement and the check is repeatable) --------------------------
function rng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}
/** A shuffled copy that is never the original order when there is more than one item. */
export function shuffled<T>(items: T[], seed: string): T[] {
  if (items.length < 2) return items.slice();
  const r = rng(seed);
  for (let attempt = 0; attempt < 8; attempt++) {
    const a = items.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    if (a.some((x, i) => x !== items[i])) return a;
  }
  return items.slice(1).concat(items[0]); // rotation, always different
}
/**
 * The choices shown for a match exercise: every real answer once, plus the extra wrong ones. They are always listed in letter order
 * (A, B, C, D...), so the lettering a learner sees never jumps around, and the same on every visit.
 */
export function matchChoices(ex: Extract<Exercise, { kind: 'match' }>): string[] {
  const seen = new Set<string>(), all: string[] = [];
  for (const t of [...ex.pairs.map(p => p.answer), ...ex.distractors]) { const k = t.toLowerCase(); if (!seen.has(k)) { seen.add(k); all.push(t); } }
  return all.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
}

// ---- grading -----------------------------------------------------------------------------------------------------------
export interface Grade { score: number; total: number; passed: boolean; detail: Record<string, unknown> }
export type GradeResult = { ok: true; grade: Grade; error?: undefined } | { ok: false; error: string; grade?: undefined };

export function gradeExercise(ex: Exercise, answer: unknown): GradeResult {
  const a = answer as any;
  if (ex.kind === 'order') {
    const ids = Array.isArray(a) ? a.map(String) : null;
    const want = ex.items.map(i => i.id);
    if (!ids || ids.length !== want.length || !uniqueIds(ids) || ids.some(id => !want.includes(id))) return { ok: false, error: 'The order does not match the exercise.' };
    const correct = ids.map((id, n) => id === want[n]);
    const score = correct.filter(Boolean).length;
    return { ok: true, grade: { score, total: want.length, passed: score === want.length, detail: { correct } } };
  }
  if (ex.kind === 'redflag') {
    const picked = Array.isArray(a) ? a.map(String) : null;
    const { chunks } = parseRedFlag(ex.source);
    const ids = chunks.map(c => c.id);
    if (!picked || !uniqueIds(picked) || picked.some(id => !ids.includes(id))) return { ok: false, error: 'The selection does not match the clause.' };
    const risky = chunks.filter(c => c.risky).map(c => c.id);
    const found = picked.filter(id => risky.includes(id)), wrong = picked.filter(id => !risky.includes(id)), missed = risky.filter(id => !picked.includes(id));
    const score = Math.max(0, found.length - wrong.length);
    return { ok: true, grade: { score, total: risky.length, passed: missed.length === 0 && wrong.length === 0, detail: { found, wrong, missed } } };
  }
  if (ex.kind === 'match') {
    if (!a || typeof a !== 'object' || Array.isArray(a)) return { ok: false, error: 'The matches do not fit the exercise.' };
    const choices = matchChoices(ex).map(c => c.toLowerCase());
    const correct: Record<string, boolean> = {};
    for (const p of ex.pairs) {
      const given = a[p.id];
      if (given !== undefined && (typeof given !== 'string' || !choices.includes(given.toLowerCase()))) return { ok: false, error: 'The matches do not fit the exercise.' };
      correct[p.id] = typeof given === 'string' && given.toLowerCase() === p.answer.toLowerCase();
    }
    const score = Object.values(correct).filter(Boolean).length;
    return { ok: true, grade: { score, total: ex.pairs.length, passed: score === ex.pairs.length, detail: { correct } } };
  }
  // leak: done once the learner has run the numbers
  return { ok: true, grade: { score: a?.calculated === true ? 1 : 0, total: 1, passed: a?.calculated === true, detail: {} } };
}

// ---- value-leak calculator ----------------------------------------------------------------------------------------------
export type NoticeStatus = 'open' | 'closing' | 'missed';
export interface RenewalResult { daysLeftToGiveNotice: number; status: NoticeStatus; committedIfMissed: number; uplift: number; perMonthCommitted: number }
export const CLOSING_SOON_DAYS = 14;

export function calcRenewal(s: Omit<RenewalSetup, 'mode'>): RenewalResult {
  const left = s.daysToRenewal - s.noticeDays;
  const base = (s.annualValue * s.termMonths) / 12;
  const committedIfMissed = round2(base * (1 + s.upliftPct / 100));
  return {
    daysLeftToGiveNotice: left,
    status: left < 0 ? 'missed' : left <= CLOSING_SOON_DAYS ? 'closing' : 'open',
    committedIfMissed,
    uplift: round2(committedIfMissed - base),
    perMonthCommitted: round2(committedIfMissed / s.termMonths),
  };
}
export interface DiscountResult { eligible: boolean; discountValue: number; gapToThreshold: number; shareOfThreshold: number }
export function calcDiscount(s: Omit<DiscountSetup, 'mode'>): DiscountResult {
  const eligible = s.spend >= s.threshold;
  return { eligible, discountValue: eligible ? round2((s.spend * s.discountPct) / 100) : 0, gapToThreshold: eligible ? 0 : round2(s.threshold - s.spend), shareOfThreshold: s.threshold > 0 ? Math.min(1, s.spend / s.threshold) : 0 };
}
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Add whole days to an ISO date (UTC), so the notice deadline can be shown as a date without time-zone drift. */
export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// ---- progress ------------------------------------------------------------------------------------------------------------
export interface ExerciseProgress { exerciseId: string; attempts: number; bestScore: number; total: number; completed: boolean }

/** Which exercises in a lesson must be done before "Mark complete" unlocks, given the saved progress. */
export function exercisesSatisfied(required: { exerciseId: string }[], progress: { exerciseId: string; completed: boolean }[]): boolean {
  return required.every(r => progress.find(p => p.exerciseId === r.exerciseId)?.completed === true);
}

/** The letter shown beside the nth choice: A, B, C... */
export const choiceLetter = (n: number) => String.fromCharCode(65 + (n % 26));
