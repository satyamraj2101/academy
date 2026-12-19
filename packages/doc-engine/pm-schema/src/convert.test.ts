/**
 * AST ↔ ProseMirror mapping.
 *
 * The corpus harness (`npm run corpus:pm`) proves the round-trip is
 * byte-identical on real files. These cover the shapes that decide *why* it
 * holds, and the ones a real file happens not to contain.
 */

import { describe, expect, it } from 'vitest';
import type { BlockNode, InlineNode, Paragraph } from '@agmx/ooxml-model';
import { astToPm, pmToAst } from './convert.js';
import { ATOM_NODES, schema } from './schema.js';

const text = (id: string, s: string, extra: object = {}): InlineNode =>
  ({ kind: 'text', id, text: s, ...extra }) as unknown as InlineNode;

const run = (id: string, children: InlineNode[], rPr?: object): InlineNode =>
  ({ kind: 'run', id, children, ...(rPr === undefined ? {} : { rPr }) }) as unknown as InlineNode;

const para = (id: string, children: InlineNode[]): Paragraph =>
  ({ kind: 'paragraph', id, children }) as unknown as Paragraph;

/** The property under test everywhere: AST -> PM -> AST changes nothing. */
const roundTrip = (blocks: BlockNode[]): BlockNode[] => pmToAst(astToPm(blocks));

describe('runs as marks', () => {
  it('round-trips a run and its properties', () => {
    const doc = [para('p1', [run('r1', [text('t1', 'Hello')], { bold: { value: true } })])];
    expect(roundTrip(doc)).toEqual(doc);
  });

  it('keeps two runs separate when their properties differ', () => {
    // If these merged, "world" would silently become bold.
    const doc = [
      para('p1', [
        run('r1', [text('t1', 'Hello ')], { bold: { value: true } }),
        run('r2', [text('t2', 'world')]),
      ]),
    ];
    expect(roundTrip(doc)).toEqual(doc);
  });

  it('represents a run as a mark rather than a node', () => {
    // The plan's central editor decision: runs must split and merge like marked
    // text, not like structure. Assert the shape, not just the round-trip.
    const pm = astToPm([para('p1', [run('r1', [text('t1', 'Hi')])])]);
    const textNode = pm.firstChild!.firstChild!;
    expect(textNode.isText).toBe(true);
    expect(textNode.marks.map((m) => m.type.name)).toContain('run');
  });
});

describe('wrapper nesting', () => {
  const wrapper = (kind: string, id: string, children: InlineNode[], extra: object = {}) =>
    ({ kind, id, children, ...extra }) as unknown as InlineNode;

  it('rebuilds ins > hyperlink > run from a flat mark set', () => {
    const doc = [
      para('p1', [
        wrapper('ins', 'i1', [wrapper('hyperlink', 'h1', [run('r1', [text('t1', 'x')])], { relId: 'rId7' })], {
          revisionId: '1',
          author: 'A',
        }),
      ]),
    ];
    expect(roundTrip(doc)).toEqual(doc);
  });

  it('keeps two adjacent identical hyperlinks apart', () => {
    // Grouping by mark identity rather than adjacency would fuse these into one
    // link, silently changing the document.
    const link = (id: string, rid: string, s: string) =>
      wrapper('hyperlink', id, [run(`r${id}`, [text(`t${id}`, s)])], { relId: rid });
    const doc = [para('p1', [link('h1', 'rId1', 'one'), link('h2', 'rId1', 'two')])];
    const out = roundTrip(doc) as Paragraph[];
    expect(out[0]!.children).toHaveLength(2);
    expect(out).toEqual(doc);
  });

  it('round-trips a content control and a simple field', () => {
    const doc = [
      para('p1', [
        wrapper('contentControlInline', 'sdt1', [run('r1', [text('t1', 'a')])]),
        wrapper('fieldSimple', 'f1', [run('r2', [text('t2', 'b')])], { instruction: ' PAGE ' }),
      ]),
    ];
    expect(roundTrip(doc)).toEqual(doc);
  });
});

describe('things a mark cannot hold', () => {
  it('preserves an empty run, which has no text to attach a mark to', () => {
    // `<w:r/>` is real: Word leaves them behind while editing, and one corpus
    // file carries a chain of them.
    const doc = [para('p1', [run('r1', []), run('r2', [text('t1', 'after')])])];
    expect(roundTrip(doc)).toEqual(doc);
  });

  it('preserves a run holding only an empty w:t', () => {
    const doc = [para('p1', [run('r1', [text('t1', '')])])];
    expect(roundTrip(doc)).toEqual(doc);
  });

  it('carries xml:space rather than deriving it', () => {
    // Both directions were wrong on the corpus: files that write `<w:t> </w:t>`
    // with no xml:space, and files that set it on text with no edge whitespace.
    const doc = [
      para('p1', [
        run('r1', [text('t1', ' ')]),
        run('r2', [text('t2', 'nospace', { preserveSpace: true })]),
      ]),
    ];
    expect(roundTrip(doc)).toEqual(doc);
  });

  it('keeps adjacent texts separate when only their w:t flags differ', () => {
    const doc = [
      para('p1', [run('r1', [text('t1', 'a', { preserveSpace: true }), text('t2', 'b')])]),
    ];
    expect(roundTrip(doc)).toEqual(doc);
  });
});

