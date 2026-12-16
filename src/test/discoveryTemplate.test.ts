import { describe, it, expect } from 'vitest';
import { cleanDoc, type DiscoveryDoc } from '../../functions/api/admin/academy/_discovery';
import { diffDocs } from '../../functions/api/admin/academy/_planChange';
import { templateMarkdown, parseTemplate, mergeTemplate, templateSchema, templateVersion, fitReport, applyExtraChoice, sectionKey, MARKER, type TemplateSection } from '../../functions/api/admin/academy/_discoveryTemplate';

const meta = { title: 'Contract basics', discoveryId: 'disc_1', exportedAt: '2026-12-16T00:00:00Z', planVersion: 4 };
const plan = (): DiscoveryDoc => cleanDoc({
  brief: { topic: 'Contract lifecycle basics', audience: 'New legal ops staff', level: 'Intermediate', goal: 'Run a contract from request to signature without help', duration: '3 weeks', tone: 'plain and calm' },
  requirements: { must: ['Approval chains'], avoid: ['Legal advice'], examples: ['An NDA request'], facts: ['SpotCLM keeps every version'] },
  modules: [
    { id: 'mod_a', moduleId: 'm_real', title: 'Requests', description: 'How work starts.\n\n# not a heading\nid: not an id', objectives: ['Open a request'], wantQuiz: false, lessons: [
      { id: 'les_1', lessonId: 'l_real', title: 'Intake forms', summary: 'What an intake form asks.', objectives: ['Fill an intake form'], keyPoints: ['Required fields', 'Who sees it'], mistake: 'Skipping the counterparty.', example: 'A sales NDA.', include: '', notes: 'New terms: intake', resourceIds: [], wantAssignment: true },
      { id: 'les_2', title: 'Routing', summary: 'Where a request goes.', objectives: ['Route a request'], keyPoints: ['Rules'], mistake: '', example: '', include: '', notes: '', resourceIds: [], wantVideo: false },
    ] },
    { id: 'mod_b', title: 'Approvals', description: '', objectives: [], lessons: [{ id: 'les_3', title: 'Approval chains', summary: 'Who approves.', objectives: ['Set a chain'], keyPoints: ['Order'], mistake: '', example: '', include: '', notes: '', resourceIds: [] }] },
  ],
  notes: [{ id: 'note_1', title: 'Open question', text: 'Ask about e-sign vendors.' }],
  glossary: [{ term: 'CLM', definition: 'Contract lifecycle management' }],
  custom: { rubric: 'Pass at 80 percent' },
}).doc;
const sections: TemplateSection[] = [{ key: 'rubric', title: 'Grading rubric', help: 'How the course is graded.', version: 2 }];

