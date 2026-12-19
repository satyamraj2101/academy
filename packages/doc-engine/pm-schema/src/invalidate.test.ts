/**
 * Clearing source spans on edit.
 *
 * The failure these guard against is silent and total: a node whose content
 * changed but whose `src` survived is exported by slicing its original bytes,
 * so the edit simply does not appear in the saved file. Every case here is
 * therefore two assertions — the changed path lost its span, and the untouched
 * part kept one — because clearing everything would "pass" the first alone
 * while destroying the byte-identity the whole engine is built on.
 */

import { describe, expect, it } from 'vitest';
import type { BlockNode, InlineNode, Paragraph } from '@agmx/ooxml-model';
import { Fragment, type Node as PMNode } from 'prosemirror-model';
import { astToPm, pmToAst } from './convert.js';
import { invalidateSrc } from './invalidate.js';
import { schema } from './schema.js';

const span = (a: number, b: number) => [a, b] as unknown as readonly [number, number];

const text = (id: string, s: string, src?: readonly [number, number]): InlineNode =>
  ({ kind: 'text', id, text: s, ...(src === undefined ? {} : { src }) }) as unknown as InlineNode;

const run = (id: string, children: InlineNode[], src?: readonly [number, number]): InlineNode =>
  ({ kind: 'run', id, children, ...(src === undefined ? {} : { src }) }) as unknown as InlineNode;

const para = (id: string, children: InlineNode[], src?: readonly [number, number]): Paragraph =>
  ({ kind: 'paragraph', id, children, ...(src === undefined ? {} : { src }) }) as unknown as Paragraph;

/** Every `src` still present anywhere in an AST, keyed by the node's id. */
function spansById(blocks: readonly BlockNode[]): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  const visit = (node: unknown): void => {
    if (node === null || typeof node !== 'object') return;
    const n = node as Record<string, unknown>;
    if (typeof n['id'] === 'string' && n['kind'] !== undefined) {
      out[n['id'] as string] = 'src' in n;
    }
    for (const key of ['children', 'rows', 'cells']) {
      const kids = n[key];
      if (Array.isArray(kids)) for (const k of kids) visit(k);
    }
  };
  for (const b of blocks) visit(b);
  return out;
}

/** Replace the text inside the first paragraph, the way typing would. */
function retype(doc: PMNode, replacement: string): PMNode {
  const paragraph = doc.child(0);
  const original = paragraph.child(0);
  const edited = paragraph.copy(
    Fragment.from(schema.text(replacement, original.marks)).append(
      paragraph.content.cut(original.nodeSize),
    ),
  );
  return doc.copy(Fragment.from(edited).append(doc.content.cut(paragraph.nodeSize)));
}

