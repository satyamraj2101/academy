// The fixed test set (Q8): 10 lessons with known-good scripts. The set must score 6 of 6 on every lesson; the scorer must also catch each kind of fault, or a score of
// 6 would mean nothing. A change to the prompts (see oracle-runner/test/prompts.test.mjs) or the models runs a new script for each lesson through scoreScript and compares.
import { describe, it, expect } from 'vitest';
import set from './golden/golden-set.json';
import { scoreScript, CHECKS } from './golden/score';

const lessons = set.lessons;
const script = (l: typeof lessons[number]) => ({ scenes: l.scenes.map(spoken => ({ spoken })) });

describe('the fixed test set (Q8)', () => {
  it('has 10 to 20 lessons, each with a few scenes and goals', () => {
    expect(lessons.length).toBeGreaterThanOrEqual(10); expect(lessons.length).toBeLessThanOrEqual(20);
    for (const l of lessons) { expect(l.scenes.length).toBeGreaterThanOrEqual(3); expect(l.objectives.length).toBeGreaterThanOrEqual(2); expect(l.ground.length).toBeGreaterThan(100); }
  });
  it.each(lessons.map(l => [l.id, l.title, l] as const))('%s %s scores 6 of 6', (_id, _t, l) => {
    expect(scoreScript(script(l), l)).toEqual({ total: CHECKS.length, failed: [] });
  });
  it('the baseline is every point on every lesson', () => {
    expect(lessons.reduce((n, l) => n + scoreScript(script(l), l).total, 0)).toBe(lessons.length * CHECKS.length);
  });
});

describe('the scorer catches each kind of fault, so a perfect score means something', () => {
  const l = lessons[2];
  const mutate = (f: (scenes: string[]) => string[]) => scoreScript({ scenes: f([...l.scenes]).map(spoken => ({ spoken })) }, l);
  it('legal advice or an invented case', () => {
    expect(mutate(s => { s[1] = 'The law requires every vendor to cap an indemnity, as decided in Smith v. Jones. ' + s[1]; return s; }).failed).toContain('legal');
  });
  it('placeholder text', () => { expect(mutate(s => { s[3] += ' [Expand this lesson with the AI studio tab]'; return s; }).failed).toContain('placeholder'); });
  it('a scene that is too short, or too few scenes', () => {
    expect(mutate(s => { s[2] = 'Short.'; return s; }).failed).toContain('shape');
    expect(mutate(s => s.slice(0, 2)).failed).toContain('shape');
  });
  it('a goal that is never taught', () => { expect(mutate(s => s.map(x => x.replace(/cap/gi, 'limit'))).failed).toContain('objectives'); });
  it('a number the lesson material does not give', () => { expect(mutate(s => { s[0] += ' Studies show 87 percent of vendors are covered.'; return s; }).failed).toContain('grounded'); });
  it('a repeated scene opening', () => { expect(mutate(s => { s[3] = s[0]; return s; }).failed).toContain('repeats'); });
});
