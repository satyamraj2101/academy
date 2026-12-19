import { describe, expect, it } from 'vitest';
import {
  parseContentTypes,
  parseRelationships,
  contentTypeFor,
  relsOwnerPath,
  relsPathFor,
  resolveTarget,
  readOpcPackage,
  writeOpcPackage,
  textToBytes,
  partText,
  findDocumentPart,
  OpcError,
  PART,
} from './opc.js';

describe('relationship path resolution', () => {
  // Getting any of this wrong yields dangling references, which is one of the
  // reliable ways to make Word show its repair prompt.

  it('resolves a target against the owning part directory', () => {
    expect(resolveTarget('word/document.xml', 'media/image1.png')).toBe('word/media/image1.png');
    expect(resolveTarget('word/document.xml', 'header1.xml')).toBe('word/header1.xml');
  });

  it('resolves package-root relationships against the root, not the _rels directory', () => {
    // The regression that made every corpus file unreadable: passing the .rels
    // path here turns word/document.xml into _rels/word/document.xml.
    expect(resolveTarget('', 'word/document.xml')).toBe('word/document.xml');
    expect(resolveTarget('', 'docProps/core.xml')).toBe('docProps/core.xml');
  });

  it('handles absolute targets and parent traversal', () => {
    expect(resolveTarget('word/document.xml', '/word/media/i.png')).toBe('word/media/i.png');
    expect(resolveTarget('word/document.xml', '../customXml/item1.xml')).toBe(
      'customXml/item1.xml',
    );
    expect(resolveTarget('word/document.xml', './styles.xml')).toBe('word/styles.xml');
  });

  it('round-trips a part path through relsPathFor and back', () => {
    for (const part of ['word/document.xml', 'word/header1.xml', 'xl/workbook.xml']) {
      expect(relsOwnerPath(relsPathFor(part))).toBe(part);
    }
    expect(relsPathFor('word/document.xml')).toBe('word/_rels/document.xml.rels');
  });

  it('parses relationships including external targets', () => {
    const xml = `<?xml version="1.0"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="urn:styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="urn:hyperlink" Target="https://example.com" TargetMode="External"/>
</Relationships>`;
    const rels = parseRelationships(xml);
    expect(rels).toHaveLength(2);
    expect(rels[0]).toMatchObject({ id: 'rId1', target: 'styles.xml', targetMode: 'Internal' });
    expect(rels[1]).toMatchObject({ id: 'rId2', targetMode: 'External' });
  });
});

describe('content types', () => {
  const xml = `<?xml version="1.0"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="PNG" ContentType="image/png"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  it('resolves an override ahead of an extension default', () => {
    const map = parseContentTypes(xml);
    expect(contentTypeFor(map, 'word/document.xml')).toContain('wordprocessingml.document.main');
    expect(contentTypeFor(map, '/word/document.xml')).toContain('wordprocessingml.document.main');
  });

  it('matches extension defaults case-insensitively', () => {
    // OOXML writes Extension="PNG" and part names as .png interchangeably.
    const map = parseContentTypes(xml);
    expect(contentTypeFor(map, 'word/media/image1.png')).toBe('image/png');
    expect(contentTypeFor(map, 'word/media/image1.PNG')).toBe('image/png');
  });

  it('returns undefined for an unknown extension', () => {
    expect(contentTypeFor(parseContentTypes(xml), 'word/media/x.tiff')).toBeUndefined();
  });
});

describe('package read/write', () => {
  const CT = `<?xml version="1.0"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;
  const ROOT_RELS = `<?xml version="1.0"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;
  const DOC = `<?xml version="1.0"?><w:document xmlns:w="urn:w"><w:body/></w:document>`;

  const build = (): Uint8Array =>
    writeOpcPackage(
      [
        { path: PART.contentTypes, bytes: textToBytes(CT) },
        { path: PART.rootRels, bytes: textToBytes(ROOT_RELS) },
        { path: 'word/document.xml', bytes: textToBytes(DOC) },
      ],
      [PART.contentTypes, PART.rootRels, 'word/document.xml'],
    );

  it('round-trips parts through write and read', () => {
    const pkg = readOpcPackage(build());
    expect(partText(pkg, 'word/document.xml')).toBe(DOC);
    expect(findDocumentPart(pkg)).toBe('word/document.xml');
  });

  it('preserves entry order so exports line up against their source', () => {
    const pkg = readOpcPackage(build());
    expect(pkg.order[0]).toBe(PART.contentTypes);
    expect(pkg.order).toEqual([PART.contentTypes, PART.rootRels, 'word/document.xml']);
  });

  it('rejects input that is not a ZIP', () => {
    expect(() => readOpcPackage(textToBytes('this is not a docx'))).toThrow(OpcError);
  });

  it('rejects a ZIP with no content types part', () => {
    const notADocx = writeOpcPackage([{ path: 'a.txt', bytes: textToBytes('x') }], ['a.txt']);
    expect(() => readOpcPackage(notADocx)).toThrow(/Content_Types/);
  });

  it('enforces the archive size limit before allocating', () => {
    expect(() => readOpcPackage(build(), { maxArchiveBytes: 10 })).toThrow(/over the 10 byte limit/);
  });

  it('strips a UTF-8 BOM so it never reaches the scanner', () => {
    const withBom = writeOpcPackage(
      [
        { path: PART.contentTypes, bytes: textToBytes(`﻿${CT}`) },
        { path: 'word/document.xml', bytes: textToBytes(`﻿${DOC}`) },
      ],
      [PART.contentTypes, 'word/document.xml'],
    );
    expect(partText(readOpcPackage(withBom), 'word/document.xml')).toBe(DOC);
  });
});
