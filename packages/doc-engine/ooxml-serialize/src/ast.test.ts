/**
 * AST round-trip tests.
 *
 * These duplicate what the corpus suite measures, deliberately. The corpus is
 * the backbone instrument but it is real client contracts, so `corpus/files/` is
 * git-ignored and CI cannot run it. Without committed coverage, every fidelity
 * property proven here would be enforced only on one developer's machine.
 *
 * Each fixture below is a shape that actually appeared in the corpus and was
 * actually losing data. The comments say which.
 */

import { describe, expect, it } from 'vitest';
import { createContext, importBody, scanXml, type XmlElement } from '@agmx/ooxml-parse';
import { emitBodyXml } from './ast.js';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const W14 = 'http://schemas.microsoft.com/office/word/2010/wordml';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const wrap = (body: string): string =>
  `<w:document xmlns:w="${W}" xmlns:w14="${W14}" xmlns:r="${R}"><w:body>${body}</w:body></w:document>`;

/** Import a body then rebuild it from the model alone, ignoring source spans. */
function rebuild(bodyXml: string): string {
  const doc = scanXml(wrap(bodyXml));
  const bodyEl = doc.root.children.find(
    (c): c is XmlElement => c.type === 'element' && c.local === 'body',
  );
  if (bodyEl === undefined) throw new Error('no body');
  const ast = importBody(createContext(doc), bodyEl);
  const out = emitBodyXml(ast, { preferSource: false });
  expect(out).not.toContain('NaN');
  return out.replace(/^<w:body>/, '').replace(/<\/w:body>$/, '');
}

/** Re-emit by slicing source spans — the production path. */
function slice(bodyXml: string): string {
  const doc = scanXml(wrap(bodyXml));
  const bodyEl = doc.root.children.find(
    (c): c is XmlElement => c.type === 'element' && c.local === 'body',
  );
  if (bodyEl === undefined) throw new Error('no body');
  const ast = importBody(createContext(doc), bodyEl);
  return emitBodyXml(ast, { source: doc.source, preferSource: true });
}

describe('source-slicing re-emits byte-identically', () => {
  it('reproduces the body exactly for a document with mixed content', () => {
    const body = `<w:p w:rsidR='00AB'><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t xml:space="preserve"> Hi </w:t></w:r></w:p>`;
    const doc = scanXml(wrap(body));
    const bodyEl = doc.root.children.find(
      (c): c is XmlElement => c.type === 'element' && c.local === 'body',
    );
    expect(slice(body)).toBe(doc.source.slice(bodyEl!.span[0], bodyEl!.span[1]));
  });
});

describe('toggle spelling survives a model rebuild', () => {
  // Was 150 of 231 remaining gaps: `w:val="false"` came back as `w:val="0"` and
  // `w:val="1"` came back as an absent attribute. Same meaning, different bytes,
  // reported on every round-trip forever.

  it.each([
    ['<w:b/>', 'bare on'],
    ['<w:b w:val="0"/>', 'canonical off'],
    ['<w:b w:val="false"/>', 'word-style off'],
    ['<w:b w:val="1"/>', 'explicit on'],
    ['<w:b w:val="true"/>', 'verbose on'],
    ['<w:b w:val="off"/>', 'legacy off'],
    ['<w:i w:val="1"/>', 'italic explicit on'],
    ['<w:widowControl w:val="1"/>', 'paragraph-level toggle'],
  ])('re-emits %s unchanged (%s)', (toggle) => {
    const inRun = toggle.startsWith('<w:widowControl');
    const body = inRun
      ? `<w:p><w:pPr>${toggle}</w:pPr></w:p>`
      : `<w:p><w:r><w:rPr>${toggle}</w:rPr><w:t>x</w:t></w:r></w:p>`;
    expect(rebuild(body)).toContain(toggle);
  });
});

describe('indent edge names survive a model rebuild', () => {
  // Was 15% of gaps: `w:left` normalised to `w:start`, rewriting the file to say
  // the same thing in newer words.

  it('keeps the legacy left/right spelling', () => {
    const body = `<w:p><w:pPr><w:ind w:left="720" w:right="360" w:hanging="360"/></w:pPr></w:p>`;
    const out = rebuild(body);
    expect(out).toContain('w:left="720"');
    expect(out).toContain('w:right="360"');
    expect(out).not.toContain('w:start=');
  });

  it('keeps the modern start/end spelling', () => {
    const body = `<w:p><w:pPr><w:ind w:start="720" w:end="360"/></w:pPr></w:p>`;
    const out = rebuild(body);
    expect(out).toContain('w:start="720"');
    expect(out).not.toContain('w:left=');
  });
});