describe('discovery template (D1 to D9)', () => {
  it('has a schema with types, allowed values and the version (D1)', () => {
    const s = templateSchema(sections);
    expect(s.version).toBe(2);
    expect(s.brief.level.values).toEqual(['Beginner', 'Intermediate', 'Advanced', 'Expert']);
    expect(s.module.fields.wantQuiz.type).toBe('yesno');
    expect(s.sections[0].idLine).toBe('key: rubric');
    expect(templateVersion([])).toBe(1);
  });

  it('brings an export straight back with no changes (D7)', () => {
    const doc = plan();
    const md = templateMarkdown(doc, sections, meta);
    expect(md).toContain(MARKER);
    expect(md).toContain('Template version: 2');
    const p = parseTemplate(md, sections);
    expect(p.refused).toBeUndefined();
    expect(p.invalid).toEqual([]);
    expect(p.missing).toEqual([]);
    const m = mergeTemplate(doc, p, { applyRemovals: true });
    expect(diffDocs(doc, m.doc)).toEqual([]);
    expect(m.doc.modules[0].lessons[0].lessonId).toBe('l_real');
    expect(m.doc.modules[0].moduleId).toBe('m_real');
    expect(m.doc.modules[0].description).toContain('# not a heading');
  });

  it('a blank copy has instructions and reads back as new items (D3, D9)', () => {
    const md = templateMarkdown(null, sections, meta);
    expect(md).toContain('How to fill this in');
    expect(md).not.toContain('id: ');
    const filled = md.replace('### Topic\n', '### Topic\nNegotiation for buyers\n');
    const p = parseTemplate(filled, sections);
    expect(p.brief.topic).toBe('Negotiation for buyers');
    const m = mergeTemplate(plan(), p, { applyRemovals: false });
    expect(m.doc.brief.topic).toBe('Negotiation for buyers');
    expect(m.doc.modules.some(x => x.title === 'Module title')).toBe(true);
    expect(m.doc.modules.some(x => x.id === 'mod_a')).toBe(true); // nothing removed without the option
  });

  it('lists missing and invalid fields with the reason (D5, D9)', () => {
    let md = templateMarkdown(plan(), sections, meta);
    md = md.replace('### Level\nIntermediate', '### Level\nMedium').replace(/#### Summary\nWhat an intake form asks\./, '#### Summary\n').replace('### Quiz\nno', '### Quiz\nmaybe');
    md = md.replace('## Glossary', '## Marketing plan\nSell it hard\n\n## Glossary');
    const p = parseTemplate(md, sections);
    expect(p.invalid.map(i => i.why).join(' ')).toMatch(/one of Beginner/);
    expect(p.invalid.map(i => i.why).join(' ')).toMatch(/yes or no/);
    expect(p.invalid.some(i => i.where.includes('Marketing plan'))).toBe(true);
    expect(p.missing).toContain('Lesson "Intake forms": Summary');
    const m = mergeTemplate(plan(), p, { applyRemovals: true });
    expect(m.doc.brief.level).toBe('Intermediate'); // an invalid value keeps the plan's
  });

  it('an id that is not in the plan becomes a new item (D9)', () => {
    const md = templateMarkdown(plan(), sections, meta).replace('id: les_3', 'id: les_zzz');
    const m = mergeTemplate(plan(), parseTemplate(md, sections), { applyRemovals: true });
    const titles = m.doc.modules.flatMap(x => x.lessons);
    expect(titles.find(l => l.title === 'Approval chains')!.id).not.toBe('les_3');
    expect(m.notes.join(' ')).toMatch(/not in this plan/);
  });

  it('removals only with the option', () => {
    const md = templateMarkdown(plan(), sections, meta).replace(/### Lesson: Routing[\s\S]*?(?=## Module: Approvals)/, '');
    const keep = mergeTemplate(plan(), parseTemplate(md, sections), { applyRemovals: false });
    expect(keep.doc.modules[0].lessons.map(l => l.id)).toEqual(['les_1', 'les_2']);
    const drop = mergeTemplate(plan(), parseTemplate(md, sections), { applyRemovals: true });
    expect(drop.doc.modules[0].lessons.map(l => l.id)).toEqual(['les_1']);
  });

  it('reads an older version with a note and refuses a newer or unknown one (D8, D11)', () => {
    const old = templateMarkdown(plan(), [], meta);
    const p = parseTemplate(old, sections);
    expect(p.version).toBe(1);
    expect(p.notes[0]).toMatch(/version 1/);
    const m = mergeTemplate(plan(), p, { applyRemovals: true });
    expect(m.doc.custom).toEqual({ rubric: 'Pass at 80 percent' }); // the newer section keeps its value
    expect(parseTemplate(old.replace('Template version: 1', 'Template version: 9'), sections).refused).toMatch(/newer/);
    expect(parseTemplate(old.replace('Template version: 1', 'Template version: abc'), sections).refused).toMatch(/not one this site knows/);
    expect(parseTemplate('# hello\nsome text', sections).refused).toMatch(/not a discovery template/);
  });

  it('collects extra sections with name, reason and content (D12)', () => {
    const md = templateMarkdown(plan(), sections, meta) + '\n### Extra: Key terms\nReason: Learners keep mixing these up\nFit: the glossary\n- Redline: a marked-up draft\n- Clause: one part of a contract\n\n### Extra: No reason\nSome text\n';
    const p = parseTemplate(md, sections);
    expect(p.extras).toHaveLength(1);
    expect(p.extras[0]).toMatchObject({ name: 'Key terms', reason: 'Learners keep mixing these up', fit: 'the glossary' });
    expect(p.missing.join(' ')).toMatch(/Reason:/);
  });

  it('works out a fit report and applies a decision (D14)', () => {
    const e = { name: 'Key terms', reason: 'mixing up', fit: '', content: '- Redline: a marked-up draft\n- CLM: duplicate' };
    const f = fitReport(e);
    expect(f.field).toBe('glossary');
    expect(f.suggested).toBe('map');
    expect(f.options.map(o => o.choice)).toEqual(['map', 'note', 'link', 'section', 'dismiss']);
    const r = applyExtraChoice(plan(), e, 'map', { field: 'glossary' });
    expect('doc' in r && r.doc.glossary.map(g => g.term)).toEqual(['CLM', 'Redline']);
    const n = applyExtraChoice(plan(), e, 'note', {});
    expect('doc' in n && n.doc.notes.at(-1)!.title).toBe('Key terms');
    expect(applyExtraChoice(plan(), e, 'link', { url: 'javascript:alert(1)' })).toHaveProperty('error');
    const s = applyExtraChoice(plan(), { ...e, content: 'Long' }, 'section', { sectionKey: 'key_terms' });
    expect('doc' in s && s.doc.custom).toEqual({ rubric: 'Pass at 80 percent', key_terms: 'Long' });
    expect(fitReport({ name: 'Mascot', reason: 'fun', fit: '', content: 'A friendly owl' }).field).toBeNull();
    expect(sectionKey('Grading rubric!')).toBe('grading_rubric');
    expect(sectionKey('2024 plan')).toBe('s_2024_plan');
  });

  it('changes to the custom sections show in the diff', () => {
    const a = plan(); const b = { ...plan(), custom: { rubric: 'Pass at 70 percent' } };
    const ch = diffDocs(a, b);
    expect(ch).toHaveLength(1);
    expect(ch[0].label).toMatch(/rubric/);
  });
});

describe('discovery template limits', () => {
  it('reads a very long line as text quickly', () => {
    const md = templateMarkdown(plan(), sections, meta).replace('Teaches', `# ${'a '.repeat(200_000)}x\nTeaches`);
    const t = Date.now();
    parseTemplate(md, sections);
    expect(Date.now() - t).toBeLessThan(2000);
  });
});

describe('custom sections in an approved change', () => {
  it('applies an added, changed and cleared section, and spots a conflict', async () => {
    const { applyChanges } = await import('../../functions/api/admin/academy/_planChange');
    const a = plan();
    const b = { ...plan(), custom: { rubric: 'Pass at 70 percent', faq: 'Two questions' } };
    const r = applyChanges(a, diffDocs(a, b));
    expect(r.conflicts).toEqual([]);
    expect(r.doc.custom).toEqual({ rubric: 'Pass at 70 percent', faq: 'Two questions' });
    const cleared = applyChanges(a, diffDocs(a, { ...plan(), custom: undefined }));
    expect(cleared.doc.custom).toBeUndefined();
    const edited = { ...plan(), custom: { rubric: 'Edited meanwhile' } };
    expect(applyChanges(edited, diffDocs(a, b)).conflicts.map(c => c.label)).toEqual(['Section "rubric"']);
  });
});
