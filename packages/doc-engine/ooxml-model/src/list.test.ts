import { describe, expect, it } from 'vitest';
import type { BlockNode, NumberingLevel, NumberingRegistry, Paragraph, Twip } from './ast.js';
import { computeListLabels, formatNumber, ListCounter } from './list.js';

/** Build a registry with one abstract definition and one instance per numId. */
function registry(
  levels: Record<number, Partial<NumberingLevel>>,
  opts: { numIds?: string[]; startOverrides?: Record<number, number> } = {},
): NumberingRegistry {
  const built: Record<number, NumberingLevel> = {};
  for (const [k, v] of Object.entries(levels)) {
    built[Number(k)] = { level: Number(k), ...v };
  }
  const numIds = opts.numIds ?? ['1'];
  return {
    abstractNums: { '0': { abstractNumId: '0', levels: built } },
    nums: Object.fromEntries(
      numIds.map((id) => [
        id,
        {
          numId: id,
          abstractNumId: '0',
          levelOverrides: {},
          startOverrides: opts.startOverrides ?? {},
        },
      ]),
    ),
  };
}

let seq = 0;
const para = (numId: string, level: number): Paragraph => ({
  kind: 'paragraph',
  id: `p${++seq}`,
  children: [],
  pPr: { numbering: { numId, level } },
});

const plain = (): Paragraph => ({ kind: 'paragraph', id: `p${++seq}`, children: [] });

/** Labels for a sequence of (numId, level) pairs. */
function labelsFor(
  reg: NumberingRegistry,
  spec: Array<[string, number] | null>,
): Array<string | null> {
  const counter = new ListCounter(reg);
  return spec.map((s) => {
    if (s === null) return counter.next(plain())?.text ?? null;
    return counter.next(para(s[0], s[1]))?.text ?? null;
  });
}

describe('formatNumber', () => {
  it('formats decimal and padded decimal', () => {
    expect(formatNumber(7, 'decimal')).toBe('7');
    expect(formatNumber(7, 'decimalZero')).toBe('07');
    expect(formatNumber(12, 'decimalZero')).toBe('12');
  });

  it('formats roman numerals in both cases', () => {
    expect(formatNumber(4, 'lowerRoman')).toBe('iv');
    expect(formatNumber(9, 'upperRoman')).toBe('IX');
    expect(formatNumber(1984, 'upperRoman')).toBe('MCMLXXXIV');
  });

  it('formats letters as bijective base-26, not plain base-26', () => {
    // The naive modulo version gets a..z right and then breaks at az/ba, which
    // is exactly where a long schedule of sub-clauses ends up.
    expect(formatNumber(1, 'lowerLetter')).toBe('a');
    expect(formatNumber(26, 'lowerLetter')).toBe('z');
    expect(formatNumber(27, 'lowerLetter')).toBe('aa');
    expect(formatNumber(52, 'lowerLetter')).toBe('az');
    expect(formatNumber(53, 'lowerLetter')).toBe('ba');
    expect(formatNumber(28, 'upperLetter')).toBe('AB');
  });

  it('renders nothing for the none format', () => {
    expect(formatNumber(3, 'none')).toBe('');
  });

  it('falls back to digits for a format we do not implement', () => {
    // Readable beats blank when we meet something exotic.
    expect(formatNumber(5, 'cardinalText')).toBe('5');
    expect(formatNumber(5, undefined)).toBe('5');
  });

  it("formats chineseCounting with real Word's exact rule, verified against LIR009-zh-CN-chineseCounting.docx via word-com-groundtruth", () => {
    // 1-9: single digit. 10-99: place-value construction (十/二十/九十九).
    expect(formatNumber(1, 'chineseCounting')).toBe('一');
    expect(formatNumber(9, 'chineseCounting')).toBe('九');
    expect(formatNumber(10, 'chineseCounting')).toBe('十');
    expect(formatNumber(11, 'chineseCounting')).toBe('十一');
    expect(formatNumber(20, 'chineseCounting')).toBe('二十');
    expect(formatNumber(21, 'chineseCounting')).toBe('二十一');
    expect(formatNumber(99, 'chineseCounting')).toBe('九十九');
    // 100+: Word switches abruptly to reading each decimal digit
    // individually — not the "proper" 百/千 place-value system. Confirmed
    // against a real Word PDF export up to value 3482, not guessed.
    expect(formatNumber(100, 'chineseCounting')).toBe('一〇〇');
    expect(formatNumber(101, 'chineseCounting')).toBe('一〇一');
    expect(formatNumber(110, 'chineseCounting')).toBe('一一〇');
    expect(formatNumber(120, 'chineseCounting')).toBe('一二〇');
    expect(formatNumber(999, 'chineseCounting')).toBe('九九九');
    expect(formatNumber(1000, 'chineseCounting')).toBe('一〇〇〇');
    expect(formatNumber(1911, 'chineseCounting')).toBe('一九一一');
  });
});