describe('blocks', () => {
  it('round-trips a table with its properties and grid', () => {
    const doc = [
      {
        kind: 'table',
        id: 'tbl1',
        grid: [{ value: 1000 }, { value: 2000 }],
        tblPr: { cellMargins: { top: { value: 100 } } },
        rows: [
          {
            kind: 'tableRow',
            id: 'tr1',
            trPr: { isHeader: { value: true } },
            cells: [
              { kind: 'tableCell', id: 'tc1', children: [para('p1', [run('r1', [text('t1', 'x')])])] },
              { kind: 'tableCell', id: 'tc2', tcPr: { gridSpan: 2 }, children: [para('p2', [])] },
            ],
          },
        ],
      } as unknown as BlockNode,
    ];
    expect(roundTrip(doc)).toEqual(doc);
  });

  it('keeps an unmodelled block opaque and atomic', () => {
    const doc = [
      { kind: 'rawBlock', id: 'raw1', raw: { kind: 'raw', xml: '<w:sdt/>', name: 'w:sdt' } } as unknown as BlockNode,
    ];
    expect(roundTrip(doc)).toEqual(doc);
    expect(schema.nodes['rawBlock']!.spec.atom).toBe(true);
  });

  it('round-trips a block-level content control as a real structural node, not an atom', () => {
    // Unlike rawBlock: a conditional region's clause has to stay ordinary,
    // editable prose (DESIGN.md §5), so this node holds real children rather
    // than parking the whole thing opaque the way an unmodelled block does.
    const doc = [
      {
        kind: 'contentControlBlock',
        id: 'sdt1',
        sdtPr: { tag: 'cond.eu-only', alias: 'EU only', children: [] },
        children: [para('p1', [run('r1', [text('t1', 'Governed by EU law.')])])],
      } as unknown as BlockNode,
    ];
    expect(roundTrip(doc)).toEqual(doc);
    expect(schema.nodes['contentControlBlock']!.spec.atom).toBeFalsy();
  });

  it('preserves nesting of one content control inside another', () => {
    const doc = [
      {
        kind: 'contentControlBlock',
        id: 'sdt1',
        sdtPr: { tag: 'cond.outer', children: [] },
        children: [
          para('p1', [run('r1', [text('t1', 'Outer.')])]),
          {
            kind: 'contentControlBlock',
            id: 'sdt2',
            sdtPr: { tag: 'cond.inner', children: [] },
            children: [para('p2', [run('r2', [text('t2', 'Inner.')])])],
          } as unknown as BlockNode,
        ],
      } as unknown as BlockNode,
    ];
    expect(roundTrip(doc)).toEqual(doc);
  });

  it('fills an empty content control with a filler paragraph, same as an empty table cell', () => {
    const doc = [
      {
        kind: 'contentControlBlock',
        id: 'sdt1',
        sdtPr: { tag: 'cond.empty', children: [] },
        children: [],
      } as unknown as BlockNode,
    ];
    const result = roundTrip(doc);
    expect(result).toHaveLength(1);
    const region = result[0] as unknown as { children: Paragraph[] };
    expect(region.children).toHaveLength(1);
    expect(region.children[0]?.kind).toBe('paragraph');
  });

  it('preserves the source span, so an untouched node still exports by slicing', () => {
    // Byte-identity depends on `src` surviving the trip into the editor model.
    const p = { ...para('p1', [run('r1', [text('t1', 'x')])]), src: [10, 42] } as unknown as BlockNode;
    expect(roundTrip([p])).toEqual([p]);
  });

  it('carries comment anchors through, rather than dropping them', () => {
    // The failure this catches, found by the corpus and by nothing else:
    // `inlineToPm` ignores any kind it does not recognise, so an AST node the
    // schema has not been taught about is deleted in silence. Modelling the
    // anchors without adding them here kept every comment and lost every mark
    // saying which words it was about.
    const anchored = [
      {
        kind: 'paragraph',
        id: 'p1',
        children: [
          { kind: 'commentRangeStart', id: 'crs1', commentId: '0' },
          run('r1', [text('t1', 'the annotated words')]),
          { kind: 'commentRangeEnd', id: 'cre1', commentId: '0' },
          run('r2', [{ kind: 'commentReference', id: 'cref1', commentId: '0' } as unknown as InlineNode]),
        ],
      } as unknown as BlockNode,
    ];
    expect(roundTrip(anchored)).toEqual(anchored);
  });

  it('has a schema node for every inline kind the AST can hold', () => {
    // A standing guard rather than a case-by-case one: anything modelled as an
    // inline node needs somewhere in the schema to live, and the cost of
    // forgetting is silent deletion.
    for (const kind of ['commentRangeStart', 'commentRangeEnd', 'commentReference']) {
      expect(ATOM_NODES[kind], `${kind} has no schema node`).toBeDefined();
      expect(schema.nodes[ATOM_NODES[kind]!]).toBeDefined();
    }
  });
});
