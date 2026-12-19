/**
 * Span-splice serialisation.
 *
 * The scanner records an exact `[start, end)` source span for every node, which
 * turns "write the document back out with one change" from a tree-rebuilding
 * problem into a string-splicing one: copy the source, replace the spans that
 * changed, leave everything else untouched.
 *
 * That inversion is the point. A conventional serialiser rebuilds every element
 * from parsed data and therefore has to re-decide attribute order, quote
 * characters, entity spelling, self-closing form, and whitespace — thousands of
 * independent chances to differ from what arrived. Splicing makes those
 * questions unaskable for the 99.9% of the document nobody touched, so the
 * lossless guarantee holds by construction rather than by diligence.
 *
 * It also gives the fidelity suite a genuinely sharp instrument. After a
 * one-character edit, *every* byte outside the edited span is provably
 * unchanged, so any difference the canonical differ reports is real.
 */

import type { XmlDocument, XmlElement, XmlNode, XmlText } from '@agmx/ooxml-parse';

/** A replacement of one source span with new text. */
export interface SpanEdit {
  readonly span: readonly [number, number];
  /** Replacement text, already XML-encoded. */
  readonly replacement: string;
  /** Free-text note, surfaced in the fidelity report. */
  readonly note?: string;
}

export class SpliceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SpliceError';
  }
}

/**
 * Apply edits to a scanned document.
 *
 * Edits must not overlap. Overlap almost always means two transforms
 * independently decided to rewrite the same region, and silently letting one win
 * would corrupt the output in a way the differ reports at a confusing location —
 * so it throws instead.
 */
export function applyEdits(doc: XmlDocument, edits: readonly SpanEdit[]): string {
  if (edits.length === 0) return doc.source;

  const sorted = [...edits].sort((a, b) => a.span[0] - b.span[0]);

  let cursor = 0;
  const out: string[] = [];

  for (const edit of sorted) {
    const [start, end] = edit.span;
    if (start < 0 || end > doc.source.length || start > end) {
      throw new SpliceError(`edit span [${start}, ${end}) is outside the source`);
    }
    if (start < cursor) {
      throw new SpliceError(
        `overlapping edits: span [${start}, ${end}) starts before the previous edit ended at ${cursor}`,
      );
    }
    out.push(doc.source.slice(cursor, start), edit.replacement);
    cursor = end;
  }

  out.push(doc.source.slice(cursor));
  return out.join('');
}

// ---------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------

/**
 * Encode character data for an element body.
 *
 * Only `&` and `<` strictly require escaping in content; `>` is escaped too
 * because Word does, and matching the producer keeps the canonical differ quiet
 * on documents we rewrite.
 */
export function encodeText(s: string): string {
  return s.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'));
}

/** Encode an attribute value for the given quote character. */
export function encodeAttrValue(s: string, quote: '"' | "'" = '"'): string {
  const base = s.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'));
  return quote === '"' ? base.replace(/"/g, '&quot;') : base.replace(/'/g, '&apos;');
}

// ---------------------------------------------------------------------------
// Targeted edit builders
// ---------------------------------------------------------------------------

/** Replace a text node's content, leaving its parent element's tags untouched. */
export function replaceText(node: XmlText, newText: string, note?: string): SpanEdit {
  return note === undefined
    ? { span: node.span, replacement: encodeText(newText) }
    : { span: node.span, replacement: encodeText(newText), note };
}

/**
 * Replace an element's inner content, keeping its start and end tags verbatim.
 * Throws for a self-closing element, which has no inner region to replace.
 */
export function replaceInner(el: XmlElement, innerXml: string, note?: string): SpanEdit {
  if (el.innerSpan === null) {
    throw new SpliceError(`cannot replace inner content of self-closing <${el.name}>`);
  }
  return note === undefined
    ? { span: el.innerSpan, replacement: innerXml }
    : { span: el.innerSpan, replacement: innerXml, note };
}

/** Replace a whole element, tags included. */
export function replaceElement(el: XmlElement, xml: string, note?: string): SpanEdit {
  return note === undefined
    ? { span: el.span, replacement: xml }
    : { span: el.span, replacement: xml, note };
}

/** Insert XML immediately before an element, without disturbing it. */
export function insertBefore(el: XmlElement, xml: string, note?: string): SpanEdit {
  const at = el.span[0];
  return note === undefined
    ? { span: [at, at], replacement: xml }
    : { span: [at, at], replacement: xml, note };
}

/** Insert XML immediately after an element. */
export function insertAfter(el: XmlElement, xml: string, note?: string): SpanEdit {
  const at = el.span[1];
  return note === undefined
    ? { span: [at, at], replacement: xml }
    : { span: [at, at], replacement: xml, note };
}

/** Remove an element entirely. */
export function removeElement(el: XmlElement, note?: string): SpanEdit {
  return note === undefined
    ? { span: el.span, replacement: '' }
    : { span: el.span, replacement: '', note };
}

// ---------------------------------------------------------------------------
// Traversal
// ---------------------------------------------------------------------------

/** Depth-first walk in document order. */
export function* walk(node: XmlNode): Generator<XmlNode> {
  yield node;
  if (node.type === 'element') {
    for (const child of node.children) yield* walk(child);
  }
}

/** All elements with the given qualified name, in document order. */
export function findElements(root: XmlNode, name: string): XmlElement[] {
  const out: XmlElement[] = [];
  for (const n of walk(root)) {
    if (n.type === 'element' && n.name === name) out.push(n);
  }
  return out;
}

/** All elements with the given local name, whatever prefix the producer used. */
export function findElementsByLocal(root: XmlNode, local: string): XmlElement[] {
  const out: XmlElement[] = [];
  for (const n of walk(root)) {
    if (n.type === 'element' && n.local === local) out.push(n);
  }
  return out;
}

/**
 * The first non-empty text node inside a `w:t`, in document order.
 *
 * Used by the round-trip harness to find somewhere to make a minimal, realistic
 * edit — the same kind of change a user typing in the editor would produce.
 */
export function firstBodyText(root: XmlNode): { element: XmlElement; text: XmlText } | null {
  for (const n of walk(root)) {
    if (n.type !== 'element' || n.local !== 't') continue;
    for (const child of n.children) {
      if (child.type === 'text' && child.text.trim().length > 0) {
        return { element: n, text: child };
      }
    }
  }
  return null;
}
