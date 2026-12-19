/**
 * XML canonicalisation for fidelity diffing.
 *
 * A naive string diff of source vs exported XML is useless. Two byte sequences
 * can differ in a dozen ways that mean nothing to Word — attribute order,
 * namespace prefix choice, self-closing form, insignificant inter-element
 * whitespace — and if the differ reports all of them, real regressions are
 * buried under hundreds of false positives, everyone stops reading the output,
 * and the round-trip suite quietly stops being a test at all.
 *
 * So we normalise first, then compare trees. What survives normalisation is,
 * by construction, a difference that could actually matter.
 */

import { SaxesParser, type SaxesTagNS } from 'saxes';

/** A canonicalised element. Namespace prefixes are resolved away to URIs. */
export interface CanonElement {
  readonly type: 'element';
  /** Namespace URI, or the empty string for no namespace. */
  readonly ns: string;
  /** Local name, prefix stripped. */
  readonly local: string;
  /** Attributes sorted by (ns, local), namespace declarations excluded. */
  readonly attrs: readonly CanonAttr[];
  readonly children: readonly CanonNode[];
}

export interface CanonAttr {
  readonly ns: string;
  readonly local: string;
  readonly value: string;
}

export interface CanonText {
  readonly type: 'text';
  readonly text: string;
}

export type CanonNode = CanonElement | CanonText;

/** Fully qualified name in Clark notation: `{uri}local`. */
export const qname = (ns: string, local: string): string =>
  ns === '' ? local : `{${ns}}${local}`;

export const elementQName = (el: CanonElement): string => qname(el.ns, el.local);

// ---------------------------------------------------------------------------
// Whitespace significance
// ---------------------------------------------------------------------------

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';

/**
 * Elements whose character data is real document content, where every space
 * counts. Everywhere else in OOXML, text between elements is formatting noise
 * introduced by whoever pretty-printed the file.
 *
 * `w:t` and `w:delText` are the load-bearing cases: a paragraph's actual words,
 * and the words a tracked deletion removed. `w:instrText` carries field code
 * instructions, where spacing is syntax.
 */
const TEXT_BEARING = new Set<string>([
  qname(W_NS, 't'),
  qname(W_NS, 'delText'),
  qname(W_NS, 'instrText'),
  qname(W_NS, 'delInstrText'),
]);

/**
 * Attributes excluded from comparison by default.
 *
 * `w:rsid*` are revision-save identifiers — Word's own edit-session bookkeeping.
 * They change whenever Word touches a file and carry no document semantics, so
 * comparing them reports a diff on nearly every paragraph and tells you nothing.
 * They are still *preserved* on export; they are simply not evidence of loss.
 */
const IGNORED_ATTR_PATTERNS: readonly RegExp[] = [/^rsid/];

