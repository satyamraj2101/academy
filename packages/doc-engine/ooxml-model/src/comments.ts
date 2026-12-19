/**
 * Where each comment actually applies.
 *
 * `word/comments.xml` holds the comment bodies; the document body holds the
 * anchors, as `w:commentRangeStart` / `w:commentRangeEnd` markers around the
 * text and a `w:commentReference` at the point Word draws the mark. Neither
 * half is useful alone — a list of comments with no anchors cannot be placed
 * beside the text, and anchors with no bodies say nothing.
 *
 * The markers are siblings of the runs they surround, not a container around
 * them, and that is the whole difficulty:
 *
 *   - a range may span paragraphs, table cells, or whole sections;
 *   - two ranges may overlap arbitrarily, nesting is not guaranteed;
 *   - a start may have no end, and an end no start, in real files;
 *   - a comment may have a reference and no range at all, which is how Word
 *     stores one attached to a point rather than a span.
 *
 * So this resolves them in a single document-order pass rather than by
 * recursion over pairs, and reports what it could not pair instead of
 * discarding it. On a negotiated contract the comments are most of the
 * substance, and one silently dropped is a review note nobody sees.
 */

import type { BlockNode, InlineNode, Paragraph } from './ast.js';
import type { RawNode } from './raw.js';

/** How a comment is attached to the text. */
export type CommentAnchorStatus =
  /** A start and an end were found: `excerpt` is the text between them. */
  | 'range'
  /** Only a `w:commentReference` — Word's point anchor, no span of text. */
  | 'point'
  /** A start with no end. The range is reported to the end of its paragraph. */
  | 'unterminated'
  /** An end with no start, which no consumer can place. */
  | 'orphanedEnd';

export interface CommentAnchor {
  readonly commentId: string;
  readonly status: CommentAnchorStatus;
  /**
   * Blocks the range touches, in document order. Empty for `orphanedEnd`.
   * The first entry is what a UI should scroll to.
   */
  readonly blockIds: readonly string[];
  /** The commented text, collapsed to single spaces and trimmed. */
  readonly excerpt: string;
  /** True when `excerpt` was cut to `excerptChars`. */
  readonly truncated: boolean;
  /**
   * Position in document order, counting from the anchor's start marker.
   * Comments sort by this, never by `commentId` — Word's ids follow authoring
   * order, which on a negotiated document is nothing like reading order.
   */
  readonly order: number;
}

export interface CommentAnchorIndex {
  readonly byCommentId: ReadonlyMap<string, CommentAnchor>;
  /** Every anchor, sorted by where it appears in the document. */
  readonly inDocumentOrder: readonly CommentAnchor[];
  /** Comment ids referenced by the body more than once. */
  readonly duplicated: readonly string[];
}

export interface ResolveCommentAnchorsOptions {
  /** Characters of commented text to keep. Default 240. */
  readonly excerptChars?: number;
}

const DEFAULT_EXCERPT_CHARS = 240;

interface OpenRange {
  readonly startOffset: number;
  readonly order: number;
  readonly blockIds: string[];
}

/**
 * Resolve every comment anchor in a body, in one pass.
 *
 * Takes blocks rather than a `Body` so it works equally on headers, footers,
 * and table cell content — anywhere block content lives, a comment can too.
 */