describe('single-level counting', () => {
  const reg = registry({ 0: { numFmt: 'decimal', lvlText: '%1.', start: 1 } });

  it('counts consecutive items', () => {
    expect(labelsFor(reg, [['1', 0], ['1', 0], ['1', 0]])).toEqual(['1.', '2.', '3.']);
  });

  it('is not disturbed by unnumbered paragraphs between items', () => {
    expect(labelsFor(reg, [['1', 0], null, ['1', 0]])).toEqual(['1.', null, '2.']);
  });

  it('honours an explicit start value', () => {
    const r = registry({ 0: { numFmt: 'decimal', lvlText: '%1.', start: 5 } });
    expect(labelsFor(r, [['1', 0], ['1', 0]])).toEqual(['5.', '6.']);
  });

  it('counts two lists independently', () => {
    // Two numIds sharing one abstract definition must not share a counter —
    // this is exactly how a contract restarts numbering for a new schedule.
    const r = registry({ 0: { numFmt: 'decimal', lvlText: '%1.' } }, { numIds: ['1', '2'] });
    expect(labelsFor(r, [['1', 0], ['2', 0], ['1', 0], ['2', 0]])).toEqual([
      '1.',
      '1.',
      '2.',
      '2.',
    ]);
  });
});

describe('multi-level counting', () => {
  const reg = registry({
    0: { numFmt: 'decimal', lvlText: '%1.' },
    1: { numFmt: 'decimal', lvlText: '%1.%2' },
    2: { numFmt: 'lowerLetter', lvlText: '(%3)' },
  });

  it('composes ancestor counters into the label', () => {
    expect(
      labelsFor(reg, [
        ['1', 0],
        ['1', 1],
        ['1', 1],
        ['1', 0],
        ['1', 1],
      ]),
    ).toEqual(['1.', '1.1', '1.2', '2.', '2.1']);
  });

  it('resets deeper levels when a shallower one increments', () => {
    // The property that makes clause numbering usable: 7.2(b) must become
    // 8.1(a) at the next section, not 8.3(c).
    expect(
      labelsFor(reg, [
        ['1', 0],
        ['1', 1],
        ['1', 2],
        ['1', 2],
        ['1', 0],
        ['1', 1],
        ['1', 2],
      ]),
    ).toEqual(['1.', '1.1', '(a)', '(b)', '2.', '2.1', '(a)']);
  });

  it('shows an ancestor start value rather than a blank when it has not been used', () => {
    // A document beginning at depth 1 must render "1.1", never ".1".
    expect(labelsFor(reg, [['1', 1]])).toEqual(['1.1']);
  });

  it('honours lvlRestart 0 to never restart a level', () => {
    // Sub-clauses that run continuously across sections depend on this.
    const r = registry({
      0: { numFmt: 'decimal', lvlText: '%1.' },
      1: { numFmt: 'decimal', lvlText: '%2', restart: 0 },
    });
    expect(
      labelsFor(r, [
        ['1', 0],
        ['1', 1],
        ['1', 1],
        ['1', 0],
        ['1', 1],
      ]),
    ).toEqual(['1.', '1', '2', '2.', '3']);
  });
});

describe('bullets', () => {
  it('maps a Symbol-font bullet to a Unicode glyph', () => {
    // Word writes bullets as characters in Symbol or Wingdings. Passing those
    // through unmapped renders a missing-glyph box on every bulleted line.
    const r = registry({ 0: { numFmt: 'bullet', lvlText: '' } });
    const label = new ListCounter(r).next(para('1', 0));
    expect(label?.text).toBe('•');
    expect(label?.isBullet).toBe(true);
  });

  it('maps a Wingdings square', () => {
    const r = registry({ 0: { numFmt: 'bullet', lvlText: '' } });
    expect(new ListCounter(r).next(para('1', 0))?.text).toBe('▪');
  });

  it('passes an ordinary bullet character through', () => {
    const r = registry({ 0: { numFmt: 'bullet', lvlText: '•' } });
    expect(new ListCounter(r).next(para('1', 0))?.text).toBe('•');
  });

  it("exposes the level's own rPr (the marker's font) on the label, for the renderer to style the glyph with (issue #66)", () => {
    const r = registry({
      0: { numFmt: 'bullet', lvlText: '', rPr: { fonts: { ascii: 'Symbol' } } },
    });
    const label = new ListCounter(r).next(para('1', 0));
    expect(label?.rPr?.fonts?.ascii).toBe('Symbol');
  });

  it('omits rPr on the label when the level sets none', () => {
    const r = registry({ 0: { numFmt: 'bullet', lvlText: '' } });
    const label = new ListCounter(r).next(para('1', 0));
    expect(label?.rPr).toBeUndefined();
  });
});

