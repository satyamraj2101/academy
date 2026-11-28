import { describe, it, expect } from 'vitest';
import {
  parseRedFlag, validateExercise, parseExercise, newExercise, shuffled, matchChoices, choiceLetter, gradeExercise,
  calcRenewal, calcDiscount, addDays, exercisesSatisfied, LIMITS, type Exercise,
} from '../../functions/api/academy/_exercises';

const base = { v: 1, exerciseId: 'ex-1', title: 'T', prompt: 'Do it', explanation: '', required: false };
const order = (over: Record<string, unknown> = {}) => ({ ...base, kind: 'order', items: [{ id: 'a', text: 'Request' }, { id: 'b', text: 'Draft' }, { id: 'c', text: 'Approve' }], ...over });
const match = (over: Record<string, unknown> = {}) => ({ ...base, kind: 'match', pairs: [{ id: 'p1', situation: 'Share secrets first', answer: 'NDA' }, { id: 'p2', situation: 'Umbrella terms', answer: 'MSA' }], distractors: ['SOW'], ...over });
const clause = 'The vendor may change fees {{!at any time without notice|no notice and no cap on the change}} and the term is {{twelve months|a clear fixed term}}.';
const redflag = (over: Record<string, unknown> = {}) => ({ ...base, kind: 'redflag', source: clause, ...over });
const ok = (raw: unknown): Exercise => { const v = validateExercise(raw); if (!v.ok) throw new Error(v.errors.join('; ')); return v.exercise; };

describe('parseRedFlag', () => {
  it('splits plain text and tappable phrases, numbering chunks in order', () => {
    const r = parseRedFlag(clause);
    expect(r.errors).toEqual([]);
    expect(r.chunks.map(c => [c.id, c.risky])).toEqual([['c1', true], ['c2', false]]);
    expect(r.parts[0]).toEqual({ type: 'text', text: 'The vendor may change fees ' });
    expect(r.chunks[0].why).toBe('no notice and no cap on the change');
    expect(r.parts[r.parts.length - 1]).toEqual({ type: 'text', text: '.' });
  });
  it('reports an unclosed marker, a risky phrase with no reason, and a missing risky phrase', () => {
    expect(parseRedFlag('Some {{broken').errors.join(' ')).toMatch(/never closed/);
    expect(parseRedFlag('{{!bad}} and {{fine|ok}}').errors.join(' ')).toMatch(/Explain why/);
    expect(parseRedFlag('{{one}} and {{two}}').errors.join(' ')).toMatch(/at least one risky/);
  });
  it('needs a fine phrase to leave alone, and flags empty and nested markers', () => {
    expect(parseRedFlag('{{!a|why}} {{!b|why}}').errors.join(' ')).toMatch(/at least one fine/);
    expect(parseRedFlag('x {{}} {{!y|why}} {{z}}').errors.join(' ')).toMatch(/no phrase/);
    expect(parseRedFlag('{{!a {{b}} |why}} {{z}}').errors.join(' ')).toMatch(/nested/);
  });
  it('limits the number of tappable phrases', () => {
    const many = Array.from({ length: LIMITS.redflagChunks + 1 }, (_, i) => `{{${i === 0 ? '!' : ''}p${i}|w}}`).join(' ');
    expect(parseRedFlag(many).errors.join(' ')).toMatch(/at most/);
  });
});

