/**
 * Writing a comment, rather than reading one.
 *
 * Reading needed three things joined up; writing needs four created without
 * colliding with anything already in the file:
 *
 *   - a `w:id` for the comment itself, unique across `comments.xml` *and* the
 *     anchors already in the body — a body can refer to an id whose comment was
 *     deleted, and reusing it silently attaches the new note to old text;
 *   - a `w14:paraId` on the comment's last paragraph, which is the key
 *     `commentsExtended.xml` joins on for resolved state and replies, and which
 *     shares a namespace with every paragraph id in the document;
 *   - `w:commentRangeStart` / `w:commentRangeEnd` around the commented text;
 *   - a `w:commentReference` run, which is the mark Word draws in the margin.
 *
 * All of it is pure: functions take the document and return a new one, so the
 * caller decides when to commit and nothing here can half-apply an edit.
 */

import type { BlockNode, Comment, InlineNode, Paragraph } from './ast.js';
import { editorId } from './ids.js';
import { rawNode } from './raw.js';

/**
 * The next free `w:id`.
 *
 * Scans the comments *and* the ids the body already anchors, because those sets
 * differ in real files: deleting a comment in some producers leaves its range
 * markers behind, and an id that survives only in the body is still taken as
 * far as Word is concerned.
 *
 * Numeric because `w:id` here is `ST_DecimalNumber`; a non-numeric id is a file
 * Word rejects.
 */
export function nextCommentId(
  comments: readonly { commentId: string }[],
  anchoredIds: Iterable<string> = [],
): string {
  let highest = -1;
  const consider = (id: string): void => {
    const n = Number(id);
    if (Number.isInteger(n) && n > highest) highest = n;
  };
  for (const comment of comments) consider(comment.commentId);
  for (const id of anchoredIds) consider(id);
  return String(highest + 1);
}

/** `w14:paraId` values already in use, from anywhere paragraphs live. */
export function collectParaIds(blocks: readonly BlockNode[], into = new Set<string>()): Set<string> {
  for (const block of blocks) {
    if (block.kind === 'paragraph') {
      const xattrs = (block as { xattrs?: Record<string, string> }).xattrs;
      if (xattrs !== undefined) {
        for (const [name, value] of Object.entries(xattrs)) {
          if (name === 'paraId' || name.endsWith(':paraId')) into.add(value.toUpperCase());
        }
      }
      continue;
    }
    if (block.kind === 'table') {
      for (const row of block.rows) for (const cell of row.cells) collectParaIds(cell.children, into);
    }
    if (block.kind === 'contentControlBlock') collectParaIds(block.children, into);
  }
  return into;
}

/**
 * A `w14:paraId` nothing else is using.
 *
 * Eight uppercase hex digits, which is the form Word writes. Zero is excluded
 * because Word treats `00000000` as "unset" rather than as an id, and the high
 * bit is cleared because values above `0x7FFFFFFF` are reserved — a paragraph
 * carrying one is a document Word repairs.
 */
export function freshParaId(used: ReadonlySet<string>): string {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const value = Math.floor(Math.random() * 0x7ffffffe) + 1;
    const id = value.toString(16).toUpperCase().padStart(8, '0');
    if (!used.has(id)) return id;
  }
  // Astronomically unreachable; failing loudly beats returning a collision.
  throw new Error('could not allocate a free w14:paraId');
}

export interface NewCommentInput {
  readonly commentId: string;
  readonly paraId: string;
  readonly text: string;
  readonly author?: string;
  readonly initials?: string;
  /** ISO-8601. Defaults to now. */
  readonly date?: string;
}

/**
 * Build a comment body.
 *
 * Styled `CommentText` with a `CommentReference`-styled run, which is what Word
 * writes and what makes the comment render as a comment rather than as body
 * text if the file is opened somewhere that only understands styles.
 *
 * The paragraph carries the `w14:paraId` in its `xattrs` because that is where
 * the importer puts unmodelled attributes and where `linkCommentThreads` looks
 * for it — writing it anywhere else would produce a comment that cannot be
 * resolved or replied to.
 */
