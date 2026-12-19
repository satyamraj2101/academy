import { describe, expect, it } from 'vitest';
import type { HalfPoint, Paragraph, Run, Style, StyleRegistry, Twip } from './ast.js';
import {
  paragraphLineBoxSize,
  paragraphStrutFontFamily,
  resolveNumberingLevelRunProps,
  resolveParagraph,
  resolveRun,
  styleChain,
} from './resolve.js';

const on = { value: true };
const off = { value: false };

function registry(styles: Style[], docDefaults: StyleRegistry['docDefaults'] = {}): StyleRegistry {
  return {
    docDefaults,
    styles: Object.fromEntries(styles.map((s) => [s.styleId, s])),
  };
}

const para = (styleId?: string, pPr?: Paragraph['pPr']): Paragraph => ({
  kind: 'paragraph',
  id: 'p1',
  children: [],
  pPr: { ...(styleId === undefined ? {} : { styleId }), ...pPr },
});

const run = (rPr?: Run['rPr']): Run => ({
  kind: 'run',
  id: 'r1',
  children: [],
  ...(rPr === undefined ? {} : { rPr }),
});

describe('styleChain', () => {
  it('returns ancestors before descendants so the cascade applies in order', () => {
    const reg = registry([
      { styleId: 'Base', type: 'paragraph' },
      { styleId: 'Mid', type: 'paragraph', basedOn: 'Base' },
      { styleId: 'Leaf', type: 'paragraph', basedOn: 'Mid' },
    ]);
    expect(styleChain(reg, 'Leaf').map((s) => s.styleId)).toEqual(['Base', 'Mid', 'Leaf']);
  });

  it('survives a style based on itself', () => {
    // Real files contain these. A naive recursive resolver hangs the tab.
    const reg = registry([{ styleId: 'Loop', type: 'paragraph', basedOn: 'Loop' }]);
    expect(styleChain(reg, 'Loop').map((s) => s.styleId)).toEqual(['Loop']);
  });

  it('survives a two-style cycle', () => {
    const reg = registry([
      { styleId: 'A', type: 'paragraph', basedOn: 'B' },
      { styleId: 'B', type: 'paragraph', basedOn: 'A' },
    ]);
    expect(styleChain(reg, 'A')).toHaveLength(2);
  });

  it('stops at a missing ancestor rather than throwing', () => {
    const reg = registry([{ styleId: 'Orphan', type: 'paragraph', basedOn: 'Gone' }]);
    expect(styleChain(reg, 'Orphan').map((s) => s.styleId)).toEqual(['Orphan']);
  });

  it('returns nothing for an unnamed style', () => {
    expect(styleChain(registry([]), undefined)).toEqual([]);
  });
});

describe('the paragraph cascade', () => {
  it('applies docDefaults beneath everything', () => {
    const reg = registry([], { pPr: { justification: 'both' } });
    expect(resolveParagraph({ styles: reg }, para()).justification).toBe('both');
  });

  it('lets a style override docDefaults', () => {
    const reg = registry([{ styleId: 'S', type: 'paragraph', pPr: { justification: 'center' } }], {
      pPr: { justification: 'both' },
    });
    expect(resolveParagraph({ styles: reg }, para('S')).justification).toBe('center');
  });

  it('lets direct formatting override the style', () => {
    const reg = registry([{ styleId: 'S', type: 'paragraph', pPr: { justification: 'center' } }]);
    const p = para('S', { justification: 'right' });
    expect(resolveParagraph({ styles: reg }, p).justification).toBe('right');
  });

  it('applies a basedOn chain outermost first', () => {
    const reg = registry([
      { styleId: 'Base', type: 'paragraph', pPr: { justification: 'both', keepNext: on } },
      { styleId: 'Leaf', type: 'paragraph', basedOn: 'Base', pPr: { justification: 'center' } },
    ]);
    const resolved = resolveParagraph({ styles: reg }, para('Leaf'));
    expect(resolved.justification).toBe('center');
    // Inherited from the ancestor, not overridden by the leaf.
    expect(resolved.keepNext?.value).toBe(true);
  });

  it('merges nested property objects field by field', () => {
    // A style setting only spacing-before must not wipe out a direct
    // spacing-after — they are separate attributes of one element.
    const reg = registry([
      { styleId: 'S', type: 'paragraph', pPr: { spacing: { before: { value: 240 as Twip } } } },
    ]);
    const p = para('S', { spacing: { after: { value: 120 as Twip } } });
    const resolved = resolveParagraph({ styles: reg }, p);
    expect(resolved.spacing?.before?.value).toBe(240);
    expect(resolved.spacing?.after?.value).toBe(120);
  });

  it('never leaks authoring-only fields into resolved output', () => {
    // These exist for export fidelity. Letting them through invites someone to
    // serialise resolved properties, which would bake the whole cascade into
    // the file and destroy the round-trip guarantee.
    const reg = registry([
      { styleId: 'S', type: 'paragraph', pPr: { rawProps: [{ kind: 'raw', name: 'w:x', xml: '<w:x/>' }] } },
    ]);
    const resolved = resolveParagraph({ styles: reg }, para('S'));
    expect('rawProps' in resolved).toBe(false);
    expect('xattrs' in resolved).toBe(false);
  });
});