describe('robustness', () => {
  it('returns no label for a paragraph with no numbering', () => {
    expect(new ListCounter(registry({})).next(plain())).toBeNull();
  });

  it('treats numId 0 as explicitly not numbered', () => {
    // Word uses numId="0" to switch numbering off for a paragraph.
    const r = registry({ 0: { numFmt: 'decimal', lvlText: '%1.' } }, { numIds: ['0'] });
    expect(new ListCounter(r).next(para('0', 0))).toBeNull();
  });

  it('ignores a dangling numId', () => {
    const r = registry({ 0: { numFmt: 'decimal' } });
    expect(new ListCounter(r).next(para('99', 0))).toBeNull();
  });

  it('ignores a level the definition does not declare', () => {
    const r = registry({ 0: { numFmt: 'decimal', lvlText: '%1.' } });
    expect(new ListCounter(r).next(para('1', 5))).toBeNull();
  });
});

describe('computeListLabels over a body', () => {
  const reg = registry({ 0: { numFmt: 'decimal', lvlText: '%1.' } });

  it('labels paragraphs in document order', () => {
    const a = para('1', 0);
    const b = para('1', 0);
    const labels = computeListLabels([a, b], reg);
    expect(labels.get(a.id)?.text).toBe('1.');
    expect(labels.get(b.id)?.text).toBe('2.');
  });

  it('descends into table cells and keeps the counter in sync', () => {
    // Numbered clauses inside tables are ordinary in contracts. Skipping them
    // would drop their labels AND desynchronise everything after.
    const first = para('1', 0);
    const inCell = para('1', 0);
    const after = para('1', 0);

    const table: BlockNode = {
      kind: 'table',
      id: 'tbl1',
      grid: [{ value: 1000 as Twip }],
      rows: [
        {
          kind: 'tableRow',
          id: 'tr1',
          cells: [{ kind: 'tableCell', id: 'tc1', children: [inCell] }],
        },
      ],
    };

    const labels = computeListLabels([first, table, after], reg);
    expect(labels.get(first.id)?.text).toBe('1.');
    expect(labels.get(inCell.id)?.text).toBe('2.');
    expect(labels.get(after.id)?.text).toBe('3.');
  });

  it('leaves unnumbered paragraphs out of the map entirely', () => {
    const p = plain();
    expect(computeListLabels([p], reg).has(p.id)).toBe(false);
  });
});

describe('numbering inherited from a paragraph style', () => {
  const reg = registry({ 0: { numFmt: 'bullet', lvlText: '' } });

  const styled = (styleId: string): Paragraph => ({
    kind: 'paragraph',
    id: `p${++seq}`,
    children: [],
    pPr: { styleId },
  });

  it('picks up w:numPr declared on the paragraph style, not the paragraph', () => {
    // Word's own "List Bullet" style works exactly like this: the numPr sits
    // on the style's pPr, and paragraphs that use it carry no numPr of their
    // own at all. A resolver that only checks the paragraph directly (the
    // bug found against sample-files.com's lists.docx) sees no reference and
    // silently drops the marker.
    const styles = {
      docDefaults: {},
      styles: {
        ListBullet: {
          styleId: 'ListBullet',
          type: 'paragraph' as const,
          pPr: { numbering: { numId: '1', level: 0 } },
        },
      },
    };
    const counter = new ListCounter(reg, styles);
    const label = counter.next(styled('ListBullet'));
    expect(label).not.toBeNull();
    expect(label?.isBullet).toBe(true);
  });

  it('still returns null for a style that carries no numbering at all', () => {
    const styles = {
      docDefaults: {},
      styles: { Normal: { styleId: 'Normal', type: 'paragraph' as const } },
    };
    const counter = new ListCounter(reg, styles);
    expect(counter.next(styled('Normal'))).toBeNull();
  });

  it('a direct w:numPr on the paragraph wins over the style', () => {
    const styles = {
      docDefaults: {},
      styles: {
        ListBullet: {
          styleId: 'ListBullet',
          type: 'paragraph' as const,
          pPr: { numbering: { numId: '1', level: 0 } },
        },
      },
    };
    const counter = new ListCounter(registry({ 0: { numFmt: 'decimal', lvlText: '%1.' } }, { numIds: ['1', '9'] }), styles);
    const direct: Paragraph = {
      kind: 'paragraph',
      id: `p${++seq}`,
      children: [],
      pPr: { styleId: 'ListBullet', numbering: { numId: '9', level: 0 } },
    };
    const label = counter.next(direct);
    expect(label?.isBullet).toBe(false);
    expect(label?.text).toBe('1.');
  });

  it('an ancestor style in the basedOn chain still supplies numbering when the named style does not', () => {
    const styles = {
      docDefaults: {},
      styles: {
        ListBullet: {
          styleId: 'ListBullet',
          type: 'paragraph' as const,
          pPr: { numbering: { numId: '1', level: 0 } },
        },
        ListBulletCompact: {
          styleId: 'ListBulletCompact',
          type: 'paragraph' as const,
          basedOn: 'ListBullet',
        },
      },
    };
    const counter = new ListCounter(reg, styles);
    const label = counter.next(styled('ListBulletCompact'));
    expect(label).not.toBeNull();
    expect(label?.isBullet).toBe(true);
  });
});
