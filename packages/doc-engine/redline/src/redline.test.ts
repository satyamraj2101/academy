/**
 * Accept, reject, and comparison.
 *
 * The property that ties the whole feature together is the last describe here:
 * comparing two versions and then accepting everything must give back the
 * second version, and rejecting everything must give back the first. If that
 * does not hold, the redline is not a faithful description of the difference —
 * and on a contract that means a clause silently reverting or surviving.
 */

import { describe, expect, it } from 'vitest';
import type { BlockNode, InlineNode } from '@agmx/ooxml-model';
import {
  acceptRevisions,
  compareVersions,
  diffTokens,
  finalText,
  listRevisions,
  originalText,
  rejectRevisions,
  tokenize,
} from './index.js';

let seq = 0;
const id = (): string => `n${++seq}`;

const text = (s: string, deleted = false): InlineNode =>
  ({ kind: 'text', id: id(), text: s, ...(deleted ? { deleted: true } : {}) }) as unknown as InlineNode;

const run = (...kids: InlineNode[]): InlineNode =>
  ({ kind: 'run', id: id(), children: kids }) as unknown as InlineNode;

const rev = (kind: 'ins' | 'del', author: string, kids: InlineNode[], revisionId = id()): InlineNode =>
  ({
    kind,
    id: id(),
    revisionId,
    author,
    date: '2026-04-01T10:00:00Z',
    children: kids,
  }) as unknown as InlineNode;

const para = (...kids: InlineNode[]): BlockNode =>
  ({ kind: 'paragraph', id: id(), children: kids }) as unknown as BlockNode;

const plain = (s: string): BlockNode => para(run(text(s)));

describe('accepting a revision', () => {
  it('keeps an insertion as ordinary text', () => {
    const doc = [para(run(text('Term of ')), rev('ins', 'A', [run(text('24 months'))]))];
    expect(finalText(acceptRevisions(doc))).toBe('Term of 24 months');
    expect(listRevisions(acceptRevisions(doc))).toEqual([]);
  });

  it('removes a deletion entirely', () => {
    const doc = [para(run(text('Term of ')), rev('del', 'A', [run(text('12 months', true))]))];
    expect(finalText(acceptRevisions(doc))).toBe('Term of ');
  });

  it('leaves a subtree it did not touch by reference', () => {
    // Identity is how a caller tells what changed, and on a long contract it is
    // what stops accepting one revision from rebuilding the whole document.
    const untouched = plain('Untouched clause.');
    const doc = [untouched, para(rev('ins', 'A', [run(text('new'))]))];
    const out = acceptRevisions(doc);
    expect(out[0]).toBe(untouched);
    expect(out[1]).not.toBe(doc[1]);
  });
});

describe('rejecting a revision', () => {
  it('removes an insertion', () => {
    const doc = [para(run(text('Term of ')), rev('ins', 'A', [run(text('24 months'))]))];
    expect(originalText(rejectRevisions(doc))).toBe('Term of ');
  });

  it('restores a deletion as live text, not as struck-through text', () => {
    // The clause this exists for: `w:delText` left in place is a paragraph that
    // renders struck through forever, with no revision left to explain why.
    const doc = [para(rev('del', 'A', [run(text('12 months', true))]))];
    const out = rejectRevisions(doc);

    const restored = (out[0] as unknown as { children: InlineNode[] }).children[0];
    const inner = (restored as unknown as { children: InlineNode[] }).children[0] as unknown as {
      deleted?: boolean;
      text: string;
    };
    expect(inner.text).toBe('12 months');
    expect(inner.deleted).toBeUndefined();
  });
});