describe('unmodelled attributes survive via the L2 bag', () => {
  // Was 68% of gaps. Theme attributes accompany w:color and w:rFonts on nearly
  // every run Word writes, and modelling only w:val silently dropped them.

  it('keeps theme attributes on w:color', () => {
    const body = `<w:p><w:r><w:rPr><w:color w:val="4472C4" w:themeColor="accent1" w:themeShade="BF"/></w:rPr><w:t>x</w:t></w:r></w:p>`;
    const out = rebuild(body);
    expect(out).toContain('w:themeColor="accent1"');
    expect(out).toContain('w:themeShade="BF"');
  });

  it('keeps theme attributes on w:rFonts', () => {
    const body = `<w:p><w:r><w:rPr><w:rFonts w:ascii="Arial" w:cstheme="minorHAnsi" w:eastAsiaTheme="minorEastAsia"/></w:rPr><w:t>x</w:t></w:r></w:p>`;
    const out = rebuild(body);
    expect(out).toContain('w:cstheme="minorHAnsi"');
    expect(out).toContain('w:eastAsiaTheme="minorEastAsia"');
  });

  it('keeps w14 paragraph and row identifiers', () => {
    const body = `<w:tbl><w:tblGrid><w:gridCol w:w="100"/></w:tblGrid><w:tr w14:paraId="12AB" w14:textId="34CD"><w:tc><w:p/></w:tc></w:tr></w:tbl>`;
    const out = rebuild(body);
    expect(out).toContain('w14:paraId="12AB"');
    expect(out).toContain('w14:textId="34CD"');
  });

  it('keeps themeFill on shading and w:code on page size', () => {
    expect(
      rebuild(`<w:p><w:pPr><w:shd w:val="clear" w:fill="D9E2F3" w:themeFill="accent1"/></w:pPr></w:p>`),
    ).toContain('w:themeFill="accent1"');
    expect(rebuild(`<w:sectPr><w:pgSz w:w="12240" w:h="15840" w:code="1"/></w:sectPr>`)).toContain(
      'w:code="1"',
    );
  });
});

describe('elements we do not model are preserved, not counted and dropped', () => {
  it('keeps w:tblPrEx on a table row', () => {
    // These were being tallied as "preserved" while never being stored - the
    // exact failure the preservation model exists to prevent.
    const body = `<w:tbl><w:tblGrid><w:gridCol w:w="100"/></w:tblGrid><w:tr><w:tblPrEx><w:tblBorders/></w:tblPrEx><w:tc><w:p/></w:tc></w:tr></w:tbl>`;
    expect(rebuild(body)).toContain('<w:tblPrEx><w:tblBorders/></w:tblPrEx>');
  });

  it('keeps mc:AlternateContent verbatim without descending into it', () => {
    const alt = `<mc:AlternateContent xmlns:mc="urn:mc"><mc:Choice Requires='wps'><!-- keep --></mc:Choice></mc:AlternateContent>`;
    expect(rebuild(`<w:p><w:r>${alt}</w:r></w:p>`)).toContain(alt);
  });

  it('keeps field codes and content controls', () => {
    const body = `<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r></w:p>`;
    const out = rebuild(body);
    expect(out).toContain('<w:fldChar w:fldCharType="begin"/>');
    expect(out).toContain('<w:instrText xml:space="preserve"> PAGE </w:instrText>');
  });
});

describe('structural positions are preserved', () => {
  it('leaves w:pPr where the source put it, even ahead of a range marker', () => {
    // Word (Mac) writes commentRangeStart before pPr. Lifting pPr into its own
    // field and always emitting it first silently relocated the comment anchor.
    const body = `<w:p><w:commentRangeStart w:id="0"/><w:pPr><w:spacing w:after="120"/></w:pPr><w:r><w:t>x</w:t></w:r></w:p>`;
    const out = rebuild(body);
    expect(out.indexOf('commentRangeStart')).toBeLessThan(out.indexOf('<w:pPr>'));
  });

  it('emits w:pPr first in the ordinary case', () => {
    const out = rebuild(`<w:p><w:pPr><w:spacing w:after="120"/></w:pPr><w:r><w:t>x</w:t></w:r></w:p>`);
    expect(out.indexOf('<w:pPr>')).toBeLessThan(out.indexOf('<w:r>'));
  });
});

describe('section properties tolerate partial attribute sets', () => {
  it('keeps page margins written without header and footer', () => {
    // Requiring all six meant the whole element failed to build and the
    // document lost its margins outright.
    const body = `<w:sectPr><w:pgMar w:top="1660" w:right="820" w:bottom="280" w:left="960"/></w:sectPr>`;
    const out = rebuild(body);
    expect(out).toContain('w:top="1660"');
    expect(out).toContain('w:left="960"');
    expect(out).not.toContain('w:header=');
  });
});

