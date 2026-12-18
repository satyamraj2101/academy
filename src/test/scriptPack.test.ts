import { describe, it, expect } from 'vitest';
import { buildLessonFile, planImport, repointPhrases, baselineOf, editableOf, PACK_SCHEMA } from '../../functions/api/admin/academy/_scriptPack';

const script = () => ({
  title: 'Tracking performance', unit: 'Unit 8',
  scenes: [
    { id: 's1', narration: 'We just learned how to handle changes. Today we look at tracking. Finally, you will learn why it matters.', mood: 'warm', card: { type: 'hook', data: { title1: 'Tracking', learn: ['What tracking is', 'Why it matters'] } },
      cues: [{ item: 'l1', at: 'Today we look at' }, { item: 'l2', at: 'Finally, you will learn' }], indoo: { say: 'Ask me!', at: 'Finally, you will learn' }, terms: [], hint: 'Ask me.' },
    { id: 's2', narration: 'A target comes from the contract.', mood: 'calm', card: { type: 'steps', data: { title: 'Targets', panels: [{ id: 'p1', name: 'Target' }, { id: 'p2', name: 'Check' }] } }, cues: [{ item: 'p1', at: 'A target' }] },
    { id: 's3', narration: 'Quiz time.', card: { type: 'quiz', data: {} }, quiz: { question: 'Which is checkable?', options: ['fast', 'under 2 seconds', 'good'], answer: 1, explanation: 'It has a number.' } },
  ],
});
const cur = (over: Partial<{ status: string; version: number; draftId: string; script: any }> = {}) => ({ draftId: 'd1', version: 1, status: 'review', script: script(), parts: script().scenes.map(s => ({ ...s })), ...over });
const file = () => buildLessonFile({ lessonId: 'l1', number: '8.8', lessonTitle: 'Tracking', module: 'Module 8', draftId: 'd1', version: 1, status: 'review', script: script(), review: { flags: [{ level: 'block', text: 'scene 3 is thin' }], dismissed: [] } });

describe('script pack: export', () => {
  it('holds only the editable words, one entry per scene, and the cards as read-only context', () => {
    const f = file();
    expect(f.schema).toBe(PACK_SCHEMA);
    expect(f.scenes.map(s => s.id)).toEqual(['s1', 's2', 's3']);
    expect(f.scenes[2].kind).toBe('quiz');
    expect(f.scenes[2].narration).toBeUndefined();
    expect(f.scenes[0]).not.toHaveProperty('card');
    expect(f.context.sceneCards[0]).toMatchObject({ id: 's1', card: 'hook' });
    expect(f.context.openFlags).toEqual(['block: scene 3 is thin']);
    expect(f.baselineHash).toBe(baselineOf(script()));
  });
});

