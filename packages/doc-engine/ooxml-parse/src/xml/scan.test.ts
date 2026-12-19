import { describe, expect, it } from 'vitest';
import {
  attrValue,
  childElements,
  decodeEntities,
  namespaceDeclarations,
  scanXml,
  sliceInner,
  sliceRaw,
  XmlScanError,
  type XmlElement,
  type XmlNode,
} from './scan.js';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

describe('the verbatim-slice guarantee', () => {
  // This is the property the whole preservation model rests on: any node can be
  // re-emitted as a substring of the original source, so nothing is rebuilt and
  // nothing can drift.

  it('slices every node back to its exact source text', () => {
    const src = `<?xml version="1.0"?>\n<w:p xmlns:w="${W}" w:rsidR="00AB"><w:r><w:t xml:space="preserve"> Hello &amp; welcome </w:t></w:r></w:p>`;
    const doc = scanXml(src);

    const visit = (n: XmlNode): void => {
      expect(src.slice(n.span[0], n.span[1])).toBe(sliceRaw(doc, n));
      if (n.type === 'element') n.children.forEach(visit);
    };
    visit(doc.root);

    expect(sliceRaw(doc, doc.root)).toBe(
      `<w:p xmlns:w="${W}" w:rsidR="00AB"><w:r><w:t xml:space="preserve"> Hello &amp; welcome </w:t></w:r></w:p>`,
    );
  });

  it('reconstructs the whole document from prolog + root + epilog', () => {
    const src = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n<w:document xmlns:w="${W}"><w:body/></w:document>\r\n`;
    const doc = scanXml(src);
    const rebuilt =
      src.slice(doc.prologSpan[0], doc.prologSpan[1]) +
      sliceRaw(doc, doc.root) +
      src.slice(doc.epilogSpan[0], doc.epilogSpan[1]);
    expect(rebuilt).toBe(src);
  });

  it('preserves an unmodelled subtree exactly, including odd formatting', () => {
    // The realistic case: mc:AlternateContent, which must never be descended
    // into and rebuilt. Mixed quoting and an embedded comment are deliberate.
    const weird = `<mc:AlternateContent><mc:Choice Requires='wps'><!-- keep --><w:drawing a="1" b='2'/></mc:Choice></mc:AlternateContent>`;
    const src = `<w:p xmlns:w="${W}" xmlns:mc="urn:mc">${weird}</w:p>`;
    const doc = scanXml(src);
    const alt = childElements(doc.root)[0];
    expect(alt).toBeDefined();
    expect(sliceRaw(doc, alt as XmlElement)).toBe(weird);
  });

  it('distinguishes inner content from the full element', () => {
    const src = `<w:t xmlns:w="${W}">Hello</w:t>`;
    const doc = scanXml(src);
    expect(sliceRaw(doc, doc.root)).toBe(src);
    expect(sliceInner(doc, doc.root)).toBe('Hello');
  });

  it('gives empty inner content for a self-closing element', () => {
    const doc = scanXml(`<w:br xmlns:w="${W}"/>`);
    expect(doc.root.selfClosing).toBe(true);
    expect(sliceInner(doc, doc.root)).toBe('');
  });
});

describe('attributes', () => {
  it('retains the raw value and quote style alongside the decoded value', () => {
    // Needed so export can re-emit `&#38;` as `&#38;` rather than helpfully
    // rewriting it to `&amp;` and showing up as a diff on every round-trip.
    const doc = scanXml(`<a x="a &amp; b" y='c &#38; d'/>`);
    const [x, y] = doc.root.attrs;
    expect(x).toMatchObject({ value: 'a & b', rawValue: 'a &amp; b', quote: '"' });
    expect(y).toMatchObject({ value: 'c & d', rawValue: 'c &#38; d', quote: "'" });
  });

  it('splits qualified names into prefix and local', () => {
    const doc = scanXml(`<w:p xmlns:w="${W}" w:rsidR="00AB" xml:space="preserve"/>`);
    expect(doc.root).toMatchObject({ name: 'w:p', prefix: 'w', local: 'p' });
    expect(attrValue(doc.root, 'w:rsidR')).toBe('00AB');
    expect(attrValue(doc.root, 'xml:space')).toBe('preserve');
  });

  it('collects namespace declarations including the default namespace', () => {
    const doc = scanXml(`<r xmlns="urn:default" xmlns:w="${W}" xmlns:mc="urn:mc"/>`);
    expect(namespaceDeclarations(doc.root)).toEqual({
      '': 'urn:default',
      w: W,
      mc: 'urn:mc',
    });
  });

  it('tolerates whitespace and newlines inside a start tag', () => {
    const doc = scanXml(`<w:p\n   xmlns:w="${W}"\n   w:rsidR="00AB"\n/>`);
    expect(doc.root.selfClosing).toBe(true);
    expect(attrValue(doc.root, 'w:rsidR')).toBe('00AB');
  });
});

