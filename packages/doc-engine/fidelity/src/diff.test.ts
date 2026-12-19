import { describe, expect, it } from 'vitest';
import { canonicalize, textContent } from './canonicalize.js';
import { diffTrees } from './diff.js';
import { classifyAll, summarize } from './classify.js';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

/** Wrap body XML in a realistic document root with the usual prefix binding. */
const doc = (body: string, prefix = 'w'): string =>
  `<${prefix}:document xmlns:${prefix}="${W}"><${prefix}:body>${body}</${prefix}:body></${prefix}:document>`;

const para = (text: string, prefix = "w"): string =>
  `<${prefix}:p><${prefix}:r><${prefix}:t>${text}</${prefix}:t></${prefix}:r></${prefix}:p>`;

const diffOf = (a: string, b: string) => diffTrees(canonicalize(a), canonicalize(b));

describe('canonicalisation absorbs differences that do not matter', () => {
  it('treats a document as unchanged when the namespace prefix is remapped', () => {
    // The single most important false positive to eliminate. Without prefix
    // resolution, remapping w: to ns0: reports every element as changed.
    expect(diffOf(doc(para('Hello', 'w'), 'w'), doc(para('Hello', 'ns0'), 'ns0'))).toEqual([]);
  });

  it('ignores attribute ordering', () => {
    const a = `<w:p xmlns:w="${W}" w:one="1" w:two="2"/>`;
    const b = `<w:p xmlns:w="${W}" w:two="2" w:one="1"/>`;
    expect(diffOf(a, b)).toEqual([]);
  });

  it('treats self-closing and explicit-close forms as identical', () => {
    const a = `<w:p xmlns:w="${W}"><w:pPr/></w:p>`;
    const b = `<w:p xmlns:w="${W}"><w:pPr></w:pPr></w:p>`;
    expect(diffOf(a, b)).toEqual([]);
  });

  it('ignores pretty-printer whitespace between elements', () => {
    const a = doc(para('Hello'));
    const b = doc(`\n  ${para('Hello')}\n`);
    expect(diffOf(a, b)).toEqual([]);
  });

  it('ignores rsid bookkeeping attributes', () => {
    const a = `<w:p xmlns:w="${W}" w:rsidR="00AB12" w:rsidRDefault="00AB12"/>`;
    const b = `<w:p xmlns:w="${W}" w:rsidR="00FF99"/>`;
    expect(diffOf(a, b)).toEqual([]);
  });

  it('normalises entity references against their literal characters', () => {
    const a = doc(para('Smith &amp; Co'));
    const b = doc(para('Smith &#38; Co'));
    expect(diffOf(a, b)).toEqual([]);
  });
});

describe('canonicalisation preserves differences that do matter', () => {
  it('does not collapse whitespace inside w:t', () => {
    // Text content is the document's actual words. Trimming here would silently
    // eat the space between two runs and nobody would see it until export.
    const a = `<w:t xmlns:w="${W}" xml:space="preserve"> lead</w:t>`;
    const b = `<w:t xmlns:w="${W}" xml:space="preserve">lead</w:t>`;
    const d = diffOf(a, b);
    expect(d).toHaveLength(1);
    expect(d[0]?.kind).toBe('text-changed');
    expect(d[0]?.before).toBe(' lead');
  });

  it('reports a lost xml:space="preserve" attribute', () => {
    const a = `<w:t xmlns:w="${W}" xml:space="preserve">x</w:t>`;
    const b = `<w:t xmlns:w="${W}">x</w:t>`;
    const d = diffOf(a, b);
    expect(d.map((e) => e.kind)).toEqual(['attr-removed']);
  });

  it('reports a changed attribute value even when it renders the same', () => {
    // "1in" and "1440" are the same length. They are still different bytes in
    // the file, and the engine promised to round-trip what it was given.
    const a = `<w:pgSz xmlns:w="${W}" w:w="1440"/>`;
    const b = `<w:pgSz xmlns:w="${W}" w:w="1in"/>`;
    const d = diffOf(a, b);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ kind: 'attr-changed', before: '1440', after: '1in' });
  });

  it('reports a dropped element', () => {
    const a = doc(para('One') + para('Two'));
    const b = doc(para('One'));
    const d = diffOf(a, b);
    expect(d).toHaveLength(1);
    expect(d[0]?.kind).toBe('element-removed');
    expect(d[0]?.element).toBe(`{${W}}p`);
  });
});

