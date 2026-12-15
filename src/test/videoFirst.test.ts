import { describe, it, expect } from 'vitest';
import { realChars, isStarterText } from '../../functions/api/admin/academy/_courseChecklist';
import { planRecordGate, scriptGate, textFromScript, liveGate } from '../../functions/api/admin/academy/_videoFirst';

const rec = (over: object = {}) => ({ summary: 'Who pays when something goes wrong.', objectives: ['Explain indemnity'], keyPoints: ['It shifts loss', 'It is capped'], ...over });

describe('planRecordGate', () => {
  it('passes a complete record', () => { expect(planRecordGate(rec())).toEqual({ ok: true, missing: [] }); });
  it('says what is missing, not only that it is too short', () => {
    expect(planRecordGate(rec({ summary: 'Short', objectives: [], keyPoints: ['one'] })).missing).toEqual(['a summary of at least a sentence', 'at least one goal (what the learner can do afterwards)', 'at least 2 key points']);
    expect(planRecordGate(null).ok).toBe(false);
  });
});

describe('scriptGate (ST-G)', () => {
  it('lesson text is enough', () => { expect(scriptGate(400, null)).toEqual({ ok: true, from: 'text' }); });
  it('a complete plan record is enough when there is no text', () => { expect(scriptGate(0, rec())).toEqual({ ok: true, from: 'plan' }); });
  it('otherwise it refuses with the reason', () => {
    const g = scriptGate(40, rec({ keyPoints: [] })) as { ok: false; error: string };
    expect(g.ok).toBe(false); expect(g.error).toMatch(/40 of 120/); expect(g.error).toMatch(/at least 2 key points/);
  });
});

describe('textFromScript (ST-I)', () => {
  const script = { scenes: [
    { id: 'intro', spoken: "Hi, I'm Soomy, your instructor here at SpotCLM Academy. And this is Indoo.", slide: { layout: 'hook', title: 'Meet Soomy' } },
    { id: 'a', spoken: 'An indemnity clause makes one party pay for the loss of the other. In C L M tools it is tagged.', slide: { layout: 'bullets', title: 'What it is' } },
    { id: 'q', spoken: 'Quiz time. Which is right? A, B or C. Think about it. || The answer is B.', slide: { layout: 'quiz', title: 'Quiz' } },
    { id: 'r', spoken: 'Remember that indemnity moves loss from one side to the other.', slide: { layout: 'recap', title: 'Recap', takeaways: [{ text: 'It shifts loss' }, 'It is capped'] } },
  ] };
  it('writes one section per teaching scene, with no welcome scene and no quiz (never the answer)', () => {
    const t = textFromScript(script)!;
    expect(t).toContain('## What it is\n\nAn indemnity clause makes one party pay');
    expect(t).toContain('CLM tools');                       // "C L M" is spelled for the voice only
    expect(t).not.toMatch(/Soomy|Quiz|answer is B/i);
    expect(t).toContain('## Key takeaways\n\n- It shifts loss\n- It is capped');
  });
  it('returns null when there is nothing to write from', () => { expect(textFromScript({ scenes: [] })).toBeNull(); expect(textFromScript(null)).toBeNull(); });
});

describe('liveGate (ST-I)', () => {
  it('lists each piece that is still missing', () => {
    expect(liveGate({ videoLive: true, textReviewed: true, quizApproved: true })).toEqual({ ok: true, missing: [] });
    expect(liveGate({ videoLive: true, textReviewed: false, quizApproved: false }).missing).toEqual(['reviewed lesson text', 'an approved quiz']);
  });
});

describe('starter text is not lesson text (N7)', () => {
  const starter = '> Who pays.\n\n## What you will learn\n\n- Explain indemnity\n\n*Part of the module "Risk". Expand this lesson with the AI studio tab.*';
  it('counts as no text, so a plan-only lesson is not mistaken for a written one', () => {
    expect(isStarterText(starter)).toBe(true); expect(realChars(starter)).toBe(0);
    expect(realChars('A real lesson about indemnity.')).toBe(30);
  });
});
