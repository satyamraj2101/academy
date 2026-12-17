// @vitest-environment node
// The first-sign-in questions: resumable (every answer is kept and the next question is the first unanswered one), skippable and shown once.
import { describe, it, expect } from 'vitest';
import { answersOf, applyOnboarding, emptyOnboarding, shouldAutoShow, stepFor, type OnboardingState } from '../../functions/api/academy/_onboardingState';

const run = (s: OnboardingState, ...actions: Parameters<typeof applyOnboarding>[1][]) => actions.reduce((st, a) => { const r = applyOnboarding(st, a); if (r.error) throw new Error(r.error); return r.state; }, s);

describe('resumable', () => {
  it('starts at the role question', () => { expect(emptyOnboarding()).toMatchObject({ status: 'in_progress', step: 'role' }); });
  it('moves to the first unanswered question after each answer', () => {
    let s = run(emptyOnboarding(), { type: 'answer', role: 'legal' });
    expect(s.step).toBe('goal');
    s = run(s, { type: 'answer', goal: 'basics' });
    expect(s.step).toBe('experience');
    s = run(s, { type: 'answer', experience: 'new' });
    expect(s.step).toBe('diagnostic');
  });
  it('a student who left after two answers comes back to the third', () => {
    const saved = run(emptyOnboarding(), { type: 'answer', role: 'admin' }, { type: 'answer', goal: 'run' });
    // the saved row is all the screen gets when it reopens
    expect(stepFor(saved)).toBe('experience');
    expect(saved).toMatchObject({ role: 'admin', goal: 'run', experience: null });
  });
  it('lets a student change an earlier answer without losing the later ones', () => {
    const s = run(emptyOnboarding(), { type: 'answer', role: 'admin' }, { type: 'answer', goal: 'run' }, { type: 'answer', experience: 'some' }, { type: 'answer', role: 'legal' });
    expect(s).toMatchObject({ role: 'legal', goal: 'run', experience: 'some', step: 'diagnostic' });
  });
  it('refuses an answer that is not one of the choices and keeps the state', () => {
    const r = applyOnboarding(emptyOnboarding(), { type: 'answer', role: 'wizard' });
    expect(r.error).toBeTruthy();
    expect(r.state).toEqual(emptyOnboarding());
  });
});

describe('finishing', () => {
  const three = () => run(emptyOnboarding(), { type: 'answer', role: 'legal', goal: 'basics', experience: 'new' });
  it('finishes without the check (the check is optional)', () => {
    const s = run(three(), { type: 'finish', diagnostic: null });
    expect(s).toMatchObject({ status: 'done', step: 'done', diagnostic: null });
  });
  it('keeps the check answers when it was taken', () => {
    expect(run(three(), { type: 'finish', diagnostic: { d1: 0, d2: 0, d3: 0, d4: 0, d5: 0 } }).diagnostic).toEqual({ d1: 0, d2: 0, d3: 0, d4: 0, d5: 0 });
  });
  it('cannot finish before the three questions are answered', () => {
    const r = applyOnboarding(run(emptyOnboarding(), { type: 'answer', role: 'legal' }), { type: 'finish' });
    expect(r.error).toMatch(/first three/);
  });
  it('rejects an invalid check', () => {
    expect(applyOnboarding(three(), { type: 'finish', diagnostic: { d1: 17 } }).error).toBeTruthy();
  });
  it('turns the saved answers into path answers only when all three are there', () => {
    expect(answersOf(emptyOnboarding())).toBeNull();
    expect(answersOf(three())).toMatchObject({ role: 'legal', goal: 'basics', experience: 'new' });
  });
});

describe('skipping', () => {
  it('is remembered and keeps what was answered', () => {
    const s = run(emptyOnboarding(), { type: 'answer', role: 'legal' }, { type: 'skip' });
    expect(s).toMatchObject({ status: 'skipped', role: 'legal' });
  });
  it('skipping a finished onboarding changes nothing', () => {
    const done = run(emptyOnboarding(), { type: 'answer', role: 'legal', goal: 'basics', experience: 'new' }, { type: 'finish' });
    expect(run(done, { type: 'skip' }).status).toBe('done');
  });
  it('can be reopened from the settings page at the first unanswered question', () => {
    const s = run(emptyOnboarding(), { type: 'skip' }, { type: 'reopen' });
    expect(s).toMatchObject({ status: 'in_progress', step: 'role' });
  });
});

describe('shown once', () => {
  it('opens for a new student with no courses', () => { expect(shouldAutoShow(null, 0)).toBe(true); });
  it('does not interrupt a student who already has courses', () => { expect(shouldAutoShow(null, 2)).toBe(false); });
  it('resumes while in progress', () => { expect(shouldAutoShow(run(emptyOnboarding(), { type: 'answer', role: 'legal' }), 0)).toBe(true); });
  it('never comes back by itself once skipped or done', () => {
    expect(shouldAutoShow(run(emptyOnboarding(), { type: 'skip' }), 0)).toBe(false);
    expect(shouldAutoShow(run(emptyOnboarding(), { type: 'answer', role: 'legal', goal: 'basics', experience: 'new' }, { type: 'finish' }), 0)).toBe(false);
  });
});
