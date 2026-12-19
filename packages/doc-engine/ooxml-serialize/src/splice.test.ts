import { describe, expect, it } from 'vitest';
import { scanXml } from '@agmx/ooxml-parse';
import {
  applyEdits,
  encodeAttrValue,
  encodeText,
  findElementsByLocal,
  firstBodyText,
  insertAfter,
  insertBefore,
  removeElement,
  replaceElement,
  replaceInner,
  replaceText,
  SpliceError,
  walk,
} from './splice.js';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

const DOC = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W}" xmlns:mc="urn:mc" mc:Ignorable="w14">
  <w:body>
    <w:p w:rsidR='00AB12'><w:r><w:t xml:space="preserve">First clause </w:t></w:r></w:p>
    <w:p><w:r><w:t>Second clause</w:t></w:r></w:p>
    <mc:AlternateContent><mc:Choice Requires='wps'><!-- untouched --></mc:Choice></mc:AlternateContent>
  </w:body>
</w:document>`;

describe('the no-op guarantee', () => {
  it('reproduces the source byte-for-byte with no edits', () => {
    // The byte-identity fast path, proven rather than assumed.
    expect(applyEdits(scanXml(DOC), [])).toBe(DOC);
  });
});

describe('targeted edits leave everything else untouched', () => {
  it('changes only the edited span for a single text replacement', () => {
    const doc = scanXml(DOC);
    const target = firstBodyText(doc.root);
    expect(target).not.toBeNull();

    const out = applyEdits(doc, [replaceText(target!.text, 'First clause AMENDED')]);

    expect(out).toContain('First clause AMENDED');
    // Everything the edit did not name survives exactly, including the
    // single-quoted attribute, the odd whitespace, and the opaque subtree.
    expect(out).toContain(`w:rsidR='00AB12'`);
    expect(out).toContain(`<mc:Choice Requires='wps'><!-- untouched --></mc:Choice>`);
    expect(out).toContain('mc:Ignorable="w14"');
    expect(out).toContain('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>');

    // And the change is confined to exactly one region of the file.
    const before = DOC.slice(0, target!.text.span[0]);
    const after = DOC.slice(target!.text.span[1]);
    expect(out.startsWith(before)).toBe(true);
    expect(out.endsWith(after)).toBe(true);
  });

  it('replaces inner content while keeping the element tags verbatim', () => {
    const doc = scanXml(DOC);
    const p = findElementsByLocal(doc.root, 'p')[0];
    const out = applyEdits(doc, [replaceInner(p!, '<w:r><w:t>Replaced</w:t></w:r>')]);
    expect(out).toContain(`<w:p w:rsidR='00AB12'><w:r><w:t>Replaced</w:t></w:r></w:p>`);
  });

  it('refuses to replace inner content of a self-closing element', () => {
    const doc = scanXml(`<w:br xmlns:w="${W}"/>`);
    expect(() => replaceInner(doc.root, 'x')).toThrow(SpliceError);
  });

  it('inserts, removes, and replaces whole elements', () => {
    const doc = scanXml(DOC);
    const paras = findElementsByLocal(doc.root, 'p');

    expect(applyEdits(doc, [insertBefore(paras[0]!, '<w:p><w:r><w:t>Zero</w:t></w:r></w:p>')]))
      .toContain('<w:p><w:r><w:t>Zero</w:t></w:r></w:p><w:p w:rsidR=');

    expect(applyEdits(doc, [insertAfter(paras[1]!, '<w:p/>')])).toContain(
      '<w:t>Second clause</w:t></w:r></w:p><w:p/>',
    );

    expect(applyEdits(doc, [removeElement(paras[1]!)])).not.toContain('Second clause');
    expect(applyEdits(doc, [replaceElement(paras[1]!, '<w:p/>')])).not.toContain('Second clause');
  });

  it('applies several non-overlapping edits in one pass', () => {
    const doc = scanXml(DOC);
    const texts = [...walk(doc.root)].filter(
      (n): n is Extract<typeof n, { type: 'text' }> =>
        n.type === 'text' && n.text.includes('clause'),
    );
    expect(texts).toHaveLength(2);

    const out = applyEdits(doc, [
      replaceText(texts[0]!, 'ONE'),
      replaceText(texts[1]!, 'TWO'),
    ]);
    expect(out).toContain('>ONE<');
    expect(out).toContain('>TWO<');
  });
});

describe('edit validation', () => {
  it('rejects overlapping edits rather than silently picking a winner', () => {
    const doc = scanXml(DOC);
    const p = findElementsByLocal(doc.root, 'p')[0]!;
    const r = findElementsByLocal(doc.root, 'r')[0]!;
    // r is nested inside p, so replacing both overlaps.
    expect(() => applyEdits(doc, [replaceElement(p, '<w:p/>'), replaceElement(r, '<w:r/>')])).toThrow(
      /overlapping edits/,
    );
  });

  it('rejects a span outside the source', () => {
    const doc = scanXml(DOC);
    expect(() => applyEdits(doc, [{ span: [0, 1e9], replacement: '' }])).toThrow(/outside the source/);
  });

  it('applies edits given out of order', () => {
    const doc = scanXml(`<a><b>1</b><c>2</c></a>`);
    const [b, c] = [findElementsByLocal(doc.root, 'b')[0]!, findElementsByLocal(doc.root, 'c')[0]!];
    expect(applyEdits(doc, [replaceElement(c, '<c>Z</c>'), replaceElement(b, '<b>Y</b>')])).toBe(
      '<a><b>Y</b><c>Z</c></a>',
    );
  });
});

describe('encoding', () => {
  it('escapes markup characters in text', () => {
    expect(encodeText('a & b < c > d')).toBe('a &amp; b &lt; c &gt; d');
  });

  it('escapes the active quote character in attribute values', () => {
    expect(encodeAttrValue('say "hi"', '"')).toBe('say &quot;hi&quot;');
    expect(encodeAttrValue(`it's`, "'")).toBe('it&apos;s');
    // The inactive quote needs no escaping and must not be rewritten.
    expect(encodeAttrValue(`it's`, '"')).toBe(`it's`);
  });

  it('survives a text round-trip through scan and splice', () => {
    const doc = scanXml(`<w:t xmlns:w="${W}">x</w:t>`);
    const text = [...walk(doc.root)].find((n) => n.type === 'text');
    const out = applyEdits(doc, [replaceText(text as never, 'Smith & Co <Ltd>')]);
    expect(out).toContain('Smith &amp; Co &lt;Ltd&gt;');
    // And re-scanning decodes back to what we asked for.
    const rescanned = scanXml(out);
    const back = [...walk(rescanned.root)].find((n) => n.type === 'text');
    expect(back?.type === 'text' ? back.text : null).toBe('Smith & Co <Ltd>');
  });
});
