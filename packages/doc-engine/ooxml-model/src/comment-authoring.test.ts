import { describe, expect, it } from 'vitest';
import type { BlockNode, Paragraph } from './ast.js';
import {
  anchorCommentToBlock,
  collectParaIds,
  freshParaId,
  lastParaIdOf,
  makeComment,
  makeReply,
  nextCommentId,
} from './comment-authoring.js';
import { resolveCommentAnchors } from './comments.js';

const para = (id: string, text: string, xattrs?: Record<string, string>): Paragraph => ({
  kind: 'paragraph',
  id,
  ...(xattrs === undefined ? {} : { xattrs }),
  children: [{ kind: 'run', id: `${id}r`, children: [{ kind: 'text', id: `${id}t`, text }] }],
});

describe('nextCommentId', () => {
  it('takes the next number above everything in use', () => {
    expect(nextCommentId([{ commentId: '0' }, { commentId: '7' }, { commentId: '3' }])).toBe('8');
  });

  it('counts ids the body anchors but the comments part has lost', () => {
    // Some producers delete a comment and leave its range markers behind. That
    // id is still spoken for: reusing it attaches the new note to old text.
    expect(nextCommentId([{ commentId: '2' }], ['9'])).toBe('10');
  });

  it('starts at zero for a document with no comments', () => {
    expect(nextCommentId([])).toBe('0');
  });

  it('ignores a non-numeric id rather than producing NaN', () => {
    expect(nextCommentId([{ commentId: 'abc' }, { commentId: '4' }])).toBe('5');
  });
});

describe('paraId allocation', () => {
  it('finds ids on paragraphs anywhere, including inside tables', () => {
    const blocks: BlockNode[] = [
      para('p1', 'x', { 'w14:paraId': '1A2B3C4D' }),
      {
        kind: 'table',
        id: 't1',
        grid: [],
        rows: [
          {
            kind: 'tableRow',
            id: 'r1',
            cells: [
              { kind: 'tableCell', id: 'c1', children: [para('p2', 'y', { 'w14:paraId': 'DEADBEE1' })] },
            ],
          },
        ],
      },
    ];
    expect(collectParaIds(blocks)).toEqual(new Set(['1A2B3C4D', 'DEADBEE1']));
  });

  it('never returns one already in use', () => {
    // Exhaustively impossible to prove by sampling, so this checks the contract
    // holds over enough draws to catch an off-by-one in the guard.
    const used = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const id = freshParaId(used);
      expect(used.has(id)).toBe(false);
      used.add(id);
    }
  });

  it('produces eight uppercase hex digits inside Word’s legal range', () => {
    for (let i = 0; i < 200; i++) {
      const id = freshParaId(new Set());
      expect(id).toMatch(/^[0-9A-F]{8}$/);
      const value = Number.parseInt(id, 16);
      // Zero means "unset" to Word, and the top bit is reserved.
      expect(value).toBeGreaterThan(0);
      expect(value).toBeLessThanOrEqual(0x7fffffff);
    }
  });
});