describe('the run cascade', () => {
  it('inherits run properties from the paragraph style', () => {
    // A Heading style makes its runs bold even when the run names no style.
    const reg = registry([{ styleId: 'H1', type: 'paragraph', rPr: { bold: on } }]);
    expect(resolveRun({ styles: reg }, para('H1'), run()).bold?.value).toBe(true);
  });

  it('applies a character style over the paragraph style', () => {
    const reg = registry([
      { styleId: 'H1', type: 'paragraph', rPr: { size: { value: 32 as HalfPoint } } },
      { styleId: 'Em', type: 'character', rPr: { italic: on } },
    ]);
    const resolved = resolveRun({ styles: reg }, para('H1'), run({ styleId: 'Em' }));
    expect(resolved.size?.value).toBe(32);
    expect(resolved.italic?.value).toBe(true);
  });

  it('lets direct run formatting win over both', () => {
    const reg = registry([
      { styleId: 'H1', type: 'paragraph', rPr: { size: { value: 32 as HalfPoint } } },
      { styleId: 'Em', type: 'character', rPr: { size: { value: 24 as HalfPoint } } },
    ]);
    const r = run({ styleId: 'Em', size: { value: 20 as HalfPoint } });
    expect(resolveRun({ styles: reg }, para('H1'), r).size?.value).toBe(20);
  });
});

describe('toggle properties XOR across the style hierarchy', () => {
  // ECMA-376 §17.7.3. Surprising and correct: bold inside a bold heading is
  // NOT bold in Word. Treating toggles as plain last-wins gets this backwards,
  // and it shows up in exactly the headings a contract uses most.

  it('cancels bold when a character style re-asserts it over a bold paragraph style', () => {
    const reg = registry([
      { styleId: 'H1', type: 'paragraph', rPr: { bold: on } },
      { styleId: 'Strong', type: 'character', rPr: { bold: on } },
    ]);
    expect(resolveRun({ styles: reg }, para('H1'), run({ styleId: 'Strong' })).bold?.value).toBe(
      false,
    );
  });

  it('keeps bold when only one style level asserts it', () => {
    const reg = registry([
      { styleId: 'H1', type: 'paragraph', rPr: { bold: on } },
      { styleId: 'Em', type: 'character', rPr: { italic: on } },
    ]);
    const resolved = resolveRun({ styles: reg }, para('H1'), run({ styleId: 'Em' }));
    expect(resolved.bold?.value).toBe(true);
    expect(resolved.italic?.value).toBe(true);
  });

  it('lets direct formatting override outright rather than XOR', () => {
    // Turning bold off on the run must actually turn it off, not toggle it back on.
    const reg = registry([
      { styleId: 'H1', type: 'paragraph', rPr: { bold: on } },
      { styleId: 'Strong', type: 'character', rPr: { bold: on } },
    ]);
    const r = run({ styleId: 'Strong', bold: off });
    expect(resolveRun({ styles: reg }, para('H1'), r).bold?.value).toBe(false);

    const r2 = run({ styleId: 'Strong', bold: on });
    expect(resolveRun({ styles: reg }, para('H1'), r2).bold?.value).toBe(true);
  });

  it('XORs through a basedOn chain', () => {
    const reg = registry([
      { styleId: 'Base', type: 'character', rPr: { caps: on } },
      { styleId: 'Leaf', type: 'character', basedOn: 'Base', rPr: { caps: on } },
    ]);
    expect(resolveRun({ styles: reg }, para(), run({ styleId: 'Leaf' })).caps?.value).toBe(false);
  });

  it('does not XOR non-toggle properties', () => {
    // Colour is a value, not a toggle: the nearer style simply wins.
    const reg = registry([
      { styleId: 'A', type: 'paragraph', rPr: { color: { value: 'FF0000' } } },
      { styleId: 'B', type: 'character', rPr: { color: { value: '0000FF' } } },
    ]);
    expect(resolveRun({ styles: reg }, para('A'), run({ styleId: 'B' })).color?.value).toBe(
      '0000FF',
    );
  });
});