describe('alignment', () => {
  it('reports one insertion, not a cascade, when a paragraph is added mid-document', () => {
    // The property that makes this suite readable. Positional comparison would
    // report every paragraph after the insertion as changed.
    const before = doc([para('A'), para('B'), para('C'), para('D')].join(''));
    const after = doc([para('A'), para('B'), para('NEW'), para('C'), para('D')].join(''));

    const d = diffOf(before, after);
    expect(d).toHaveLength(1);
    expect(d[0]?.kind).toBe('element-added');
  });

  it('reports a single text change for a one-character edit deep in a document', () => {
    // This is the real round-trip test shape: import, make one minimal edit,
    // export, and every surviving difference should be attributable.
    const paras = Array.from({ length: 200 }, (_, i) => para(`Clause ${i}`));
    const before = doc(paras.join(''));
    const edited = [...paras];
    edited[137] = para('Clause 137 amended');
    const after = doc(edited.join(''));

    const d = diffOf(before, after);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({
      kind: 'text-changed',
      before: 'Clause 137',
      after: 'Clause 137 amended',
    });
  });

  it('keeps paths addressable with sibling ordinals', () => {
    const before = doc([para('A'), para('B'), para('C')].join(''));
    const after = doc([para('A'), para('B'), para('CHANGED')].join(''));
    const d = diffOf(before, after);
    expect(d[0]?.path).toContain(`{${W}}p[3]`);
  });
});