describe('makeComment', () => {
  it('carries the paraId where commentsExtended will look for it', () => {
    const comment = makeComment({ commentId: '5', paraId: 'AABBCCDD', text: 'Check this' });
    const last = comment.children[comment.children.length - 1] as Paragraph;
    expect(last.xattrs?.['w14:paraId']).toBe('AABBCCDD');
  });

  it('styles the body the way Word does', () => {
    const comment = makeComment({ commentId: '1', paraId: 'A1B2C3D4', text: 'hi' });
    const p = comment.children[0] as Paragraph;
    expect(p.pPr?.styleId).toBe('CommentText');
  });

  it('keeps the author and stamps a date', () => {
    const comment = makeComment({
      commentId: '1',
      paraId: 'A1B2C3D4',
      text: 'hi',
      author: 'A. Lawyer',
      initials: 'AL',
    });
    expect(comment.author).toBe('A. Lawyer');
    expect(comment.initials).toBe('AL');
    expect(comment.date).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});

describe('anchorCommentToBlock', () => {
  it('brackets the paragraph and leaves an anchor the reader can resolve', () => {
    const blocks = [para('p1', 'the indemnity clause')];
    const out = anchorCommentToBlock(blocks, 'p1', '3');

    // The real test is not the shape but whether the reader finds it, since
    // that is the only thing the rest of the engine consumes.
    const anchor = resolveCommentAnchors(out).byCommentId.get('3');
    expect(anchor?.status).toBe('range');
    expect(anchor?.excerpt).toBe('the indemnity clause');
    expect(anchor?.blockIds).toEqual(['p1']);
  });

  it('adds the reference run Word draws in the margin', () => {
    const out = anchorCommentToBlock([para('p1', 'x')], 'p1', '3') as Paragraph[];
    const kinds = out[0]!.children.map((c) => c.kind);
    expect(kinds[0]).toBe('commentRangeStart');
    expect(kinds[kinds.length - 2]).toBe('commentRangeEnd');
    const last = out[0]!.children[kinds.length - 1] as { children: { kind: string }[] };
    expect(last.children[0]?.kind).toBe('commentReference');
  });

  it('drops the source span, so export cannot slice the original back over it', () => {
    const withSrc = { ...para('p1', 'x'), src: [0, 10] as const };
    const out = anchorCommentToBlock([withSrc as unknown as BlockNode], 'p1', '1');
    expect((out[0] as { src?: unknown }).src).toBeUndefined();
  });

  it('reaches a paragraph inside a table cell', () => {
    const blocks: BlockNode[] = [
      {
        kind: 'table',
        id: 't1',
        grid: [],
        rows: [
          {
            kind: 'tableRow',
            id: 'r1',
            cells: [{ kind: 'tableCell', id: 'c1', children: [para('deep', 'in a cell')] }],
          },
        ],
      },
    ];
    const out = anchorCommentToBlock(blocks, 'deep', '2');
    expect(resolveCommentAnchors(out).byCommentId.get('2')?.excerpt).toBe('in a cell');
  });

  it('changes nothing when the target is gone', () => {
    // A stale selection must not comment on some other paragraph.
    const blocks = [para('p1', 'a'), para('p2', 'b')];
    expect(anchorCommentToBlock(blocks, 'missing', '1')).toBe(blocks);
  });

  it('lets two comments anchor the same paragraph', () => {
    const once = anchorCommentToBlock([para('p1', 'shared text')], 'p1', '1');
    const twice = anchorCommentToBlock(once, 'p1', '2');
    const index = resolveCommentAnchors(twice);
    expect(index.byCommentId.get('1')?.status).toBe('range');
    expect(index.byCommentId.get('2')?.status).toBe('range');
  });
});

describe('replying to a comment', () => {
  const parent = makeComment({ commentId: '3', paraId: 'AAAA1111', text: 'Is this term right?' });

  it('threads on the parent’s last paragraph, not on its comment id', () => {
    // The mistake this catches is invisible from our own UI, because the rail
    // threads from the same data it wrote. It shows up only in Word, where the
    // reply detaches and sits on its own.
    const { extended } = makeReply({
      parent,
      commentId: '4',
      paraId: 'BBBB2222',
      text: 'Confirmed with the client.',
    });
    expect(extended.paraIdParent).toBe('AAAA1111');
    expect(extended.paraIdParent).not.toBe(parent.commentId);
  });

  it('points at the *last* paragraph when the parent has several', () => {
    const multi: typeof parent = {
      ...parent,
      children: [
        ...parent.children,
        { kind: 'paragraph', id: 'p9', xattrs: { 'w14:paraId': 'CCCC3333' }, children: [] } as never,
      ],
    };
    expect(lastParaIdOf(multi)).toBe('CCCC3333');
  });

  it('leaves a reply unthreaded rather than pointing at nothing', () => {
    // A comment from a producer predating w14 carries no paraId. Attaching the
    // reply as a top-level note is honest; inventing an id is not.
    const ancient: typeof parent = {
      ...parent,
      children: [{ kind: 'paragraph', id: 'p1', children: [] } as never],
    };
    const { extended } = makeReply({ parent: ancient, commentId: '4', paraId: 'D4', text: 'x' });
    expect(extended.paraIdParent).toBeUndefined();
    expect(lastParaIdOf(ancient)).toBeUndefined();
  });

  it('produces a reply that is an ordinary comment in every other way', () => {
    const { comment } = makeReply({
      parent,
      commentId: '4',
      paraId: 'BBBB2222',
      text: 'Confirmed.',
      author: 'Counsel B',
    });
    expect(comment.commentId).toBe('4');
    expect(comment.author).toBe('Counsel B');
    expect(comment.children).toHaveLength(1);
  });
});