describe('tracked changes and merged cells', () => {
  it('keeps deleted text as w:delText rather than accepting the deletion', () => {
    const body = `<w:p><w:del w:id="1" w:author="Counsel" w:date="2026-01-01T00:00:00Z"><w:r><w:delText>removed</w:delText></w:r></w:del></w:p>`;
    const out = rebuild(body);
    expect(out).toContain('<w:delText>removed</w:delText>');
    expect(out).toContain('w:author="Counsel"');
    expect(out).not.toContain('<w:t>removed</w:t>');
  });

  it('keeps an insertion revision', () => {
    const body = `<w:p><w:ins w:id="2" w:author="Counsel"><w:r><w:t>added</w:t></w:r></w:ins></w:p>`;
    expect(rebuild(body)).toContain('<w:ins w:id="2" w:author="Counsel">');
  });

  it('distinguishes a continuing vertical merge from a restarting one', () => {
    // A bare <w:vMerge/> means "continue". Reading it as "restart" splits merged
    // cells apart, which visibly wrecks contract tables.
    const body = `<w:tbl><w:tblGrid><w:gridCol w:w="100"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr><w:p/></w:tc></w:tr><w:tr><w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p/></w:tc></w:tr></w:tbl>`;
    const out = rebuild(body);
    expect(out).toContain('<w:vMerge w:val="restart"/>');
    expect(out).toContain('<w:vMerge/>');
  });

  it('keeps gridSpan for horizontally merged cells', () => {
    const body = `<w:tbl><w:tblGrid><w:gridCol w:w="100"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:gridSpan w:val="3"/></w:tcPr><w:p/></w:tc></w:tr></w:tbl>`;
    expect(rebuild(body)).toContain('<w:gridSpan w:val="3"/>');
  });
});

describe('text handling', () => {
  it('keeps xml:space="preserve" and the exact spacing it protects', () => {
    const body = `<w:p><w:r><w:t xml:space="preserve">  padded  </w:t></w:r></w:p>`;
    expect(rebuild(body)).toContain('<w:t xml:space="preserve">  padded  </w:t>');
  });

  it('re-encodes markup characters in text', () => {
    const body = `<w:p><w:r><w:t>Smith &amp; Co &lt;Ltd&gt;</w:t></w:r></w:p>`;
    expect(rebuild(body)).toContain('Smith &amp; Co &lt;Ltd&gt;');
  });

  it('keeps an empty text element rather than collapsing it', () => {
    expect(rebuild(`<w:p><w:r><w:t></w:t></w:r></w:p>`)).toContain('<w:t></w:t>');
  });

  it('keeps breaks and tabs with their attributes', () => {
    const body = `<w:p><w:r><w:br w:type="page"/><w:tab/><w:br/></w:r></w:p>`;
    const out = rebuild(body);
    expect(out).toContain('<w:br w:type="page"/>');
    expect(out).toContain('<w:tab/>');
  });
});

describe('numbering and hyperlinks', () => {
  it('keeps a numbering reference with its level', () => {
    const body = `<w:p><w:pPr><w:numPr><w:ilvl w:val="2"/><w:numId w:val="7"/></w:numPr></w:pPr></w:p>`;
    const out = rebuild(body);
    expect(out).toContain('<w:ilvl w:val="2"/>');
    expect(out).toContain('<w:numId w:val="7"/>');
  });

  it('keeps a hyperlink relationship id', () => {
    const body = `<w:p><w:hyperlink r:id="rId5" w:history="1"><w:r><w:t>link</w:t></w:r></w:hyperlink></w:p>`;
    const out = rebuild(body);
    expect(out).toContain('r:id="rId5"');
    expect(out).toContain('w:history="1"');
  });
});

describe('field codes', () => {
  it('keeps a w:fldChar sequence and its instruction text', () => {
    // Both halves are ordinary runs. Preserving them opaquely would still
    // round-trip losslessly, but the point of modelling them is that the
    // studio can plan around them — evaluate PAGE against its own pagination,
    // hide the instruction text — which an opaque blob cannot support.
    const body = `<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE \* MERGEFORMAT </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>3</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>`;
    const out = rebuild(body);
    expect(out).toContain('<w:fldChar w:fldCharType="begin"/>');
    expect(out).toContain('<w:instrText xml:space="preserve"> PAGE \* MERGEFORMAT </w:instrText>');
    expect(out).toContain('<w:fldChar w:fldCharType="separate"/>');
    expect(out).toContain('<w:fldChar w:fldCharType="end"/>');
  });

  it('keeps a w:delInstrText from a deleted field', () => {
    const body = `<w:p><w:del w:id="1" w:author="A"><w:r><w:delInstrText xml:space="preserve"> PAGE </w:delInstrText></w:r></w:del></w:p>`;
    expect(rebuild(body)).toContain('<w:delInstrText xml:space="preserve"> PAGE </w:delInstrText>');
  });

  it('keeps a w:fldSimple wrapper with its instruction and cached result', () => {
    // The other field encoding: instruction as an attribute, cached result as
    // ordinary child runs, no begin/separate/end sequence. Falling back to
    // opaque preservation for this one still round-trips the bytes, but it
    // also means the cached page count silently never updates on screen —
    // this is exactly the shape that produced "Page 2 of" with nothing after.
    const body = `<w:p><w:fldSimple w:instr=" NUMPAGES  \* MERGEFORMAT "><w:r><w:t>12</w:t></w:r></w:fldSimple></w:p>`;
    const out = rebuild(body);
    expect(out).toContain('w:instr=" NUMPAGES  \* MERGEFORMAT "');
    expect(out).toContain('<w:t>12</w:t>');
  });

  it('keeps w:dirty on a fldSimple', () => {
    const body = `<w:p><w:fldSimple w:instr=" PAGE " w:dirty="1"><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p>`;
    expect(rebuild(body)).toContain('w:dirty="1"');
  });
});

