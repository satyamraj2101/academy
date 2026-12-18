import { describe, it, expect } from 'vitest';
import { cleanTags, suggestRules, memoryPack, mergeTimeline, needsRework, REASONS, BUDGET, type Rejection } from '../../functions/api/admin/academy/_memory';

const rej = (lessonId: string, tags: string[], note = '', at = '2026-12-10T10:00:00Z'): Rejection => ({ lessonId, lessonTitle: `Lesson ${lessonId}`, tags, note, at });

describe('cleanTags', () => {
  it('keeps known reasons once, at most four', () => {
    expect(cleanTags(['wrong_facts', 'wrong_facts', 'bogus', 7, 'unclear', 'repeats', 'tone', 'quiz'])).toEqual(['wrong_facts', 'unclear', 'repeats', 'tone']);
    expect(cleanTags('x')).toEqual([]);
  });
});

describe('suggestRules (M3, M5)', () => {
  it('suggests a rule once the same reason was given for two different lessons', () => {
    const s = suggestRules([rej('a', ['legal_advice']), rej('b', ['legal_advice', 'tone']), rej('c', ['tone'], '', '2026-12-11T00:00:00Z')], []);
    expect(s.map(x => x.tag).sort()).toEqual(['legal_advice', 'tone']);
    expect(s.find(x => x.tag === 'legal_advice')).toMatchObject({ times: 2, lessons: ['Lesson a', 'Lesson b'] });
    expect(s[0].text.length).toBeGreaterThan(20);
  });
  it('the same lesson rejected twice is not enough, and a reason already covered by an active rule is not suggested again', () => {
    expect(suggestRules([rej('a', ['repeats']), rej('a', ['repeats'])], [])).toEqual([]);
    const two = [rej('a', ['tone']), rej('b', ['tone'])];
    expect(suggestRules(two, [{ tag: 'tone', status: 'active' }])).toEqual([]);
    expect(suggestRules(two, [{ tag: 'tone', status: 'retired' }]).map(x => x.tag)).toEqual(['tone']);
  });
});

describe('memoryPack (M4)', () => {
  const rules = [{ text: 'Never state law as advice.', status: 'active' }, { text: 'Old rule.', status: 'retired' }];
  it('puts the rules first, then what was rejected for this lesson newest first, then the place in the course', () => {
    const p = memoryPack({ rules, rejections: [rej('a', ['repeats'], '', '2026-12-01T00:00:00Z'), rej('a', ['too_long'], 'Scene 3 rambles', '2026-12-09T00:00:00Z')], place: { module: 'Risk', before: 'Contracts', after: 'Liability' } });
    expect(p.text.indexOf('COURSE RULES')).toBeLessThan(p.text.indexOf('DO NOT REPEAT'));
    expect(p.text.indexOf('DO NOT REPEAT')).toBeLessThan(p.text.indexOf('PLACE IN THE COURSE'));
    expect(p.text).toContain('Never state law as advice.'); expect(p.text).not.toContain('Old rule');
    expect(p.rejections[0]).toContain('Too long; "Scene 3 rambles"');       // newest first
    expect(p.text).toContain('The lesson before it is "Contracts"');
  });
  it('is empty with nothing to say, and stays inside its size limit', () => {
    expect(memoryPack({ rules: [], rejections: [] }).text).toBe('');
    const many = Array.from({ length: 80 }, (_, i) => ({ text: `Rule number ${i} says something quite long about how to write. `.repeat(3), status: 'active' }));
    const p = memoryPack({ rules: many, rejections: Array.from({ length: 80 }, (_, i) => rej('a', ['wrong_facts'], 'x'.repeat(250), `2026-12-${String(1 + (i % 28)).padStart(2, '0')}T00:00:00Z`)) });
    expect(p.rules.join('').length).toBeLessThanOrEqual(BUDGET.rules); expect(p.rejections.join('').length).toBeLessThanOrEqual(BUDGET.rejections + 200);
  });
  it('a rejection with neither a reason nor a note says nothing', () => { expect(memoryPack({ rules: [], rejections: [rej('a', [], '  ')] }).text).toBe(''); });
});

describe('timeline and rework', () => {
  it('merges newest first and drops events without a time', () => {
    const t = mergeTimeline([{ at: '2026-12-01', kind: 'plan', who: 'a', what: 'x' }, { at: '', kind: 'text', who: 'a', what: 'y' }, { at: '2026-12-05', kind: 'script', who: 'b', what: 'z' }]);
    expect(t.map(e => e.what)).toEqual(['z', 'x']);
  });
  it('wrong or unclear learner feedback that nobody handled is a rework item (M7)', () => {
    expect(needsRework('wrong', 'new')).toBe(true); expect(needsRework('love', 'new')).toBe(false); expect(needsRework('wrong', 'done')).toBe(false);
  });
  it('every one-tap reason has a plain label and a ready-made rule', () => { for (const r of REASONS) { expect(r.label.length).toBeGreaterThan(3); expect(r.rule.length).toBeGreaterThan(20); } });
});
