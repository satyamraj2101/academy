/**
 * Write `word/comments.xml`.
 *
 * The first part other than `document.xml` this engine writes, and the reason
 * it can be written at all is that a comment's body is ordinary block content —
 * the same paragraphs and tables `emitBlock` already handles. Reading reuses
 * `importBlock` for the same reason. Neither direction has a parallel
 * implementation to drift from the other.
 *
 * Source-slicing works here exactly as it does in the body: a comment nobody
 * touched still carries the span it came from and is re-emitted verbatim, so
 * replying to one comment in a 266 KB part rewrites one comment and copies the
 * other 168. That matters more here than it looks — comment parts are large,
 * and a reviewer adding a reply should not reformat every note in the file.
 *
 * The namespace declarations are carried rather than regenerated. Word writes a
 * dozen of them on `w:comments`, several for extensions this engine does not
 * model, and inventing a shorter list would rewrite the part's first 1,500
 * bytes on every save for no gain.
 */

import type { Comment } from '@agmx/ooxml-model';
import { emitBlockXml, type EmitOptions } from './ast.js';

export interface CommentsOptions extends EmitOptions {
  /**
   * The `w:comments` open tag from the source, attributes and all.
   *
   * Carried verbatim because it is mostly namespace declarations, and because
   * dropping one that a preserved extension element still refers to produces a
   * file Word offers to repair.
   */
  readonly rootOpenTag?: string;
  /**
   * Everything before the root element, carried verbatim.
   *
   * Hardcoding the XML declaration looked safe and was not: producers differ in
   * line ending and in whether they write `standalone`, so a fixed one rewrote
   * three of the four corpus parts in their first sixty bytes. Same rule as the
   * root tag — carry what arrived rather than regenerate an equivalent.
   */
  readonly prolog?: string;
}

const DEFAULT_ROOT =
  '<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
  'xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" ' +
  'xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml">';

const escapeAttr = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** One `w:comment`, sliced from source when untouched. */
function emitComment(comment: Comment, options: CommentsOptions): string {
  const w = options.prefix ?? 'w';

  const src = comment.src;
  if (options.source !== undefined && (options.preferSource ?? true) && src !== undefined) {
    return options.source.slice(src[0], src[1]);
  }

  const attrs = [
    `${w}:id="${escapeAttr(comment.commentId)}"`,
    ...(comment.author === undefined ? [] : [`${w}:author="${escapeAttr(comment.author)}"`]),
    ...(comment.date === undefined ? [] : [`${w}:date="${escapeAttr(comment.date)}"`]),
    ...(comment.initials === undefined ? [] : [`${w}:initials="${escapeAttr(comment.initials)}"`]),
  ].join(' ');

  const body = comment.children.map((block) => emitBlockXml(block, options)).join('');
  return `<${w}:comment ${attrs}>${body}</${w}:comment>`;
}

/** Only for a part being created from nothing; otherwise carry the source's. */
const DEFAULT_PROLOG = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n`;

/** Serialise a whole comments part. */
export function emitCommentsXml(
  comments: readonly Comment[],
  options: CommentsOptions = {},
): string {
  const w = options.prefix ?? 'w';
  const open = options.rootOpenTag ?? DEFAULT_ROOT;
  const prolog = options.prolog ?? DEFAULT_PROLOG;
  const body = comments.map((c) => emitComment(c, options)).join('');

  // A part holding no comments is written self-closing by some producers —
  // Word leaves one behind when every comment has been deleted, and one corpus
  // file is exactly that. Appending a close tag to `<w:comments .../>` is both
  // malformed and thirteen bytes of gratuitous diff.
  if (body === '' && open.endsWith('/>')) return `${prolog}${open}`;

  // The converse, and a real bug the corpus caught: adding the first comment to
  // one of those emptied parts left the root still self-closing, so the file
  // read back as `<w:comments/>` followed by orphaned content — every comment
  // in it silently lost. Writing a body means the root has to be opened.
  const openTag = open.endsWith('/>') ? `${open.slice(0, -2)}>` : open;
  return `${prolog}${openTag}${body}</${w}:comments>`;
}