describe('floating tables (w:tblpPr)', () => {
  // A table can float at fixed page coordinates instead of joining the normal
  // paragraph flow — the same idea as an anchored image, but for a whole
  // table. This was previously falling into the raw-props bag: byte-exact on
  // round-trip, but structurally invisible to layout, which is what let a
  // floating checkbox list get paginated as if it were an ordinary flow block
  // and drag every page break after it out of position.

  it('keeps the anchor attributes and absolute coordinates', () => {
    const body = `<w:tbl><w:tblPr><w:tblpPr w:leftFromText="141" w:rightFromText="141" w:vertAnchor="text" w:horzAnchor="page" w:tblpX="817" w:tblpY="3384"/><w:tblW w:w="6533" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="6533"/></w:tblGrid><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl>`;
    const out = rebuild(body);
    expect(out).toContain('w:vertAnchor="text"');
    expect(out).toContain('w:horzAnchor="page"');
    expect(out).toContain('w:tblpX="817"');
    expect(out).toContain('w:tblpY="3384"');
    expect(out).toContain('w:leftFromText="141"');
    expect(out).toContain('w:rightFromText="141"');
  });

  it('keeps named alignment specs instead of absolute coordinates', () => {
    // The "Parties" box in the corpus floats via tblpXSpec="right", not an
    // absolute X — both forms are legal and mutually exclusive per axis.
    const body = `<w:tbl><w:tblPr><w:tblpPr w:vertAnchor="text" w:horzAnchor="margin" w:tblpXSpec="right" w:tblpY="969"/><w:tblW w:w="5651" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="5651"/></w:tblGrid><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl>`;
    const out = rebuild(body);
    expect(out).toContain('w:tblpXSpec="right"');
    expect(out).toContain('w:tblpY="969"');
    expect(out).not.toContain('w:tblpX=');
  });

  it('leaves an ordinary in-flow table without a tblpPr at all', () => {
    const body = `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="5000"/></w:tblGrid><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl>`;
    expect(rebuild(body)).not.toContain('tblpPr');
  });
});

// `w:tblLook`/`w:tblStyleRowBandSize`/`w:tblStyleColBandSize` were parsed
// into `TableProps` for issue #64 (tblStylePr conditional-formatting overlay
// gating) but never emitted back out — silently dropped on a model-alone
// rebuild while still round-tripping byte-identically via source-slicing,
// which is exactly the gap that mode exists to catch. Found live via
// `corpus/gov-forms/caltrans-rfp-example.docx`'s "Model rebuild: N gaps"
// fidelity check reporting 4 regressions, one per table in that document.
describe('w:tblLook', () => {
  it('keeps the six named boolean attributes', () => {
    const body = `<w:tbl><w:tblPr><w:tblLook w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid><w:gridCol w:w="100"/></w:tblGrid><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl>`;
    const out = rebuild(body);
    expect(out).toContain('w:firstRow="1"');
    expect(out).toContain('w:lastRow="0"');
    expect(out).toContain('w:firstColumn="1"');
    expect(out).toContain('w:lastColumn="0"');
    expect(out).toContain('w:noHBand="0"');
    expect(out).toContain('w:noVBand="1"');
  });

  it('recomputes the legacy w:val bitmask from the named attributes', () => {
    // firstRow(0x20) + firstColumn(0x80) + noVBand(0x400) = 0x4A0, matching
    // the real caltrans-rfp-example.docx fixture's own "04A0".
    const body = `<w:tbl><w:tblPr><w:tblLook w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid><w:gridCol w:w="100"/></w:tblGrid><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl>`;
    expect(rebuild(body)).toContain('w:val="04A0"');
  });

  it('round-trips a legacy val-only tblLook to the named attributes plus the same bitmask', () => {
    const body = `<w:tbl><w:tblPr><w:tblLook w:val="04A0"/></w:tblPr><w:tblGrid><w:gridCol w:w="100"/></w:tblGrid><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl>`;
    const out = rebuild(body);
    expect(out).toContain('w:firstRow="1"');
    expect(out).toContain('w:firstColumn="1"');
    expect(out).toContain('w:noVBand="1"');
    expect(out).toContain('w:val="04A0"');
  });

  it('omits tblLook entirely when the source table has none', () => {
    const body = `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="dxa"/></w:tblPr><w:tblGrid><w:gridCol w:w="5000"/></w:tblGrid><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl>`;
    expect(rebuild(body)).not.toContain('tblLook');
  });

  it('keeps tblStyleRowBandSize and tblStyleColBandSize', () => {
    const body = `<w:tbl><w:tblPr><w:tblStyleRowBandSize w:val="2"/><w:tblStyleColBandSize w:val="3"/></w:tblPr><w:tblGrid><w:gridCol w:w="100"/></w:tblGrid><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl>`;
    const out = rebuild(body);
    expect(out).toContain('<w:tblStyleRowBandSize w:val="2"/>');
    expect(out).toContain('<w:tblStyleColBandSize w:val="3"/>');
  });
});