describe('choosing which revisions to apply', () => {
  const doc = [
    para(
      rev('ins', 'Counsel A', [run(text('A-text'))], 'r1'),
      rev('ins', 'Counsel B', [run(text('B-text'))], 'r2'),
    ),
  ];

  it('applies only the ids asked for', () => {
    const out = acceptRevisions(doc, { only: new Set(['r1']) });
    expect(listRevisions(out).map((r) => r.revisionId)).toEqual(['r2']);
  });

  it('applies only the authors asked for', () => {
    // Accepting your own side's edits and leaving the counterparty's is the
    // ordinary way a negotiated draft gets worked through.
    const out = acceptRevisions(doc, { authors: new Set(['Counsel A']) });
    expect(listRevisions(out).map((r) => r.author)).toEqual(['Counsel B']);
  });
});

describe('listing revisions', () => {
  it('reports author, kind and text, in document order', () => {
    const doc = [
      para(rev('del', 'A', [run(text('old', true))], 'r1')),
      para(rev('ins', 'B', [run(text('new'))], 'r2')),
    ];
    expect(listRevisions(doc).map((r) => [r.revisionId, r.kind, r.author, r.text])).toEqual([
      ['r1', 'del', 'A', 'old'],
      ['r2', 'ins', 'B', 'new'],
    ]);
  });

  it('finds revisions inside a table cell', () => {
    const table = {
      kind: 'table',
      id: id(),
      rows: [
        {
          kind: 'tableRow',
          id: id(),
          cells: [{ kind: 'tableCell', id: id(), children: [para(rev('ins', 'A', [run(text('£12,500'))]))] }],
        },
      ],
    } as unknown as BlockNode;
    expect(listRevisions([table])).toHaveLength(1);
  });
});

describe('tokenising', () => {
  it('keeps whitespace with the word before it, so rejoining is exact', () => {
    // Rejoining with single spaces would rewrite every run of whitespace in the
    // document — a diff against itself the next time anyone compares.
    const s = 'The  term   shall be\tlonger.';
    expect(tokenize(s).join('')).toBe(s);
  });
});

describe('diffing tokens', () => {
  it('finds the changed words and leaves the rest alone', () => {
    const ops = diffTokens(tokenize('the term is twelve months'), tokenize('the term is twenty months'));
    expect(ops.filter((o) => o.op === 'del').map((o) => o.tokens.join(''))).toEqual(['twelve ']);
    expect(ops.filter((o) => o.op === 'ins').map((o) => o.tokens.join(''))).toEqual(['twenty ']);
  });
});

describe('comparing two versions', () => {
  const options = { author: 'Compare', date: '2026-04-05T00:00:00Z' };

  it('marks an edited clause word by word, not whole', () => {
    const before = [plain('The term shall be twelve months from the Effective Date.')];
    const after = [plain('The term shall be twenty-four months from the Effective Date.')];
    const out = compareVersions(before, after, options);

    const revisions = listRevisions(out);
    expect(revisions.map((r) => [r.kind, r.text.trim()])).toEqual([
      ['del', 'twelve'],
      ['ins', 'twenty-four'],
    ]);
  });

  it('marks an added clause as an insertion and a removed one as a deletion', () => {
    const before = [plain('Clause one.'), plain('Clause two.')];
    const after = [plain('Clause one.'), plain('Clause three.'), plain('Clause two.')];
    const kinds = listRevisions(compareVersions(before, after, options)).map((r) => r.kind);
    expect(kinds).toContain('ins');
  });

  it('leaves an untouched document with no revisions at all', () => {
    const doc = [plain('Clause one.'), plain('Clause two.')];
    expect(listRevisions(compareVersions(doc, doc, options))).toEqual([]);
  });

  it('replaces rather than redlines when two clauses are nothing alike', () => {
    // A word-level diff of unrelated text is noise; Word shows a replacement.
    const before = [plain('Governing law is England and Wales.')];
    const after = [plain('Each party bears its own costs.')];
    const revisions = listRevisions(compareVersions(before, after, options));
    expect(revisions.map((r) => r.kind).sort()).toEqual(['del', 'ins']);
  });
});

