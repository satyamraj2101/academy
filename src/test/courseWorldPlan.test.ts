import { describe, it, expect } from 'vitest';
import { emptyDoc, newLesson, newModule, cleanDoc, stampLonger, cleanLonger, guessRules, cleanRules, worldMarkdown, parseWorld, RULE_SWITCHES, type DiscoveryDoc, type DWorld } from '../../functions/api/admin/academy/_discovery';
import { diffDocs, applyChanges } from '../../functions/api/admin/academy/_planChange';
import { planForRules } from '../../functions/api/admin/academy/lesson-record';
import { renderUsdFor, scriptMinutes, planBatch, renderCapacity, RENDER } from '../../functions/api/admin/academy/_aiEngine';
import { wouldExceed, estimateUsdByLength } from '../../functions/api/admin/academy/_aiBudget';
// @ts-ignore: the engine is plain JS
import { RULE_SWITCHES as ENGINE_SWITCHES } from '../../oracle-runner/src/stage/course-rules.mjs';

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const world = (): DWorld => ({ companies: [{ name: 'Northwind', about: 'A buyer of software' }], people: [{ name: 'Priya', role: 'Legal ops', appears: 'modules 1 to 3' }], asker: null, running: [], blocklist: ['Acme'] });
function plan(): DiscoveryDoc {
  const d = emptyDoc();
  d.brief = { topic: 'Contract basics', audience: 'New CLM users', level: 'Beginner', goal: 'Read a contract', duration: '2 weeks', tone: 'Calm and plain. No exclamation marks.' };
  d.modules = [{ ...newModule('Basics'), id: 'mod_a', lessons: [{ ...newLesson('Parties'), id: 'les_1', lessonId: 'L1' }, { ...newLesson('Loans'), id: 'les_2', lessonId: 'L2' }] }];
  d.world = world();
  return d;
}

describe('the course world goes through proposals (F1)', () => {
  it('a changed, added or removed world part is one item each', () => {
    const a = plan(), b = clone(a);
    b.world!.blocklist = ['Acme', 'Globex'];
    b.world!.rules = { noRealDates: true };
    const c = diffDocs(a, b);
    expect(c.map(x => `${x.kind}:${x.area}:${x.field}`).sort()).toEqual(['added:world:rules', 'changed:world:blocklist']);
    expect(c.every(x => x.label.startsWith('Example world'))).toBe(true);
    const r = applyChanges(a, c);
    expect(r.conflicts).toEqual([]);
    expect(r.doc.world).toEqual(b.world);
  });

  it('a whole world added to a plan without one applies, and a removed part is deleted', () => {
    const a = plan(); delete a.world;
    const b = plan();
    expect(applyChanges(a, diffDocs(a, b)).doc.world).toEqual(b.world);
    const c = plan(), d = clone(c); delete d.world!.rules; c.world!.rules = { termOrder: true };
    expect(applyChanges(c, diffDocs(c, d)).doc.world!.rules).toBeUndefined();
  });

  it('reports a world part that someone changed in the meantime and leaves it', () => {
    const a = plan(), b = clone(a);
    b.world!.blocklist = ['Proposed'];
    const now = clone(a); now.world!.blocklist = ['Edited by a person'];
    const r = applyChanges(now, diffDocs(a, b));
    expect(r.conflicts).toHaveLength(1);
    expect(r.doc.world!.blocklist).toEqual(['Edited by a person']);
  });
});

