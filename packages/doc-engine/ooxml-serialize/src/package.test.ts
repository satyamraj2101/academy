import { describe, expect, it } from 'vitest';
import { CONTENT_TYPE, REL_TYPE, ensureOverride, ensureRelationship, planNumberingPart } from './package.js';

const TYPES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
  '</Types>';

const RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId3" Type="http://x/styles" Target="styles.xml"/>' +
  '<Relationship Id="rId17" Type="http://x/footer" Target="footer5.xml"/>' +
  '</Relationships>';

describe('ensureOverride', () => {
  it('declares a part that was not declared', () => {
    const out = ensureOverride(TYPES, '/word/comments.xml', CONTENT_TYPE.comments);
    expect(out).toContain(
      `<Override PartName="/word/comments.xml" ContentType="${CONTENT_TYPE.comments}"/>`,
    );
    expect(out.endsWith('</Types>')).toBe(true);
  });

  it('leaves everything else byte-identical', () => {
    // The whole point of string surgery over parse-and-re-emit: the diff is the
    // one element added and nothing else.
    const out = ensureOverride(TYPES, '/word/comments.xml', CONTENT_TYPE.comments);
    const added = out.replace(TYPES.slice(0, TYPES.lastIndexOf('</Types>')), '');
    expect(added).toBe(
      `<Override PartName="/word/comments.xml" ContentType="${CONTENT_TYPE.comments}"/></Types>`,
    );
  });

  it('is idempotent, so saving twice does not duplicate it', () => {
    const once = ensureOverride(TYPES, '/word/comments.xml', CONTENT_TYPE.comments);
    expect(ensureOverride(once, '/word/comments.xml', CONTENT_TYPE.comments)).toBe(once);
  });

  it('does not touch a part someone else already declared', () => {
    expect(ensureOverride(TYPES, '/word/document.xml', 'something/else')).toBe(TYPES);
  });

  it('builds a valid file when the package somehow has none', () => {
    const out = ensureOverride(undefined, '/word/comments.xml', CONTENT_TYPE.comments);
    expect(out).toContain('<Types');
    expect(out).toContain('/word/comments.xml');
  });
});

describe('ensureRelationship', () => {
  it('allocates above the highest existing id, not from the count', () => {
    // Real files have gaps: two relationships numbered 3 and 17 means `rId3`
    // from a count of two would collide with a live one.
    const out = ensureRelationship(RELS, 'comments.xml', REL_TYPE.comments);
    expect(out.relId).toBe('rId18');
    expect(out.added).toBe(true);
    expect(out.xml).toContain(
      `<Relationship Id="rId18" Type="${REL_TYPE.comments}" Target="comments.xml"/>`,
    );
  });

  it('reuses an existing relationship rather than adding a second', () => {
    const once = ensureRelationship(RELS, 'comments.xml', REL_TYPE.comments);
    const twice = ensureRelationship(once.xml, 'comments.xml', REL_TYPE.comments);
    expect(twice.relId).toBe(once.relId);
    expect(twice.added).toBe(false);
    expect(twice.xml).toBe(once.xml);
  });

  it('matches on type and target together', () => {
    // Every header shares one type, so type alone finds the wrong relationship.
    const many =
      '<?xml version="1.0"?><Relationships xmlns="http://x">' +
      '<Relationship Id="rId1" Type="http://x/header" Target="header1.xml"/>' +
      '<Relationship Id="rId2" Type="http://x/header" Target="header2.xml"/>' +
      '</Relationships>';
    const out = ensureRelationship(many, 'header2.xml', 'http://x/header');
    expect(out.relId).toBe('rId2');
    expect(out.added).toBe(false);
  });

  it('adds the two comment parts side by side without collision', () => {
    const first = ensureRelationship(RELS, 'comments.xml', REL_TYPE.comments);
    const second = ensureRelationship(first.xml, 'commentsExtended.xml', REL_TYPE.commentsExtended);
    expect(first.relId).toBe('rId18');
    expect(second.relId).toBe('rId19');
    expect(second.xml).toContain('Target="comments.xml"');
    expect(second.xml).toContain('Target="commentsExtended.xml"');
  });

  it('builds a valid rels file when the part had none', () => {
    const out = ensureRelationship(undefined, 'comments.xml', REL_TYPE.comments);
    expect(out.relId).toBe('rId1');
    expect(out.xml).toContain('<Relationships');
    expect(out.xml).toContain('Target="comments.xml"');
  });

  it('escapes a target that would otherwise break the attribute', () => {
    const out = ensureRelationship(RELS, 'a&b.xml', 'http://x/t');
    expect(out.xml).toContain('Target="a&amp;b.xml"');
  });
});