describe('validateExercise', () => {
  it('accepts a well-formed exercise of every kind', () => {
    for (const raw of [order(), redflag(), match(), { ...base, kind: 'leak', setup: { mode: 'renewal', annualValue: 1000, termMonths: 12, noticeDays: 30, upliftPct: 3, daysToRenewal: 20 } }]) expect(validateExercise(raw).ok).toBe(true);
  });
  it('rejects an unknown kind and missing basics', () => {
    expect(validateExercise({ ...base, kind: 'nope' }).ok).toBe(false);
    const v = validateExercise(order({ title: '', prompt: '' }));
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.errors.join(' ')).toMatch(/title/);
  });
  it('checks order steps: count, text, duplicates', () => {
    expect(validateExercise(order({ items: [{ id: 'a', text: 'Only' }] })).ok).toBe(false);
    expect(validateExercise(order({ items: [{ id: 'a', text: 'x' }, { id: 'b', text: '' }] })).ok).toBe(false);
    expect(validateExercise(order({ items: [{ id: 'a', text: 'Same' }, { id: 'b', text: 'same' }] })).ok).toBe(false);
    expect(validateExercise(order({ items: Array.from({ length: LIMITS.orderItems + 1 }, (_, i) => ({ id: `i${i}`, text: `s${i}` })) })).ok).toBe(false);
  });
  it('checks match pairs and that a wrong choice does not repeat a real answer', () => {
    expect(validateExercise(match({ distractors: ['nda'] })).ok).toBe(false);
    expect(validateExercise(match({ pairs: [{ id: 'p1', situation: 'x', answer: 'A' }] })).ok).toBe(false);
  });
  it('clamps calculator values instead of failing', () => {
    const e = ok({ ...base, kind: 'leak', setup: { mode: 'renewal', annualValue: -5, termMonths: 9999, noticeDays: 5, upliftPct: 500, daysToRenewal: 10 } });
    if (e.kind !== 'leak' || e.setup.mode !== 'renewal') throw new Error('shape');
    expect([e.setup.annualValue, e.setup.termMonths, e.setup.upliftPct]).toEqual([1, 120, 100]);
  });
  it('every exercise is required, whatever was stored', () => {
    expect(ok(order({ required: 'yes' })).required).toBe(true);
    expect(ok(order({ required: true })).required).toBe(true);
    expect(ok(order({ required: false })).required).toBe(true);
    expect(ok(order({})).required).toBe(true);
  });
  it('parseExercise returns null for junk and the exercise for good content', () => {
    expect(parseExercise('')).toBeNull();
    expect(parseExercise('{bad')).toBeNull();
    expect(parseExercise(JSON.stringify(order()))?.kind).toBe('order');
  });
  it('newExercise produces the right starting shape and a fresh id each time', () => {
    expect(newExercise('order').kind).toBe('order');
    expect(newExercise('match').exerciseId).not.toBe(newExercise('match').exerciseId);
    expect(newExercise('leak').kind).toBe('leak');
  });
});

describe('match choices are in letter order', () => {
  it('lists the choices alphabetically, the same every time, whatever order they were written in', () => {
    const ex = ok({ ...base, kind: 'match', pairs: [{ id: 'p1', situation: 's1', answer: 'Sign' }, { id: 'p2', situation: 's2', answer: 'Draft' }, { id: 'p3', situation: 's3', answer: 'Review' }], distractors: ['Archive', 'Approve'] });
    if (ex.kind !== 'match') throw new Error('shape');
    expect(matchChoices(ex)).toEqual(['Approve', 'Archive', 'Draft', 'Review', 'Sign']);
    expect(matchChoices(ex)).toEqual(matchChoices(ex));
    expect(choiceLetter(0)).toBe('A');
    expect(choiceLetter(3)).toBe('D');
  });
  it('puts numbered and lettered options in natural order', () => {
    const ex = ok({ ...base, kind: 'match', pairs: [{ id: 'p1', situation: 's1', answer: 'Option 10' }, { id: 'p2', situation: 's2', answer: 'Option 2' }], distractors: ['Option 1'] });
    if (ex.kind !== 'match') throw new Error('shape');
    expect(matchChoices(ex)).toEqual(['Option 1', 'Option 2', 'Option 10']);
  });
});

describe('shuffled and matchChoices', () => {
  it('is deterministic for a seed and never returns the original order', () => {
    const items = ['a', 'b', 'c', 'd', 'e'];
    expect(shuffled(items, 's1')).toEqual(shuffled(items, 's1'));
    for (let n = 0; n < 40; n++) expect(shuffled(items, `seed${n}`)).not.toEqual(items);
    expect(shuffled(['a', 'b'], 'x')).toEqual(['b', 'a']);
    expect(shuffled(['solo'], 'x')).toEqual(['solo']);
  });
  it('lists every real answer once plus the extra wrong choices', () => {
    const ex = ok(match({ pairs: [{ id: 'p1', situation: 's', answer: 'NDA' }, { id: 'p2', situation: 't', answer: 'nda' }, { id: 'p3', situation: 'u', answer: 'MSA' }] }));
    if (ex.kind !== 'match') throw new Error('shape');
    expect(matchChoices(ex).map(c => c.toLowerCase()).sort()).toEqual(['msa', 'nda', 'sow']);
  });
});