describe('a longer video needs a reason and an admin (F2)', () => {
  it('clamps the minutes and keeps a mark that has no reason yet', () => {
    expect(cleanLonger({ minutes: 30, reason: ' walks a full loan ' })).toEqual({ minutes: 15, reason: 'walks a full loan' });
    expect(cleanLonger({ minutes: 3, reason: '' })).toEqual({ minutes: 7, reason: '' });
    expect(cleanLonger({ reason: 'x' })).toBeUndefined();
  });

  it('the saving admin approves a new mark; a client cannot send its own approval; an unchanged mark keeps it', () => {
    const before = plan(), next = clone(before);
    next.modules[0].lessons[1].longer = { minutes: 8, reason: 'A full loan, start to end', approvedBy: 'forged@x.com', approvedAt: '2020' };
    const saved = stampLonger(before, clone(next), 'satyam@x.com', 'T1');
    expect(saved.modules[0].lessons[1].longer).toEqual({ minutes: 8, reason: 'A full loan, start to end', approvedBy: 'satyam@x.com', approvedAt: 'T1' });
    expect(stampLonger(before, clone(next), null, 'T1').modules[0].lessons[1].longer!.approvedBy).toBeUndefined();   // a connector's proposal is only a request
    const again = stampLonger(saved, clone(saved), 'other@x.com', 'T2');
    expect(again.modules[0].lessons[1].longer!.approvedBy).toBe('satyam@x.com');
    const changed = clone(saved); changed.modules[0].lessons[1].longer!.minutes = 10;
    expect(stampLonger(saved, changed, 'other@x.com', 'T2').modules[0].lessons[1].longer).toMatchObject({ minutes: 10, approvedBy: 'other@x.com' });
  });

  it('a mark without a reason is never approved', () => {
    const before = plan(), next = clone(before);
    next.modules[0].lessons[0].longer = { minutes: 9, reason: '' };
    expect(stampLonger(before, next, 'satyam@x.com', 'T1').modules[0].lessons[0].longer).toEqual({ minutes: 9, reason: '' });
  });

  it('survives a save, and the engine is told whether it is approved', () => {
    const d = plan(); d.modules[0].lessons[1].longer = { minutes: 8, reason: 'A full loan', approvedBy: 'satyam@x.com', approvedAt: 'T1' };
    const back = cleanDoc(JSON.parse(JSON.stringify(d))).doc;
    expect(back.modules[0].lessons[1].longer).toEqual(d.modules[0].lessons[1].longer);
    const p = planForRules(back);
    expect(p.lessons[1]).toMatchObject({ id: 'L2', longer: { minutes: 8, reason: 'A full loan', approved: true } });
    expect((p.lessons[0] as any).longer).toBeUndefined();
  });
});

describe('course rule switches (F5)', () => {
  it('the site and the engine know the same rules', () => {
    expect(RULE_SWITCHES.map(([k]) => k)).toEqual(ENGINE_SWITCHES);
  });

  it('guesses from the plan, and a tone line that asks for exclamation marks does not switch the rule on', () => {
    expect(guessRules(plan()).noExclamation).toBe(true);
    const d = plan(); d.brief.tone = 'Lively. Use exclamation marks.';
    expect(guessRules(d).noExclamation).toBe(false);
    expect(guessRules(d).noRealCompanies).toBe(true);    // the world has made-up companies
  });

  it('keeps only known switches, and the switches survive world.md', () => {
    expect(cleanRules({ noRealDates: true, termOrder: false, made: true, noMarketing: 'yes' })).toEqual({ noRealDates: true, termOrder: false });
    expect(cleanRules({})).toBeUndefined();
    const w = { ...world(), rules: { noRealDates: true, noExclamation: false } };
    expect(parseWorld(worldMarkdown(w)).rules).toEqual({ noRealDates: true, noExclamation: false });
    expect(cleanDoc({ world: w }).doc.world!.rules).toEqual({ noRealDates: true, noExclamation: false });
  });
});

describe('cost by video length (F4)', () => {
  it('a normal video costs the usual amount and a longer one costs in proportion', () => {
    expect(renderUsdFor(null)).toBe(RENDER.usd);
    expect(renderUsdFor(5.5)).toBe(RENDER.usd);
    expect(renderUsdFor(9)).toBe(1.88);
    expect(estimateUsdByLength([5, 9, null])).toBe(3.76);
  });

  it('a batch with longer lessons takes longer and costs more; without them nothing changes', () => {
    expect(planBatch(16, 38, renderCapacity(1, null)).renderUsd).toBe(15.04);
    const p = planBatch(16, 38, renderCapacity(1, null), [9]);
    expect(p.renderUsd).toBe(15.98);
    expect(p.renderHours!).toBeGreaterThanOrEqual(planBatch(16, 38, renderCapacity(1, null)).renderHours!);
  });

  it('the budget check counts what was spent by length and the next video by its length', () => {
    const b = { monthlyUsd: 15.5, warnPct: 80 };
    expect(wouldExceed(15, 1, b)).toBe(false);                                  // 16 normal videos fit $15.5
    expect(wouldExceed(15, 1, b, { spentUsd: 14.2, nextUsd: 1.88 })).toBe(true); // but not when the next one is a 9-minute video
    expect(wouldExceed(15, 1, b, { spentUsd: 14.2, nextUsd: 0.94 })).toBe(false);
  });

  it('measures a script the way the engine does', () => {
    expect(scriptMinutes(null)).toBeNull();
    const words = Array.from({ length: 156 }, () => 'word').join(' ');
    expect(scriptMinutes({ scenes: [{ narration: words }, { narration: words, quiz: {} }] })).toBe(2.2);
  });
});
