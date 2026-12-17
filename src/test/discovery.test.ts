import { describe, it, expect } from 'vitest';
import {
  cleanDoc, emptyDoc, readiness, exportFiles, parseFiles, parseList, mergeImport, cleanOps, applyOps, discoveryText, digest, briefAnswersFrom, lessonBody,
  lessonsOf, newLesson, newModule, slug, LIMITS, describeOp, type DiscoveryDoc, type DResource,
} from '../../functions/api/admin/academy/_discovery';

const lesson = (id: string, title: string, over: Partial<ReturnType<typeof newLesson>> = {}) => ({ ...newLesson(title), id, summary: 'Teaches the learner how to read an indemnity clause and spot the risk.', objectives: ['Identify an indemnity clause'], keyPoints: ['Who pays', 'What triggers it'], example: 'A vendor agrees to cover legal costs.', ...over });

function sample(): DiscoveryDoc {
  const d = emptyDoc();
  d.brief = { topic: 'Contract redlining', audience: 'In-house counsel new to CLM tools', level: 'Beginner', goal: 'Identify and negotiate the ten riskiest clauses in a vendor contract', duration: '4 weeks', tone: 'calm and practical' };
  d.requirements = { must: ['Indemnity', 'Limitation of liability'], avoid: ['Giving legal advice'], examples: ['A SaaS renewal'], facts: ['Most vendor contracts auto-renew'] };
  d.modules = [
    { ...newModule('Risk clauses'), id: 'mod_a', description: 'The clauses that matter most.', objectives: ['Spot risk'], lessons: [lesson('les_1', 'Indemnity'), lesson('les_2', 'Liability caps', { notes: 'Ask Priya about the cap example.' })] },
    { ...newModule('Negotiation'), id: 'mod_b', description: '', objectives: [], lessons: [lesson('les_3', 'Redlining basics')] },
  ];
  d.notes = [{ id: 'note_1', title: 'Audience call', text: 'They use Word, not a CLM tool yet.' }];
  d.glossary = [{ term: 'Indemnity', definition: 'A promise to cover another party\'s loss.' }];
  return d;
}
const res = (over: Partial<DResource> = {}): DResource => ({ id: 'res_1', kind: 'text', name: 'Playbook notes', url: '', mime: 'text/plain', size: 10, text: 'The playbook says never accept unlimited liability.', note: 'internal', extracted: 'ok', ...over });
const meta = { discoveryId: 'd1', title: 'Contract course', exportedAt: '2026-12-06T00:00:00Z', version: 3 };
const exported = (d: DiscoveryDoc, r: DResource[] = []) => exportFiles(d, r, meta);
const merge = (cur: DiscoveryDoc, files: Record<string, string>, apply = false, r: DResource[] = []) => mergeImport(cur, parseFiles(files), { applyRemovals: apply, resourceIds: r.map(x => x.id) }, r);

