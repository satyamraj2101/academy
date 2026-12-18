import { describe, it, expect } from 'vitest';
import { applyScriptEdit, sceneProblems, scriptLines, isStageScript, cardItemIds } from '../../functions/api/admin/academy/_scriptEdit';

const script = () => ({
  title: 'What a contract is', unit: 'Unit 1',
  scenes: [
    { id: 's1', narration: 'A contract is a promise the law will enforce. Each side gives something.', mood: 'warm', card: { type: 'steps', data: { title: 'Contract', panels: [{ id: 'p1', name: 'Promise' }, { id: 'p2', name: 'Exchange' }] } },
      cues: [{ item: 'p1', at: 'promise the law' }], indoo: { say: 'A promise with teeth', at: 'Each side' }, terms: [{ term: 'Consideration', meaning: 'What each side gives.' }], hint: 'Ask me about promises.' },
    { id: 's2', narration: 'Let us look at the parts.', mood: 'calm', card: { type: 'story', data: {} }, lily: { say: 'Who signs it?', before: 'the parts', face: 'smile' }, cues: [] },
    { id: 's3', narration: 'Quiz time!', card: { type: 'quiz', data: {} }, quiz: { question: 'What makes a promise a contract?', options: ['A name', 'Consideration', 'A date'], answer: 1, explanation: 'Each side must give something.' } },
  ],
});
const parts = () => script().scenes.map(s => ({ ...s }));