function isIgnoredAttr(ns: string, local: string): boolean {
  if (ns !== W_NS) return false;
  return IGNORED_ATTR_PATTERNS.some((re) => re.test(local));
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

interface Frame {
  ns: string;
  local: string;
  attrs: CanonAttr[];
  children: CanonNode[];
  /** True when this element or an ancestor set `xml:space="preserve"`. */
  preserveSpace: boolean;
  /** True when character data here is document content rather than formatting. */
  textBearing: boolean;
}

export interface CanonicalizeOptions {
  /**
   * Keep `w:rsid*` and similar bookkeeping attributes in the comparison.
   * Off by default; useful when specifically investigating revision metadata.
   */
  readonly includeBookkeepingAttrs?: boolean;
}

/**
 * Parse XML into a canonical tree.
 *
 * Normalises: namespace prefixes to URIs, attribute order, self-closing form,
 * and insignificant whitespace. Does not normalise attribute *values* — those
 * are document data, and "1in" vs "1440" is a real difference worth seeing even
 * though the two render identically.
 */
export function canonicalize(xml: string, options: CanonicalizeOptions = {}): CanonElement {
  const keepBookkeeping = options.includeBookkeepingAttrs ?? false;
  const parser = new SaxesParser({ xmlns: true, position: true });

  const stack: Frame[] = [];
  let root: CanonElement | null = null;
  let error: Error | null = null;

  parser.on('error', (e) => {
    error ??= e instanceof Error ? e : new Error(String(e));
  });

  parser.on('opentag', (tag) => {
    const t = tag as SaxesTagNS;
    const parent = stack[stack.length - 1];

    const attrs: CanonAttr[] = [];
    let explicitPreserve: boolean | null = null;

    for (const key of Object.keys(t.attributes)) {
      const a = t.attributes[key];
      if (a === undefined) continue;

      // saxes surfaces xmlns declarations as attributes in the xmlns namespace.
      // They are prefix bookkeeping, not content — and preserving them in the
      // comparison would defeat the entire point of resolving prefixes.
      if (a.prefix === 'xmlns' || a.name === 'xmlns') continue;

      const ns = a.uri ?? '';
      const local = a.local ?? a.name;

      if (ns === XML_NS && local === 'space') {
        explicitPreserve = a.value === 'preserve';
        // xml:space is retained below so a lost `preserve` shows up as a diff —
        // dropping it silently eats leading and trailing spaces in the document.
      }

      if (!keepBookkeeping && isIgnoredAttr(ns, local)) continue;
      attrs.push({ ns, local, value: a.value });
    }

    attrs.sort((x, y) => (x.ns === y.ns ? cmp(x.local, y.local) : cmp(x.ns, y.ns)));

    const ns = t.uri ?? '';
    const local = t.local ?? t.name;

    stack.push({
      ns,
      local,
      attrs,
      children: [],
      preserveSpace: explicitPreserve ?? parent?.preserveSpace ?? false,
      textBearing: TEXT_BEARING.has(qname(ns, local)),
    });
  });

  parser.on('text', (text) => {
    const frame = stack[stack.length - 1];
    if (frame === undefined) return;

    // Inside a text-bearing element, character data is the document's actual
    // words: keep every byte. Anywhere else it is pretty-printer indentation,
    // and comparing it would flag a reformatted file as a total rewrite.
    if (frame.textBearing || frame.preserveSpace) {
      frame.children.push({ type: 'text', text });
      return;
    }
    if (text.trim() !== '') {
      frame.children.push({ type: 'text', text: text.trim() });
    }
  });

  parser.on('cdata', (text) => {
    const frame = stack[stack.length - 1];
    if (frame !== undefined) frame.children.push({ type: 'text', text });
  });

  parser.on('closetag', () => {
    const frame = stack.pop();
    if (frame === undefined) return;

    const el: CanonElement = {
      type: 'element',
      ns: frame.ns,
      local: frame.local,
      attrs: frame.attrs,
      children: mergeAdjacentText(frame.children),
    };

    const parent = stack[stack.length - 1];
    if (parent === undefined) root = el;
    else parent.children.push(el);
  });

  parser.write(xml).close();

  if (error !== null) throw error;
  if (root === null) throw new Error('canonicalize: document had no root element');
  return root;
}

/**
 * A run of text split across CDATA boundaries or entity references is one string
 * as far as the document is concerned, so join before comparing. Otherwise
 * `a&amp;b` and `a&b` diff as different shapes rather than equal content.
 */
function mergeAdjacentText(nodes: readonly CanonNode[]): CanonNode[] {
  const out: CanonNode[] = [];
  for (const n of nodes) {
    const prev = out[out.length - 1];
    if (n.type === 'text' && prev !== undefined && prev.type === 'text') {
      out[out.length - 1] = { type: 'text', text: prev.text + n.text };
    } else {
      out.push(n);
    }
  }
  return out;
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// ---------------------------------------------------------------------------
// Serialisation, for readable diff output
// ---------------------------------------------------------------------------

/** Render a canonical element back to a stable string, for diff context lines. */
export function serializeCanon(node: CanonNode, maxDepth = 2): string {
  if (node.type === 'text') return JSON.stringify(node.text);
  const attrs = node.attrs.map((a) => `${qname(a.ns, a.local)}=${JSON.stringify(a.value)}`);
  const head = [elementQName(node), ...attrs].join(' ');
  if (maxDepth <= 0 || node.children.length === 0) return `<${head}/>`;
  const kids = node.children.map((c) => serializeCanon(c, maxDepth - 1)).join('');
  return `<${head}>${kids}</${elementQName(node)}>`;
}

/** Concatenated text content of an element subtree. */
export function textContent(node: CanonNode): string {
  if (node.type === 'text') return node.text;
  return node.children.map(textContent).join('');
}