describe('content controls (w:sdt)', () => {
  // Word's checkbox form fields, plain-text fields and dropdowns are all one
  // of these. We do not model control semantics (checked state, dropdown
  // items) - sdtPr is preserved whole - but we do descend into sdtContent, and
  // that's the difference between a checkbox glyph reaching the page and not:
  // the character itself is an ordinary run inside sdtContent, and treating
  // the whole w:sdt as opaque (the previous behaviour) preserved it for export
  // but made it invisible to every render and measurement path.

  it('keeps the checkbox glyph reachable through the content control', () => {
    const body = `<w:p><w:sdt><w:sdtPr><w:id w:val="123"/><w14:checkbox><w14:checked w14:val="0"/></w14:checkbox></w:sdtPr><w:sdtContent><w:r><w:rPr><w:color w:val="FC1921"/></w:rPr><w:t>☐</w:t></w:r></w:sdtContent></w:sdt></w:p>`;
    const out = rebuild(body);
    expect(out).toContain('<w:t>☐</w:t>');
    expect(out).toContain('w14:checkbox');
    expect(out).toContain('w:val="123"');
  });

  it('keeps sdtEndPr when present', () => {
    const body = `<w:p><w:sdt><w:sdtPr><w:id w:val="1"/></w:sdtPr><w:sdtContent><w:r><w:t>x</w:t></w:r></w:sdtContent><w:sdtEndPr><w:rPr><w:b/></w:rPr></w:sdtEndPr></w:sdt></w:p>`;
    expect(rebuild(body)).toContain('<w:sdtEndPr><w:rPr><w:b/></w:rPr></w:sdtEndPr>');
  });

  it('handles a content control with no sdtContent at all', () => {
    const body = `<w:p><w:sdt><w:sdtPr><w:id w:val="1"/></w:sdtPr></w:sdt></w:p>`;
    expect(() => rebuild(body)).not.toThrow();
  });

  it('supports a content control nested inside another', () => {
    const body = `<w:p><w:sdt><w:sdtPr><w:id w:val="1"/></w:sdtPr><w:sdtContent><w:sdt><w:sdtPr><w:id w:val="2"/></w:sdtPr><w:sdtContent><w:r><w:t>inner</w:t></w:r></w:sdtContent></w:sdt></w:sdtContent></w:sdt></w:p>`;
    expect(rebuild(body)).toContain('<w:t>inner</w:t>');
  });
});

