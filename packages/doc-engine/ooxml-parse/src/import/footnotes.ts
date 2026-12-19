/**
 * `word/footnotes.xml` / `word/endnotes.xml` — the text of every footnote and
 * endnote in the document.
 *
 * Same shape and reasoning as `comments.ts`: a note's body is ordinary block
 * content (Word writes paragraphs styled `FootnoteText`/`EndnoteText`), so
 * this reuses `importBlock` rather than a parallel importer that would drift.
 *
 * The part carries only the *text* of each note. Where each one is anchored
 * lives in the document body, as a `w:footnoteReference`/`w:endnoteReference`
 * run, keyed by the `w:id` read here — same split as comments and their
 * `w:commentReference`.
 *
 * Reading is deliberately separate from export, same as `comments.ts`:
 * nothing here feeds the serialiser, so importing these parts cannot regress
 * the round-trip.
 */

import type { BlockNode, Endnote, Footnote, NoteKind } from '@agmx/ooxml-model';
import { attrByLocal, childElements, scanXml, type XmlElement } from '../xml/scan.js';
import { createContext, importBlock } from './body.js';

const NOTE_KINDS: ReadonlySet<string> = new Set([
  'separator',
  'continuationSeparator',
  'continuationNotice',
]);

function noteKind(el: XmlElement): NoteKind {
  const raw = attrByLocal(el, 'type')?.value;
  return raw !== undefined && NOTE_KINDS.has(raw) ? (raw as NoteKind) : 'normal';
}

function noteChildren(ctx: ReturnType<typeof createContext>, el: XmlElement): BlockNode[] {
  const children: BlockNode[] = [];
  for (const child of childElements(el)) {
    // Anything that is not block content — Word's own bookkeeping elements —
    // is skipped rather than guessed at, same discipline as importComments.
    if (child.local === 'p' || child.local === 'tbl') children.push(importBlock(ctx, child));
  }
  return children;
}

/**
 * Read every footnote in `word/footnotes.xml`, in document order.
 *
 * An absent or empty part is not an error — every real document has this
 * part (Word writes the separator/continuationSeparator entries even with
 * zero authored footnotes), but a caller with no part at all should get an
 * empty array rather than throwing.
 */
export function importFootnotes(xml: string): Footnote[] {
  const scanned = scanXml(xml);
  const ctx = createContext(scanned);
  const out: Footnote[] = [];

  for (const el of childElements(scanned.root)) {
    if (el.local !== 'footnote') continue;
    const footnoteId = attrByLocal(el, 'id')?.value;
    if (footnoteId === undefined) continue;

    out.push({
      kind: 'footnote',
      id: `ftn${footnoteId}`,
      footnoteId,
      type: noteKind(el),
      src: [el.span[0], el.span[1]] as const,
      children: noteChildren(ctx, el),
    });
  }

  return out;
}

/** `word/endnotes.xml`'s entries — identical shape to `importFootnotes`, for endnotes. */
export function importEndnotes(xml: string): Endnote[] {
  const scanned = scanXml(xml);
  const ctx = createContext(scanned);
  const out: Endnote[] = [];

  for (const el of childElements(scanned.root)) {
    if (el.local !== 'endnote') continue;
    const endnoteId = attrByLocal(el, 'id')?.value;
    if (endnoteId === undefined) continue;

    out.push({
      kind: 'endnote',
      id: `edn${endnoteId}`,
      endnoteId,
      type: noteKind(el),
      src: [el.span[0], el.span[1]] as const,
      children: noteChildren(ctx, el),
    });
  }

  return out;
}

export type { XmlElement };