export function resolveCommentAnchors(
  blocks: readonly BlockNode[],
  options: ResolveCommentAnchorsOptions = {},
): CommentAnchorIndex {
  const excerptChars = options.excerptChars ?? DEFAULT_EXCERPT_CHARS;

  // Text of the whole body, so an excerpt is a slice rather than a second walk.
  let text = '';
  let order = 0;
  let currentBlockId: string | undefined;

  const open = new Map<string, OpenRange>();
  const found: CommentAnchor[] = [];
  const seen = new Set<string>();
  const duplicated: string[] = [];

  const record = (anchor: CommentAnchor): void => {
    if (seen.has(anchor.commentId)) duplicated.push(anchor.commentId);
    else seen.add(anchor.commentId);
    found.push(anchor);
  };

  const excerptBetween = (from: number, to: number): { excerpt: string; truncated: boolean } => {
    const raw = text.slice(from, to).replace(/\s+/g, ' ').trim();
    if (raw.length <= excerptChars) return { excerpt: raw, truncated: false };
    return { excerpt: raw.slice(0, excerptChars).trimEnd(), truncated: true };
  };

  const openedIn = (blockId: string | undefined): void => {
    if (blockId === undefined) return;
    for (const range of open.values()) {
      if (range.blockIds[range.blockIds.length - 1] !== blockId) range.blockIds.push(blockId);
    }
  };

  /**
   * Read a range marker that is not inline content.
   *
   * OOXML allows `w:commentRangeStart`/`End` as block-level siblings of
   * paragraphs and tables, and between rows or cells — a comment that ends
   * exactly at a table boundary is written that way, and three of the 169 on
   * the corpus contract are. Those import as opaque `RawNode`s, because
   * modelling a marker that holds no content and occupies no space as a block
   * node would ripple through the paginator, the renderer, and the schema for
   * something none of them can do anything with. The anchor resolver is the
   * only consumer that cares, so it reads them here instead of the model
   * carrying a node kind for them.
   */
  const markerIn = (raws: readonly RawNode[] | undefined): void => {
    if (raws === undefined) return;
    for (const raw of raws) {
      const local = raw.name.slice(raw.name.indexOf(':') + 1);
      if (local !== 'commentRangeStart' && local !== 'commentRangeEnd') continue;
      const commentId = /\bw:id="([^"]*)"/.exec(raw.xml)?.[1];
      if (commentId === undefined) continue;

      if (local === 'commentRangeStart') {
        open.set(commentId, {
          startOffset: text.length,
          order: order++,
          blockIds: currentBlockId === undefined ? [] : [currentBlockId],
        });
        continue;
      }
      const range = open.get(commentId);
      if (range === undefined) {
        record({
          commentId,
          status: 'orphanedEnd',
          blockIds: [],
          excerpt: '',
          truncated: false,
          order: order++,
        });
        continue;
      }
      open.delete(commentId);
      record({
        commentId,
        status: 'range',
        blockIds: range.blockIds,
        ...excerptBetween(range.startOffset, text.length),
        order: range.order,
      });
    }
  };

  const walkInline = (nodes: readonly InlineNode[]): void => {
    for (const node of nodes) {
      switch (node.kind) {
        case 'commentRangeStart': {
          // A second start for the same id without an end between them is a
          // malformed file; the later one wins, which is what Word shows.
          open.set(node.commentId, {
            startOffset: text.length,
            order: order++,
            blockIds: currentBlockId === undefined ? [] : [currentBlockId],
          });
          break;
        }
        case 'commentRangeEnd': {
          const range = open.get(node.commentId);
          if (range === undefined) {
            record({
              commentId: node.commentId,
              status: 'orphanedEnd',
              blockIds: [],
              excerpt: '',
              truncated: false,
              order: order++,
            });
            break;
          }
          open.delete(node.commentId);
          record({
            commentId: node.commentId,
            status: 'range',
            blockIds: range.blockIds,
            ...excerptBetween(range.startOffset, text.length),
            order: range.order,
          });
          break;
        }
        case 'run': {
          for (const content of node.children) {
            if (content.kind === 'text') text += content.text;
            else if (content.kind === 'tab') text += ' ';
            else if (content.kind === 'break') text += ' ';
            else if (content.kind === 'drawing') {
              // A text box holds real block content, and a comment anchored to
              // the paragraph carrying the shape is about the words inside it.
              // Without this the range resolves but excerpts as empty, which
              // reads as a comment about nothing.
              const boxed = (content as { textBoxContent?: readonly BlockNode[] })
                .textBoxContent;
              if (boxed !== undefined) {
                const outer = currentBlockId;
                walkBlocks(boxed);
                currentBlockId = outer;
              }
            } else if (content.kind === 'commentReference') {
              // Only a point anchor if no range ever covered it. A reference
              // beside a range is the same comment's margin mark, not a
              // second, pointless anchor for it.
              if (!seen.has(content.commentId) && !open.has(content.commentId)) {
                record({
                  commentId: content.commentId,
                  status: 'point',
                  blockIds: currentBlockId === undefined ? [] : [currentBlockId],
                  excerpt: '',
                  truncated: false,
                  order: order++,
                });
              }
            }
          }
          break;
        }
        default: {
          // Hyperlinks, fields, content controls, and revision marks all wrap
          // inline content, and a comment range can start inside any of them.
          const children = (node as { children?: readonly InlineNode[] }).children;
          if (children !== undefined) walkInline(children);
          break;
        }
      }
    }
  };

  const walkBlocks = (list: readonly BlockNode[]): void => {
    for (const block of list) {
      if (block.kind === 'paragraph') {
        currentBlockId = block.id;
        openedIn(block.id);
        walkInline((block as Paragraph).children);
        // A paragraph mark is a character break in the text, so a range that
        // spans paragraphs excerpts as separate words rather than run-on.
        text += '\n';
        continue;
      }
      if (block.kind === 'table') {
        // Markers may also sit between rows or beside cells rather than inside
        // a paragraph; those land in the table's opaque children.
        markerIn(block.rawChildren);
        for (const row of block.rows) {
          markerIn(row.rawChildren);
          for (const cell of row.cells) walkBlocks(cell.children);
        }
        continue;
      }
      if (block.kind === 'rawBlock') markerIn([block.raw]);
      if (block.kind === 'contentControlBlock') {
        // A comment range can start inside a block-level control the same way
        // it can inside an inline one — the control wraps ordinary blocks, and
        // an anchor inside them is not the control's own concern.
        walkBlocks(block.children);
      }
    }
  };

  walkBlocks(blocks);

  // Anything still open ran off the end of the document. Report it against the
  // text it did cover rather than dropping the comment entirely.
  for (const [commentId, range] of open) {
    record({
      commentId,
      status: 'unterminated',
      blockIds: range.blockIds,
      ...excerptBetween(range.startOffset, text.length),
      order: range.order,
    });
  }

  const inDocumentOrder = [...found].sort((a, b) => a.order - b.order);
  const byCommentId = new Map<string, CommentAnchor>();
  for (const anchor of inDocumentOrder) {
    if (!byCommentId.has(anchor.commentId)) byCommentId.set(anchor.commentId, anchor);
  }

  return { byCommentId, inDocumentOrder, duplicated };
}

