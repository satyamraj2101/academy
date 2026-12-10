import { describe, expect, it } from 'vitest';
import { distribute, mergeDocLessons, partsOf, splitDocLesson, splitMarkdown } from '../../functions/api/admin/academy/_restructure';
import { cleanDoc, newLesson, newModule, type DiscoveryDoc } from '../../functions/api/admin/academy/_discovery';
import { markHeadings, ooxmlText } from '../../functions/api/admin/academy/_extract';

const lesson = (id: string, o: object = {}) => ({ ...newLesson(), id, title: id, ...o });
const doc = (): DiscoveryDoc => ({
  ...(cleanDoc({}) as any).doc,
  modules: [
    { ...newModule(), id: 'm1', lessons: [lesson('a', { summary: 'A.', objectives: ['Do a', 'Same'], keyPoints: ['k1'], resourceIds: ['r1'] }), lesson('b', { summary: 'B.', objectives: ['same', 'Do b'], example: 'ex b', resourceIds: ['r2'] })] },
    { ...newModule(), id: 'm2', lessons: [lesson('c', { summary: 'C.' })] },
  ],
});

describe('merging and splitting outline lessons', () => {
  it('merges across modules into the target and drops nothing', () => {
    const d = mergeDocLessons(doc(), 'a', ['b', 'c'], 'All of it');
    expect(d.modules.map(m => m.lessons.map(l => l.id))).toEqual([['a'], []]);
    const a = d.modules[0].lessons[0];
    expect(a.title).toBe('All of it');
    expect(a.summary).toBe('A.\nB.\nC.');
    expect(a.objectives).toEqual(['Do a', 'Same', 'Do b']);
    expect(a.example).toBe('ex b');
    expect(a.resourceIds).toEqual(['r1', 'r2']);
  });

  it('does nothing without a second lesson', () => {
    const d = doc();
    expect(mergeDocLessons(d, 'a', ['nope'])).toBe(d);
  });

  it('splits a lesson, putting each line where it was sent', () => {
    const d = splitDocLesson(doc(), 'a', ['Second'], [0, 1], [1]);
    const [first, second] = d.modules[0].lessons;
    expect(d.modules[0].lessons).toHaveLength(3);
    expect(first.objectives).toEqual(['Do a']);
    expect(first.keyPoints).toEqual([]);
    expect(second.title).toBe('Second');
    expect(second.objectives).toEqual(['Same']);
    expect(second.keyPoints).toEqual(['k1']);
    expect(second.resourceIds).toEqual(['r1']);
  });
});

describe('dividing a real lesson', () => {
  const blocks = [
    { section_type: 'interactive_video', content: JSON.stringify({ videoId: 'v1', title: 'Intro' }), is_mandatory: 1 },
    { section_type: 'markdown', content: '# One\ntext\n```\n# not a heading\n```\n## Two\nmore\n## Three\nlast' },
  ];

  it('cuts text at headings but not inside code', () => {
    expect(splitMarkdown(blocks[1].content)).toHaveLength(3);
    expect(partsOf(blocks).map(p => p.label)).toEqual(['Video: Intro', 'One', 'Two', 'Three']);
  });

  it('gives each lesson its parts and joins text from the same block', () => {
    const [a, b] = distribute(blocks, [0, 0, 1, 1], 2);
    expect(a.map(x => x.section_type)).toEqual(['interactive_video', 'markdown']);
    expect(a[0].is_mandatory).toBe(1);
    expect(b).toHaveLength(1);
    expect(b[0].content).toBe('## Two\nmore\n\n## Three\nlast');
  });
});

describe('Word headings', () => {
  it('become # marks', () => {
    const xml = '<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t xml:space="preserve">Tokens</w:t></w:r></w:p><w:p><w:r><w:t>Body</w:t></w:r></w:p>';
    expect(ooxmlText(markHeadings(xml), 'w:p', 'w:t').split('\n').map(s => s.trim()).filter(Boolean)).toEqual(['## Tokens', 'Body']);
  });
});
