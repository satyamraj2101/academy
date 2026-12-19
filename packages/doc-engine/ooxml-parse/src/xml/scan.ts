/**
 * A lossless XML scanner that records exact source spans.
 *
 * Why not just use a parser off the shelf: the engine's central promise is that
 * anything we do not model comes back out byte-for-byte. The only way to make
 * that structurally true — rather than true-until-someone-finds-a-case — is to
 * re-emit unmodelled fragments as *substrings of the original source* instead of
 * re-serialising them from a parsed form. Re-serialisation has to make choices
 * about attribute quoting, entity spelling, and self-closing form, and every one
 * of those choices is a chance to differ from what came in.
 *
 * So every node here carries `[start, end)` into the source text, and extracting
 * a fragment verbatim is a slice. It cannot drift, because nothing is rebuilt.
 *
 * Scope note: this scans XML as OOXML uses it — no DTD subsets, no entity
 * declarations, no namespace validation. Malformed input throws rather than
 * being silently repaired, because a document we cannot read exactly is a
 * document we must refuse rather than quietly corrupt.
 */

export interface XmlAttr {
  /** Qualified name exactly as written, e.g. `w:rsidR` or `xml:space`. */
  readonly name: string;
  readonly prefix: string;
  readonly local: string;
  /** Entity-decoded value. */
  readonly value: string;
  /** Value exactly as written, between the quotes, entities intact. */
  readonly rawValue: string;
  readonly quote: '"' | "'";
}

export interface XmlElement {
  readonly type: 'element';
  /** Qualified name exactly as written. */
  readonly name: string;
  readonly prefix: string;
  readonly local: string;
  readonly attrs: readonly XmlAttr[];
  readonly children: readonly XmlNode[];
  /** Span of the whole element, from `<` through the final `>`. */
  readonly span: readonly [number, number];
  /** Span of the content between the start and end tags; null when self-closing. */
  readonly innerSpan: readonly [number, number] | null;
  readonly selfClosing: boolean;
}

export interface XmlText {
  readonly type: 'text';
  /** Entity-decoded text. */
  readonly text: string;
  readonly span: readonly [number, number];
}

export interface XmlCData {
  readonly type: 'cdata';
  readonly text: string;
  readonly span: readonly [number, number];
}

export interface XmlComment {
  readonly type: 'comment';
  readonly span: readonly [number, number];
}

export interface XmlPI {
  readonly type: 'pi';
  readonly span: readonly [number, number];
}

export type XmlNode = XmlElement | XmlText | XmlCData | XmlComment | XmlPI;

export interface XmlDocument {
  readonly source: string;
  readonly root: XmlElement;
  /** Everything before the root element: prolog, comments, doctype. Preserved verbatim. */
  readonly prologSpan: readonly [number, number];
  /** Everything after the root element's closing tag. Usually a trailing newline. */
  readonly epilogSpan: readonly [number, number];
}

export class XmlScanError extends Error {
  constructor(
    message: string,
    readonly offset: number,
  ) {
    super(`${message} (at offset ${offset})`);
    this.name = 'XmlScanError';
  }
}

/** Extract a node's original source text verbatim. */
export const sliceRaw = (doc: XmlDocument, node: XmlNode): string =>
  doc.source.slice(node.span[0], node.span[1]);

/** Extract an element's inner content verbatim, excluding its own tags. */
export function sliceInner(doc: XmlDocument, el: XmlElement): string {
  if (el.innerSpan === null) return '';
  return doc.source.slice(el.innerSpan[0], el.innerSpan[1]);
}

// ---------------------------------------------------------------------------
// Entity handling
// ---------------------------------------------------------------------------

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  lt: '<',
  gt: '>',
  amp: '&',
  quot: '"',
  apos: "'",
};