describe('moves are distinguished from losses', () => {
  // Conflating these accounted for the large majority of apparent regressions on
  // the real corpus: our serialiser emits rPr/pPr children in ECMA-376 canonical
  // order, and several producers do not. Reporting that as "data lost" twice
  // over is exactly how a fidelity suite becomes unreadable.

  const rPr = (inner: string): string =>
    `<w:p xmlns:w="${W}"><w:r><w:rPr>${inner}</w:rPr></w:r></w:p>`;

  it('reports reordering as one move, not a delete plus an add', () => {
    const a = rPr('<w:rFonts w:ascii="Arial"/><w:b/><w:sz w:val="24"/>');
    const b = rPr('<w:b/><w:sz w:val="24"/><w:rFonts w:ascii="Arial"/>');
    const d = diffOf(a, b);
    expect(d).toHaveLength(1);
    expect(d[0]?.kind).toBe('element-moved');
    expect(d[0]?.element).toBe(`{${W}}rFonts`);
  });

  it('treats a move inside a property container as benign', () => {
    const a = rPr('<w:rFonts w:ascii="Arial"/><w:b/>');
    const b = rPr('<w:b/><w:rFonts w:ascii="Arial"/>');
    const c = classifyAll(diffOf(a, b));
    expect(c[0]?.classification).toBe('BENIGN');
    expect(summarize(c).clean).toBe(true);
  });

  it('still reports a genuine deletion when content is not re-added', () => {
    const a = rPr('<w:rFonts w:ascii="Arial"/><w:b/>');
    const b = rPr('<w:b/>');
    const c = classifyAll(diffOf(a, b));
    expect(c[0]?.kind).toBe('element-removed');
    expect(c[0]?.classification).toBe('REGRESSION');
  });

  it('does not treat a reordered-and-altered element as a move', () => {
    // Only an identical subtree counts. Changing the font while moving it is a
    // real change and must not be laundered as a reorder.
    const a = rPr('<w:rFonts w:ascii="Arial"/><w:b/>');
    const b = rPr('<w:b/><w:rFonts w:ascii="Calibri"/>');
    const d = diffOf(a, b);
    expect(d.some((x) => x.kind === 'element-moved')).toBe(false);
    expect(summarize(classifyAll(d)).clean).toBe(false);
  });

  it('pairs a reordered container across an intervening unchanged sibling', () => {
    // The exact corpus shape: pPr children are [spacing, rPr, pageBreakBefore]
    // in the source and [pageBreakBefore, spacing, rPr] rebuilt. `spacing` pairs
    // as a move and `pageBreakBefore` as equal, and that equal op used to split
    // the run so the two rPr never met — leaving every rPr reported as deleted
    // and re-added even though only its children had been reordered.
    const pPr = (inner: string): string => `<w:p xmlns:w="${W}"><w:pPr>${inner}</w:pPr></w:p>`;
    const a = pPr(
      '<w:spacing w:line="264"/><w:rPr><w:sz w:val="2"/><w:rFonts w:ascii="Arial"/></w:rPr><w:pageBreakBefore/>',
    );
    const b = pPr(
      '<w:pageBreakBefore/><w:spacing w:line="264"/><w:rPr><w:rFonts w:ascii="Arial"/><w:sz w:val="2"/></w:rPr>',
    );

    const c = classifyAll(diffOf(a, b));
    expect(c.some((x) => x.kind === 'element-removed')).toBe(false);
    expect(c.some((x) => x.kind === 'element-added')).toBe(false);
    expect(summarize(c).clean).toBe(true);
  });

  it('keeps a reordered paragraph in the body as a regression', () => {
    // Outside a property container, order is meaning: moving a clause changes
    // the contract.
    const before = doc([para('A'), para('B'), para('C')].join(''));
    const after = doc([para('C'), para('A'), para('B')].join(''));
    const c = classifyAll(diffOf(before, after));
    expect(c.some((x) => x.kind === 'element-moved')).toBe(true);
    expect(summarize(c).clean).toBe(false);
  });
});

describe('classification', () => {
  it('fails on a dropped element', () => {
    const d = classifyAll(diffOf(doc(para('One') + para('Two')), doc(para('One'))));
    expect(d[0]?.classification).toBe('REGRESSION');
    expect(summarize(d).clean).toBe(false);
  });

  it('excuses Word-derived layout cache', () => {
    const withCache = doc(`<w:p><w:r><w:lastRenderedPageBreak/><w:t>Hi</w:t></w:r></w:p>`);
    const without = doc(para('Hi'));
    const d = classifyAll(diffOf(withCache, without));
    expect(d.every((e) => e.classification === 'BENIGN')).toBe(true);
    expect(summarize(d).clean).toBe(true);
  });

  it('honours a declared intended change but nothing beyond it', () => {
    const before = doc([para('A'), para('B')].join(''));
    const after = doc([para('A EDITED'), para('B')].join(''));

    const intended = [
      { kind: 'text-changed' as const, after: 'A EDITED', reason: 'spike single-character edit' },
    ];
    expect(summarize(classifyAll(diffOf(before, after), { intended })).clean).toBe(true);

    // The same declaration must not launder an unrelated deletion.
    const alsoDropped = doc(para('A EDITED'));
    const s = summarize(classifyAll(diffOf(before, alsoDropped), { intended }));
    expect(s.regressions).toBe(1);
    expect(s.clean).toBe(false);
  });

  it('defaults to REGRESSION for anything unrecognised', () => {
    const a = `<w:p xmlns:w="${W}"><w:custom/></w:p>`;
    const b = `<w:p xmlns:w="${W}"/>`;
    expect(classifyAll(diffOf(a, b))[0]?.classification).toBe('REGRESSION');
  });
});

describe('textContent', () => {
  it('concatenates a subtree', () => {
    expect(textContent(canonicalize(doc(para('Hello') + para(' World'))))).toBe('Hello World');
  });
});