describe('script pack: import plan', () => {
  it('changes nothing when the file is as exported', () => {
    expect(planImport(file(), cur()).state).toBe('none');
  });

  it('plans only the scene that differs and leaves the others out', () => {
    const f = file(); f.scenes[1].narration = 'A target is taken from the contract wording.'; f.scenes[1].cues = [{ item: 'p1', at: 'A target' }];
    const p = planImport(f, cur());
    expect(p.state).toBe('ok');
    expect(p.changed).toEqual(['s2']);
    expect(p.changes[0].fields).toEqual(['narration']);
    expect(p.script.scenes[0]).toEqual(script().scenes[0]);
    expect(p.script.scenes[1].narration).toBe('A target is taken from the contract wording.');
    expect(p.parts![1].narration).toBe('A target is taken from the contract wording.');
  });

  it('turns a "!" at the end of Indoo\'s line into a full stop and says so', () => {
    const f = file(); f.scenes[0].indoo = { say: 'Check it!', at: 'Finally, you will learn' };
    const p = planImport(f, cur());
    expect(p.state).toBe('ok');
    expect(p.script.scenes[0].indoo.say).toBe('Check it.');
    expect(p.repairs.join(' ')).toMatch(/full stop/);
  });

  it('points cues at the new wording when the narration no longer holds their phrase', () => {
    const f = file(); f.scenes[0].narration = 'Last time we looked at changes. Today, we look at tracking. Finally, you will see why it matters.';
    const p = planImport(f, cur());
    expect(p.state).toBe('ok');
    const sc = p.script.scenes[0];
    for (const c of sc.cues) expect(sc.narration.toLowerCase()).toContain(c.at.toLowerCase());
    expect(sc.narration.toLowerCase()).toContain(sc.indoo.at.toLowerCase());
    expect(p.repairs.join(' ')).toMatch(/cue phrases/);
  });

  it('keeps the cues the file itself sets', () => {
    const f = file(); f.scenes[1].narration = 'Every measure starts with a target.'; f.scenes[1].cues = [{ item: 'p1', at: 'a target' }];
    expect(planImport(f, cur()).script.scenes[1].cues).toEqual([{ item: 'p1', at: 'a target' }]);
  });

  it('edits a question and refuses one with the wrong number of options', () => {
    const ok = file(); ok.scenes[2].quiz = { ...ok.scenes[2].quiz!, explanation: 'It states a number.' };
    expect(planImport(ok, cur()).state).toBe('ok');
    const bad = file(); bad.scenes[2].quiz = { ...bad.scenes[2].quiz!, options: ['a', 'b'] };
    const p = planImport(bad, cur());
    expect(p.state).toBe('invalid');
    expect(p.problems.join(' ')).toMatch(/exactly 3 options/);
  });

  it('refuses a narration over the limit, with the scene named', () => {
    const f = file(); f.scenes[1].narration = 'word '.repeat(200); f.scenes[1].cues = [];
    const p = planImport(f, cur());
    expect(p.state).toBe('invalid');
    expect(p.problems.join(' ')).toMatch(/scene 2 \(s2\).*longer than 900/);
  });

  it('refuses a scene that is not in the script, so a pack cannot add scenes', () => {
    const f = file(); f.scenes.push({ id: 's9', kind: 'teach', narration: 'A new scene.' });
    const p = planImport(f, cur());
    expect(p.state).toBe('invalid');
    expect(p.problems.join(' ')).toMatch(/no scene "s9"/);
  });

  it('holds the lesson back when the studio script is not the one that was exported', () => {
    const f = file(); f.scenes[1].narration = 'A different target sentence.';
    expect(planImport(f, cur({ draftId: 'other' })).state).toBe('held');
    expect(planImport(f, cur({ version: 2 })).state).toBe('held');
    expect(planImport(f, cur({ status: 'published' })).state).toBe('held');           // exported as review, now published: left alone
    const moved = script(); moved.scenes[0].narration = 'Someone edited this after the export. Today we look at tracking. Finally, you will learn why.';
    const p = planImport(f, cur({ script: moved }));
    expect(p.state).toBe('held');
    expect(p.reason).toMatch(/edited after this file was exported/);
  });

  it('leaves fields out of the file alone, and passes change requests on without acting on them', () => {
    const f = file(); delete (f.scenes[1] as any).cues; (f.scenes[1] as any).narration = 'Every measure needs a different opening.';
    const p = planImport(f, cur());
    expect(p.state).toBe('ok');                                       // the old cue phrase is gone, so it is moved, and the move is reported
    expect(p.repairs.join(' ')).toMatch(/cue phrases/);
    expect(p.script.scenes[1].narration.toLowerCase()).toContain(p.script.scenes[1].cues[0].at.toLowerCase());
    const g = file(); (g.scenes[1] as any).narration = 'A target is set in the contract.'; g.changeRequests = ['Add a scene on service credits.'];
    const q = planImport(g, cur());
    expect(q.state).toBe('ok');
    expect(q.changeRequests).toEqual(['Add a scene on service credits.']);
    expect(q.script.scenes).toHaveLength(3);
  });

  it('refuses a cue that points at a part the card does not have, as the video maker would', () => {
    const f = file(); f.scenes[1].cues = [{ item: 'p5', at: 'A target' }];
    const p = planImport(f, cur());
    expect(p.state).toBe('invalid');
    expect(p.problems.join('\n')).toMatch(/"p5" is not part of this card \(it has: title, p1, p2\)/);
  });

  it('does not change the input script', () => {
    const c = cur(); const before = JSON.stringify(c.script);
    const f = file(); f.scenes[1].narration = 'Another target line for the contract.'; f.scenes[1].cues = [{ item: 'p1', at: 'target line' }];
    planImport(f, c);
    expect(JSON.stringify(c.script)).toBe(before);
  });
});

describe('script pack: lessons that already have a video', () => {
  it('plans a new version when the file was exported as published and the script still is', () => {
    const f = { ...file(), status: 'published' }; f.scenes[1].narration = 'A target comes straight from the contract wording.'; f.scenes[1].cues = [{ item: 'p1', at: 'A target' }];
    const p = planImport(f, cur({ status: 'published' }));
    expect(p.state).toBe('ok');
    expect(p.newVersion).toBe(true);
    expect(planImport({ ...file(), status: 'published' }, cur({ status: 'published' })).state).toBe('none');
  });
  it('still holds a published script for a file that was exported as review', () => {
    const f = file(); f.scenes[1].narration = 'A target comes straight from the contract wording.';
    expect(planImport(f, cur({ status: 'published' })).state).toBe('held');
  });
});

describe('repointPhrases', () => {
  it('keeps a phrase that is still there and moves one that is not', () => {
    const out = repointPhrases('First, Target is the contract wording.', 'First, a target is the contract wording.', ['contract wording', 'First, Target']);
    expect(out[0]).toBe('contract wording');
    expect('First, a target is the contract wording.'.toLowerCase()).toContain(String(out[1]).toLowerCase());
  });
});

describe('editableOf', () => {
  it('leaves out the card, the camera and the narration of a question scene', () => {
    expect(editableOf(script().scenes[2])).toEqual({ id: 's3', kind: 'quiz', indoo: null, terms: [], cues: [], quiz: script().scenes[2].quiz });
  });
});
