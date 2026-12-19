import { describe, expect, it } from 'vitest';
import type { BlockNode, InlineNode, Paragraph } from '@agmx/ooxml-model';
import { findDanglingReferences } from './references.js';
import { resolveDocument } from './resolve.js';
import type { ResolveInput } from './types.js';

let seq = 0;
const id = (p: string): string => `${p}${++seq}`;

const text = (s: string) => ({ kind: 'text' as const, id: id('t'), text: s });
const run = (s: string) => ({ kind: 'run' as const, id: id('r'), children: [text(s)] });
const para = (...children: InlineNode[]): Paragraph => ({ kind: 'paragraph', id: id('p'), children });

const bookmarkStart = (name: string): InlineNode => ({ kind: 'bookmarkStart', id: id('bms'), bookmarkId: id('bid'), name });
const bookmarkEnd = (): InlineNode => ({ kind: 'bookmarkEnd', id: id('bme'), bookmarkId: id('bid') });

/** `w:fldSimple` form of a REF field. */
const refFieldSimple = (target: string): InlineNode => ({
  kind: 'fieldSimple',
  id: id('fsm'),
  instruction: ` REF ${target} \\h `,
  children: [run('3')],
});

/** `w:fldChar` begin/instrText/separate/cached/end form of a REF field, as ordinary run content. */
const refFieldChar = (target: string): InlineNode => ({
  kind: 'run',
  id: id('r'),
  children: [
    { kind: 'fieldChar', id: id('fc'), charType: 'begin' },
    { kind: 'instrText', id: id('it'), text: ` REF ${target} \\h ` },
    { kind: 'fieldChar', id: id('fc'), charType: 'separate' },
    { kind: 'text', id: id('t'), text: '3' },
    { kind: 'fieldChar', id: id('fc'), charType: 'end' },
  ],
}) as unknown as InlineNode;

describe('findDanglingReferences', () => {
  it('finds nothing when every REF (w:fldSimple) target has a surviving bookmark', () => {
    const doc: BlockNode[] = [
      para(bookmarkStart('Ref12345'), run('Clause text.'), bookmarkEnd()),
      para(run('See clause '), refFieldSimple('Ref12345'), run('.')),
    ];
    expect(findDanglingReferences(doc)).toEqual([]);
  });

  it('flags a w:fldSimple REF whose bookmark is missing entirely', () => {
    const doc: BlockNode[] = [para(run('See clause '), refFieldSimple('Ref99999'), run('.'))];
    const issues = findDanglingReferences(doc);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ kind: 'dangling-reference', message: expect.stringContaining('Ref99999') });
  });

  it('finds nothing when every REF (w:fldChar) target has a surviving bookmark', () => {
    const doc: BlockNode[] = [
      para(bookmarkStart('Ref12345'), run('Clause text.'), bookmarkEnd()),
      para(run('See clause '), refFieldChar('Ref12345'), run('.')),
    ];
    expect(findDanglingReferences(doc)).toEqual([]);
  });

  it('flags a w:fldChar REF whose bookmark is missing (no w:separate present)', () => {
    const noSeparate: InlineNode = {
      kind: 'run',
      id: id('r'),
      children: [
        { kind: 'fieldChar', id: id('fc'), charType: 'begin' },
        { kind: 'instrText', id: id('it'), text: ' REF Ref77777 \\h ' },
        { kind: 'fieldChar', id: id('fc'), charType: 'end' },
      ],
    } as unknown as InlineNode;
    const doc: BlockNode[] = [para(run('See clause '), noSeparate)];
    const issues = findDanglingReferences(doc);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toContain('Ref77777');
  });

  it('does not flag PAGE/NUMPAGES fields — they do not target a bookmark', () => {
    const pageField: InlineNode = {
      kind: 'fieldSimple',
      id: id('fsm'),
      instruction: ' PAGE ',
      children: [run('1')],
    };
    expect(findDanglingReferences([para(pageField)])).toEqual([]);
  });

  it('finds a bookmark nested inside a content control and a table cell', () => {
    const table: BlockNode = {
      kind: 'table',
      id: id('tbl'),
      grid: [],
      rows: [
        {
          kind: 'tableRow',
          id: id('tr'),
          cells: [
            {
              kind: 'tableCell',
              id: id('tc'),
              children: [para(bookmarkStart('Ref55555'), run('In a cell.'), bookmarkEnd())],
            },
          ],
        },
      ],
    };
    const doc: BlockNode[] = [table, para(refFieldSimple('Ref55555'))];
    expect(findDanglingReferences(doc)).toEqual([]);
  });
});

describe('resolveDocument — dangling references after conditional exclusion', () => {
  it('is exactly the bug item 7 exists to catch: a bookmark excluded by a condition dangles a surviving REF', () => {
    const bookmarkedClause: Paragraph = para(bookmarkStart('Ref12345'), run('Clause text.'), bookmarkEnd());
    const conditionalRegion: BlockNode = {
      kind: 'contentControlBlock',
      id: id('sdt'),
      children: [bookmarkedClause],
      sdtPr: { children: [], tag: 'cond.optional' },
    };
    const referencingParagraph = para(run('See clause '), refFieldSimple('Ref12345'), run('.'));

    const input: ResolveInput = {
      values: {},
      fieldCatalog: { fields: [] },
      conditions: { 'cond.optional': 'false' },
    };

    const out = resolveDocument([conditionalRegion, referencingParagraph], input);
    expect(out.blocks).toHaveLength(1); // the bookmarked clause is gone
    expect(out.issues).toContainEqual(
      expect.objectContaining({ kind: 'dangling-reference', message: expect.stringContaining('Ref12345') }),
    );
  });

  it('reports no dangling reference when the condition keeps the bookmark', () => {
    const bookmarkedClause: Paragraph = para(bookmarkStart('Ref12345'), run('Clause text.'), bookmarkEnd());
    const conditionalRegion: BlockNode = {
      kind: 'contentControlBlock',
      id: id('sdt'),
      children: [bookmarkedClause],
      sdtPr: { children: [], tag: 'cond.optional' },
    };
    const referencingParagraph = para(run('See clause '), refFieldSimple('Ref12345'), run('.'));

    const out = resolveDocument([conditionalRegion, referencingParagraph], {
      values: {},
      fieldCatalog: { fields: [] },
      conditions: { 'cond.optional': 'true' },
    });
    expect(out.issues.filter((i) => i.kind === 'dangling-reference')).toHaveLength(0);
  });
});
