import { describe, expect, it } from 'vitest';
import type { BlockNode, InlineNode, Paragraph, Table } from './ast.js';
import { resolveCommentAnchors } from './comments.js';

let seq = 0;
const id = (p: string): string => `${p}${++seq}`;

const run = (text: string): InlineNode => ({
  kind: 'run',
  id: id('r'),
  children: [{ kind: 'text', id: id('t'), text }],
});

const start = (commentId: string): InlineNode => ({
  kind: 'commentRangeStart',
  id: id('cms'),
  commentId,
});

const end = (commentId: string): InlineNode => ({
  kind: 'commentRangeEnd',
  id: id('cme'),
  commentId,
});

/** A run carrying only the margin mark, as Word writes after a range end. */
const reference = (commentId: string): InlineNode => ({
  kind: 'run',
  id: id('r'),
  children: [{ kind: 'commentReference', id: id('cmr'), commentId }],
});

const para = (children: InlineNode[], pid = id('p')): Paragraph => ({
  kind: 'paragraph',
  id: pid,
  children,
});

const anchorFor = (blocks: BlockNode[], commentId: string) =>
  resolveCommentAnchors(blocks).byCommentId.get(commentId);

describe('resolveCommentAnchors', () => {
  it('reports the text between a start and an end', () => {
    const a = anchorFor([para([run('before '), start('1'), run('the clause'), end('1'), run(' after')])], '1');
    expect(a?.status).toBe('range');
    expect(a?.excerpt).toBe('the clause');
  });

  it('follows a range across paragraphs and keeps every block it touches', () => {
    const p1 = para([run('first half'), start('7')], 'pA');
    const p2 = para([run('middle')], 'pB');
    const p3 = para([run('second half'), end('7')], 'pC');
    const a = anchorFor([p1, p2, p3], '7');
    expect(a?.status).toBe('range');
    expect(a?.blockIds).toEqual(['pA', 'pB', 'pC']);
    // Paragraph marks become breaks, so words do not run together.
    expect(a?.excerpt).toBe('middle second half');
  });

  it('reaches into table cells', () => {
    const table: Table = {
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
              children: [para([start('3'), run('inside a cell'), end('3')], 'pCell')],
            },
          ],
        },
      ],
    };
    const a = anchorFor([table], '3');
    expect(a?.excerpt).toBe('inside a cell');
    expect(a?.blockIds).toEqual(['pCell']);
  });

  it('sees a range that starts inside a hyperlink or tracked insertion', () => {
    // Anchors nest inside anything that wraps inline content; a walk that only
    // looked at top-level children would miss these entirely.
    const wrapped: InlineNode = {
      kind: 'hyperlink',
      id: id('lnk'),
      children: [start('9'), run('linked text')],
    } as unknown as InlineNode;
    const a = anchorFor([para([wrapped, run(' tail'), end('9')])], '9');
    expect(a?.status).toBe('range');
    expect(a?.excerpt).toBe('linked text tail');
  });

  it('handles two comments overlapping without nesting', () => {
    // A |--- B ---| A: legal in OOXML and not expressible as a tree.
    const p = para([start('a'), run('one '), start('b'), run('two '), end('a'), run('three'), end('b')]);
    const index = resolveCommentAnchors([p]);
    expect(index.byCommentId.get('a')?.excerpt).toBe('one two');
    expect(index.byCommentId.get('b')?.excerpt).toBe('two three');
  });

  it('treats a bare reference as a point anchor', () => {
    const a = anchorFor([para([run('text'), reference('5')], 'pRef')], '5');
    expect(a?.status).toBe('point');
    expect(a?.excerpt).toBe('');
    expect(a?.blockIds).toEqual(['pRef']);
  });

  it('does not add a second anchor for the reference beside a range', () => {
    // Word writes both; they are one comment, not two.
    const index = resolveCommentAnchors([
      para([start('4'), run('spanned'), end('4'), reference('4')]),
    ]);
    expect(index.inDocumentOrder).toHaveLength(1);
    expect(index.inDocumentOrder[0]?.status).toBe('range');
  });

  it('reports a start with no end rather than dropping the comment', () => {
    const a = anchorFor([para([run('lead '), start('8'), run('to the end')])], '8');
    expect(a?.status).toBe('unterminated');
    expect(a?.excerpt).toBe('to the end');
  });

  it('reports an end with no start', () => {
    const a = anchorFor([para([run('text'), end('11')])], '11');
    expect(a?.status).toBe('orphanedEnd');
    expect(a?.blockIds).toEqual([]);
  });

  it('sorts by document order, not by comment id', () => {
    // Word numbers comments in authoring order, which on a negotiated contract
    // is nothing like reading order.
    const index = resolveCommentAnchors([
      para([start('90'), run('early'), end('90')]),
      para([start('2'), run('late'), end('2')]),
    ]);
    expect(index.inDocumentOrder.map((a) => a.commentId)).toEqual(['90', '2']);
  });

  it('flags an id the body anchors twice', () => {
    const index = resolveCommentAnchors([
      para([start('6'), run('one'), end('6')]),
      para([start('6'), run('two'), end('6')]),
    ]);
    expect(index.duplicated).toEqual(['6']);
    // The first wins for lookup, so a UI still has somewhere to jump to.
    expect(index.byCommentId.get('6')?.excerpt).toBe('one');
  });

  it('truncates a long excerpt and says so', () => {
    const long = 'word '.repeat(200);
    const index = resolveCommentAnchors([para([start('1'), run(long), end('1')])], {
      excerptChars: 40,
    });
    const a = index.byCommentId.get('1');
    expect(a?.truncated).toBe(true);
    expect(a?.excerpt.length).toBeLessThanOrEqual(40);
  });

  it('returns nothing for a document with no comments', () => {
    const index = resolveCommentAnchors([para([run('plain text')])]);
    expect(index.inDocumentOrder).toEqual([]);
    expect(index.duplicated).toEqual([]);
  });
});
