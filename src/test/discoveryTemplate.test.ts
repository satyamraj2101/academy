// The course plan template (D1 to D14), the pure part: writing it blank or from a plan, reading a filled copy, checking it, the preview, versions, extra sections and the fit report.
import { describe, it, expect } from 'vitest';
import { TEMPLATE_BASE_VERSION, TEMPLATE_INSTRUCTIONS, checkVersion, exampleDoc, fitReport, parseTemplate, previewTemplate, renderTemplate, templateSchema, templateVersion, type PermSection } from '../../functions/api/admin/academy/_discoveryTemplate';
import { emptyDoc, newLesson, newModule } from '../../functions/api/admin/academy/_discovery';

const NO_PERM: PermSection[] = [];
const PERM: PermSection[] = [{ key: 'accessibility', title: 'Accessibility needs', help: 'Anything learners need to take part.', kind: 'text' }, { key: 'prereqs', title: 'Before you start', help: 'One bullet each.', kind: 'list' }];
const { doc: EXAMPLE, world: WORLD } = exampleDoc();

describe('the blank template (D1 to D3)', () => {
  const md = renderTemplate(null, { perm: NO_PERM });
  it('carries its version, every fixed heading, and a small pattern of one module and one lesson with empty ids', () => {
    expect(md).toMatch(/<!-- template-version: 1 -->/);
    for (const h of ['## Course', '### Topic', '### Level', '## Requirements', '### Must avoid', '## World of the course', '### Example companies', '### Asking character', '### Forbidden words and names', '## Glossary', '## Notes', '## Modules', '### Module 1:', '#### Lesson 1.1:', '##### Key points', '## Extra sections']) expect(md, h).toContain(h);
    expect((md.match(/^id: *$/gm) || []).length).toBe(2);
    expect(md).toContain('Beginner, Intermediate, Advanced, Expert');
  });
  it('is read as a copy with nothing in it: the missing fields are listed and nothing invalid is reported', () => {
    const p = previewTemplate(md, emptyDoc(), NO_PERM);
    expect(p.invalid).toEqual([]);
    expect(p.missing.map(m => m.path)).toEqual(expect.arrayContaining(['Course > Topic', 'Course > Audience', 'Course > Goal', 'Modules']));
    expect(p.changes).toEqual([]);
  });
  it('has a JSON schema with every field, its type and the allowed levels, and the same version', () => {
    const s: any = templateSchema(NO_PERM);
    expect(s['x-version']).toBe(templateVersion(NO_PERM)); expect(s.properties.course.properties.level.enum).toEqual(['Beginner', 'Intermediate', 'Advanced', 'Expert']);
    expect(s.properties.modules.items.properties.lessons.items.properties).toHaveProperty('keyPoints');
    expect(Object.keys(s.properties.world.properties)).toEqual(['companies', 'people', 'asker', 'running', 'blocklist']);
    expect(s.required).toEqual(['version', 'course', 'modules']);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
  it('has fill-in instructions an outside AI can follow', () => {
    expect(TEMPLATE_INSTRUCTIONS).toMatch(/Keep every "id:" line/); expect(TEMPLATE_INSTRUCTIONS).toMatch(/Extra sections/); expect(TEMPLATE_INSTRUCTIONS).toMatch(/approved by a person/);
  });
});

describe('a plan exported as the template and brought straight back shows no changes (D7)', () => {
  it('round-trips the worked example, with the world, with nothing missing and nothing invalid', () => {
    const md = renderTemplate(EXAMPLE, { perm: NO_PERM, world: WORLD, title: 'Community garden' });
    const p = previewTemplate(md, EXAMPLE, NO_PERM);
    expect(p.invalid).toEqual([]); expect(p.missing).toEqual([]); expect(p.changes).toEqual([]); expect(p.extras).toEqual([]); expect(p.newItems).toEqual([]);
    expect(p.worldFound).toBe(true); expect(p.version).toEqual({ ok: true, note: '' });
  });
  it('round-trips a plan that has links to a real course, flags and unusual characters, keeping them', () => {
    const d = structuredClone(EXAMPLE);
    d.modules[0].moduleId = 'M-real'; d.modules[0].lessons[0].lessonId = 'L-real'; d.modules[0].lessons[0].wantAssignment = true; d.modules[0].lessons[0].resourceIds = ['r1'];
    d.glossary.push({ term: 'Plot (shared)', definition: 'A piece of ground: "ours", not "mine" - with a colon: here.' });
    const p = previewTemplate(renderTemplate(d, { perm: NO_PERM }), d, NO_PERM);
    expect(p.changes).toEqual([]); expect(p.invalid).toEqual([]);
    expect(p.after.modules[0].moduleId).toBe('M-real'); expect(p.after.modules[0].lessons[0].lessonId).toBe('L-real'); expect(p.after.modules[0].lessons[0].wantAssignment).toBe(true);
  });
  it('a world of the plan comes back as the same world', () => {
    const p = parseTemplate(renderTemplate(EXAMPLE, { perm: NO_PERM, world: WORLD }), NO_PERM);
    expect(p.world).toEqual(WORLD);
  });
});

describe('reading a filled copy (D5, D9)', () => {
  const filled = (edit: (md: string) => string) => previewTemplate(edit(renderTemplate(EXAMPLE, { perm: NO_PERM })), EXAMPLE, NO_PERM);
  it('lists every field that would change, before and after', () => {
    const p = filled(md => md.replace('Look at sun, water and access before you choose a plot.', 'Check sun, water and access, in that order.'));
    expect(p.changes).toHaveLength(1); expect(p.changes[0]).toMatchObject({ field: 'summary', before: 'Look at sun, water and access before you choose a plot.', after: 'Check sun, water and access, in that order.' });
  });
  it('an unknown heading is invalid with the reason, not folded into notes; text outside a field is not read', () => {
    const p = filled(md => md.replace('##### Example', '##### Favourite tool').replace('## Glossary', 'Some loose text\n\n## Glossary'));
    expect(p.invalid.map(i => i.path).join('|')).toMatch(/Favourite tool/); expect(p.invalid.find(i => /Favourite tool/.test(i.path))!.reason).toMatch(/Unknown heading/);
    expect(p.after.modules[0].lessons[0].notes).toBe('');
    const unknownSection = filled(md => md + '\n## Marketing plan\nBuy ads.\n');
    expect(unknownSection.invalid.find(i => i.path === 'Marketing plan')!.reason).toMatch(/Extra sections/);
  });
  it('a level that is not one of the four, an overlong duration and a module with no title are invalid with the reason; the old value stays', () => {
    const p = filled(md => md.replace(/(### Level\n<!--.*?-->\n)Beginner/, '$1Super advanced'));
    expect(p.invalid.find(i => i.path === 'Course > Level')!.reason).toMatch(/Beginner, Intermediate, Advanced, Expert/); expect(p.after.brief.level).toBe('Beginner');
    expect(filled(md => md.replace('### Module 2: Building the beds', '### Module 2: ')).invalid.length).toBeGreaterThan(0);
  });
  it('an id that does not belong to this plan is shown as a new item, with a note; an empty id is new too; nothing is removed unless asked', () => {
    const p = filled(md => md + '').after;
    expect(p.modules).toHaveLength(2);
    const withNew = filled(md => md.replace('### Module 2: Building the beds\nid: mod_example2', '### Module 2: Building the beds\nid: mod_somewhere_else'));
    expect(withNew.newItems).toContain('Module: Building the beds'); expect(withNew.notes.join(' ')).toMatch(/mod_somewhere_else does not belong to this plan/);
    expect(withNew.after.modules).toHaveLength(3);
    const dropped = filled(md => md.slice(0, md.indexOf('### Module 2:')) + md.slice(md.indexOf('## Extra sections')));
    expect(dropped.after.modules).toHaveLength(2);                                                                       // a missing module is kept
    const removing = previewTemplate(renderTemplate(EXAMPLE, { perm: NO_PERM }).replace(/### Module 2:[\s\S]*?(?=## Extra sections)/, ''), EXAMPLE, NO_PERM, { removals: true });
    expect(removing.after.modules).toHaveLength(1);
  });
  it('lists the lessons that have no summary as missing', () => {
    const p = filled(md => md.replace('## Extra sections', '#### Lesson 1.3: A lesson with no summary\nid:\n\n## Extra sections'));
    expect(p.missing.map(m => m.path)).toContain('Lesson "A lesson with no summary" (module "Building the beds")');
    expect(filled(md => md.replace('Write down simple rules so everyone knows what to expect.', '')).missing).toEqual([]);          // an empty field keeps what the plan has
  });
});

describe('versions (D8, D11)', () => {
  it('the version is the base plus one for each permanent section; older copies are read with a note, newer or odd ones are refused', () => {
    expect(templateVersion(NO_PERM)).toBe(TEMPLATE_BASE_VERSION); expect(templateVersion(PERM)).toBe(3);
    expect(checkVersion(2, PERM)).toMatchObject({ ok: true }); expect(checkVersion(2, PERM).note).toMatch(/older version/);
    expect(checkVersion(3, PERM)).toEqual({ ok: true, note: '' });
    expect(checkVersion(4, PERM).ok).toBe(false); expect(checkVersion(4, PERM).note).toMatch(/Download the current template/);
    expect(checkVersion(0, PERM).ok).toBe(false); expect(checkVersion(null, PERM).note).toMatch(/no template-version line/);
    const refused = previewTemplate(renderTemplate(EXAMPLE, { perm: NO_PERM }).replace('template-version: 1', 'template-version: 9'), EXAMPLE, NO_PERM);
    expect(refused.version.ok).toBe(false); expect(refused.changes).toEqual([]);
  });
  it('permanent sections appear in the template, are read back, and an older copy without them is still read with the new ones empty', () => {
    const md = renderTemplate(EXAMPLE, { perm: PERM, values: { accessibility: 'Step-free access.', prereqs: 'A notebook\nA pen' } });
    expect(md).toContain('## Accessibility needs'); expect(md).toContain('## Before you start'); expect(md).toMatch(/template-version: 3/);
    const p = parseTemplate(md, PERM);
    expect(p.sections).toEqual({ accessibility: 'Step-free access.', prereqs: ['A notebook', 'A pen'] }); expect(p.invalid).toEqual([]);
    const old = previewTemplate(renderTemplate(EXAMPLE, { perm: NO_PERM }), EXAMPLE, PERM);
    expect(old.version.ok).toBe(true); expect(old.sectionValues).toEqual([]); expect(old.changes).toEqual([]);
    expect((templateSchema(PERM) as any).properties.sections.properties.prereqs.type).toBe('array');
  });
});

describe('extra sections and the fit report (D12 to D14)', () => {
  const withExtra = (name: string, body: string) => renderTemplate(EXAMPLE, { perm: NO_PERM }).replace(/## Extra sections[\s\S]*$/, `## Extra sections\n\n### ${name}\n${body}\n`);
  it('an extra section needs a reason and content; it is collected and the plan itself is not changed by it', () => {
    const ok = previewTemplate(withExtra('Local rules', 'Reason: Councils differ on allotment rules.\nCheck the town council page first.'), EXAMPLE, NO_PERM);
    expect(ok.extras).toEqual([{ name: 'Local rules', reason: 'Councils differ on allotment rules.', content: 'Check the town council page first.' }]); expect(ok.changes).toEqual([]); expect(ok.invalid).toEqual([]);
    const noReason = previewTemplate(withExtra('Local rules', 'Check the town council page first.'), EXAMPLE, NO_PERM);
    expect(noReason.extras).toEqual([]); expect(noReason.invalid.find(i => /Local rules/.test(i.path))!.reason).toMatch(/Reason:/);
    expect(previewTemplate(withExtra('Local rules', 'Reason: x'), EXAMPLE, NO_PERM).invalid.length).toBe(1);
  });
  it('says what the site already handles, what it cannot, and the four options, with a suggested one', () => {
    const tone = fitReport({ name: 'Voice and style', reason: 'The course should sound warm.', content: 'Warm and plain.' });
    expect(tone.mapsTo).toBe('Course > Tone'); expect(tone.suggested).toBe('map'); expect(tone.options.map(o => o.id)).toEqual(['map', 'note', 'link', 'section']);
    const world = fitReport({ name: 'Example companies', reason: 'Keeps examples consistent.', content: 'Acme' });
    expect(world.mapsTo).toBe('World of the course'); expect(world.unhandled).toMatch(/no world field yet/); expect(world.suggested).toBe('note');
    const unknown = fitReport({ name: 'Sponsor logos', reason: 'Show who pays.', content: 'Some text' });
    expect(unknown.mapsTo).toBeNull(); expect(unknown.handled).toMatch(/No field of the plan fits it/); expect(unknown.unhandled).toMatch(/nothing that reads this section/);
    expect(fitReport({ name: 'Reading', reason: 'More to read.', content: 'https://example.com/reading' }).suggested).toBe('link');
  });
});

describe('the worked example', () => {
  it('is neutral sample content that fills every part and imports into an empty plan with no problem', () => {
    const md = renderTemplate(EXAMPLE, { perm: NO_PERM, world: WORLD, title: 'Worked example' });
    const p = previewTemplate(md, emptyDoc(), NO_PERM);
    expect(p.invalid).toEqual([]); expect(p.missing).toEqual([]); expect(p.version.ok).toBe(true);
    expect(p.after.modules).toHaveLength(2); expect(p.after.modules[0].lessons).toHaveLength(2); expect(p.after.glossary).toHaveLength(2); expect(p.after.brief.level).toBe('Beginner');
    expect(p.changes.length).toBeGreaterThan(5);
    expect(md).not.toMatch(/SpotCLM|CLM|contract/i);
  });
  it('a lesson and a module added by hand without ids are new items in an existing plan', () => {
    const d = emptyDoc(); d.brief = { ...EXAMPLE.brief }; d.modules = [{ ...newModule('Only module'), id: 'mod_a', lessons: [{ ...newLesson('Only lesson'), id: 'les_a', summary: 'x' }] }];
    const md = renderTemplate(d, { perm: NO_PERM }).replace('## Extra sections', '#### Lesson 1.2: A second lesson\nid:\n\n##### Summary\nAdded by hand.\n\n## Extra sections');
    const p = previewTemplate(md, d, NO_PERM);
    expect(p.newItems).toEqual(['Lesson: A second lesson']); expect(p.after.modules[0].lessons).toHaveLength(2); expect(p.after.modules[0].lessons[1].summary).toBe('Added by hand.');
  });
});