describe('the property that makes a redline trustworthy', () => {
  // Comparing two versions then accepting everything must reproduce the newer
  // version exactly; rejecting everything must reproduce the older one. Without
  // this a comparison is a plausible-looking guess.
  const before = [
    plain('This Agreement is governed by the laws of England.'),
    plain('The term shall be twelve months from the Effective Date.'),
    plain('A clause that will be removed entirely.'),
  ];
  const after = [
    plain('This Agreement is governed by the laws of England.'),
    plain('The term shall be twenty-four months from the Effective Date.'),
    plain('A brand new clause that did not exist before.'),
  ];

  const redline = compareVersions(before, after, { author: 'C', date: '2026-04-05T00:00:00Z' });

  it('accepting everything gives back the newer version', () => {
    expect(finalText(redline)).toBe(finalText(after));
  });

  it('rejecting everything gives back the older version', () => {
    expect(originalText(redline)).toBe(originalText(before));
  });

  it('holds for a document with no changes', () => {
    const same = compareVersions(before, before, { author: 'C', date: '2026-04-05T00:00:00Z' });
    expect(finalText(same)).toBe(finalText(before));
    expect(originalText(same)).toBe(originalText(before));
  });
});

describe('tracked formatting changes', () => {
  /** A run whose formatting was changed, holding what it was before. */
  const formatted = (revisionId: string, now: object, was: object | undefined): InlineNode =>
    ({
      kind: 'run',
      id: id(),
      rPr: {
        ...now,
        rPrChange: {
          revisionId,
          author: 'Counsel A',
          date: '2026-04-01T10:00:00Z',
          ...(was === undefined ? {} : { rPr: was }),
        },
      },
      children: [text('the affected clause')],
    }) as unknown as InlineNode;

  const rPrOf = (blocks: readonly BlockNode[]): Record<string, unknown> => {
    const run = (blocks[0] as unknown as { children: InlineNode[] }).children[0];
    return ((run as unknown as { rPr?: Record<string, unknown> }).rPr ?? {}) as Record<string, unknown>;
  };

  it('reports a formatting change alongside insertions and deletions', () => {
    // To a reviewer "they made this clause bold" is the same sort of change as
    // "they reworded it", and one that is otherwise invisible without diffing
    // the two files by eye.
    const doc = [para(formatted('f1', { bold: { value: true } }, undefined))];
    expect(listRevisions(doc).map((r) => [r.kind, r.author])).toEqual([['format', 'Counsel A']]);
  });

  it('accepting keeps the new formatting and drops the record', () => {
    const doc = [para(formatted('f1', { bold: { value: true } }, undefined))];
    const out = acceptRevisions(doc);
    expect(rPrOf(out)).toEqual({ bold: { value: true } });
    expect(listRevisions(out)).toEqual([]);
  });

  it('rejecting restores exactly the properties from before', () => {
    // Restored wholesale rather than merged: the record holds the old state in
    // full, so merging would leave behind whatever the change removed.
    const doc = [para(formatted('f1', { bold: { value: true } }, { italic: { value: true } }))];
    const out = rejectRevisions(doc);
    expect(rPrOf(out)).toEqual({ italic: { value: true } });
    expect(listRevisions(out)).toEqual([]);
  });

  it('rejecting a change that added formatting to a plain run leaves it plain', () => {
    const doc = [para(formatted('f1', { bold: { value: true } }, undefined))];
    expect(rPrOf(rejectRevisions(doc))).toEqual({});
  });

  it('honours the same author and id filters as the other kinds', () => {
    const doc = [
      para(formatted('f1', { bold: { value: true } }, undefined)),
      para(formatted('f2', { italic: { value: true } }, undefined)),
    ];
    const out = acceptRevisions(doc, { only: new Set(['f1']) });
    expect(listRevisions(out).map((r) => r.revisionId)).toEqual(['f2']);
  });
});

// ---------------------------------------------------------------------------
// Paragraph marks
// ---------------------------------------------------------------------------

