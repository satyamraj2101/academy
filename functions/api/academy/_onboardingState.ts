// The first-sign-in questions as a small state machine, shared by the server (which saves it) and the screen (which shows it).
// Every answer is saved as it is given, so a student who closes the tab comes back to the question they stopped at (resumable).
// Skipping is remembered, so the questions are shown once and never again by themselves.
import { EXPERIENCES, GOALS, ROLES } from './_pathConfig';
import { parseAnswers, type PathAnswers } from './_pathRules';

export type OnboardingStep = 'role' | 'goal' | 'experience' | 'diagnostic' | 'done';
export type OnboardingStatus = 'in_progress' | 'skipped' | 'done';

export interface OnboardingState {
  status: OnboardingStatus;
  step: OnboardingStep;
  role: string | null;
  goal: string | null;
  experience: string | null;
  /** question id -> option index; null when the check was not taken */
  diagnostic: Record<string, number> | null;
}

export const emptyOnboarding = (): OnboardingState => ({ status: 'in_progress', step: 'role', role: null, goal: null, experience: null, diagnostic: null });

const ok = (list: { id: string }[], v: unknown) => typeof v === 'string' && list.some(x => x.id === v);

/** The question to show: the first one without an answer; once the three are in, the optional check. */
export function stepFor(s: Pick<OnboardingState, 'role' | 'goal' | 'experience' | 'diagnostic' | 'status'>): OnboardingStep {
  if (s.status === 'done') return 'done';
  if (!s.role) return 'role';
  if (!s.goal) return 'goal';
  if (!s.experience) return 'experience';
  return 'diagnostic';
}

export type OnboardingAction =
  | { type: 'answer'; role?: string; goal?: string; experience?: string }
  /** The check was taken (answers) or declined (null). Either way the questions are finished. */
  | { type: 'finish'; diagnostic?: Record<string, number> | null }
  | { type: 'skip' }
  /** Start again from the settings page: keep the answers, show the questions. */
  | { type: 'reopen' };

/** Applies one action. Returns the new state, or an error in plain words and the state unchanged. */
export function applyOnboarding(state: OnboardingState, action: OnboardingAction): { state: OnboardingState; error?: string } {
  if (action.type === 'skip') {
    if (state.status === 'done') return { state };
    return { state: { ...state, status: 'skipped', step: stepFor({ ...state, status: 'skipped' }) } };
  }
  if (action.type === 'reopen') {
    const next = { ...state, status: 'in_progress' as OnboardingStatus };
    return { state: { ...next, step: stepFor(next) } };
  }
  if (action.type === 'answer') {
    const next = { ...state };
    if (action.role !== undefined) { if (!ok(ROLES, action.role)) return { state, error: 'Pick the role that fits you best' }; next.role = action.role; }
    if (action.goal !== undefined) { if (!ok(GOALS, action.goal)) return { state, error: 'Pick a goal' }; next.goal = action.goal; }
    if (action.experience !== undefined) { if (!ok(EXPERIENCES, action.experience)) return { state, error: 'Pick your experience' }; next.experience = action.experience; }
    // answering again after skipping or finishing (from the settings page) keeps the status; the first answer of a new run is in progress
    next.step = state.status === 'done' ? 'done' : stepFor(next);
    return { state: next };
  }
  // finish
  if (!state.role || !state.goal || !state.experience) return { state, error: 'Answer the first three questions first' };
  const parsed = parseAnswers({ role: state.role, goal: state.goal, experience: state.experience, diagnostic: action.diagnostic ?? null });
  if (!parsed.ok) return { state, error: parsed.error };
  return { state: { ...state, status: 'done', step: 'done', diagnostic: parsed.answers.diagnostic ?? null } };
}

/** The saved answers as path answers, or null when the three required ones are not all there. */
export function answersOf(s: Pick<OnboardingState, 'role' | 'goal' | 'experience' | 'diagnostic'>): PathAnswers | null {
  const p = parseAnswers({ role: s.role, goal: s.goal, experience: s.experience, diagnostic: s.diagnostic });
  return p.ok ? p.answers : null;
}

/**
 * Whether the questions open by themselves. Once: a student with no record who has not started any course gets them;
 * "in progress" resumes; skipped and done never come back unprompted. A student who already has courses is not interrupted.
 */
export function shouldAutoShow(state: OnboardingState | null, enrollmentCount: number): boolean {
  if (!state) return enrollmentCount === 0;
  return state.status === 'in_progress';
}