describe('w:pPrChange survives a model rebuild', () => {
  it('re-emits the change and the properties it records', () => {
    const body =
      '<w:p><w:pPr><w:ind w:left="720"/>' +
      '<w:pPrChange w:id="7" w:author="Counsel A" w:date="2026-04-01T10:00:00Z">' +
      '<w:pPr><w:ind w:left="360"/></w:pPr>' +
      '</w:pPrChange></w:pPr>' +
      '<w:r><w:t>Clause</w:t></w:r></w:p>';
    expect(rebuild(body)).toBe(body);
  });

  describe('Batch 5 and 6 features', () => {
    it('charStyle (w:rStyle)', () => {
      const body = '<w:p><w:r><w:rPr><w:rStyle w:val="Strong"/></w:rPr><w:t>text</w:t></w:r></w:p>';
      expect(rebuild(body)).toBe(body);
    });
    it('language (w:lang)', () => {
      const body = '<w:p><w:r><w:rPr><w:lang w:val="en-GB"/></w:rPr><w:t>text</w:t></w:r></w:p>';
      expect(rebuild(body)).toBe(body);
    });
    it('letterSpacing (w:spacing)', () => {
      const body = '<w:p><w:r><w:rPr><w:spacing w:val="40"/></w:rPr><w:t>text</w:t></w:r></w:p>';
      expect(rebuild(body)).toBe(body);
    });
    it('hangingIndent (w:ind)', () => {
      const body = '<w:p><w:pPr><w:ind w:left="720" w:hanging="720"/></w:pPr><w:r><w:t>text</w:t></w:r></w:p>';
      expect(rebuild(body)).toBe(body);
    });
    it('cellAlign (w:vAlign)', () => {
      const body = '<w:tbl><w:tblGrid><w:gridCol w:w="1000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:vAlign w:val="center"/></w:tcPr><w:p/></w:tc></w:tr></w:tbl>';
      expect(rebuild(body)).toBe(body);
    });
    it('cantSplit (w:cantSplit)', () => {
      const body = '<w:tbl><w:tblGrid><w:gridCol w:w="1000"/></w:tblGrid><w:tr><w:trPr><w:cantSplit/></w:trPr><w:tc><w:p/></w:tc></w:tr></w:tbl>';
      expect(rebuild(body)).toBe(body);
    });
    it('headerRow (w:tblHeader)', () => {
      const body = '<w:tbl><w:tblGrid><w:gridCol w:w="1000"/></w:tblGrid><w:tr><w:trPr><w:tblHeader/></w:trPr><w:tc><w:p/></w:tc></w:tr></w:tbl>';
      expect(rebuild(body)).toBe(body);
    });
    it('cellMargins (w:tcMar)', () => {
      // With type="dxa" and w="144" per edge
      const body = '<w:tbl><w:tblGrid><w:gridCol w:w="1000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcMar><w:top w:w="144" w:type="dxa"/><w:left w:w="144" w:type="dxa"/><w:bottom w:w="144" w:type="dxa"/><w:right w:w="144" w:type="dxa"/></w:tcMar></w:tcPr><w:p/></w:tc></w:tr></w:tbl>';
      expect(rebuild(body)).toBe(body);
    });
    it('tableBorders (w:tblBorders)', () => {
      const body = '<w:tbl><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="auto"/><w:left w:val="single" w:sz="4" w:color="auto"/><w:bottom w:val="single" w:sz="4" w:color="auto"/><w:right w:val="single" w:sz="4" w:color="auto"/><w:insideH w:val="single" w:sz="4" w:color="auto"/><w:insideV w:val="single" w:sz="4" w:color="auto"/></w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="1000"/></w:tblGrid><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl>';
      expect(rebuild(body)).toBe(body);
    });
  });

  it('places it last, after w:sectPr', () => {
    const body =
      '<w:p><w:pPr><w:pStyle w:val="Normal"/>' +
      '<w:rPr><w:b/></w:rPr>' +
      '<w:sectPr><w:type w:val="continuous"/></w:sectPr>' +
      '<w:pPrChange w:id="8" w:author="A"><w:pPr/></w:pPrChange>' +
      '</w:pPr></w:p>';
    const out = rebuild(body);
    expect(out.indexOf('w:pPrChange')).toBeGreaterThan(out.indexOf('w:sectPr'));
    expect(out).toBe(body);
  });

  it('never nests a pPrChange or an rPr inside the recorded properties', () => {
    // Both are forbidden by the schema inside `w:pPrChange/w:pPr`. A model that
    // holds them anyway must not be able to write an invalid document — Word
    // refuses to open one, and the failure is at the counterparty's end.
    const body =
      '<w:p><w:pPr><w:pPrChange w:id="9" w:author="A"><w:pPr>' +
      '<w:ind w:left="360"/></w:pPr></w:pPrChange></w:pPr></w:p>';
    const doc = scanXml(wrap(body));
    const bodyEl = doc.root.children.find(
      (c): c is XmlElement => c.type === 'element' && c.local === 'body',
    );
    if (bodyEl === undefined) throw new Error('no body');
    const ast = importBody(createContext(doc), bodyEl);

    const para = ast.children[0] as unknown as {
      pPr: { pPrChange: { pPr: Record<string, unknown> } };
    };
    // Plant both, as a buggy command elsewhere might.
    para.pPr.pPrChange.pPr['pPrChange'] = { revisionId: 'x', author: 'B' };
    para.pPr.pPrChange.pPr['markRunProps'] = { bold: { value: true } };

    const out = emitBodyXml(ast, { preferSource: false });
    const inner = out.slice(out.indexOf('<w:pPrChange'));
    expect(inner).not.toContain('<w:rPr>');
    expect(inner.match(/<w:pPrChange/g)).toHaveLength(1);
  });

  it('slices unchanged, so an untouched paragraph is byte-identical', () => {
    const body =
      '<w:p><w:pPr><w:pPrChange w:id="1" w:author="A"><w:pPr/></w:pPrChange></w:pPr></w:p>';
    expect(slice(body)).toBe(`<w:body>${body}</w:body>`);
  });
});