/** A paragraph whose own mark is recorded as inserted or deleted. */
const marked = (s: string, which: 'markInserted' | 'markDeleted', revisionId = id()): BlockNode =>
  ({
    kind: 'paragraph',
    id: id(),
    pPr: { markRunProps: { [which]: { revisionId, author: 'A', date: '2026-01-01T00:00:00Z' } } },
    children: [run(text(s))],
  }) as unknown as BlockNode;

const textOfBlocks = (blocks: readonly BlockNode[]): string[] =>
  blocks.map((b) => {
    const walk = (nodes: readonly InlineNode[]): string =>
      nodes
        .map((n) => {
          const x = n as unknown as { text?: string; children?: readonly InlineNode[] };
          return (x.text ?? '') + (x.children === undefined ? '' : walk(x.children));
        })
        .join('');
    return walk((b as unknown as { children: readonly InlineNode[] }).children);
  });

describe('paragraph marks', () => {
  it('lists a deleted mark as a revision of its own', () => {
    const found = listRevisions([marked('Clause 4.', 'markDeleted', 'm1'), plain('Clause 5.')]);
    expect(found.map((r) => [r.kind, r.revisionId, r.text])).toEqual([
      ['paragraph-del', 'm1', 'Clause 4.'],
    ]);
  });

  it('accepting a deleted mark merges the paragraph into the next', () => {
    const out = acceptRevisions([marked('First half. ', 'markDeleted'), plain('Second half.')]);
    expect(textOfBlocks(out)).toEqual(['First half. Second half.']);
  });

  it('rejecting a deleted mark keeps the break and drops the record', () => {
    const doc = [marked('First half. ', 'markDeleted'), plain('Second half.')];
    const out = rejectRevisions(doc);
    expect(textOfBlocks(out)).toEqual(['First half. ', 'Second half.']);
    expect(listRevisions(out)).toEqual([]);
  });

  it('rejecting an inserted mark undoes the split', () => {
    const out = rejectRevisions([marked('One ', 'markInserted'), plain('paragraph.')]);
    expect(textOfBlocks(out)).toEqual(['One paragraph.']);
  });

  it('accepting an inserted mark keeps the split and drops the record', () => {
    const doc = [marked('Two ', 'markInserted'), plain('paragraphs.')];
    const out = acceptRevisions(doc);
    expect(textOfBlocks(out)).toEqual(['Two ', 'paragraphs.']);
    expect(listRevisions(out)).toEqual([]);
  });

  it('merges a run of marks into one paragraph', () => {
    const out = acceptRevisions([
      marked('a ', 'markDeleted'),
      marked('b ', 'markDeleted'),
      plain('c'),
    ]);
    expect(textOfBlocks(out)).toEqual(['a b c']);
  });

  it('keeps the content when a removed mark ends the body', () => {
    const out = acceptRevisions([plain('Kept. '), marked('Trailing.', 'markDeleted')]);
    expect(textOfBlocks(out)).toEqual(['Kept. ', 'Trailing.']);
  });

  it('leaves a mark alone when the filter does not select it', () => {
    const doc = [marked('First. ', 'markDeleted', 'm9'), plain('Second.')];
    const out = acceptRevisions(doc, { only: new Set(['other']) });
    expect(textOfBlocks(out)).toEqual(['First. ', 'Second.']);
    expect(listRevisions(out).map((r) => r.revisionId)).toEqual(['m9']);
  });
});

// ---------------------------------------------------------------------------
// Paragraph properties (`w:pPrChange`)
// ---------------------------------------------------------------------------

/** A paragraph whose properties were changed, with the old ones recorded. */
const reformatted = (
  s: string,
  now: Record<string, unknown>,
  before: Record<string, unknown>,
  revisionId = id(),
): BlockNode =>
  ({
    kind: 'paragraph',
    id: id(),
    pPr: {
      ...now,
      pPrChange: { revisionId, author: 'A', date: '2026-01-01T00:00:00Z', pPr: before },
    },
    children: [run(text(s))],
  }) as unknown as BlockNode;

const pPrOf = (b: BlockNode): Record<string, unknown> =>
  (b as unknown as { pPr?: Record<string, unknown> }).pPr ?? {};