describe('ensureRelationship — external targets (hyperlinks)', () => {
  it('writes TargetMode="External" for a URL, and none for an internal part', () => {
    const link = ensureRelationship(RELS, 'https://example.com/terms', REL_TYPE.hyperlink, {
      external: true,
    });
    expect(link.xml).toContain(
      `<Relationship Id="${link.relId}" Type="${REL_TYPE.hyperlink}" Target="https://example.com/terms" TargetMode="External"/>`,
    );

    const part = ensureRelationship(link.xml, 'comments.xml', REL_TYPE.comments);
    expect(part.xml).not.toMatch(/Target="comments\.xml"[^/]*TargetMode/);
  });

  it('reuses an external relationship to the same URL rather than adding a second', () => {
    const once = ensureRelationship(RELS, 'https://example.com', REL_TYPE.hyperlink, {
      external: true,
    });
    const twice = ensureRelationship(once.xml, 'https://example.com', REL_TYPE.hyperlink, {
      external: true,
    });
    expect(twice.relId).toBe(once.relId);
    expect(twice.added).toBe(false);
  });

  it('does not confuse an external target with an internal one of the same name', () => {
    // Contrived, but free to rule out: same string, different meaning entirely.
    const internal = ensureRelationship(RELS, 'x', REL_TYPE.hyperlink);
    const external = ensureRelationship(internal.xml, 'x', REL_TYPE.hyperlink, { external: true });
    expect(external.added).toBe(true);
    expect(external.relId).not.toBe(internal.relId);
  });

  it('two different URLs get two different relationships, never one shared', () => {
    const first = ensureRelationship(RELS, 'https://a.example.com', REL_TYPE.hyperlink, {
      external: true,
    });
    const second = ensureRelationship(first.xml, 'https://b.example.com', REL_TYPE.hyperlink, {
      external: true,
    });
    expect(second.relId).not.toBe(first.relId);
  });
});

describe('planNumberingPart', () => {
  const relativeTo = (path: string) => path;

  it('leaves a document alone if it has no numbering part and no definitions', () => {
    const out = planNumberingPart({
      registry: { abstractNums: {}, nums: {} },
      numberingPath: 'word/numbering.xml',
      relativeTo,
    });
    expect(out.parts.size).toBe(0);
    expect(out.contentTypesXml).toBeUndefined();
    expect(out.relsXml).toBeUndefined();
  });

  it('adds the part, relationship, and override when definitions are present', () => {
    const out = planNumberingPart({
      registry: {
        abstractNums: { '0': { abstractNumId: '0', levels: {} } },
        nums: {},
      },
      numberingPath: 'word/numbering.xml',
      relativeTo,
    });

    expect(out.parts.has('word/numbering.xml')).toBe(true);
    expect(out.parts.get('word/numbering.xml')).toContain('<w:numbering');
    
    // Check that overrides and rels were built from empty since they weren't provided
    expect(out.contentTypesXml).toContain('word/numbering.xml');
    expect(out.contentTypesXml).toContain(CONTENT_TYPE.numbering);
    
    expect(out.relsXml).toContain('Target="word/numbering.xml"');
    expect(out.relsXml).toContain(REL_TYPE.numbering);
  });

  it('is idempotent, avoiding duplicating overrides and relationships', () => {
    // First save
    const first = planNumberingPart({
      registry: {
        abstractNums: { '0': { abstractNumId: '0', levels: {} } },
        nums: {},
      },
      numberingPath: 'word/numbering.xml',
      relativeTo,
    });

    // Second save with output of the first
    const second = planNumberingPart({
      registry: {
        abstractNums: { '0': { abstractNumId: '0', levels: {} } },
        nums: {},
      },
      contentTypesXml: first.contentTypesXml,
      relsXml: first.relsXml,
      numberingPath: 'word/numbering.xml',
      relativeTo,
    });

    expect(second.parts.has('word/numbering.xml')).toBe(true);
    // Since it was already added, it should NOT return new strings to rewrite them.
    expect(second.contentTypesXml).toBeUndefined();
    expect(second.relsXml).toBeUndefined();
  });

  it('re-emits an existing numbering part if it was already there, even if unmodified', () => {
    const out = planNumberingPart({
      numberingSource: '<w:numbering></w:numbering>',
      numberingPath: 'word/numbering.xml',
      relativeTo,
    });

    // We expect it to write the part out
    expect(out.parts.has('word/numbering.xml')).toBe(true);
    expect(out.parts.get('word/numbering.xml')).toBe('<w:numbering></w:numbering>');
  });
});