describe('table cell border edge names survive a model rebuild', () => {
  // Found via a real LibreOffice-produced file: w:tcBorders/w:end was written
  // back as w:right on a model rebuild, which is what BORDER_ORDER always did
  // for the side edges regardless of what the source said. Undetectable by
  // ast-slice (unedited borders keep their source span) and invisible until a
  // command edits a cell's borders and the rebuilt path runs for real.

  it('keeps the modern start/end spelling on a table cell', () => {
    const body =
      '<w:tbl><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid>' +
      '<w:tr><w:tc><w:tcPr>' +
      '<w:tcBorders><w:start w:val="single" w:sz="4" w:color="auto"/>' +
      '<w:end w:val="single" w:sz="4" w:color="auto"/></w:tcBorders>' +
      '</w:tcPr><w:p/></w:tc></w:tr></w:tbl>';
    const out = rebuild(body);
    expect(out).toContain('<w:start');
    expect(out).toContain('<w:end');
    expect(out).not.toContain('<w:left');
    expect(out).not.toContain('<w:right');
  });

  it('keeps the legacy left/right spelling', () => {
    const body =
      '<w:tbl><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid>' +
      '<w:tr><w:tc><w:tcPr>' +
      '<w:tcBorders><w:left w:val="single" w:sz="4"/>' +
      '<w:right w:val="single" w:sz="4"/></w:tcBorders>' +
      '</w:tcPr><w:p/></w:tc></w:tr></w:tbl>';
    const out = rebuild(body);
    expect(out).toContain('<w:left');
    expect(out).toContain('<w:right');
    expect(out).not.toContain('<w:start');
    expect(out).not.toContain('<w:end');
  });

  it('top and bottom are unaffected by either spelling', () => {
    const body =
      '<w:tbl><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid>' +
      '<w:tr><w:tc><w:tcPr>' +
      '<w:tcBorders><w:top w:val="single"/><w:start w:val="single"/>' +
      '<w:bottom w:val="single"/><w:end w:val="single"/></w:tcBorders>' +
      '</w:tcPr><w:p/></w:tc></w:tr></w:tbl>';
    const out = rebuild(body);
    expect(out).toContain('<w:top');
    expect(out).toContain('<w:bottom');
  });
});

describe('tracked table row and cell insert/delete survive a model rebuild', () => {
  // The table-level twin of the paragraph mark (7.14): w:ins/w:del as direct
  // children of w:trPr record a whole inserted or deleted row, and w:cellIns/
  // w:cellDel inside w:tcPr do the same for a single cell.

  it('keeps a tracked row deletion, leading the trPr sequence', () => {
    const body =
      '<w:tbl><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid>' +
      '<w:tr><w:trPr><w:del w:id="5" w:author="Counsel A" w:date="2026-01-01T00:00:00Z"/>' +
      '<w:cantSplit/></w:trPr><w:tc><w:p/></w:tc></w:tr></w:tbl>';
    const out = rebuild(body);
    expect(out).toContain(
      '<w:del w:id="5" w:author="Counsel A" w:date="2026-01-01T00:00:00Z"/>',
    );
    expect(out.indexOf('<w:del')).toBeLessThan(out.indexOf('<w:cantSplit'));
  });

  it('keeps a tracked row insertion', () => {
    const body =
      '<w:tbl><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid>' +
      '<w:tr><w:trPr><w:ins w:id="6" w:author="B"/></w:trPr>' +
      '<w:tc><w:p/></w:tc></w:tr></w:tbl>';
    expect(rebuild(body)).toContain('<w:ins w:id="6" w:author="B"/>');
  });

  it('keeps a tracked cell insertion and deletion, leading the tcPr sequence', () => {
    const body =
      '<w:tbl><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid>' +
      '<w:tr><w:tc><w:tcPr><w:cellIns w:id="7" w:author="A"/>' +
      '<w:gridSpan w:val="2"/></w:tcPr><w:p/></w:tc></w:tr></w:tbl>';
    const out = rebuild(body);
    expect(out).toContain('<w:cellIns w:id="7" w:author="A"/>');
    expect(out.indexOf('<w:cellIns')).toBeLessThan(out.indexOf('<w:gridSpan'));
  });
});

describe('w:noProof survives a model rebuild', () => {
  it('re-emits it before w:vanish', () => {
    const body = '<w:p><w:r><w:rPr><w:noProof/><w:vanish/></w:rPr><w:t>x</w:t></w:r></w:p>';
    const out = rebuild(body);
    expect(out).toContain('<w:noProof/>');
    expect(out.indexOf('<w:noProof')).toBeLessThan(out.indexOf('<w:vanish'));
  });
});