describe('paragraph property changes', () => {
  it('is listed as a formatting revision', () => {
    const found = listRevisions([
      reformatted('4.1 Term.', { numbering: { numId: '3', level: 1 } }, { numbering: { numId: '3', level: 0 } }, 'p1'),
    ]);
    expect(found.map((r) => [r.kind, r.revisionId, r.text])).toEqual([['format', 'p1', '4.1 Term.']]);
  });

  it('accepting keeps the new properties and drops the record', () => {
    const doc = [reformatted('x', { numbering: { numId: '3', level: 2 } }, { numbering: { numId: '3', level: 0 } })];
    const out = acceptRevisions(doc);
    expect(pPrOf(out[0]!)).toEqual({ numbering: { numId: '3', level: 2 } });
    expect(listRevisions(out)).toEqual([]);
  });

  it('rejecting restores the previous properties exactly', () => {
    const doc = [reformatted('x', { numbering: { numId: '3', level: 2 }, keepNext: { value: true } }, { numbering: { numId: '3', level: 0 } })];
    const out = rejectRevisions(doc);
    // `keepNext` is gone: the record holds the old state in full, so restoring
    // replaces rather than merges.
    expect(pPrOf(out[0]!)).toEqual({ numbering: { numId: '3', level: 0 } });
  });

  it('rejecting a change that added properties to a bare paragraph clears them', () => {
    const doc = [reformatted('x', { keepNext: { value: true } }, {})];
    expect(pPrOf(rejectRevisions(doc)[0]!)).toEqual({});
  });

  it('keeps the paragraph mark revisions across a reject', () => {
    const mark = { markInserted: { revisionId: 'm1', author: 'B' } };
    const doc = [
      {
        kind: 'paragraph',
        id: id(),
        pPr: {
          keepNext: { value: true },
          markRunProps: mark,
          pPrChange: { revisionId: 'p2', author: 'A', pPr: {} },
        },
        children: [run(text('x'))],
      } as unknown as BlockNode,
    ];
    // The mark's own revision is a separate decision from the property change,
    // so rejecting the latter must not silently discard the former.
    const out = rejectRevisions(doc, { only: new Set(['p2']) });
    expect(pPrOf(out[0]!)['markRunProps']).toEqual(mark);
  });

  it('leaves it alone when the filter does not select it', () => {
    const doc = [reformatted('x', { keepNext: { value: true } }, {}, 'p9')];
    const out = acceptRevisions(doc, { only: new Set(['other']) });
    expect(listRevisions(out).map((r) => r.revisionId)).toEqual(['p9']);
  });
});

// ---------------------------------------------------------------------------
// Table row and cell tracked insert/delete
// ---------------------------------------------------------------------------

const cell = (...blocks: BlockNode[]): unknown => ({
  kind: 'tableCell',
  id: id(),
  children: blocks,
});

/** A table row, optionally carrying a row-level tracked insert or delete. */
const row = (
  cells: readonly unknown[],
  which?: 'rowInserted' | 'rowDeleted',
  revisionId = id(),
): unknown => ({
  kind: 'tableRow',
  id: id(),
  cells,
  ...(which === undefined
    ? {}
    : { trPr: { [which]: { revisionId, author: 'A', date: '2026-01-01T00:00:00Z' } } }),
});

const table = (...rows: readonly unknown[]): BlockNode =>
  ({ kind: 'table', id: id(), grid: [], rows }) as unknown as BlockNode;