describe('cleaning a document', () => {
  it('accepts nothing at all and returns an empty valid document', () => {
    expect(cleanDoc(null).doc).toEqual(emptyDoc());
    expect(cleanDoc('x').doc.modules).toEqual([]);
  });
  it('trims, strips control characters, and keeps ids unique', () => {
    const { doc } = cleanDoc({ brief: { topic: '  Tópic\u0000 \n here ' }, modules: [{ id: 'm', title: 'A', lessons: [{ id: 'x', title: 'One' }, { id: 'x', title: 'Two' }] }, { id: 'm', title: 'B' }] });
    expect(doc.brief.topic).toBe('Tópic here');
    const ids = [...doc.modules.map(m => m.id), ...lessonsOf(doc).map(l => l.lesson.id)];
    expect(new Set(ids).size).toBe(ids.length);
    expect(doc.modules[0].lessons[0].id).toBe('x');
  });
  it('enforces the limits and reports what it dropped', () => {
    const many = { modules: Array.from({ length: 20 }, (_, i) => ({ title: `M${i}`, lessons: Array.from({ length: 30 }, (_, j) => ({ title: `L${j}` })) })) };
    const { doc, problems } = cleanDoc(many);
    expect(lessonsOf(doc).length).toBe(LIMITS.lessons);
    expect(doc.modules.every(m => m.lessons.length > 0)).toBe(true);
    expect(problems.join(' ')).toMatch(/at most 300 lessons/);
  });
  it('has no module limit', () => {
    expect(Number.isFinite(LIMITS.modules)).toBe(false);
    const { doc, problems } = cleanDoc({ modules: Array.from({ length: 30 }, (_, i) => ({ title: `M${i}`, lessons: [{ title: `L${i}` }] })) });
    expect(doc.modules.length).toBe(30);
    expect(problems).toEqual([]);
  });
  it('fits an 18-module plan with 160 lessons and 478 glossary terms, without problems', () => {
    const big = {
      brief: { duration: 'About 15.7 hours: 18 modules, 160 lessons of 5 to 8 min', tone: 'Plain, friendly and patient. Explain why before how and define terms before use. No marketing or exclamation marks.' },
      modules: Array.from({ length: 18 }, (_, i) => ({ title: `M${i}`, description: `About ${i}`, lessons: Array.from({ length: i < 16 ? 9 : 8 }, (_, j) => ({ title: `L${i}.${j}`, mistake: 'A common slip.' })) })),
      glossary: Array.from({ length: 478 }, (_, i) => ({ term: `Term ${i}`, definition: `Meaning ${i}` })),
    };
    const { doc, problems } = cleanDoc(big);
    expect(problems).toEqual([]);
    expect(doc.modules.length).toBe(18);
    expect(lessonsOf(doc).length).toBe(160);
    expect(doc.glossary.length).toBe(478);
    expect(doc.brief.duration).toBe(big.brief.duration);
    expect(doc.brief.tone).toBe(big.brief.tone);
  });
  it('reports what it cuts instead of cutting silently', () => {
    const { doc, problems } = cleanDoc({
      brief: { tone: 'x'.repeat(700) },
      modules: [{ title: 'M', lessons: [{ title: 'Long one', example: 'e'.repeat(3100) }] }],
      glossary: Array.from({ length: LIMITS.glossary + 5 }, (_, i) => ({ term: `T${i}`, definition: 'd' })),
    });
    expect(doc.brief.tone.length).toBe(600);
    expect(doc.glossary.length).toBe(LIMITS.glossary);
    expect(problems.join('\n')).toMatch(/tone was cut to 600/);
    expect(problems.join('\n')).toMatch(/"Long one" \(example\)/);
    expect(problems.join('\n')).toMatch(/5 were dropped/);
  });
  it('does not keep a module emptied by the lesson limit', () => {
    const mods = Array.from({ length: 4 }, (_, i) => ({ title: `M${i}`, lessons: Array.from({ length: 40 }, (_, j) => ({ title: `L${j}` })) }));
    const { doc } = cleanDoc({ modules: [...mods, ...mods, { title: 'Late', lessons: [{ title: 'x' }] }] });
    expect(lessonsOf(doc).length).toBe(LIMITS.lessons);
    expect(doc.modules.some(m => m.lessons.length === 0)).toBe(false);
    expect(doc.modules.map(m => m.title)).not.toContain('Late');
  });
  it('drops glossary duplicates and empty entries', () => {
    const { doc } = cleanDoc({ glossary: [{ term: 'A', definition: 'x' }, { term: 'a', definition: 'y' }, { term: '', definition: 'z' }, { term: 'B' }] });
    expect(doc.glossary).toEqual([{ term: 'A', definition: 'x' }]);
  });
});

