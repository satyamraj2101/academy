import { describe, it, expect } from 'vitest';
import { applyProposal, hours, estimateWait } from '../admin/components/discovery/draftApply';
import { nextStep } from '../admin/components/discovery/nextStep';
import { fillRows, applyFill } from '../admin/components/discovery/BriefUpload';
import { emptyDoc, newLesson, newModule, readiness, type DiscoveryDoc } from '../../functions/api/admin/academy/_discovery';

const lesson = (id: string, title: string) => ({ ...newLesson(title), id, summary: 'Teaches how to do this thing in detail.', objectives: ['Do it'], keyPoints: ['a', 'b'], example: 'An example of it in use.' });
const base = (): DiscoveryDoc => { const d = emptyDoc(); d.brief = { topic: 'Using the API', audience: 'Consultants new to the API', level: 'Beginner', goal: 'Authenticate and send an envelope with the API', duration: '', tone: '' }; return d; };
const proposal = (): any => ({
  modules: [{ ...newModule('A'), id: 'a', lessons: [{ ...lesson('l1', 'One'), minutes: 8 }] }, { ...newModule('B'), id: 'b', lessons: [{ ...lesson('l2', 'Two'), minutes: 8 }] }],
  glossary: [{ term: 'Token', definition: 'x' }, { term: 'Key', definition: 'y' }], questions: ['One: which one?', 'Two: why?'],
});

describe('using a drafted outline', () => {
  it('replacing keeps the links to the real course for modules and lessons with the same title', () => {
    const d = base();
    d.modules = [{ ...newModule('b'), id: 'old_b', moduleId: 'M-real', wantQuiz: false, lessons: [{ ...lesson('old_l', ' two '), lessonId: 'L-real', wantVideo: false }, { ...lesson('old_x', 'Gone'), lessonId: 'L-gone' }] }];
    const r = applyProposal(d, proposal(), { mode: 'replace', moduleIds: ['a', 'b'], addGlossary: false, addQuestions: false });
    const b = r.doc.modules.find(m => m.id === 'b')!;
    expect(b.moduleId).toBe('M-real');
    expect(b.wantQuiz).toBe(false);
    expect(b.lessons[0]).toMatchObject({ id: 'l2', lessonId: 'L-real', wantVideo: false });
    expect(r.doc.modules.find(m => m.id === 'a')!.moduleId).toBeUndefined();
    // a link is used once only
    expect(JSON.stringify(r.doc).match(/L-real/g)).toHaveLength(1);
  });
  it('replaces the outline with the chosen modules and drops the engine\'s extra fields', () => {
    const d = base(); d.modules = [{ ...newModule('Old'), id: 'old' }];
    const r = applyProposal(d, proposal(), { mode: 'replace', moduleIds: ['b'], addGlossary: true, addQuestions: true });
    expect(r.doc.modules.map(m => m.id)).toEqual(['b']);
    expect(r).toMatchObject({ modules: 1, lessons: 1 });
    expect('minutes' in r.doc.modules[0].lessons[0]).toBe(false);
    expect(r.doc.notes.map(n => n.text)).toEqual(['- Two: why?']);           // only the question of a lesson that was kept
  });
  it('adds after the existing modules, and adds each glossary term once', () => {
    const d = base(); d.modules = [{ ...newModule('Old'), id: 'old' }]; d.glossary = [{ term: 'token', definition: 'mine' }];
    const r = applyProposal(d, proposal(), { mode: 'append', moduleIds: ['a', 'b'], addGlossary: true, addQuestions: false });
    expect(r.doc.modules.map(m => m.id)).toEqual(['old', 'a', 'b']);
    expect(r.doc.glossary).toEqual([{ term: 'token', definition: 'mine' }, { term: 'Key', definition: 'y' }]);
    expect(r.doc.notes).toEqual([]);
  });
  it('writes time and waits in plain words', () => {
    expect(hours(45)).toBe('45 min'); expect(hours(200)).toBe('3 h 20 min'); expect(hours(120)).toBe('2 h');
    expect(estimateWait(0, 4)).toBeGreaterThanOrEqual(2);
    expect(estimateWait(200_000, 6)).toBeGreaterThan(estimateWait(0, 6));
  });
});

describe('the next step', () => {
  const step = (d: DiscoveryDoc, res: any[] = [], busy = false) => nextStep(d, res, readiness(d), busy);
  const res = (over: any = {}) => ({ id: 'r', kind: 'file', name: 'x', chars: 100, ...over });
  it('walks from an empty form to creating the course', () => {
    expect(step(emptyDoc()).title).toBe('Describe the course');
    const d = base();
    expect(step(d).title).toBe('Add your documents');
    expect(step({ ...d, brief: { ...d.brief, audience: '' } }, [res()]).title).toBe('Finish the brief');
    expect(step(d, [res()]).title).toBe('Draft the outline');
    d.modules = [{ ...newModule('M'), lessons: [lesson('l1', 'One'), { ...newLesson('Two'), id: 'l2' }] }];
    const s = step(d, [res()]);
    expect(s).toMatchObject({ tab: 'outline', title: 'Complete 1 of 2 lessons' });
    expect(s.why).toMatch(/Two still needs a summary/);
    d.modules[0].lessons[1] = lesson('l2', 'Two');
    expect(step(d, [res()]).tab).toBe('agent');
    d.notes = [{ id: 'n', title: 'x', text: 'y' }];
    expect(step(d, [res()])).toMatchObject({ tab: 'finish', title: 'Create the course' });
  });
  it('says so while a draft is running', () => { expect(step(base(), [res()], true).title).toBe('The outline is being drafted'); });
});

describe('filling the brief from a document', () => {
  const fill: any = { brief: { topic: 'Using the API', audience: 'New audience', level: 'expert', goal: 'A new goal for the course', duration: '2 days', tone: '' }, requirements: { must: ['Tokens', 'tokens', 'Scopes'], avoid: [], examples: [], facts: [] }, glossary: [{ term: 'JWT', definition: 'd' }], notes: [{ id: 'n', title: 'Spec notes', text: 'Mind the limits' }] };
  it('ticks what is empty and leaves what the form already has', () => {
    const d = base(); d.requirements.must = ['tokens'];
    const rows = fillRows(d, fill), by = Object.fromEntries(rows.map(r => [r.key, r]));
    expect(by['brief.topic']).toBeUndefined();                                // the same as now: nothing to review
    expect(by['brief.audience'].checked).toBe(false);
    expect(by['brief.level'].checked).toBe(true);                             // the form still has the default level
    expect(by['brief.duration'].checked).toBe(true);
    expect(by['req.must'].found).toBe('Scopes');                              // "Tokens" is already there
    expect(by.glossary.checked && by.notes.checked).toBe(true);
  });
  it('applies only the ticked parts, adding to lists and never duplicating', () => {
    const d = base();
    const out = applyFill(d, fill, ['brief.level', 'brief.duration', 'req.must', 'glossary', 'notes']);
    expect(out.brief).toMatchObject({ level: 'Expert', duration: '2 days', audience: 'Consultants new to the API' });
    expect(out.requirements.must).toEqual(['Tokens', 'Scopes']);
    expect(out.glossary).toEqual([{ term: 'JWT', definition: 'd' }]);
    expect(out.notes.map(n => n.title)).toEqual(['Spec notes']);
    expect(d.brief.level).toBe('Beginner');                                   // the original is untouched
  });
});