describe('gradeExercise', () => {
  it('order: counts steps in the right place and passes only on a perfect order', () => {
    const ex = ok(order());
    const good = gradeExercise(ex, ['a', 'b', 'c']);
    expect(good.ok && good.grade).toMatchObject({ score: 3, total: 3, passed: true });
    const swapped = gradeExercise(ex, ['b', 'a', 'c']);
    expect(swapped.ok && swapped.grade).toMatchObject({ score: 1, passed: false, detail: { correct: [false, false, true] } });
  });
  it('order: refuses an answer that is not a permutation of the steps', () => {
    const ex = ok(order());
    for (const bad of [['a', 'b'], ['a', 'a', 'b'], ['a', 'b', 'zzz'], 'abc', null]) expect(gradeExercise(ex, bad).ok).toBe(false);
  });
  it('redflag: found, missed and wrong taps', () => {
    const ex = ok(redflag());
    const perfect = gradeExercise(ex, ['c1']);
    expect(perfect.ok && perfect.grade).toMatchObject({ score: 1, total: 1, passed: true });
    const none = gradeExercise(ex, []);
    expect(none.ok && none.grade).toMatchObject({ passed: false, detail: { missed: ['c1'] } });
    const over = gradeExercise(ex, ['c1', 'c2']);
    expect(over.ok && over.grade).toMatchObject({ score: 0, passed: false, detail: { wrong: ['c2'] } });
    expect(gradeExercise(ex, ['c9']).ok).toBe(false);
  });
  it('match: per-situation result, case-insensitive, rejects unknown choices', () => {
    const ex = ok(match());
    const all = gradeExercise(ex, { p1: 'nda', p2: 'MSA' });
    expect(all.ok && all.grade).toMatchObject({ score: 2, passed: true });
    const half = gradeExercise(ex, { p1: 'SOW' });
    expect(half.ok && half.grade).toMatchObject({ score: 0, passed: false, detail: { correct: { p1: false, p2: false } } });
    expect(gradeExercise(ex, { p1: 'Banana' }).ok).toBe(false);
    expect(gradeExercise(ex, ['x']).ok).toBe(false);
  });
  it('leak: done once the numbers have been run', () => {
    const ex = ok({ ...base, kind: 'leak', setup: { mode: 'discount', threshold: 100, discountPct: 5, spend: 50 } });
    const yes = gradeExercise(ex, { calculated: true });
    const no = gradeExercise(ex, {});
    expect(yes.ok && yes.grade.passed).toBe(true);
    expect(no.ok && no.grade.passed).toBe(false);
  });
});

describe('calculators', () => {
  it('renewal: notice window open, closing soon, and missed', () => {
    const s = { annualValue: 120000, termMonths: 12, noticeDays: 90, upliftPct: 5, daysToRenewal: 120 };
    expect(calcRenewal(s)).toMatchObject({ daysLeftToGiveNotice: 30, status: 'open', committedIfMissed: 126000, uplift: 6000, perMonthCommitted: 10500 });
    expect(calcRenewal({ ...s, daysToRenewal: 100 }).status).toBe('closing');
    expect(calcRenewal({ ...s, daysToRenewal: 90 }).daysLeftToGiveNotice).toBe(0);
    expect(calcRenewal({ ...s, daysToRenewal: 90 }).status).toBe('closing');
    expect(calcRenewal({ ...s, daysToRenewal: 60 })).toMatchObject({ daysLeftToGiveNotice: -30, status: 'missed' });
  });
  it('renewal: a multi-year renewal term scales the committed spend', () => {
    expect(calcRenewal({ annualValue: 10000, termMonths: 24, noticeDays: 30, upliftPct: 0, daysToRenewal: 10 }).committedIfMissed).toBe(20000);
  });
  it('discount: reached, not reached, and the gap', () => {
    expect(calcDiscount({ threshold: 100000, discountPct: 5, spend: 120000 })).toMatchObject({ eligible: true, discountValue: 6000, gapToThreshold: 0 });
    expect(calcDiscount({ threshold: 100000, discountPct: 5, spend: 80000 })).toMatchObject({ eligible: false, discountValue: 0, gapToThreshold: 20000, shareOfThreshold: 0.8 });
  });
  it('addDays moves a date across months and years without time-zone drift', () => {
    expect(addDays('2026-11-27', 5)).toBe('2026-12-02');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('exercisesSatisfied', () => {
  it('needs every required exercise completed', () => {
    const required = [{ exerciseId: 'a' }, { exerciseId: 'b' }];
    expect(exercisesSatisfied([], [])).toBe(true);
    expect(exercisesSatisfied(required, [{ exerciseId: 'a', completed: true }])).toBe(false);
    expect(exercisesSatisfied(required, [{ exerciseId: 'a', completed: true }, { exerciseId: 'b', completed: false }])).toBe(false);
    expect(exercisesSatisfied(required, [{ exerciseId: 'a', completed: true }, { exerciseId: 'b', completed: true }])).toBe(true);
  });
});