describe('readiness for the video engine', () => {
  it('blocks an empty discovery with plain reasons', () => {
    const r = readiness(emptyDoc());
    expect(r.ready).toBe(false);
    expect(r.blocking.length).toBe(4);
    expect(r.score).toBeLessThan(70);
  });
  it('passes a complete one and scores each lesson', () => {
    const r = readiness(sample());
    expect(r.ready).toBe(true);
    expect(r.blocking).toEqual([]);
    expect(r.lessons.every(l => l.score === 100)).toBe(true);
    expect(r.score).toBe(100);
  });
  it('blocks a lesson without a summary and warns about a thin one', () => {
    const d = sample();
    d.modules[0].lessons[0].summary = '';
    d.modules[0].lessons[1].keyPoints = [];
    d.modules[0].lessons[1].example = '';
    const r = readiness(d);
    expect(r.ready).toBe(false);
    expect(r.blocking.join(' ')).toMatch(/no real summary: Indemnity/);
    expect(r.warnings.join(' ')).toMatch(/thin.*Liability caps/);
    expect(r.lessons.find(l => l.id === 'les_2')!.missing).toEqual(['at least two key points', 'an example']);
  });
});

describe('export and import', () => {
  it('writes a readable folder with instructions for another AI', () => {
    const f = exported(sample(), [res()]);
    expect(Object.keys(f)).toEqual(expect.arrayContaining(['README.md', 'AI-INSTRUCTIONS.md', 'manifest.json', 'brief.md', 'requirements.md', 'glossary.md', 'outline.md', 'resources/index.md', 'notes/01-audience-call.md', 'modules/01-risk-clauses/module.md', 'modules/01-risk-clauses/01-indemnity.md', 'modules/01-risk-clauses/02-liability-caps.md', 'modules/02-negotiation/01-redlining-basics.md']));
    expect(f['modules/01-risk-clauses/01-indemnity.md']).toMatch(/^---\nid: les_1\n---/);
    expect(f['modules/01-risk-clauses/01-indemnity.md']).toContain('## Key points\n\n- Who pays\n- What triggers it');
    expect(f['AI-INSTRUCTIONS.md']).toMatch(/never change its "id:" line/);
    expect(JSON.parse(f['manifest.json'])).toMatchObject({ discoveryId: 'd1', version: 3, lessons: 3 });
    expect(f['resources/res_1-playbook-notes.md']).toContain('never accept unlimited liability');
  });

  it('round-trips: importing an untouched export changes nothing', () => {
    const d = sample(), r = [res()];
    const m = merge(d, exported(d, r), false, r);
    expect(m.changes).toEqual([]);
    expect(m.doc).toEqual(d);
  });

  it('round-trips with the root folder name and Windows line endings', () => {
    const d = sample();
    const f: Record<string, string> = {};
    for (const [p, t] of Object.entries(exported(d))) f[`course-discovery/${p}`] = t.replace(/\n/g, '\r\n');
    expect(merge(d, f).changes).toEqual([]);
  });

  it('reports exactly what a person or an AI edited', () => {
    const d = sample();
    const f = exported(d);
    f['modules/01-risk-clauses/01-indemnity.md'] = f['modules/01-risk-clauses/01-indemnity.md'].replace('Who pays', 'Who pays and how much');
    f['brief.md'] = f['brief.md'].replace('calm and practical', 'warm and direct');
    f['requirements.md'] = f['requirements.md'].replace('- Indemnity', '- Indemnity\n- Termination for convenience');
    const m = merge(d, f);
    expect(m.changes).toEqual(expect.arrayContaining([
      { kind: 'changed', area: 'lesson', label: 'Indemnity', detail: 'key points' },
      { kind: 'changed', area: 'brief', label: 'tone' },
      { kind: 'changed', area: 'requirements', label: 'must' },
    ]));
    expect(m.changes).toHaveLength(3);
    expect(m.doc.brief.tone).toBe('warm and direct');
    expect(m.doc.requirements.must).toContain('Termination for convenience');
    expect(m.doc.modules[0].lessons[0].keyPoints[0]).toBe('Who pays and how much');
    expect(m.doc.modules[0].lessons[0].id).toBe('les_1');
  });

  it('reads a "## Mistake" heading and a module "## Description" section', () => {
    const d = sample();
    const f = exported(d);
    f['modules/03-closing/module.md'] = '# Closing the deal\n\n## Description\n\nSigning and filing.\n\n## Objectives\n\n- Sign it\n';
    f['modules/03-closing/01-signing.md'] = '# Signing\n\n## Summary\n\nHow signatures are collected and stored for the record.\n\n## Mistake\n\nSending the wrong version.\n';
    const m = merge(d, f);
    const mod = m.doc.modules.find(x => x.title === 'Closing the deal')!;
    expect(mod.description).toBe('Signing and filing.');
    expect(mod.objectives).toEqual(['Sign it']);
    expect(mod.lessons[0].mistake).toBe('Sending the wrong version.');
    expect(mod.lessons[0].notes).toBe('');
  });

  it('shows in the preview what saving would drop or cut', () => {
    const d = sample();
    const f = exported(d);
    f['brief.md'] = f['brief.md'].replace('4 weeks', 'w'.repeat(400));
    const m = merge(d, f);
    expect(m.problems.join(' ')).toMatch(/duration was cut to 300/);
    expect(merge(d, exported(d)).problems).toEqual([]);
  });

  it('adds a lesson and a module from new files, without ids', () => {
    const d = sample();
    const f = exported(d);
    f['modules/01-risk-clauses/03-termination.md'] = '# Termination\n\n## Summary\n\nWhen and how a contract can end, and what notice is needed.\n\n## Key points\n\n- Notice periods\n- Cure rights\n';
    f['modules/03-closing/module.md'] = '# Closing the deal\n\nSigning and filing.\n';
    f['modules/03-closing/01-signing.md'] = '# Signing\n\n## Summary\n\nHow signatures are collected and stored for the record.\n';
    const m = merge(d, f);
    expect(m.doc.modules.map(x => x.title)).toEqual(['Risk clauses', 'Negotiation', 'Closing the deal']);
    expect(m.doc.modules[0].lessons.map(l => l.title)).toEqual(['Indemnity', 'Liability caps', 'Termination']);
    expect(m.doc.modules[0].lessons[2].keyPoints).toEqual(['Notice periods', 'Cure rights']);
    expect(m.changes.filter(c => c.kind === 'added').map(c => c.label).sort()).toEqual(['Closing the deal', 'Signing', 'Termination']);
  });

  it('keeps what is missing from the import unless removals are asked for', () => {
    const d = sample();
    const f = exported(d);
    delete f['modules/01-risk-clauses/02-liability-caps.md'];
    expect(merge(d, f, false).doc.modules[0].lessons.map(l => l.title)).toEqual(['Indemnity', 'Liability caps']);
    expect(merge(d, f, false).changes).toEqual([]);
    const r = merge(d, f, true);
    expect(r.doc.modules[0].lessons.map(l => l.title)).toEqual(['Indemnity']);
    expect(r.changes).toEqual([{ kind: 'removed', area: 'lesson', label: 'Liability caps' }]);
  });

  it('follows a lesson that was moved to another module folder', () => {
    const d = sample();
    const f = exported(d);
    f['modules/02-negotiation/02-liability-caps.md'] = f['modules/01-risk-clauses/02-liability-caps.md'];
    delete f['modules/01-risk-clauses/02-liability-caps.md'];
    const r = merge(d, f, false);
    expect(r.doc.modules[0].lessons.map(l => l.id)).toEqual(['les_1']);
    expect(r.doc.modules[1].lessons.map(l => l.id)).toEqual(['les_3', 'les_2']);
    expect(r.changes).toEqual([{ kind: 'changed', area: 'lesson', label: 'Liability caps', detail: 'module' }]);
  });

  it('matches a lesson by title when an AI dropped its id, and keeps the link to the real lesson', () => {
    const d = sample();
    d.modules[0].lessons[0].lessonId = 'real-lesson-9';
    const f = exported(d);
    f['modules/01-risk-clauses/01-indemnity.md'] = f['modules/01-risk-clauses/01-indemnity.md'].replace(/^---\nid: les_1\n---\n/, '');
    const r = merge(d, f);
    expect(r.doc.modules[0].lessons[0].id).toBe('les_1');
    expect(r.doc.modules[0].lessons[0].lessonId).toBe('real-lesson-9');
    expect(r.changes).toEqual([]);
  });

  it('keeps headings it does not know as notes, so an AI addition is not lost', () => {
    const d = sample();
    const f = exported(d);
    f['modules/01-risk-clauses/01-indemnity.md'] += '\n## Questions for the creator\n\nWhich jurisdiction is the example in?\n';
    const r = merge(d, f);
    expect(r.doc.modules[0].lessons[0].notes).toContain('### Questions for the creator');
    expect(r.doc.modules[0].lessons[0].notes).toContain('Which jurisdiction');
  });

  it('parses glossary lines in the shapes people write', () => {
    const p = parseFiles({ 'glossary.md': '# Glossary\n\n- **Indemnity**: A promise.\n- Force majeure — events beyond control\n- Term - short def\n- nonsense line\n' });
    expect(p.glossary).toEqual([{ term: 'Indemnity', definition: 'A promise.' }, { term: 'Force majeure', definition: 'events beyond control' }, { term: 'Term', definition: 'short def' }]);
    expect(p.issues.join(' ')).toMatch(/nonsense line/);
  });

  it('updates resource text and notes, and adds new text files', () => {
    const d = sample(), r = [res()];
    const f = exported(d, r);
    f['resources/res_1-playbook-notes.md'] = f['resources/res_1-playbook-notes.md'].replace('never accept', 'try not to accept');
    f['resources/index.md'] = f['resources/index.md'].replace('| internal', '| internal, reviewed');
    f['resources/new-source.txt'] = 'A pasted source.';
    const m = merge(d, f, false, r);
    expect(m.resourceTextUpdates).toEqual([{ id: 'res_1', text: expect.stringContaining('try not to accept') }]);
    expect(m.resourceNoteUpdates).toEqual([{ id: 'res_1', note: 'internal, reviewed' }]);
    expect(m.newResources).toEqual([{ name: 'new-source.txt', text: 'A pasted source.' }]);
  });

  it('links lessons to resources and drops links to resources that do not exist', () => {
    const d = sample();
    d.modules[0].lessons[0].resourceIds = ['res_1'];
    const r = [res()];
    const f = exported(d, r);
    expect(f['modules/01-risk-clauses/01-indemnity.md']).toContain('## Resources\n\n- res_1 | Playbook notes');
    expect(merge(d, f, false, r).changes).toEqual([]);
    const m = merge(d, f, false, []);
    expect(m.doc.modules[0].lessons[0].resourceIds).toEqual([]);
  });

  it('says so when the folder is not a discovery export', () => {
    expect(parseFiles({ 'random.txt': 'x' }).issues.join(' ')).toMatch(/Is this a course discovery export/);
  });
});