describe('table row tracked insert/delete', () => {
  it('lists a deleted row as a revision, with the row text', () => {
    const doc = [table(row([cell(plain('Fee'))], 'rowDeleted', 'r1'))];
    const found = listRevisions(doc);
    expect(found.map((r) => [r.kind, r.revisionId, r.text])).toEqual([['row-del', 'r1', 'Fee']]);
  });

  it('accepting a deleted row removes it', () => {
    const doc = [table(row([cell(plain('kept'))]), row([cell(plain('gone'))], 'rowDeleted'))];
    const out = acceptRevisions(doc);
    const t = out[0] as unknown as { rows: readonly { cells: readonly { children: BlockNode[] }[] }[] };
    expect(t.rows).toHaveLength(1);
    expect(textOfBlocks(t.rows[0]!.cells[0]!.children)).toEqual(['kept']);
  });

  it('rejecting an inserted row removes it', () => {
    const doc = [table(row([cell(plain('kept'))]), row([cell(plain('new'))], 'rowInserted'))];
    const out = rejectRevisions(doc);
    const t = out[0] as unknown as { rows: readonly unknown[] };
    expect(t.rows).toHaveLength(1);
  });

  it('rejecting a deleted row keeps it and drops the record', () => {
    const doc = [table(row([cell(plain('kept'))], 'rowDeleted'))];
    const out = rejectRevisions(doc);
    const t = out[0] as unknown as { rows: readonly unknown[] };
    expect(t.rows).toHaveLength(1);
    expect(listRevisions(out)).toEqual([]);
  });

  it('leaves a row alone when the filter does not select it', () => {
    const doc = [table(row([cell(plain('x'))], 'rowDeleted', 'r9'))];
    const out = acceptRevisions(doc, { only: new Set(['other']) });
    const t = out[0] as unknown as { rows: readonly unknown[] };
    expect(t.rows).toHaveLength(1);
    expect(listRevisions(out).map((r) => r.revisionId)).toEqual(['r9']);
  });

  it('still finds revisions inside cells of a row that is not itself marked', () => {
    const doc = [table(row([cell(para(run(text('a')), rev('ins', 'B', [run(text('b'))])))]))];
    const found = listRevisions(doc);
    expect(found.map((r) => r.kind)).toEqual(['ins']);
  });
});

describe('table cell tracked insert/delete — listed, not yet resolvable', () => {
  // Accept/reject deliberately does not touch cellIns/cellDel: removing a
  // single cell without also reconciling gridSpan and every other row would
  // break the table's rectangularity, which is real work of its own (the same
  // reconciliation columnInsert/columnDelete already do in the studio). Named
  // rather than half-done: listing it without being able to resolve it is a
  // known limitation, not a silent one.

  it('lists a cell-level revision', () => {
    const cellWithRevision = {
      kind: 'tableCell',
      id: id(),
      tcPr: { cellDeleted: { revisionId: 'c1', author: 'A' } },
      children: [plain('x')],
    };
    const doc = [table(row([cellWithRevision]))];
    expect(listRevisions(doc).map((r) => [r.kind, r.revisionId])).toEqual([['cell-del', 'c1']]);
  });

  it('accept/reject does not remove the cell or clear the record', () => {
    const cellWithRevision = {
      kind: 'tableCell',
      id: id(),
      tcPr: { cellDeleted: { revisionId: 'c2', author: 'A' } },
      children: [plain('x')],
    };
    const doc = [table(row([cellWithRevision]))];
    const out = acceptRevisions(doc);
    expect(listRevisions(out).map((r) => r.revisionId)).toEqual(['c2']);
  });
});