describe('numbering level properties sit between style and direct formatting', () => {
  const numbering = {
    abstractNums: {
      '0': {
        abstractNumId: '0',
        levels: {
          0: { level: 0, pPr: { indent: { start: { value: 720 as Twip } } }, rPr: { bold: on } },
        },
      },
    },
    nums: { '1': { numId: '1', abstractNumId: '0', levelOverrides: {}, startOverrides: {} } },
  };

  it('applies the level indent', () => {
    const p = para(undefined, { numbering: { numId: '1', level: 0 } });
    const resolved = resolveParagraph({ styles: registry([]), numbering }, p);
    expect(resolved.indent?.start?.value).toBe(720);
  });

  it('lets direct indent override the level', () => {
    const p = para(undefined, {
      numbering: { numId: '1', level: 0 },
      indent: { start: { value: 1440 as Twip } },
    });
    const resolved = resolveParagraph({ styles: registry([]), numbering }, p);
    expect(resolved.indent?.start?.value).toBe(1440);
  });

  it('does NOT apply level run properties to body-text runs, even with a direct w:numPr (issue #66)', () => {
    // A numbering level's w:rPr is the *marker's* own font (Word points a
    // bullet level at Symbol/Wingdings so `w:lvlText`'s glyph renders as a
    // dot, not a letter) — never the paragraph's real text, regardless of
    // whether the numPr reaching this level came from the paragraph
    // directly or through its style. See `resolveNumberingLevelRunProps`
    // below for where this formatting actually goes instead.
    const p = para(undefined, { numbering: { numId: '1', level: 0 } });
    expect(resolveRun({ styles: registry([]), numbering }, p, run()).bold?.value).not.toBe(true);
  });

  it('ignores a dangling numId rather than failing', () => {
    const p = para(undefined, { numbering: { numId: '99', level: 0 } });
    expect(() => resolveParagraph({ styles: registry([]), numbering }, p)).not.toThrow();
  });

  it('applies the level indent when numPr is only on the paragraph style', () => {
    // Word's "List Bullet"/"List Number" styles put w:numPr on the style's
    // pPr, not the paragraph — sample-files.com's lists.docx is real-world
    // proof this shape is common, not a corner case.
    const reg = registry([
      { styleId: 'ListBullet', type: 'paragraph', pPr: { numbering: { numId: '1', level: 0 } } },
    ]);
    const p = para('ListBullet');
    const resolved = resolveParagraph({ styles: reg, numbering }, p);
    expect(resolved.indent?.start?.value).toBe(720);
  });

  it('does NOT cascade the level run properties onto body text when numPr is only on the style', () => {
    // A bullet level's w:rPr is the *marker's* own font (Word points it at
    // Symbol/Wingdings so `w:lvlText`'s glyph renders as a dot, not a
    // letter) — never the paragraph's real text. Style-inherited numbering
    // is the common case (Word's own "List Bullet" style works this way),
    // so cascading this the same way indent does would turn ordinary body
    // text Symbol-mapped garbage on every such paragraph.
    const reg = registry([
      { styleId: 'ListBullet', type: 'paragraph', pPr: { numbering: { numId: '1', level: 0 } } },
    ]);
    const p = para('ListBullet');
    expect(resolveRun({ styles: reg, numbering }, p, run()).bold?.value).not.toBe(true);
  });

  it('lets a direct w:numPr on the paragraph override the style-supplied one', () => {
    const numbering2 = {
      abstractNums: {
        '0': { abstractNumId: '0', levels: numbering.abstractNums['0'].levels },
        '9': {
          abstractNumId: '9',
          levels: { 0: { level: 0, pPr: { indent: { start: { value: 200 as Twip } } } } },
        },
      },
      nums: {
        ...numbering.nums,
        '2': { numId: '2', abstractNumId: '9', levelOverrides: {}, startOverrides: {} },
      },
    };
    const reg = registry([
      { styleId: 'ListBullet', type: 'paragraph', pPr: { numbering: { numId: '1', level: 0 } } },
    ]);
    const p = para('ListBullet', { numbering: { numId: '2', level: 0 } });
    const resolved = resolveParagraph({ styles: reg, numbering: numbering2 }, p);
    expect(resolved.indent?.start?.value).toBe(200);
  });
});