describe('lists and names', () => {
  it('reads bullets, numbers and wrapped lines', () => {
    expect(parseList('- one\n* two\n3. three\n   wrapped\n\n+ four')).toEqual(['one', 'two', 'three wrapped', 'four']);
    expect(parseList('just a sentence')).toEqual(['just a sentence']);
  });
  it('makes safe short names', () => {
    expect(slug('Ünïcode & Spaces!!')).toBe('unicode-spaces');
    expect(slug('???', 'x')).toBe('x');
    expect(slug('a'.repeat(100)).length).toBe(48);
  });
});

describe('what the agent may change', () => {
  const d = sample();
  it('keeps only well formed operations on things that exist', () => {
    const ops = cleanOps([
      { op: 'set_lesson', lessonId: 'les_1', field: 'summary', value: 'A better summary.' },
      { op: 'set_lesson', lessonId: 'nope', field: 'summary', value: 'x' },
      { op: 'set_lesson', lessonId: 'les_1', field: 'title', value: 'x' },
      { op: 'set_lesson', lessonId: 'les_1', field: 'keyPoints', value: '- a\n- b' },
      { op: 'add_lesson', moduleId: 'mod_b', title: 'Counter-offers', summary: 's' },
      { op: 'delete_everything' }, null, 'x', { op: 'rename', kind: 'module', id: 'mod_a', title: '' },
      { op: 'add_requirement', list: 'must', text: 'Data protection' },
      { op: 'add_requirement', list: 'secrets', text: 'no' },
    ], d);
    expect(ops.map(o => o.op)).toEqual(['set_lesson', 'set_lesson', 'add_lesson', 'add_requirement']);
    expect((ops[1] as any).value).toEqual(['a', 'b']);
  });
  it('applies operations to a copy and skips what no longer fits', () => {
    const ops = cleanOps([
      { op: 'set_lesson', lessonId: 'les_1', field: 'summary', value: 'A better summary of indemnity.' },
      { op: 'add_lesson', moduleId: 'mod_b', title: 'Counter-offers', summary: 'How to answer a redline.', afterLessonId: 'les_3' },
      { op: 'move_lesson', lessonId: 'les_2', toModuleId: 'mod_b', index: 0 },
      { op: 'rename', kind: 'module', id: 'mod_b', title: 'Negotiating' },
      { op: 'add_glossary', term: 'Cap', definition: 'A limit on money owed.' },
      { op: 'add_glossary', term: 'indemnity', definition: 'duplicate' },
      { op: 'add_requirement', list: 'must', text: 'indemnity' },
    ], d);
    const before = JSON.stringify(d);
    const r = applyOps(d, ops);
    expect(JSON.stringify(d)).toBe(before);
    expect(r.applied).toBe(5);
    expect(r.doc.modules[0].lessons.map(l => l.id)).toEqual(['les_1']);
    expect(r.doc.modules[1].title).toBe('Negotiating');
    expect(r.doc.modules[1].lessons.map(l => l.title)).toEqual(['Liability caps', 'Redlining basics', 'Counter-offers']);
    expect(r.doc.glossary.map(g => g.term)).toEqual(['Indemnity', 'Cap']);
    expect(applyOps(r.doc, [{ op: 'set_lesson', lessonId: 'gone', field: 'summary', value: 'x' }]).applied).toBe(0);
  });
  it('describes an operation in words', () => {
    expect(describeOp({ op: 'set_lesson', lessonId: 'les_1', field: 'keyPoints', value: ['a'] }, d)).toBe('Set key points of "Indemnity"');
    expect(describeOp({ op: 'add_lesson', moduleId: 'mod_a', title: 'X', summary: '' }, d)).toBe('Add the lesson "X" to "Risk clauses"');
  });
});

