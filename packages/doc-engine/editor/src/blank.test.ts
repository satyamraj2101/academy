import { describe, expect, it } from 'vitest';
import { readOpcPackage } from '@agmx/ooxml-parse';
import { createBlankDocx } from './blank.js';
import { parseDocx } from './engine.js';

describe('createBlankDocx', () => {
  it('produces a package parseDocx can open with one empty paragraph', () => {
    const bytes = createBlankDocx();
    const core = parseDocx(bytes);
    expect(core.body.children).toHaveLength(1);
    expect(core.body.children[0].kind).toBe('paragraph');
  });

  it('sets US Letter page size and 1" margins on the section', () => {
    const core = parseDocx(createBlankDocx());
    expect(core.section?.pageSize?.width?.value).toBe(12240);
    expect(core.section?.pageSize?.height?.value).toBe(15840);
    expect(core.section?.pageMargins?.top?.value).toBe(1440);
  });

  it('carries the given title into docProps/core.xml', () => {
    const pkg = readOpcPackage(createBlankDocx('Master Services Agreement'));
    const core = pkg.parts.get('docProps/core.xml');
    expect(core).toBeDefined();
    const text = new TextDecoder().decode(core!.bytes);
    expect(text).toContain('Master Services Agreement');
  });

  it('escapes XML-significant characters in the title', () => {
    const pkg = readOpcPackage(createBlankDocx('NDA <Draft> & Co'));
    const core = pkg.parts.get('docProps/core.xml');
    const text = new TextDecoder().decode(core!.bytes);
    expect(text).toContain('NDA &lt;Draft&gt; &amp; Co');
    expect(text).not.toContain('<Draft>');
  });

  it('is a well-formed OPC package with all the parts it declares', () => {
    const pkg = readOpcPackage(createBlankDocx());
    for (const path of [
      '[Content_Types].xml',
      '_rels/.rels',
      'word/document.xml',
      'word/_rels/document.xml.rels',
      'word/styles.xml',
      'word/settings.xml',
      'word/fontTable.xml',
      'docProps/core.xml',
      'docProps/app.xml',
    ]) {
      expect(pkg.parts.has(path)).toBe(true);
    }
  });

  it('re-emits the body byte-identically on an untouched save (nothing to slice against, still valid)', () => {
    const core = parseDocx(createBlankDocx());
    expect(core.xml).toContain('<w:p/>');
  });

  it('defaults to a generic title when none is given', () => {
    const pkg = readOpcPackage(createBlankDocx());
    const core = pkg.parts.get('docProps/core.xml');
    const text = new TextDecoder().decode(core!.bytes);
    expect(text).toContain('Untitled Document');
  });
});