describe('resolveNumberingLevelRunProps (issue #66 — the marker font, resolved on its own path)', () => {
  const numbering = {
    abstractNums: {
      '0': {
        abstractNumId: '0',
        levels: {
          0: { level: 0, numFmt: 'bullet', lvlText: '', rPr: { fonts: { ascii: 'Symbol' } } },
        },
      },
    },
    nums: { '1': { numId: '1', abstractNumId: '0', levelOverrides: {}, startOverrides: {} } },
  };

  it("resolves the level's own w:rPr", () => {
    const resolved = resolveNumberingLevelRunProps(
      { styles: registry([]), numbering },
      { numId: '1', level: 0 },
    );
    expect(resolved?.fonts?.ascii).toBe('Symbol');
  });

  it('resolves through a character style the level names via w:rStyle', () => {
    const withStyle = {
      abstractNums: {
        '0': {
          abstractNumId: '0',
          levels: { 0: { level: 0, numFmt: 'bullet', rPr: { styleId: 'MarkerChar' } } },
        },
      },
      nums: numbering.nums,
    };
    const reg = registry([{ styleId: 'MarkerChar', type: 'character', rPr: { bold: on } }]);
    const resolved = resolveNumberingLevelRunProps({ styles: reg, numbering: withStyle }, {
      numId: '1',
      level: 0,
    });
    expect(resolved?.bold?.value).toBe(true);
  });

  it('returns undefined when the level sets no w:rPr at all', () => {
    const plain = {
      abstractNums: { '0': { abstractNumId: '0', levels: { 0: { level: 0, numFmt: 'decimal' } } } },
      nums: numbering.nums,
    };
    const resolved = resolveNumberingLevelRunProps({ styles: registry([]), numbering: plain }, {
      numId: '1',
      level: 0,
    });
    expect(resolved).toBeUndefined();
  });

  it('returns undefined for an undefined ref, without throwing', () => {
    expect(resolveNumberingLevelRunProps({ styles: registry([]), numbering }, undefined)).toBeUndefined();
  });
});

