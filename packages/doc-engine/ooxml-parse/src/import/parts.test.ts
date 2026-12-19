import { describe, expect, it } from 'vitest';
import { mediaKeyFor, pickHeaderFooter, resolveHeadersFooters, resolveMedia } from './parts.js';
import { readOpcPackage, writeOpcPackage, textToBytes } from '../package/opc.js';

type Ref = { type: 'default' | 'first' | 'even'; relId: string };

const pick = (
  refs: Ref[] | undefined,
  pageIndex: number,
  titlePage: boolean,
  evenAndOdd: boolean,
): string | undefined =>
  pickHeaderFooter(refs, (id) => id, { pageIndex, titlePage, evenAndOddHeaders: evenAndOdd });

describe('pickHeaderFooter', () => {
  const all: Ref[] = [
    { type: 'default', relId: 'D' },
    { type: 'first', relId: 'F' },
    { type: 'even', relId: 'E' },
  ];

  it('uses the default header on an ordinary page', () => {
    expect(pick(all, 2, false, false)).toBe('D');
  });

  it('uses the first-page header only when the section enables a title page', () => {
    // A document can define a first-page header and never switch it on. Showing
    // it anyway puts a cover-page header on a contract that has no cover page.
    expect(pick(all, 0, true, false)).toBe('F');
    expect(pick(all, 0, false, false)).toBe('D');
  });

  it('uses the even header only when the document setting enables it', () => {
    // evenAndOddHeaders is a document-level switch, not a section-level one —
    // easy to wire to the wrong place and then wrong on every other page.
    expect(pick(all, 1, false, true)).toBe('E');
    expect(pick(all, 1, false, false)).toBe('D');
  });

  it('counts pages from one when deciding what is even', () => {
    // Page 2 is the first even page, which is index 1.
    expect(pick(all, 1, false, true)).toBe('E');
    expect(pick(all, 2, false, true)).toBe('D');
    expect(pick(all, 3, false, true)).toBe('E');
  });

  it('prefers the first-page header over the even rule on page one', () => {
    expect(pick(all, 0, true, true)).toBe('F');
  });

  it('falls back to default when the specific variant is not defined', () => {
    const onlyDefault: Ref[] = [{ type: 'default', relId: 'D' }];
    expect(pick(onlyDefault, 0, true, true)).toBe('D');
    expect(pick(onlyDefault, 1, false, true)).toBe('D');
  });

  it('returns nothing when a section declares no headers', () => {
    expect(pick(undefined, 0, false, false)).toBeUndefined();
    expect(pick([], 0, false, false)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Package resolution
// ---------------------------------------------------------------------------

const CT = `<?xml version="1.0"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

const ROOT_RELS = `<?xml version="1.0"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

const DOC_RELS = `<?xml version="1.0"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId10" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.png"/>
  <Relationship Id="rId11" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>
  <Relationship Id="rId12" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>
  <Relationship Id="rId13" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="https://example.invalid/x.png" TargetMode="External"/>
</Relationships>`;

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const HEADER = `<?xml version="1.0"?><w:hdr xmlns:w="${W}"><w:p><w:r><w:t>Confidential</w:t></w:r></w:p></w:hdr>`;
const FOOTER = `<?xml version="1.0"?><w:ftr xmlns:w="${W}"><w:p><w:r><w:t>Page</w:t></w:r></w:p></w:ftr>`;
const DOCUMENT = `<?xml version="1.0"?><w:document xmlns:w="${W}"><w:body/></w:document>`;

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

function buildPackage() {
  const bytes = writeOpcPackage(
    [
      { path: '[Content_Types].xml', bytes: textToBytes(CT) },
      { path: '_rels/.rels', bytes: textToBytes(ROOT_RELS) },
      { path: 'word/document.xml', bytes: textToBytes(DOCUMENT) },
      { path: 'word/_rels/document.xml.rels', bytes: textToBytes(DOC_RELS) },
      { path: 'word/media/logo.png', bytes: PNG },
      { path: 'word/header1.xml', bytes: textToBytes(HEADER) },
      { path: 'word/footer1.xml', bytes: textToBytes(FOOTER) },
    ],
    [],
  );
  return readOpcPackage(bytes);
}

describe('resolveMedia', () => {
  it('resolves a relationship id to the media bytes and content type', () => {
    // Targets are relative to the owning part's directory, so `media/logo.png`
    // declared in word/_rels resolves to word/media/logo.png. Getting that wrong
    // drops every image in the document at once.
    const media = resolveMedia(buildPackage(), 'word/document.xml');
    const logo = media.get('rId10');
    expect(logo?.path).toBe('word/media/logo.png');
    expect(logo?.contentType).toBe('image/png');
    expect(logo?.bytes).toEqual(PNG);
  });

  it('skips external images rather than fetching them', () => {
    // The bytes are not in the package, and quietly fetching a URL out of a
    // counterparty's document is not something a contract viewer should do.
    expect(resolveMedia(buildPackage(), 'word/document.xml').has('rId13')).toBe(false);
  });

  it('ignores non-image relationships', () => {
    const media = resolveMedia(buildPackage(), 'word/document.xml');
    expect(media.has('rId11')).toBe(false);
    expect(media.size).toBe(1);
  });
});

describe('resolveHeadersFooters', () => {
  it('imports header and footer bodies as ordinary block content', () => {
    const parts = resolveHeadersFooters(buildPackage(), 'word/document.xml');

    const header = parts.get('rId11');
    expect(header?.which).toBe('header');
    expect(header?.children).toHaveLength(1);
    expect(header?.children[0]?.kind).toBe('paragraph');

    const footer = parts.get('rId12');
    expect(footer?.which).toBe('footer');
  });

  it('ignores image relationships', () => {
    const parts = resolveHeadersFooters(buildPackage(), 'word/document.xml');
    expect(parts.has('rId10')).toBe(false);
    expect(parts.size).toBe(2);
  });
});

describe('media scoping across parts', () => {
  // Relationship ids are scoped to the part that declares them, so a header's
  // rId4 and the document's rId4 are different images. Reading only the
  // document's rels makes every logo in a header invisible.

  const HDR_RELS = `<?xml version="1.0"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/hdr.png"/>
</Relationships>`;

  const HDR_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 9, 9]);

  function packageWithHeaderImage() {
    const bytes = writeOpcPackage(
      [
        { path: '[Content_Types].xml', bytes: textToBytes(CT) },
        { path: '_rels/.rels', bytes: textToBytes(ROOT_RELS) },
        { path: 'word/document.xml', bytes: textToBytes(DOCUMENT) },
        { path: 'word/_rels/document.xml.rels', bytes: textToBytes(DOC_RELS) },
        { path: 'word/media/logo.png', bytes: PNG },
        { path: 'word/media/hdr.png', bytes: HDR_PNG },
        { path: 'word/header1.xml', bytes: textToBytes(HEADER) },
        { path: 'word/_rels/header1.xml.rels', bytes: textToBytes(HDR_RELS) },
        { path: 'word/footer1.xml', bytes: textToBytes(FOOTER) },
      ],
      [],
    );
    return readOpcPackage(bytes);
  }

  it('finds an image declared by a header part', () => {
    const media = resolveMedia(packageWithHeaderImage(), 'word/document.xml');
    expect(media.get('rId11/rId4')?.bytes).toEqual(HDR_PNG);
  });

  it('keeps document and header ids apart', () => {
    const media = resolveMedia(packageWithHeaderImage(), 'word/document.xml');
    expect(media.get('rId10')?.bytes).toEqual(PNG);
    expect(media.has('rId4')).toBe(false);
  });

  it('mediaKeyFor prefers the owning part then falls back to the document', () => {
    // Some producers reference a shared image from the document part rather
    // than re-declaring it in every header.
    expect(mediaKeyFor('rId11', 'rId4')).toEqual(['rId11/rId4', 'rId4']);
    expect(mediaKeyFor(undefined, 'rId4')).toEqual(['rId4']);
  });
});