describe('what the video engine receives', () => {
  it('describes the lesson, its module, the requirements, matching terms and its own resources', () => {
    const d = sample(); d.modules[0].lessons[0].lessonId = 'real-1'; d.modules[0].lessons[0].resourceIds = ['res_1'];
    const t = discoveryText(d, [res(), res({ id: 'res_2', name: 'Other', text: 'unrelated general source' })], 'real-1');
    expect(t.text).not.toMatch(/Must avoid/);   // the requirements travel in the course brief, not here
    expect(t.text).toMatch(/Lesson: Indemnity/);
    expect(t.text).toMatch(/Key points to teach:\n- Who pays\n- What triggers it/);
    expect(t.text).toMatch(/Indemnity: A promise to cover/);
    expect(t.text).toMatch(/\[Playbook notes\]\nThe playbook says never accept unlimited liability/);
    expect(t.text).toMatch(/\[Other\]/);
  });
  it('stays inside its budget, even with large resources', () => {
    const d = sample(); d.modules[0].lessons[0].lessonId = 'real-1';
    const big = Array.from({ length: 6 }, (_, i) => res({ id: `r${i}`, name: `Big ${i}`, text: 'word '.repeat(20_000) }));
    const t = discoveryText(d, big, 'real-1', 6000);
    expect(t.chars).toBeLessThanOrEqual(6001);
    expect(t.text).toMatch(/SOURCE MATERIAL/);
  });
  it('gives nothing for a lesson it does not know, apart from general source material', () => {
    expect(discoveryText(sample(), [], 'unknown').text).toBe('');
    const t = discoveryText(sample(), [res()], 'unknown');
    expect(t.text).toMatch(/SOURCE MATERIAL/);
    expect(t.text).not.toMatch(/THIS LESSON/);
  });
  it('answers the existing brief questions so they are not asked again', () => {
    const d = sample();
    const a = briefAnswersFrom(d, { les_1: 'L1', les_3: 'L3' });
    const course = a.filter(x => x.lessonId === '').map(x => x.qkey);
    expect(course).toEqual(['audience', 'outcome', 'level', 'tone', 'must', 'avoid', 'examples', 'sources']);
    expect(a.find(x => x.qkey === 'outcome')!.answer).toMatch(/ten riskiest clauses/);
    expect(a.filter(x => x.lessonId === 'L1').map(x => x.qkey)).toEqual(['takeaway', 'example']);
    expect(a.some(x => x.lessonId === 'L2')).toBe(false);
  });
  it('writes a first lesson body from the outline entry', () => {
    const d = sample();
    const body = lessonBody(d.modules[0].lessons[0], d.modules[0]);
    expect(body).toMatch(/^> Teaches the learner/);
    expect(body).toMatch(/## Key points\n\n- Who pays/);
    expect(body.length).toBeGreaterThan(200);
  });
  it('gives the agent a compact view that includes ids and stays within its budget', () => {
    const d = sample();
    const t = digest(d, [res({ text: 'x '.repeat(30_000) })], 3000);
    expect(t.length).toBeLessThanOrEqual(3001);
    expect(digest(d, [], 16000)).toMatch(/LESSON 1\.1 \[les_1\]: Indemnity/);
  });
});

describe('a big plan: 14 modules, 78 lessons, 352 glossary terms', () => {
  const big = (): DiscoveryDoc => {
    const d = emptyDoc();
    d.brief = { topic: 'Big course', audience: 'Everyone', level: 'Beginner', goal: 'Learn it all', duration: 'Lessons run 8 to 12 minutes', tone: 'Plain' };
    const per = [5, 6, 4, 4, 5, 4, 6, 8, 8, 4, 5, 6, 10, 3];                       // 78
    d.modules = per.map((n, mi) => ({ ...newModule(`Module ${mi + 1}`), id: `m${mi}`, lessons: Array.from({ length: n }, (_, li) => lesson(`l${mi}-${li}`, `Lesson ${mi + 1}.${li + 1}`)) }));
    d.glossary = Array.from({ length: 352 }, (_, i) => ({ term: `Term ${i}`, definition: `Meaning of term ${i}.` }));
    return d;
  };
  it('is exported with the right counts in the manifest (the export does not miscount)', () => {
    const d = big();
    expect(lessonsOf(d).length).toBe(78);
    const f = exportFiles(d, [], { discoveryId: 'x', title: 'Big', exportedAt: '2026-12-16T00:00:00Z', version: 2 });
    expect(JSON.parse(f['manifest.json'])).toMatchObject({ modules: 14, lessons: 78, resources: 0 });
    expect(Object.keys(f).filter(k => /^modules\/[^/]+\/\d+-/.test(k)).length).toBe(78);
  });
  it('is kept whole when it is read back: no module and no glossary term is dropped', () => {
    const d = big();
    const f = exportFiles(d, [], { discoveryId: 'x', title: 'Big', exportedAt: '2026-12-16T00:00:00Z', version: 2 });
    const r = cleanDoc(JSON.parse(JSON.stringify(mergeImport(emptyDoc(), parseFiles(f), { applyRemovals: false, resourceIds: [] }, []).doc)));
    expect(r.doc.modules.length).toBe(14);
    expect(lessonsOf(r.doc).length).toBe(78);
    expect(r.doc.glossary.length).toBe(352);
    expect(r.problems).toEqual([]);
  });
  it('has no module cap: 20 modules are kept whole, and the lesson total is what bounds a plan (reported, never silent)', () => {
    const r = cleanDoc({ modules: Array.from({ length: 20 }, (_, i) => ({ title: `M${i}`, lessons: [{ title: 'L' }] })) });
    expect(r.doc.modules.length).toBe(20); expect(r.problems).toEqual([]);
    const big = cleanDoc({ modules: Array.from({ length: 20 }, (_, i) => ({ title: `M${i}`, lessons: Array.from({ length: 30 }, (_, j) => ({ title: `L${j}` })) })) });
    expect(lessonsOf(big.doc).length).toBeLessThanOrEqual(LIMITS.lessons); expect(big.problems.length).toBeGreaterThan(0);
  });
  it('keeps the whole duration and tone of the brief (the plan states minutes per lesson and the tone rules there)', () => {
    const duration = 'About 9 hours of core lessons (10 modules, 54 lessons), then one role path of 5 to 10 lessons and a 3-lesson finale. Lessons run 8 to 12 minutes, and each has a practice task.';
    const tone = 'Plain, friendly and patient, written for complete beginners. Explain why before how, teach each term before using it, and use everyday examples before business ones. Knowledge only: no marketing language, no product names or rankings, and no exclamation marks.';
    const r = cleanDoc({ brief: { topic: 'T', duration, tone } });
    expect(r.doc.brief.duration).toBe(duration);
    expect(r.doc.brief.tone).toBe(tone);
  });
  it('carries the example world in the zip (world.md) and reads it back, with no change when nothing was edited', () => {
    const d = big();
    d.world = { companies: [{ name: 'Northfield Foods', about: 'food maker' }], people: [{ name: 'Meera Nair', role: 'contract manager', appears: 'in module 5' }], asker: { name: 'Priya', role: 'new buyer', how: 'asks one short question', look: 'priya' }, running: [{ fromModule: 5, toModule: 7, text: 'Brightline sells to Northfield.' }], blocklist: ['Zentora', 'Globex'] };
    const f = exportFiles(d, [], { discoveryId: 'x', title: 'Big', exportedAt: '2026-12-16T00:00:00Z', version: 2 });
    expect(f['world.md']).toContain('## Asking character');
    expect(f['world.md']).toMatch(/- Name: Priya\n- Role: new buyer\n- How they ask: asks one short question\n- Look: priya/);
    expect(f['README.md']).toContain('world.md');
    const parsed = parseFiles(f);
    expect(parsed.world).toEqual(d.world);
    const same = mergeImport(d, parsed, { applyRemovals: false, resourceIds: [] }, []);
    expect(same.changes.filter(c => c.area === 'world')).toEqual([]);
    // an outside editor changes a name: it is one visible change to the world
    const edited = { ...f, 'world.md': f['world.md'].replace('Zentora', 'Contoso') };
    const out = mergeImport(d, parseFiles(edited), { applyRemovals: false, resourceIds: [] }, []);
    expect(out.changes.filter(c => c.area === 'world')).toEqual([{ kind: 'changed', area: 'world', label: 'example world' }]);
    expect(out.doc.world!.blocklist).toEqual(['Contoso', 'Globex']);
    // a zip from before world.md existed leaves the world as it is
    const old = { ...f }; delete old['world.md'];
    expect(mergeImport(d, parseFiles(old), { applyRemovals: false, resourceIds: [] }, []).doc.world).toEqual(d.world);
    // and a plan with no world has no world.md
    expect(exportFiles(big(), [], { discoveryId: 'x', title: 'Big', exportedAt: '', version: 1 })['world.md']).toBeUndefined();
  });
});