describe('an edit clears the spans it invalidated', () => {
  it('clears the whole chain from the text up to the paragraph', () => {
    // Slicing is decided per node, so leaving the run's span behind would slice
    // the old text back in even after the paragraph was rebuilt.
    const doc = [para('p1', [run('r1', [text('t1', 'Hello', span(10, 20))], span(5, 25))], span(0, 30))];
    const pm = astToPm(doc);
    const after = pmToAst(invalidateSrc(pm, retype(pm, 'Goodbye')));

    expect(spansById(after)).toEqual({ p1: false, r1: false, t1: false });
  });

  it('leaves every untouched sibling byte-identical', () => {
    // The point of confining damage: one edited paragraph must not cost the
    // source spans of the rest of the document.
    const doc = [
      para('p1', [run('r1', [text('t1', 'edit me', span(10, 20))], span(5, 25))], span(0, 30)),
      para('p2', [run('r2', [text('t2', 'leave me', span(40, 50))], span(35, 55))], span(30, 60)),
      para('p3', [run('r3', [text('t3', 'and me', span(70, 80))], span(65, 85))], span(60, 90)),
    ];
    const pm = astToPm(doc);
    const after = pmToAst(invalidateSrc(pm, retype(pm, 'edited')));

    expect(spansById(after)).toEqual({
      p1: false,
      r1: false,
      t1: false,
      p2: true,
      r2: true,
      t2: true,
      p3: true,
      r3: true,
      t3: true,
    });
  });

  it('clears the table, row and cell above an edited paragraph', () => {
    // Each of those spans covers the edited bytes too.
    const cell = (id: string, children: BlockNode[], s: readonly [number, number]) =>
      ({ kind: 'tableCell', id, children, src: s }) as unknown;
    const doc = [
      {
        kind: 'table',
        id: 'tbl1',
        src: span(0, 200),
        rows: [
          {
            kind: 'tableRow',
            id: 'tr1',
            src: span(5, 195),
            cells: [
              cell('tc1', [para('p1', [run('r1', [text('t1', 'in a cell', span(20, 30))], span(15, 35))], span(10, 40))], span(8, 45)),
              cell('tc2', [para('p2', [run('r2', [text('t2', 'untouched', span(60, 70))], span(55, 75))], span(50, 80))], span(48, 85)),
            ],
          },
        ],
      } as unknown as BlockNode,
    ];

    const pm = astToPm(doc);
    // Edit the paragraph inside the first cell.
    const table = pm.child(0);
    const row = table.child(0);
    const firstCell = row.child(0);
    const paragraph = firstCell.child(0);
    const editedPara = paragraph.copy(Fragment.from(schema.text('changed', paragraph.child(0).marks)));
    const editedCell = firstCell.copy(Fragment.from(editedPara));
    const editedRow = row.copy(Fragment.from(editedCell).append(row.content.cut(firstCell.nodeSize)));
    const editedTable = table.copy(Fragment.from(editedRow));
    const next = pm.copy(Fragment.from(editedTable));

    const after = pmToAst(invalidateSrc(pm, next));
    const spans = spansById(after);

    expect(spans['tbl1']).toBe(false);
    expect(spans['tr1']).toBe(false);
    expect(spans['tc1']).toBe(false);
    expect(spans['p1']).toBe(false);
    expect(spans['r1']).toBe(false);
    // The sibling cell shares the row but not the edit.
    expect(spans['tc2']).toBe(true);
    expect(spans['p2']).toBe(true);
    expect(spans['t2']).toBe(true);
  });

  it('returns the very same document when nothing was touched', () => {
    // Cheap to assert and worth asserting: identity is what tells every caller
    // above that a subtree can be reused, and it is the basis of the whole walk.
    const pm = astToPm([para('p1', [run('r1', [text('t1', 'Hi', span(1, 2))], span(0, 3))], span(0, 4))]);
    expect(invalidateSrc(pm, pm)).toBe(pm);
  });

  it('keeps spans that no edit reached, even in a rebuilt parent', () => {
    // The paragraph is rebuilt because its first child changed; its *second*
    // run was carried over by reference and must keep its span.
    const doc = [
      para(
        'p1',
        [
          run('r1', [text('t1', 'edit', span(10, 20))], span(5, 25)),
          run('r2', [text('t2', ' keep', span(30, 40))], span(28, 45)),
        ],
        span(0, 50),
      ),
    ];
    const pm = astToPm(doc);
    const after = pmToAst(invalidateSrc(pm, retype(pm, 'edited')));
    const spans = spansById(after);

    expect(spans['p1']).toBe(false);
    expect(spans['r1']).toBe(false);
    expect(spans['r2']).toBe(true);
    expect(spans['t2']).toBe(true);
  });

  it('clears the same spans whether compared step by step or against the original', () => {
    // Structure sharing is transitive, which is what lets an editor keep the
    // document as imported and invalidate once on the way out to export rather
    // than rewriting its own document on every keystroke. Three successive
    // edits to one paragraph must still cost exactly that paragraph's spans.
    const doc = [
      para('p1', [run('r1', [text('t1', 'a', span(10, 20))], span(5, 25))], span(0, 30)),
      para('p2', [run('r2', [text('t2', 'untouched', span(40, 50))], span(35, 55))], span(30, 60)),
    ];
    const pristine = astToPm(doc);

    let current = pristine;
    for (const s of ['ab', 'abc', 'abcd']) current = retype(current, s);

    const againstPristine = spansById(pmToAst(invalidateSrc(pristine, current)));
    expect(againstPristine).toEqual({
      p1: false,
      r1: false,
      t1: false,
      p2: true,
      r2: true,
      t2: true,
    });
  });

  it('strips spans from content with no counterpart', () => {
    // A pasted or duplicated subtree carries the span of wherever it came from,
    // which describes bytes that are not where it now sits.
    const source = astToPm([para('p1', [run('r1', [text('t1', 'copy', span(10, 20))], span(5, 25))], span(0, 30))]);
    const donor = source.child(0);
    const before = astToPm([para('p9', [run('r9', [text('t9', 'host')])])]);
    const next = before.copy(before.content.append(Fragment.from(donor)));

    const after = pmToAst(invalidateSrc(before, next));
    const spans = spansById(after);

    expect(spans['p1']).toBe(false);
    expect(spans['r1']).toBe(false);
    expect(spans['t1']).toBe(false);
  });

  it('preserves everything about a node other than its span', () => {
    // Clearing must be surgical: properties, ids and preservation layers all
    // still have to survive, or the round-trip guarantee dies here instead.
    const doc = [
      para('p1', [
        run('r1', [text('t1', 'Hello', span(10, 20))], span(5, 25)),
      ]),
    ];
    (doc[0] as unknown as Record<string, unknown>)['pPr'] = { spacing: { before: { value: 120 } } };
    ((doc[0]!.children as InlineNode[])[0] as unknown as Record<string, unknown>)['rPr'] = {
      bold: { value: true },
    };

    const pm = astToPm(doc);
    const after = pmToAst(invalidateSrc(pm, retype(pm, 'Goodbye'))) as Paragraph[];

    expect(after[0]!.pPr).toEqual({ spacing: { before: { value: 120 } } });
    expect((after[0]!.children[0] as unknown as Record<string, unknown>)['rPr']).toEqual({
      bold: { value: true },
    });
    expect(after[0]!.id).toBe('p1');
    expect(after[0]!.children[0]!.id).toBe('r1');
  });
});