describe('w:trPrChange and w:tcPrChange survive a model rebuild', () => {
  // The table-level members of the same family as w:rPrChange and w:pPrChange:
  // the row or cell stayed, and something about it changed. Distinct from
  // w:ins/w:del in trPr, which say the row itself came or went.

  it('re-emits a row property change, last in the trPr sequence', () => {
    const body =
      '<w:tbl><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid>' +
      '<w:tr><w:trPr><w:cantSplit/>' +
      '<w:trPrChange w:id="9" w:author="A" w:date="2026-01-01T00:00:00Z">' +
      '<w:trPr><w:tblHeader/></w:trPr></w:trPrChange>' +
      '</w:trPr><w:tc><w:p/></w:tc></w:tr></w:tbl>';
    const out = rebuild(body);
    expect(out).toBe(body);
    expect(out.indexOf('<w:trPrChange')).toBeGreaterThan(out.indexOf('<w:cantSplit'));
  });

  it('re-emits a cell property change, last in the tcPr sequence', () => {
    const body =
      '<w:tbl><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid>' +
      '<w:tr><w:tc><w:tcPr><w:vAlign w:val="center"/>' +
      '<w:tcPrChange w:id="10" w:author="B">' +
      '<w:tcPr><w:vAlign w:val="top"/></w:tcPr></w:tcPrChange>' +
      '</w:tcPr><w:p/></w:tc></w:tr></w:tbl>';
    const out = rebuild(body);
    expect(out).toBe(body);
    expect(out.indexOf('<w:tcPrChange')).toBeGreaterThan(out.indexOf('<w:vAlign'));
  });

  it('never nests a change inside the recorded properties', () => {
    // The schema forbids it, and a document that has one is a document Word
    // refuses to open - a failure that lands at the counterparty's end.
    const body =
      '<w:tbl><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid>' +
      '<w:tr><w:trPr><w:trPrChange w:id="11" w:author="A">' +
      '<w:trPr><w:cantSplit/></w:trPr></w:trPrChange></w:trPr>' +
      '<w:tc><w:p/></w:tc></w:tr></w:tbl>';
    const doc = scanXml(wrap(body));
    const bodyEl = doc.root.children.find(
      (c): c is XmlElement => c.type === 'element' && c.local === 'body',
    );
    if (bodyEl === undefined) throw new Error('no body');
    const ast = importBody(createContext(doc), bodyEl);
    const row = (ast.children[0] as unknown as {
      rows: { trPr: { trPrChange: { trPr: Record<string, unknown> } } }[];
    }).rows[0]!;
    row.trPr.trPrChange.trPr['trPrChange'] = { revisionId: 'x', author: 'B' };

    const out = emitBodyXml(ast, { preferSource: false });
    expect(out.match(/<w:trPrChange/g)).toHaveLength(1);
  });
});

describe('w:tcMar and w:tblCellMar survive a model rebuild', () => {
  // Was a dead field: CellMargins was declared on the model but nothing ever
  // parsed into it or emitted it, so w:tcMar rode the rawProps bag - 502 of them
  // in one corpus file alone - while layout read `margins` and always got
  // undefined.

  it('re-emits cell margins with the legacy left/right spelling', () => {
    const body =
      '<w:tbl><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid>' +
      '<w:tr><w:tc><w:tcPr><w:tcMar>' +
      '<w:top w:w="80" w:type="dxa"/><w:left w:w="120" w:type="dxa"/>' +
      '<w:bottom w:w="80" w:type="dxa"/><w:right w:w="120" w:type="dxa"/>' +
      '</w:tcMar></w:tcPr><w:p/></w:tc></w:tr></w:tbl>';
    const out = rebuild(body);
    expect(out).toBe(body);
  });

  it('keeps the modern start/end spelling when the source used it', () => {
    const body =
      '<w:tbl><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid>' +
      '<w:tr><w:tc><w:tcPr><w:tcMar>' +
      '<w:start w:w="120" w:type="dxa"/><w:end w:w="120" w:type="dxa"/>' +
      '</w:tcMar></w:tcPr><w:p/></w:tc></w:tr></w:tbl>';
    const out = rebuild(body);
    expect(out).toContain('<w:start');
    expect(out).not.toContain('<w:left');
  });

  it('re-emits table-level w:tblCellMar', () => {
    const body =
      '<w:tbl><w:tblPr><w:tblCellMar>' +
      '<w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/>' +
      '</w:tblCellMar></w:tblPr>' +
      '<w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid>' +
      '<w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl>';
    expect(rebuild(body)).toBe(body);
  });

  it('keeps an explicit nil margin distinct from an absent one', () => {
    // `nil` means "no padding here", absent means "use Word's default". A
    // reader that collapses them silently widens every cell that asked for
    // none.
    const body =
      '<w:tbl><w:tblGrid><w:gridCol w:w="2000"/></w:tblGrid>' +
      '<w:tr><w:tc><w:tcPr><w:tcMar><w:left w:w="0" w:type="nil"/></w:tcMar>' +
      '</w:tcPr><w:p/></w:tc></w:tr></w:tbl>';
    expect(rebuild(body)).toContain('w:type="nil"');
  });
});