describe('text and entities', () => {
  it('decodes the predefined entities and numeric references', () => {
    expect(decodeEntities('a &lt;b&gt; &amp; &quot;c&quot; &apos;d&apos;')).toBe(
      `a <b> & "c" 'd'`,
    );
    expect(decodeEntities('&#65;&#x42;&#x1F600;')).toBe('AB\u{1F600}');
  });

  it('leaves an unknown entity untouched rather than guessing', () => {
    expect(decodeEntities('&nbsp;')).toBe('&nbsp;');
  });

  it('preserves significant leading and trailing space in text nodes', () => {
    const doc = scanXml(`<w:t xmlns:w="${W}" xml:space="preserve">  spaced  </w:t>`);
    const text = doc.root.children[0];
    expect(text?.type).toBe('text');
    expect(text?.type === 'text' ? text.text : null).toBe('  spaced  ');
  });

  it('scans CDATA as its own node', () => {
    const doc = scanXml(`<a><![CDATA[<not markup> & raw]]></a>`);
    const cdata = doc.root.children[0];
    expect(cdata?.type).toBe('cdata');
    expect(cdata?.type === 'cdata' ? cdata.text : null).toBe('<not markup> & raw');
  });

  it('scans comments and processing instructions without treating them as elements', () => {
    const doc = scanXml(`<a><!-- note --><?pi data?><b/></a>`);
    expect(doc.root.children.map((c) => c.type)).toEqual(['comment', 'pi', 'element']);
    expect(childElements(doc.root)).toHaveLength(1);
  });
});

describe('malformed input is refused, not repaired', () => {
  // A document we cannot read exactly is one we must refuse. Silently repairing
  // it would mean exporting something the counterparty did not send us.

  it('rejects a mismatched closing tag', () => {
    expect(() => scanXml('<a><b></c></a>')).toThrow(XmlScanError);
  });

  it('rejects an unclosed element', () => {
    expect(() => scanXml('<a><b></a>')).toThrow(XmlScanError);
  });

  it('rejects an unquoted attribute value', () => {
    expect(() => scanXml('<a x=1/>')).toThrow(XmlScanError);
  });

  it('rejects an unterminated comment', () => {
    expect(() => scanXml('<a><!-- oops </a>')).toThrow(XmlScanError);
  });

  it('reports the offset so the failure is locatable in a large part', () => {
    try {
      scanXml('<a><b></c></a>');
      expect.unreachable('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(XmlScanError);
      expect((e as XmlScanError).offset).toBeGreaterThan(0);
    }
  });
});

describe('realistic OOXML shapes', () => {
  it('scans a document part with prolog, nesting, and mixed content', () => {
    const src = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W}" xmlns:mc="urn:mc" mc:Ignorable="w14">
  <w:body>
    <w:p w:rsidR="00AB12">
      <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
      <w:r><w:t>Confidentiality</w:t></w:r>
    </w:p>
    <w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr>
  </w:body>
</w:document>`;
    const doc = scanXml(src);
    expect(doc.root.name).toBe('w:document');

    const body = childElements(doc.root)[0];
    expect(body?.name).toBe('w:body');

    const blocks = childElements(body as XmlElement);
    expect(blocks.map((b) => b.name)).toEqual(['w:p', 'w:sectPr']);

    // And the whole thing still reconstructs byte-for-byte.
    const rebuilt =
      src.slice(doc.prologSpan[0], doc.prologSpan[1]) +
      sliceRaw(doc, doc.root) +
      src.slice(doc.epilogSpan[0], doc.epilogSpan[1]);
    expect(rebuilt).toBe(src);
  });
});