// ---------------------------------------------------------------------------
// Threading and resolved state (`word/commentsExtended.xml`)
// ---------------------------------------------------------------------------

/** What `commentsExtended.xml` adds to a comment. */
export interface CommentThreadInfo {
  readonly resolved: boolean;
  /** Set when this comment replies to another. */
  readonly parentCommentId?: string;
  /** Direct replies, in document order. */
  readonly replyCommentIds: readonly string[];
}

/** The `w14:paraId` of a paragraph, whatever prefix the file used for it. */
function paraIdOf(block: BlockNode): string | undefined {
  if (block.kind !== 'paragraph') return undefined;
  const xattrs = (block as { xattrs?: Record<string, string> }).xattrs;
  if (xattrs === undefined) return undefined;
  for (const [name, value] of Object.entries(xattrs)) {
    if (name === 'paraId' || name.endsWith(':paraId')) return value;
  }
  return undefined;
}

/**
 * Join comments to their resolved state and reply threads.
 *
 * A `w15:commentEx` is keyed by the `w14:paraId` of the **last** paragraph of a
 * comment's body, which is Word's convention and not an obvious one — keying
 * off the first paragraph silently mismatches every multi-paragraph comment,
 * and those are exactly the substantive ones.
 *
 * Anything that does not join is simply absent from the result rather than
 * guessed at: a comment with no `commentEx` is unresolved and top-level, which
 * is also what Word shows.
 */
export function linkCommentThreads(
  comments: readonly { commentId: string; children: readonly BlockNode[] }[],
  extended: readonly { paraId: string; done: boolean; paraIdParent?: string }[],
): ReadonlyMap<string, CommentThreadInfo> {
  const commentIdByParaId = new Map<string, string>();
  for (const comment of comments) {
    for (let i = comment.children.length - 1; i >= 0; i--) {
      const block = comment.children[i];
      if (block === undefined) continue;
      const paraId = paraIdOf(block);
      if (paraId !== undefined) {
        commentIdByParaId.set(paraId, comment.commentId);
        break;
      }
    }
  }

  const resolved = new Map<string, boolean>();
  const parentOf = new Map<string, string>();
  const repliesOf = new Map<string, string[]>();

  for (const entry of extended) {
    const commentId = commentIdByParaId.get(entry.paraId);
    if (commentId === undefined) continue;
    resolved.set(commentId, entry.done);

    if (entry.paraIdParent === undefined) continue;
    const parentId = commentIdByParaId.get(entry.paraIdParent);
    // A reply whose parent is missing stays top-level rather than dangling.
    if (parentId === undefined || parentId === commentId) continue;
    parentOf.set(commentId, parentId);
    const list = repliesOf.get(parentId);
    if (list === undefined) repliesOf.set(parentId, [commentId]);
    else list.push(commentId);
  }

  const out = new Map<string, CommentThreadInfo>();
  for (const comment of comments) {
    const parentCommentId = parentOf.get(comment.commentId);
    out.set(comment.commentId, {
      resolved: resolved.get(comment.commentId) ?? false,
      ...(parentCommentId === undefined ? {} : { parentCommentId }),
      replyCommentIds: repliesOf.get(comment.commentId) ?? [],
    });
  }
  return out;
}