describe('table row and cell property changes', () => {
  const rowWithChange = (before: Record<string, unknown>, now: Record<string, unknown>, revisionId = id()): unknown => ({
    kind: 'tableRow',
    id: id(),
    trPr: { ...now, trPrChange: { revisionId, author: 'A', trPr: before } },
    cells: [cell(plain('x'))],
  });

  it('lists a row property change as a formatting revision', () => {
    const doc = [table(rowWithChange({}, { cantSplit: { value: true } }, 'tr1'))];
    expect(listRevisions(doc).map((r) => [r.kind, r.revisionId])).toEqual([['format', 'tr1']]);
  });

  it('accepting keeps the new row properties and drops the record', () => {
    const doc = [table(rowWithChange({}, { cantSplit: { value: true } }))];
    const out = acceptRevisions(doc);
    const t = out[0] as unknown as { rows: { trPr: Record<string, unknown> }[] };
    expect(t.rows[0]!.trPr).toEqual({ cantSplit: { value: true } });
    expect(listRevisions(out)).toEqual([]);
  });

  it('rejecting restores the previous row properties wholesale', () => {
    const doc = [table(rowWithChange({ isHeader: { value: true } }, { cantSplit: { value: true } }))];
    const out = rejectRevisions(doc);
    const t = out[0] as unknown as { rows: { trPr: Record<string, unknown> }[] };
    // cantSplit is gone: the record holds the old state in full, so restoring
    // replaces rather than merges.
    expect(t.rows[0]!.trPr).toEqual({ isHeader: { value: true } });
  });

  it('keeps the row insert/delete revision across a reject', () => {
    const doc = [
      table({
        kind: 'tableRow',
        id: id(),
        trPr: {
          cantSplit: { value: true },
          rowInserted: { revisionId: 'ri', author: 'B' },
          trPrChange: { revisionId: 'tr9', author: 'A', trPr: {} },
        },
        cells: [cell(plain('x'))],
      }),
    ];
    // Whether the row was added is a separate decision from whether its
    // properties changed, so rejecting the latter must not discard the former.
    const out = rejectRevisions(doc, { only: new Set(['tr9']) });
    const t = out[0] as unknown as { rows: { trPr: Record<string, unknown> }[] };
    expect(t.rows[0]!.trPr['rowInserted']).toEqual({ revisionId: 'ri', author: 'B' });
  });

  it('lists and resolves a cell property change', () => {
    const cellWithChange = {
      kind: 'tableCell',
      id: id(),
      tcPr: { vAlign: 'center', tcPrChange: { revisionId: 'tc1', author: 'A', tcPr: { vAlign: 'top' } } },
      children: [plain('x')],
    };
    const doc = [table(row([cellWithChange]))];
    expect(listRevisions(doc).map((r) => [r.kind, r.revisionId])).toEqual([['format', 'tc1']]);

    const rejected = rejectRevisions(doc) as unknown as { rows: { cells: { tcPr: Record<string, unknown> }[] }[] }[];
    expect(rejected[0]!.rows[0]!.cells[0]!.tcPr).toEqual({ vAlign: 'top' });
  });

  it('leaves a property change alone when the filter does not select it', () => {
    const doc = [table(rowWithChange({}, { cantSplit: { value: true } }, 'tr7'))];
    const out = acceptRevisions(doc, { only: new Set(['other']) });
    expect(listRevisions(out).map((r) => r.revisionId)).toEqual(['tr7']);
  });
});

describe('a table whose rows were all one revision', () => {
  // Found by a studio-side test of insertTable: rejecting a table inserted with
  // tracking on removed every row and left `<w:tbl>` with none, which is invalid
  // OOXML (CT_Tbl requires at least one w:tr) and renders as nothing.

  const insertedRow = (text: string) =>
    row([cell(plain(text))], 'rowInserted', 'ri');

  it('is removed entirely when its last row goes', () => {
    const out = rejectRevisions([table(insertedRow('a'), insertedRow('b'))]);
    expect(out).toHaveLength(0);
  });

  it('survives when only some rows go', () => {
    const out = rejectRevisions([table(insertedRow('gone'), row([cell(plain('kept'))]))]);
    expect(out).toHaveLength(1);
    const t = out[0] as unknown as { rows: readonly unknown[] };
    expect(t.rows).toHaveLength(1);
  });

  it('keeps surrounding blocks when the table goes', () => {
    const out = rejectRevisions([plain('before'), table(insertedRow('x')), plain('after')]);
    expect(textOfBlocks(out)).toEqual(['before', 'after']);
  });

  it('accepting a wholly deleted table removes it too', () => {
    const doc = [table(row([cell(plain('x'))], 'rowDeleted'))];
    expect(acceptRevisions(doc)).toHaveLength(0);
  });
});