describe('memoisation', () => {
  // Resolution gets asked the same questions relentlessly: once to measure a
  // paragraph, again to build its cache key, and once per run on every React
  // re-render. Unmemoised that took layout on the 969 KB corpus file from
  // 179 ms to 2248 ms, back over the time-to-first-page budget.

  it('returns a stable reference for a repeated paragraph resolution', () => {
    const reg = registry([{ styleId: 'S', type: 'paragraph', pPr: { justification: 'center' } }]);
    const ctx = { styles: reg };
    const p = para('S');
    expect(resolveParagraph(ctx, p)).toBe(resolveParagraph(ctx, p));
  });

  it('returns a stable reference for a repeated run resolution', () => {
    const reg = registry([{ styleId: 'H1', type: 'paragraph', rPr: { bold: on } }]);
    const ctx = { styles: reg };
    const p = para('H1');
    const r = run();
    expect(resolveRun(ctx, p, r)).toBe(resolveRun(ctx, p, r));
  });

  it('does not let two documents share cached results', () => {
    // Keyed on the context first, so a second document open in the same tab
    // cannot pick up the first one's styles.
    const p = para('S');
    const a = { styles: registry([{ styleId: 'S', type: 'paragraph', pPr: { justification: 'center' } }]) };
    const b = { styles: registry([{ styleId: 'S', type: 'paragraph', pPr: { justification: 'right' } }]) };
    expect(resolveParagraph(a, p).justification).toBe('center');
    expect(resolveParagraph(b, p).justification).toBe('right');
  });
});

describe('the default paragraph style', () => {
  // A paragraph with no `w:pStyle` still resolves through the style flagged
  // `w:default="1"` (ECMA-376 §17.7.4.17) — not `docDefaults` alone. Skipping
  // it silently mis-measured every unstyled body paragraph in the corpus: a
  // contract whose `Normal` is 10pt Times New Roman with no space after,
  // against docDefaults of 11pt with 160 twips after, paginated ~40% long.
  const contractLike = () =>
    registry(
      [
        {
          styleId: 'Normal',
          type: 'paragraph',
          isDefault: true,
          rPr: { size: { value: 20 as HalfPoint } },
          pPr: { spacing: { after: { value: 0 as Twip } } },
        },
        { styleId: 'Quote', type: 'paragraph', rPr: { size: { value: 18 as HalfPoint } } },
      ],
      {
        rPr: { size: { value: 22 as HalfPoint } },
        pPr: { spacing: { after: { value: 160 as Twip } } },
      },
    );

  it('applies to a paragraph that names no style', () => {
    const reg = contractLike();
    const p = para();
    expect(resolveParagraph({ styles: reg }, p).spacing?.after?.value).toBe(0);
    expect(resolveRun({ styles: reg }, p, run()).size?.value).toBe(20);
  });

  it('does not override a paragraph that names one', () => {
    const reg = contractLike();
    const p = para('Quote');
    expect(resolveRun({ styles: reg }, p, run()).size?.value).toBe(18);
  });

  it('still loses to direct formatting on the paragraph itself', () => {
    const reg = contractLike();
    const p = para(undefined, { spacing: { after: { value: 240 as Twip } } });
    expect(resolveParagraph({ styles: reg }, p).spacing?.after?.value).toBe(240);
  });

  it('falls back to docDefaults when no style is marked default', () => {
    const reg = registry([{ styleId: 'Normal', type: 'paragraph' }], {
      rPr: { size: { value: 22 as HalfPoint } },
    });
    expect(resolveRun({ styles: reg }, para(), run()).size?.value).toBe(22);
  });

  it('ignores a default style of the wrong type', () => {
    // A default *character* style must not be applied as the paragraph style.
    const reg = registry(
      [
        { styleId: 'Char', type: 'character', isDefault: true, rPr: { size: { value: 30 as HalfPoint } } },
      ],
      { rPr: { size: { value: 22 as HalfPoint } } },
    );
    expect(resolveRun({ styles: reg }, para(), run()).size?.value).toBe(22);
  });
});

