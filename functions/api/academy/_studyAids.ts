// AI study aids: the rules for what is stored, what an author may edit, and what a student may see. Pure functions (no I/O) so they are
// unit-tested directly. This file ships in BOTH builds (the studio writes and reviews the rows, the school build serves the approved ones),
// so it must not import studio code.
//
// The rules that matter, in one place:
//   * a row starts as a draft; only an author moves it to "approved"; a student is only ever given "approved" rows (APPROVED, used by every student query)
//   * a hint never contains the answer (hintLeaks), a recall question has exactly one right option, an explanation is short plain prose
//   * the kinds are fixed: there is no kind for certificate text or grading text, and nothing here is read by grading code

export const KINDS = ['explanation', 'recap', 'recall', 'hint'] as const;
export type AidKind = (typeof KINDS)[number];
export const STATUSES = ['draft', 'approved', 'rejected'] as const;
export type AidStatus = (typeof STATUSES)[number];

/** The only status a student query may select. Keep every student-side read on this constant so approval gating lives in one place. */
export const APPROVED: AidStatus = 'approved';

/** The label shown next to every AI-written line. */
export const AI_LABEL = 'Written by AI, checked by the course team';

export const MAX = { explanation: 600, point: 220, question: 240, option: 140, hint: 280, note: 240 } as const;

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

export interface ExplanationBody { text: string; /** the lesson section it comes from, shown as the citation */ section?: string }
export interface RecapBody { points: string[] }
export interface RecallBody { question: string; options: string[]; answer: number; why: string }
export interface HintBody { steps: [string, string] }
export type AidBody = ExplanationBody | RecapBody | RecallBody | HintBody;

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * Does a hint give the answer away? True when it contains the whole right option, or says the answer in so many words.
 * `answerText` is the text of the right option (or the correct answer of a question). A hint may point at where to look; it may not say what is there.
 */
export function hintLeaks(hint: string, answerText: string): boolean {
  const h = norm(hint), a = norm(answerText);
  if (/\b(the )?(correct |right )?answer is\b/.test(h) || /\boption [a-f]\b/.test(h) || /\bchoose [a-f]\b/.test(h)) return true;
  if (a.length >= 4 && h.includes(a)) return true;
  return false;
}

export type Checked<T> = { ok: true; body: T } | { ok: false; error: string };

/**
 * Cleans and validates a body for a kind. Used for the model's output (the runner has the same checks) and for an author's edit.
 * `ctx.answerText` lets a hint be checked against the answer it must not reveal.
 */
export function cleanBody(kind: AidKind, raw: any, ctx: { answerText?: string } = {}): Checked<AidBody> {
  if (kind === 'explanation') {
    const text = clean(raw?.text, MAX.explanation);
    if (text.length < 20) return { ok: false, error: 'The explanation is too short to help.' };
    const section = clean(raw?.section, 100);
    return { ok: true, body: { text, ...(section ? { section } : {}) } };
  }
  if (kind === 'recap') {
    const points = (Array.isArray(raw?.points) ? raw.points : []).map((p: unknown) => clean(p, MAX.point)).filter(Boolean);
    if (points.length !== 3) return { ok: false, error: 'A recap has exactly three points.' };
    return { ok: true, body: { points } };
  }
  if (kind === 'recall') {
    const question = clean(raw?.question, MAX.question);
    const options = (Array.isArray(raw?.options) ? raw.options : []).map((o: unknown) => clean(o, MAX.option)).filter(Boolean);
    const answer = Number(raw?.answer);
    const why = clean(raw?.why, MAX.note);
    if (!question) return { ok: false, error: 'The question is empty.' };
    if (options.length < 2 || options.length > 4) return { ok: false, error: 'A recall question has two to four options.' };
    if (new Set(options.map(norm)).size !== options.length) return { ok: false, error: 'Two options are the same.' };
    if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) return { ok: false, error: 'The right answer must be one of the options.' };
    return { ok: true, body: { question, options, answer, why } };
  }
  if (kind === 'hint') {
    const steps = (Array.isArray(raw?.steps) ? raw.steps : []).map((s: unknown) => clean(s, MAX.hint)).filter(Boolean);
    if (steps.length !== 2) return { ok: false, error: 'A hint has two steps.' };
    if (ctx.answerText && steps.some((s: string) => hintLeaks(s, ctx.answerText!))) return { ok: false, error: 'A hint must not give the answer away.' };
    return { ok: true, body: { steps: [steps[0], steps[1]] } };
  }
  return { ok: false, error: 'Unknown kind.' };
}

export interface AidRow { id: string; course_id?: string; lesson_id: string; kind: string; ref_id: string; body: string; status?: string }

const parse = (s: string) => { try { return JSON.parse(s); } catch { return null; } };

/**
 * What one lesson shows a student. Refuses anything that is not approved even if a caller passes it in by mistake, so a bug in a query cannot leak a draft.
 * Explanations are NOT part of this: they arrive with the quiz result, after the student has answered (see explanationsFor).
 */
export function studentView(rows: AidRow[]) {
  const live = rows.filter(r => r.status === APPROVED);
  const out: { label: string; recap: string[] | null; recall: (RecallBody & { id: string })[]; hints: Record<string, { id: string; steps: [string, string] }> } = { label: AI_LABEL, recap: null, recall: [], hints: {} };
  for (const r of live) {
    const b = parse(r.body);
    if (!b) continue;
    if (r.kind === 'recap' && Array.isArray(b.points)) out.recap = b.points;
    else if (r.kind === 'recall' && cleanBody('recall', b).ok) out.recall.push({ id: r.id, ...(b as RecallBody) });
    else if (r.kind === 'hint' && Array.isArray(b.steps) && b.steps.length === 2) out.hints[r.ref_id] = { id: r.id, steps: [b.steps[0], b.steps[1]] };
  }
  out.recall.sort((a, b) => a.question.localeCompare(b.question));
  return out;
}

/** question id -> approved explanation text, for the quiz result. Drafts and rejected rows are dropped here as well. */
export function explanationsFor(rows: AidRow[]): Record<string, { id: string; text: string; section?: string }> {
  const out: Record<string, { id: string; text: string; section?: string }> = {};
  for (const r of rows) {
    if (r.kind !== 'explanation' || r.status !== APPROVED) continue;
    const b = parse(r.body);
    if (b && typeof b.text === 'string' && b.text) out[r.ref_id] = { id: r.id, text: b.text, ...(typeof b.section === 'string' && b.section ? { section: b.section } : {}) };
  }
  return out;
}

/** Reads the approved explanations of some quiz questions. Used by the quiz result; a missing table (migration not applied) just means none. */
export async function approvedExplanations(db: D1Database, questionIds: string[]): Promise<Record<string, { id: string; text: string; section?: string }>> {
  if (!questionIds.length) return {};
  try {
    const { results } = await db.prepare(`SELECT id, lesson_id, kind, ref_id, body, status FROM academy_study_aids WHERE kind = 'explanation' AND status = ? AND ref_id IN (${questionIds.map(() => '?').join(',')})`).bind(APPROVED, ...questionIds).all();
    return explanationsFor((results || []) as any[]);
  } catch { return {}; }
}

/** What the course package carries to the school build: approved rows only. */
export const PACKAGE_COLS = ['id', 'course_id', 'lesson_id', 'kind', 'ref_id', 'body', 'source_hash', 'model', 'reviewed_by', 'reviewed_at', 'created_at'] as const;