/** Decode the five predefined entities plus numeric character references. */
export function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x?[0-9A-Fa-f]+|[A-Za-z][A-Za-z0-9]*);/g, (match, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const code = Number.parseInt(body.slice(2), 16);
      return Number.isFinite(code) ? safeFromCodePoint(code, match) : match;
    }
    if (body.startsWith('#')) {
      const code = Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? safeFromCodePoint(code, match) : match;
    }
    return NAMED_ENTITIES[body] ?? match;
  });
}

function safeFromCodePoint(code: number, fallback: string): string {
  if (code < 0 || code > 0x10ffff) return fallback;
  try {
    return String.fromCodePoint(code);
  } catch {
    return fallback;
  }
}

// ---------------------------------------------------------------------------
// Scanner
// ---------------------------------------------------------------------------

const NAME_START = /[A-Za-z_:]/;
const NAME_CHAR = /[A-Za-z0-9_:.\-]/;
const WHITESPACE = /[\s]/;

export function scanXml(source: string): XmlDocument {
  let pos = 0;

  const at = (i: number): string => source.charAt(i);
  const startsWith = (s: string): boolean => source.startsWith(s, pos);

  const skipWhitespace = (): void => {
    while (pos < source.length && WHITESPACE.test(at(pos))) pos++;
  };

  const readName = (): string => {
    const start = pos;
    if (pos >= source.length || !NAME_START.test(at(pos))) {
      throw new XmlScanError('expected a name', pos);
    }
    pos++;
    while (pos < source.length && NAME_CHAR.test(at(pos))) pos++;
    return source.slice(start, pos);
  };

  const splitQName = (name: string): { prefix: string; local: string } => {
    const i = name.indexOf(':');
    return i === -1
      ? { prefix: '', local: name }
      : { prefix: name.slice(0, i), local: name.slice(i + 1) };
  };

  const readAttrs = (): XmlAttr[] => {
    const attrs: XmlAttr[] = [];
    for (;;) {
      skipWhitespace();
      const c = at(pos);
      if (c === '' || c === '>' || c === '/') return attrs;

      const name = readName();
      skipWhitespace();
      if (at(pos) !== '=') throw new XmlScanError(`expected '=' after attribute ${name}`, pos);
      pos++;
      skipWhitespace();

      const quote = at(pos);
      if (quote !== '"' && quote !== "'") {
        throw new XmlScanError(`expected a quoted value for attribute ${name}`, pos);
      }
      pos++;
      const valueStart = pos;
      const close = source.indexOf(quote, pos);
      if (close === -1) throw new XmlScanError(`unterminated value for attribute ${name}`, pos);
      const rawValue = source.slice(valueStart, close);
      pos = close + 1;

      const { prefix, local } = splitQName(name);
      attrs.push({ name, prefix, local, value: decodeEntities(rawValue), rawValue, quote });
    }
  };

  /** Scan a `<!-- -->`, `<? ?>`, `<![CDATA[ ]]>` or `<!DOCTYPE >` construct. */
  const scanNonElement = (): XmlNode | null => {
    const start = pos;

    if (startsWith('<!--')) {
      const end = source.indexOf('-->', pos + 4);
      if (end === -1) throw new XmlScanError('unterminated comment', start);
      pos = end + 3;
      return { type: 'comment', span: [start, pos] };
    }

    if (startsWith('<![CDATA[')) {
      const end = source.indexOf(']]>', pos + 9);
      if (end === -1) throw new XmlScanError('unterminated CDATA section', start);
      const text = source.slice(pos + 9, end);
      pos = end + 3;
      return { type: 'cdata', text, span: [start, pos] };
    }

    if (startsWith('<?')) {
      const end = source.indexOf('?>', pos + 2);
      if (end === -1) throw new XmlScanError('unterminated processing instruction', start);
      pos = end + 2;
      return { type: 'pi', span: [start, pos] };
    }

    if (startsWith('<!')) {
      // DOCTYPE and friends. Rare in OOXML; skip to the matching '>' allowing
      // for a bracketed internal subset.
      let depth = 0;
      let i = pos + 2;
      for (; i < source.length; i++) {
        const c = at(i);
        if (c === '[') depth++;
        else if (c === ']') depth--;
        else if (c === '>' && depth <= 0) break;
      }
      if (i >= source.length) throw new XmlScanError('unterminated declaration', start);
      pos = i + 1;
      return { type: 'pi', span: [start, pos] };
    }

    return null;
  };

  const scanElement = (): XmlElement => {
    const start = pos;
    if (at(pos) !== '<') throw new XmlScanError("expected '<'", pos);
    pos++;

    const name = readName();
    const { prefix, local } = splitQName(name);
    const attrs = readAttrs();
    skipWhitespace();

    if (startsWith('/>')) {
      pos += 2;
      return {
        type: 'element',
        name,
        prefix,
        local,
        attrs,
        children: [],
        span: [start, pos],
        innerSpan: null,
        selfClosing: true,
      };
    }

    if (at(pos) !== '>') throw new XmlScanError(`malformed start tag for ${name}`, pos);
    pos++;
    const innerStart = pos;

    const children: XmlNode[] = [];
    let innerEnd = pos;

    for (;;) {
      if (pos >= source.length) throw new XmlScanError(`unclosed element ${name}`, start);

      if (at(pos) === '<') {
        if (startsWith('</')) {
          innerEnd = pos;
          pos += 2;
          const closeName = readName();
          if (closeName !== name) {
            throw new XmlScanError(`closing tag ${closeName} does not match ${name}`, pos);
          }
          skipWhitespace();
          if (at(pos) !== '>') throw new XmlScanError(`malformed end tag for ${name}`, pos);
          pos++;
          break;
        }

        const nonElement = scanNonElement();
        if (nonElement !== null) {
          children.push(nonElement);
          continue;
        }

        children.push(scanElement());
        continue;
      }

      // Character data up to the next markup.
      const textStart = pos;
      const next = source.indexOf('<', pos);
      const textEnd = next === -1 ? source.length : next;
      const raw = source.slice(textStart, textEnd);
      pos = textEnd;
      children.push({ type: 'text', text: decodeEntities(raw), span: [textStart, textEnd] });
    }

    return {
      type: 'element',
      name,
      prefix,
      local,
      attrs,
      children,
      span: [start, pos],
      innerSpan: [innerStart, innerEnd],
      selfClosing: false,
    };
  };

  // --- document level -----------------------------------------------------

  const prologStart = pos;
  for (;;) {
    skipWhitespace();
    if (pos >= source.length) throw new XmlScanError('document has no root element', pos);
    if (at(pos) === '<' && !startsWith('<!') && !startsWith('<?')) break;
    if (scanNonElement() === null) break;
  }
  const prologEnd = pos;

  const root = scanElement();
  const epilogStart = pos;

  return {
    source,
    root,
    prologSpan: [prologStart, prologEnd],
    epilogSpan: [epilogStart, source.length],
  };
}

// ---------------------------------------------------------------------------
// Convenience accessors
// ---------------------------------------------------------------------------

export const attrValue = (el: XmlElement, name: string): string | undefined =>
  el.attrs.find((a) => a.name === name)?.value;

/** Find an attribute by local name, ignoring which prefix was used. */
export const attrByLocal = (el: XmlElement, local: string): XmlAttr | undefined =>
  el.attrs.find((a) => a.local === local);

export const childElements = (el: XmlElement): XmlElement[] =>
  el.children.filter((c): c is XmlElement => c.type === 'element');

export const firstChild = (el: XmlElement, name: string): XmlElement | undefined =>
  el.children.find((c): c is XmlElement => c.type === 'element' && c.name === name);

/** Namespace declarations on an element, as prefix -> URI. */
export function namespaceDeclarations(el: XmlElement): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of el.attrs) {
    if (a.name === 'xmlns') out[''] = a.value;
    else if (a.prefix === 'xmlns') out[a.local] = a.value;
  }
  return out;
}