describe('editing a script by hand', () => {
  it('changes the narration and the same scene in the copies the writer resumes from, and nothing else', () => {
    const r = applyScriptEdit(script(), parts(), { scenes: { s2: { narration: 'Now look at the parts of a contract, one at a time.' } } });
    expect(r.problems).toEqual([]);
    expect(r.changed).toEqual(['s2']);
    expect(r.script.scenes[1].narration).toBe('Now look at the parts of a contract, one at a time.');
    expect(r.parts![1].narration).toBe('Now look at the parts of a contract, one at a time.');
    expect(r.script.scenes[0]).toEqual(script().scenes[0]);
    expect(script().scenes[1].narration).toBe('Let us look at the parts.');                    // the input is not changed
  });

  it('refuses a narration that drops a phrase a cue, Indoo or Lily waits for', () => {
    const r = applyScriptEdit(script(), null, { scenes: { s1: { narration: 'A contract is an agreement.' }, s2: { narration: 'Now the details.' } } });
    expect(r.problems.join('\n')).toMatch(/cue 1: the phrase "promise the law" is not in the narration/);
    expect(r.problems.join('\n')).toMatch(/Indoo's cue phrase "Each side" is not in the narration/);
    expect(r.problems.join('\n')).toMatch(/Lily's "before" phrase "the parts" is not in the narration/);
  });

  it('refuses a cue that names a part the card does not have, with the same words as the video maker', () => {
    const r = applyScriptEdit(script(), null, { scenes: { s1: { cues: [{ item: 'p3', at: 'promise the law' }] } } });
    expect(r.problems.join('\n')).toMatch(/cue 1: "p3" is not part of this card \(it has: title, p1, p2\)/);
    const focus = applyScriptEdit(script(), null, { scenes: { s1: { cues: [{ focus: 'example', at: 'promise the law' }] } } });
    expect(focus.problems.join('\n')).toMatch(/"example" is not part of this card/);
    const ok = applyScriptEdit(script(), null, { scenes: { s1: { cues: [{ item: 'p2', at: 'Each side' }, { focus: 'p2', at: 'Each side' }] } } });
    expect(ok.problems).toEqual([]);
  });

  it('knows the parts of every card the video maker draws', () => {
    expect(cardItemIds({ type: 'hook', data: { learn: ['a', 'b'] } })).toEqual(['welcome', 'title', 'l1', 'l2', 'paper', 'chip']);
    expect(cardItemIds({ type: 'define', data: { term: 'T', meaning: 'M', example: { l1: 'x' } } })).toEqual(['term', 'meaning', 'example']);
    expect(cardItemIds({ type: 'anatomy', data: { blocks: [{ id: 'parties' }, { id: 'term' }] } })).toEqual(['parties', 'term']);
    expect(cardItemIds({ type: 'timeline', data: { markers: [{ id: 'm1' }], stats: [{ id: 's1' }] } })).toEqual(['title', 'm1', 'bracket', 's1']);
    expect(cardItemIds({ type: 'story', data: { paper: { rows: [{ id: 'r1' }] } } })).toEqual(['bubble', 'r1']);
    expect(cardItemIds({ type: 'cast', data: { people: [{ id: 'soomy' }, { id: 'lily' }] } })).toEqual(['title', 'soomy', 'lily']);
    expect(cardItemIds({ type: 'quiz', data: {} })).toEqual([]);
    expect(cardItemIds(null)).toEqual([]);
  });

  it('lets the cues be changed together with the narration', () => {
    const r = applyScriptEdit(script(), null, { scenes: { s1: { narration: 'A contract is an agreement. Each side gives something.', cues: [{ item: 'p1', at: 'an agreement' }] } } });
    expect(r.problems).toEqual([]);
    expect(r.script.scenes[0].cues).toEqual([{ item: 'p1', at: 'an agreement' }]);
  });

  it('keeps the limits of the video maker', () => {
    const long = 'word '.repeat(200);
    const r = applyScriptEdit(script(), null, { scenes: { s1: { narration: long, mood: 'angry', hint: 'h'.repeat(300) } } });
    const p = r.problems.join('\n');
    expect(p).toMatch(/narration is longer than 900 characters/);
    expect(p).toMatch(/mood must be one of/);
    expect(p).toMatch(/hint/);
    expect(applyScriptEdit(script(), null, { scenes: { s1: { narration: '   ' } } }).problems.join()).toMatch(/no narration/);
  });

  it('edits a question scene through its question, not its narration, and keeps exactly three options', () => {
    expect(applyScriptEdit(script(), null, { scenes: { s3: { narration: 'Something else' } } }).problems.join()).toMatch(/question scene says "Quiz time"/);
    const ok = applyScriptEdit(script(), null, { scenes: { s3: { quiz: { question: 'Which is needed?', options: ['A name', 'Consideration', 'A date'], answer: 1, explanation: 'Each side gives something.' } } } });
    expect(ok.problems).toEqual([]);
    expect(ok.script.scenes[2].quiz.question).toBe('Which is needed?');
    const bad = applyScriptEdit(script(), null, { scenes: { s3: { quiz: { question: 'Q?', options: ['a', 'b'], answer: 5, explanation: 'x' } } } });
    expect(bad.problems.join('\n')).toMatch(/exactly 3 options/);
    expect(bad.problems.join('\n')).toMatch(/answer must be 0, 1 or 2/);
    expect(applyScriptEdit(script(), null, { scenes: { s1: { quiz: { question: 'Q?', options: ['a', 'b', 'c'], answer: 0, explanation: 'x' } } } }).problems.join()).toMatch(/has no question to edit/);
  });

  it('lets Lily speak only in a story scene', () => {
    const r = applyScriptEdit(script(), null, { scenes: { s1: { lily: { say: 'Hello?' } } } });
    expect(r.problems.join()).toMatch(/Lily can only speak in a "story" scene/);
    expect(applyScriptEdit(script(), null, { scenes: { s2: { lily: { say: 'What is a party?', before: 'the parts' } } } }).problems).toEqual([]);
  });

  it('removes Indoo and Lily with null, limits the key terms, and reports an unknown scene', () => {
    const r = applyScriptEdit(script(), null, { scenes: { s1: { indoo: null }, nope: { narration: 'x' } } });
    expect(r.script.scenes[0].indoo).toBeNull();
    expect(r.problems).toEqual(['There is no scene "nope" in this script.']);
    const t = applyScriptEdit(script(), null, { scenes: { s1: { terms: [1, 2, 3, 4].map(n => ({ term: `T${n}`, meaning: 'm' })) } } });
    expect(t.problems.join()).toMatch(/at most 3 key terms/);
  });

  it('reports no change when nothing differs, and only blames the scenes that were edited', () => {
    const s = script(); (s.scenes[0] as any).hint = 'h'.repeat(300);                             // an old quirk
    expect(applyScriptEdit(s, null, { scenes: { s1: { narration: s.scenes[0].narration } } })).toMatchObject({ changed: [], problems: [] });
    expect(applyScriptEdit(s, null, { scenes: { s2: { narration: 'Okay, the parts.', lily: { say: 'Who signs?', before: 'the parts' } } } }).problems).toEqual([]);
  });

  it('can rename the video', () => {
    const r = applyScriptEdit(script(), null, { title: ' A contract in plain words ', scenes: {} });
    expect(r.script.title).toBe('A contract in plain words');
    expect(applyScriptEdit(script(), null, { title: '  ', scenes: {} }).problems).toEqual(['The video needs a title.']);
  });
});

describe('reading a script', () => {
  it('lists every line a person reads, in order', () => {
    const lines = scriptLines(script());
    expect(lines.map(l => `${l.sceneId}:${l.kind}`)).toEqual(['s1:narration', 's1:indoo', 's1:term', 's1:hint', 's2:narration', 's2:lily', 's3:question', 's3:option', 's3:option', 's3:option', 's3:explanation']);
    expect(lines.find(l => l.kind === 'term')!.text).toBe('Consideration: What each side gives.');
  });
  it('tells the studio script from the older slide script', () => {
    expect(isStageScript(script())).toBe(true);
    expect(isStageScript({ scenes: [{ slide: {}, spoken: 'x' }] })).toBe(false);
    expect(isStageScript({ scenes: [] })).toBe(false);
    expect(isStageScript(null)).toBe(false);
  });
  it('sceneProblems is quiet for a good scene', () => { expect(sceneProblems(script().scenes[0], 'scene 1')).toEqual([]); });
});
