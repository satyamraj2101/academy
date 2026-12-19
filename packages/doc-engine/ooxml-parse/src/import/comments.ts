/**
 * `word/comments.xml` — the text of every comment in the document.
 *
 * A comment's body is ordinary block content: Word writes paragraphs styled
 * `CommentText`, and they can hold runs, formatting, even tables. So this
 * reuses `importBlock`, the same importer the document body uses, rather than a
 * parallel one that would drift away from it the first time either changed.
 *
 * The part carries only the *text* of each comment. Where each one attaches
 * lives in the document body, as `w:commentRangeStart` / `w:commentRangeEnd`
 * pairs and a `w:commentReference` run, all keyed by the `w:id` read here.
 * Those anchors are still preserved opaquely rather than modelled, so a comment
 * can be read and shown but not yet placed against the text it annotates.
 *
 * Reading is deliberately separate from export. Nothing here feeds the
 * serialiser: `comments.xml` is copied through byte-for-byte as an unmodelled
 * part, exactly as before, so importing it cannot regress the round-trip.
 */

import type { BlockNode, Comment } from '@agmx/ooxml-model';
import { attrByLocal, childElements, scanXml, type XmlElement } from '../xml/scan.js';
import { createContext, importBlock } from './body.js';

/**
 * Read every comment in the part, in document order.
 *
 * An absent or empty part is not an error — Word leaves `comments.xml` behind
 * when every comment has been deleted, and one corpus file carries exactly that:
 * a fully-formed part declaring a dozen namespaces and holding nothing.
 */
export function importComments(xml: string): Comment[] {
  const scanned = scanXml(xml);
  const ctx = createContext(scanned);
  const out: Comment[] = [];

  for (const el of childElements(scanned.root)) {
    if (el.local !== 'comment') continue;

    const commentId = attrByLocal(el, 'id')?.value;
    if (commentId === undefined) continue;

    const children: BlockNode[] = [];
    for (const child of childElements(el)) {
      // Anything that is not block content — Word's own bookkeeping elements —
      // is skipped rather than guessed at. This part is read for display; the
      // bytes that get written back are the original ones.
      if (child.local === 'p' || child.local === 'tbl') children.push(importBlock(ctx, child));
    }

    const author = attrByLocal(el, 'author')?.value;
    const initials = attrByLocal(el, 'initials')?.value;
    const date = attrByLocal(el, 'date')?.value;

    out.push({
      kind: 'comment',
      id: `cmt${commentId}`,
      commentId,
      // The bytes this comment came from, so replying to one comment in a
      // 266 KB part rewrites that one and copies the rest verbatim.
      src: [el.span[0], el.span[1]] as const,
      ...(author === undefined ? {} : { author }),
      ...(initials === undefined ? {} : { initials }),
      ...(date === undefined ? {} : { date }),
      children,
    });
  }

  return out;
}

/** The comment's text, flattened — enough to list or search comments. */
export function commentText(comment: Comment): string {
  const parts: string[] = [];
  const walk = (nodes: readonly unknown[]): void => {
    for (const node of nodes) {
      const n = node as { kind?: string; text?: string; children?: readonly unknown[] };
      if (n.kind === 'text' && typeof n.text === 'string') parts.push(n.text);
      if (Array.isArray(n.children)) walk(n.children);
    }
  };
  walk(comment.children);
  return parts.join('').trim();
}

/**
 * The comment's text one paragraph at a time.
 *
 * `commentText` flattens everything into a single string, which is right for
 * searching and wrong for showing. Reviewers do not write one sentence: on the
 * corpus agreement 66 of 169 comments run to several paragraphs and the longest
 * is 45, laid out as a small form —
 *
 *     Field: Drop Down (Multi-Select)
 *     Speaker
 *     Consulting
 *     (blank)
 *     Question: Select all the services that will be conducted.
 *     Mandatory
 *
 * Joined end to end that reads as `SpeakerConsultingQuestion:`, which is how a
 * carefully structured note turns into a wall of mush. The paragraph breaks are
 * the author's own and carry the meaning, so they are kept.
 *
 * Blank paragraphs are kept too, as empty strings: writers use them to separate
 * one field from the next, and dropping them merges groups that were meant to
 * be read apart.
 */
export function commentParagraphs(comment: Comment): string[] {
  const out: string[] = [];

  const textOf = (block: unknown): string => {
    const parts: string[] = [];
    const walk = (nodes: readonly unknown[]): void => {
      for (const node of nodes) {
        const n = node as { kind?: string; text?: string; children?: readonly unknown[] };
        if (n.kind === 'text' && typeof n.text === 'string') parts.push(n.text);
        // A line break inside a run is a paragraph break as far as reading goes.
        if (n.kind === 'break') parts.push('\n');
        if (Array.isArray(n.children)) walk(n.children);
      }
    };
    const b = block as { children?: readonly unknown[] };
    walk(b.children ?? []);
    return parts.join('');
  };

  for (const block of comment.children) {
    for (const line of textOf(block).split('\n')) out.push(line.trim());
  }

  // Leading and trailing blanks are layout noise rather than structure.
  while (out.length > 0 && out[0] === '') out.shift();
  while (out.length > 0 && out[out.length - 1] === '') out.pop();
  return out;
}

export type { XmlElement };