export function makeComment(input: NewCommentInput): Comment {
  const paragraph: Paragraph = {
    kind: 'paragraph',
    id: editorId('p'),
    pPr: { styleId: 'CommentText' },
    xattrs: { 'w14:paraId': input.paraId, 'w14:textId': '77777777' },
    children: [
      {
        kind: 'run',
        id: editorId('r'),
        rPr: { styleId: 'CommentReference' },
        // `w:annotationRef` is the glyph Word draws inside the comment itself.
        // Unmodelled, so it goes through the same opaque channel as any other
        // element the engine does not interpret — which round-trips it exactly.
        children: [
          {
            kind: 'rawRunContent',
            id: editorId('raw'),
            raw: rawNode('w:annotationRef', '<w:annotationRef/>'),
          },
        ],
      },
      {
        kind: 'run',
        id: editorId('r'),
        children: [
          { kind: 'text', id: editorId('txt'), text: input.text, preserveSpace: true },
        ],
      },
    ],
  } as Paragraph;

  return {
    kind: 'comment',
    id: `cmt${input.commentId}`,
    commentId: input.commentId,
    author: input.author ?? 'Unknown author',
    ...(input.initials === undefined ? {} : { initials: input.initials }),
    date: input.date ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
    children: [paragraph],
  };
}

/**
 * Put a comment's anchors around a paragraph's content.
 *
 * The markers bracket the inline content rather than wrapping it, because that
 * is what they are in OOXML — siblings of the runs, not a container. The
 * reference run goes after the end marker, where Word puts it.
 *
 * Returns the blocks unchanged if the target is not found, so a stale selection
 * cannot silently comment on the wrong paragraph.
 */
export function anchorCommentToBlock(
  blocks: readonly BlockNode[],
  blockId: string,
  commentId: string,
): readonly BlockNode[] {
  let done = false;

  const rewrite = (list: readonly BlockNode[]): BlockNode[] =>
    list.map((block) => {
      if (done) return block;

      if (block.kind === 'paragraph' && block.id === blockId) {
        done = true;
        const start: InlineNode = {
          kind: 'commentRangeStart',
          id: editorId('cms'),
          commentId,
        };
        const end: InlineNode = { kind: 'commentRangeEnd', id: editorId('cme'), commentId };
        const reference: InlineNode = {
          kind: 'run',
          id: editorId('r'),
          rPr: { styleId: 'CommentReference' },
          children: [{ kind: 'commentReference', id: editorId('cmr'), commentId }],
        };
        // The paragraph's own bytes no longer describe it, so the source span
        // has to go or export would slice the un-commented original back over
        // this. Same rule the editor follows for any touched node.
        const { src: _dropped, ...rest } = block as Paragraph & { src?: unknown };
        return { ...rest, children: [start, ...block.children, end, reference] } as Paragraph;
      }

      if (block.kind === 'table') {
        return {
          ...block,
          rows: block.rows.map((row) => ({
            ...row,
            cells: row.cells.map((cell) => ({ ...cell, children: rewrite(cell.children) })),
          })),
        };
      }
      if (block.kind === 'contentControlBlock') {
        return { ...block, children: rewrite(block.children) };
      }
      return block;
    });

  const out = rewrite(blocks);
  return done ? out : blocks;
}

/**
 * The `w14:paraId` a reply must point at.
 *
 * Threading in `commentsExtended.xml` is keyed by the paraId of the **last
 * paragraph** of the parent's body, not by the parent's `w:id`. That is easy to
 * get subtly wrong and impossible to notice from our own UI, because our rail
 * threads from the same data it wrote — the file would simply open in Word with
 * the reply detached and sitting on its own.
 *
 * Returns undefined when the parent carries no paraId at all, which is real:
 * a comment written by a producer that predates `w14` has none, and a reply to
 * one cannot be threaded. Better to attach it as a top-level comment than to
 * invent an id and point at nothing.
 */
export function lastParaIdOf(comment: Comment): string | undefined {
  for (let i = comment.children.length - 1; i >= 0; i--) {
    const block = comment.children[i];
    if (block === undefined || block.kind !== 'paragraph') continue;
    const paraId = (block as Paragraph).xattrs?.['w14:paraId'];
    if (typeof paraId === 'string' && paraId !== '') return paraId;
  }
  return undefined;
}

export interface NewReplyInput extends NewCommentInput {
  /** The comment being replied to. */
  readonly parent: Comment;
}

/**
 * A reply: an ordinary comment, plus the threading entry that makes it one.
 *
 * Word models a reply as a full comment in `comments.xml` — same shape, its own
 * id — and records the relationship only in `commentsExtended.xml`. So this
 * returns both halves rather than a single object, because writing the comment
 * without the entry produces a document whose reply reads as an unrelated note.
 *
 * The reply is anchored to the same text as its parent by the caller, which is
 * what Word does: replies share the range they are about.
 */
export function makeReply(input: NewReplyInput): {
  readonly comment: Comment;
  readonly extended: { readonly paraId: string; readonly done: boolean; readonly paraIdParent?: string };
} {
  const comment = makeComment(input);
  const parentParaId = lastParaIdOf(input.parent);
  return {
    comment,
    extended: {
      paraId: input.paraId,
      done: false,
      ...(parentParaId === undefined ? {} : { paraIdParent: parentParaId }),
    },
  };
}
