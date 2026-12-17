// What a student sees of the AI study aids. Everything here is pure (no network, no React) so it is unit-tested: the hint ladder, the "Ask Soomy" hand-off,
// and the rule that a missing or empty answer from the server means "show nothing".
//
// Only APPROVED items ever reach the browser (the server never sends drafts or rejected ones). This code does not need to filter, but it never invents anything.

export const AI_LABEL = 'Written by AI, checked by the course team';

export interface StudyRecall { id: string; question: string; options: string[]; answer: number; why: string }
export interface StudyHint { id: string; steps: [string, string] }
export interface StudyAids {
  label: string;
  recap: string[] | null;
  recall: StudyRecall[];
  hints: Record<string, StudyHint>;
  lastTime: { lessonId: string; title: string; points: string[] } | null;
}
export const NO_AIDS: StudyAids = { label: AI_LABEL, recap: null, recall: [], hints: {}, lastTime: null };

/** Reads the server's answer into a StudyAids, dropping anything malformed. A failed request is NO_AIDS: the feature simply is not there. */
export function readStudyAids(raw: any): StudyAids {
  if (!raw || raw.success === false) return NO_AIDS;
  const recap = Array.isArray(raw.recap) && raw.recap.length === 3 && raw.recap.every((p: unknown) => typeof p === 'string' && p) ? raw.recap as string[] : null;
  const recall = (Array.isArray(raw.recall) ? raw.recall : []).filter((r: any) => r && typeof r.id === 'string' && typeof r.question === 'string' && Array.isArray(r.options) && r.options.length >= 2 && Number.isInteger(r.answer) && r.answer >= 0 && r.answer < r.options.length) as StudyRecall[];
  const hints: Record<string, StudyHint> = {};
  for (const [k, h] of Object.entries(raw.hints || {}) as [string, any][]) if (h && typeof h.id === 'string' && Array.isArray(h.steps) && h.steps.length === 2 && h.steps.every((s: unknown) => typeof s === 'string' && s)) hints[k] = { id: h.id, steps: [h.steps[0], h.steps[1]] };
  const lt = raw.lastTime;
  const lastTime = lt && typeof lt.title === 'string' && Array.isArray(lt.points) && lt.points.length ? { lessonId: String(lt.lessonId || ''), title: lt.title, points: lt.points.map(String) } : null;
  return { label: AI_LABEL, recap, recall, hints, lastTime };
}

// ---- the hint ladder: nothing, hint 1, hint 2, then the answer
export type HintStage = 0 | 1 | 2 | 3;
export const nextHintStage = (s: HintStage): HintStage => (s >= 3 ? 3 : ((s + 1) as HintStage));
export const hintButtonLabel = (s: HintStage): string => (s === 0 ? 'Need a hint?' : s === 1 ? 'Another hint' : s === 2 ? 'Show me the answer' : '');
/** The hint text visible at a stage (hint 1 stays visible when hint 2 is shown), and the answer only at the last stage. */
export function visibleAtStage(hint: { steps: [string, string] }, answerText: string, s: HintStage): { steps: string[]; answer: string | null } {
  return { steps: hint.steps.slice(0, Math.min(s, 2)), answer: s >= 3 ? answerText : null };
}

// ---- the hand-off to the Ask Soomy panel (built by another session): an event plus a registry, so a "Still confused?" link only shows where a panel can take it
export const ASK_SOOMY_EVENT = 'academy:ask-soomy';
export interface AskSoomyDetail { question: string; lessonId?: string; from: 'quiz-why' | 'checkpoint' }
let listeners = 0;
/** A panel that can take a question calls this while it is on screen; the returned function removes it. */
export function onAskSoomy(handler: (d: AskSoomyDetail) => void): () => void {
  const fn = (e: Event) => handler((e as CustomEvent<AskSoomyDetail>).detail);
  window.addEventListener(ASK_SOOMY_EVENT, fn); listeners++;
  return () => { window.removeEventListener(ASK_SOOMY_EVENT, fn); listeners = Math.max(0, listeners - 1); };
}
export const canAskSoomy = () => listeners > 0;
export function askSoomy(d: AskSoomyDetail): boolean {
  if (!canAskSoomy()) return false;
  window.dispatchEvent(new CustomEvent(ASK_SOOMY_EVENT, { detail: d }));
  return true;
}