describe('paragraphLineBoxSize', () => {
  const reg = () =>
    registry([{ styleId: 'Normal', type: 'paragraph', isDefault: true }], {
      rPr: { size: { value: 22 as HalfPoint } },
    });

  const withRuns = (sizes: (number | undefined)[]): Paragraph => ({
    kind: 'paragraph',
    id: 'p1',
    children: sizes.map((s, i) => ({
      kind: 'run' as const,
      id: `r${i}`,
      children: [],
      ...(s === undefined ? {} : { rPr: { size: { value: s as HalfPoint } } }),
    })),
  });

  it('takes the smallest run, so no line is inflated by a larger sibling', () => {
    // A line box is max(strut, tallest inline on it). Anything above the
    // minimum would raise lines that do not contain the larger run.
    expect(paragraphLineBoxSize({ styles: reg() }, withRuns([36, 18, 24]), 22)).toBe(18);
  });

  it('sees through wrappers to the runs inside', () => {
    const p: Paragraph = {
      kind: 'paragraph',
      id: 'p1',
      children: [
        {
          kind: 'hyperlink',
          id: 'h1',
          children: [
            { kind: 'run', id: 'r1', children: [], rPr: { size: { value: 16 as HalfPoint } } },
          ],
        },
      ],
    } as unknown as Paragraph;
    expect(paragraphLineBoxSize({ styles: reg() }, p, 22)).toBe(16);
  });

  it('falls back to the paragraph mark when the paragraph is empty', () => {
    // An empty paragraph is a real spacer line, and Word sizes it by its mark.
    const p: Paragraph = {
      kind: 'paragraph',
      id: 'p1',
      children: [],
      pPr: { markRunProps: { size: { value: 30 as HalfPoint } } },
    };
    expect(paragraphLineBoxSize({ styles: reg() }, p, 22)).toBe(30);
  });

  it('resolves runs that name no size through the cascade', () => {
    expect(paragraphLineBoxSize({ styles: reg() }, withRuns([undefined]), 99)).toBe(22);
  });

  it('uses the caller default only when nothing resolves at all', () => {
    const bare = registry([]);
    expect(paragraphLineBoxSize({ styles: bare }, withRuns([]), 21)).toBe(21);
  });
});

describe('paragraphStrutFontFamily', () => {
  const reg = () =>
    registry([{ styleId: 'Normal', type: 'paragraph', isDefault: true }], {
      rPr: { size: { value: 22 as HalfPoint }, fonts: { ascii: 'Calibri' } },
    });

  const withRunsF = (runs: readonly { size?: number; family?: string }[]): Paragraph => ({
    kind: 'paragraph',
    id: 'p1',
    children: runs.map((r, i) => ({
      kind: 'run' as const,
      id: `r${i}`,
      children: [],
      ...(r.size === undefined && r.family === undefined
        ? {}
        : {
            rPr: {
              ...(r.size === undefined ? {} : { size: { value: r.size as HalfPoint } }),
              ...(r.family === undefined ? {} : { fonts: { ascii: r.family } }),
            },
          }),
    })),
  });

  it("takes the smallest-size run's own font, not any other run's", () => {
    // Paired with paragraphLineBoxSize: the ratio has to be probed against
    // the same run whose size became the strut, not a larger sibling's font.
    const p = withRunsF([
      { size: 36, family: 'Georgia' },
      { size: 18, family: 'Arial' },
      { size: 24, family: 'Times New Roman' },
    ]);
    expect(paragraphStrutFontFamily({ styles: reg() }, p, 'Calibri')).toBe('Arial');
  });

  it('resolves through the cascade when the smallest run names no font of its own', () => {
    const p = withRunsF([{ size: 18 }]);
    expect(paragraphStrutFontFamily({ styles: reg() }, p, 'Fallback')).toBe('Calibri');
  });

  it('falls back to the paragraph mark when the paragraph is empty', () => {
    const p: Paragraph = {
      kind: 'paragraph',
      id: 'p1',
      children: [],
      pPr: { markRunProps: { fonts: { ascii: 'Georgia' } } },
    };
    expect(paragraphStrutFontFamily({ styles: reg() }, p, 'Calibri')).toBe('Georgia');
  });

  it('uses the caller default only when nothing resolves at all', () => {
    const bare = registry([]);
    expect(paragraphStrutFontFamily({ styles: bare }, withRunsF([]), 'Fallback')).toBe('Fallback');
  });
});
