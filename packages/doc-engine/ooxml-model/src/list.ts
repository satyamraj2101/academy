/**
 * List label computation.
 *
 * Numbered clauses are the skeleton of a contract — "subject to Section 7.2(b)"
 * is a load-bearing sentence, and a renderer that drops the numbers turns a
 * structured agreement into undifferentiated prose. The numbers are not stored
 * in the document either: OOXML records only *which* list a paragraph belongs to
 * and at what depth, and every label has to be counted out in document order.
 *
 * Counter state is therefore a function of every preceding paragraph, which is
 * why this runs as one pass over the body rather than per-paragraph on demand.
 */

import type {
  AbstractNum,
  BlockNode,
  NumberingLevel,
  NumberingRegistry,
  Paragraph,
  StyleRegistry,
} from './ast.js';
import { effectiveNumbering, resolveNumberingLevelRunProps, type ResolvedRunProps } from './resolve.js';

export interface ListLabel {
  /** Rendered text, e.g. `7.2(b)` or `•`. */
  readonly text: string;
  /** True for a bullet rather than a number, which renders without emphasis. */
  readonly isBullet: boolean;
  /** Indent of the label itself, from the level's paragraph properties. */
  readonly indent?: number;
  /** Gap between label and text: `w:suff`. Word's default is a tab. */
  readonly suffix: 'tab' | 'space' | 'nothing';
  /**
   * The level's own `w:rPr` (marker font/size/color — often Symbol or
   * Wingdings for a bullet glyph), resolved independently of the
   * paragraph's own runs. Never apply the paragraph's real text formatting
   * here and never let this leak the other way onto body text — that
   * conflation is issue #66.
   */
  readonly rPr?: ResolvedRunProps;
}

// ---------------------------------------------------------------------------
// Number formats
// ---------------------------------------------------------------------------

const ROMAN: ReadonlyArray<readonly [number, string]> = [
  [1000, 'm'],
  [900, 'cm'],
  [500, 'd'],
  [400, 'cd'],
  [100, 'c'],
  [90, 'xc'],
  [50, 'l'],
  [40, 'xl'],
  [10, 'x'],
  [9, 'ix'],
  [5, 'v'],
  [4, 'iv'],
  [1, 'i'],
];

function toRoman(n: number): string {
  if (n <= 0 || n > 3999) return String(n);
  let out = '';
  let rest = n;
  for (const [value, numeral] of ROMAN) {
    while (rest >= value) {
      out += numeral;
      rest -= value;
    }
  }
  return out;
}

/**
 * Spreadsheet-style letters: a…z, then aa, ab, …
 *
 * Note this is bijective base-26, not plain base-26 — there is no zero digit, so
 * the naive modulo implementation produces `a`, `b`, … `z`, `aa` correctly but
 * then goes wrong at `az`/`ba`.
 */
function toLetter(n: number): string {
  if (n <= 0) return String(n);
  let out = '';
  let rest = n;
  while (rest > 0) {
    const rem = (rest - 1) % 26;
    out = String.fromCharCode(97 + rem) + out;
    rest = Math.floor((rest - 1) / 26);
  }
  return out;
}

const CHINESE_DIGITS = '〇一二三四五六七八九';

/**
 * `w:numFmt val="chineseCounting"`. Confirmed empirically against real Word
 * (issue #57's fidelity sweep, `LIR009-zh-CN-chineseCounting.docx`) rather
 * than assumed from the spec — Word's own behavior is not the "proper"
 * place-value numeral system (百/千 for hundreds/thousands) throughout.
 * Below 100 it uses place-value construction (十, 二十, 九十九); at 100 and
 * above it switches abruptly to reading each decimal digit individually
 * (一○○ for 100, 一一○ for 110, 一○○○ for 1000) — confirmed against Word's
 * real PDF export up to value 3482, not guessed from a handful of samples.
 * `〇` here is the conventional ideographic zero; the exact glyph Word's own
 * font substitutes was not pixel-verified, only the digit-substitution
 * structure itself.
 */
function toChineseCounting(value: number): string {
  if (value < 0) return String(value);
  if (value < 10) return CHINESE_DIGITS[value] ?? String(value);
  if (value < 100) {
    const tens = Math.floor(value / 10);
    const ones = value % 10;
    return (tens === 1 ? '' : CHINESE_DIGITS[tens]) + '十' + (ones === 0 ? '' : CHINESE_DIGITS[ones]);
  }
  return String(value)
    .split('')
    .map((d) => CHINESE_DIGITS[Number(d)] ?? d)
    .join('');
}

export function formatNumber(value: number, numFmt: string | undefined): string {
  switch (numFmt) {
    case 'decimalZero':
      return value < 10 ? `0${value}` : String(value);
    case 'upperRoman':
      return toRoman(value).toUpperCase();
    case 'lowerRoman':
      return toRoman(value);
    case 'upperLetter':
      return toLetter(value).toUpperCase();
    case 'lowerLetter':
      return toLetter(value);
    case 'chineseCounting':
      return toChineseCounting(value);
    case 'none':
      return '';
    case 'bullet':
      return '';
    default:
      // decimal, and anything exotic we do not implement. Falling back to the
      // digits is always readable, which beats rendering nothing.
      return String(value);
  }
}

// ---------------------------------------------------------------------------
// Counter state
// ---------------------------------------------------------------------------

/** Levels below this are not addressable in OOXML. */
const MAX_LEVEL = 9;

interface Counters {
  /** Current value per level, or undefined before the level is first used. */
  readonly values: Array<number | undefined>;
}

/**
 * Tracks list counters across a document.
 *
 * Kept as an explicit object rather than closure state so a caller can
 * checkpoint it — the editor will need to renumber from a paragraph onward
 * without replaying the whole document.
 */
export class ListCounter {
  readonly #byNumId = new Map<string, Counters>();

  constructor(
    private readonly registry: NumberingRegistry,
    private readonly styles: StyleRegistry = { docDefaults: {}, styles: {} },
  ) {}

  /**
   * Advance the counters for a paragraph and return its label.
   *
   * Returns null when the paragraph is not in a list, or when the numbering
   * definition it points at is missing — a dangling `w:numId` is common in
   * documents that have been through several editors, and is not worth failing
   * the render over.
   */
  next(paragraph: Paragraph): ListLabel | null {
    const ref = effectiveNumbering(this.styles, paragraph);
    if (ref === undefined) return null;

    // numId 0 explicitly means "no numbering", used to switch a list off.
    if (ref.numId === '0') return null;

    const instance = this.registry.nums[ref.numId];
    if (instance === undefined) return null;

    const abstract = this.registry.abstractNums[instance.abstractNumId];
    if (abstract === undefined) return null;

    const level = this.#levelFor(instance.abstractNumId, ref.numId, ref.level);
    if (level === undefined) return null;

    const counters = this.#counters(ref.numId, abstract, instance.startOverrides);
    const depth = Math.min(ref.level, MAX_LEVEL);

    // Advance this level.
    const start = instance.startOverrides[depth] ?? level.start ?? 1;
    const current = counters.values[depth];
    counters.values[depth] = current === undefined ? start : current + 1;

    // Reset deeper levels. `w:lvlRestart` lets a level opt out, or restart only
    // when a specific ancestor increments — a numbering scheme where sub-clauses
    // run continuously across sections depends on it.
    for (let deeper = depth + 1; deeper <= MAX_LEVEL; deeper++) {
      const deeperLevel = this.#levelFor(instance.abstractNumId, ref.numId, deeper);
      const restart = deeperLevel?.restart;
      if (restart === 0) continue; // never restarts
      if (restart !== undefined && restart - 1 !== depth) continue;
      counters.values[deeper] = undefined;
    }

    const rPr = resolveNumberingLevelRunProps({ styles: this.styles, numbering: this.registry }, ref);

    return {
      text: this.#render(level, counters, instance.abstractNumId, ref.numId),
      isBullet: level.numFmt === 'bullet',
      ...(level.pPr?.indent?.start?.value === undefined
        ? {}
        : { indent: level.pPr.indent.start.value }),
      suffix: level.suffix ?? 'tab',
      ...(rPr === undefined ? {} : { rPr }),
    };
  }

  /** Reset all counters, e.g. when re-laying out from the start. */
  reset(): void {
    this.#byNumId.clear();
  }

  #counters(
    numId: string,
    abstract: AbstractNum,
    startOverrides: Readonly<Record<number, number>>,
  ): Counters {
    let existing = this.#byNumId.get(numId);
    if (existing === undefined) {
      const values: Array<number | undefined> = new Array<number | undefined>(MAX_LEVEL + 1).fill(
        undefined,
      );
      existing = { values };
      this.#byNumId.set(numId, existing);
      void abstract;
      void startOverrides;
    }
    return existing;
  }

  #levelFor(abstractNumId: string, numId: string, level: number): NumberingLevel | undefined {
    const instance = this.registry.nums[numId];
    const override = instance?.levelOverrides[level];
    if (override !== undefined) return override;
    return this.registry.abstractNums[abstractNumId]?.levels[level];
  }

  /**
   * Substitute `%1`, `%2`, … in `w:lvlText` with the counter at each level.
   *
   * A level's text usually includes its ancestors — `%1.%2` at depth 1 renders
   * `7.2` — which is why the whole counter array is needed, not just this level.
   */
  #render(
    level: NumberingLevel,
    counters: Counters,
    abstractNumId: string,
    numId: string,
  ): string {
    if (level.numFmt === 'bullet') {
      // `w:lvlText` for a bullet holds the glyph, often from Symbol or Wingdings.
      // Those fonts are frequently absent, so map the usual suspects to Unicode
      // equivalents rather than rendering a missing-glyph box.
      return bulletGlyph(level.lvlText);
    }

    const template = level.lvlText ?? '%1.';
    return template.replace(/%(\d)/g, (_match, digit: string) => {
      const index = Number(digit) - 1;
      if (!Number.isFinite(index) || index < 0) return '';
      const value = counters.values[index];
      if (value === undefined) {
        // An ancestor level that has not been used yet. Word shows its start
        // value rather than a blank, which keeps `7.1` from rendering as `.1`.
        const ancestor = this.#levelFor(abstractNumId, numId, index);
        return formatNumber(ancestor?.start ?? 1, ancestor?.numFmt);
      }
      const levelAt = this.#levelFor(abstractNumId, numId, index);
      return formatNumber(value, levelAt?.numFmt);
    });
  }
}

/**
 * Map common symbol-font bullet code points to Unicode.
 *
 * Word writes bullets as a character in Symbol or Wingdings — `` is a filled
 * circle in Symbol, not the private-use glyph a browser would show. Passing
 * those through unmapped renders boxes on every bulleted line.
 */
function bulletGlyph(raw: string | undefined): string {
  if (raw === undefined || raw === '') return '•';
  const code = raw.codePointAt(0);
  switch (code) {
    case 0xf0b7: // Symbol bullet
    case 0x00b7: // middle dot
      return '•';
    case 0xf0a7: // Wingdings filled square
    case 0x00a7:
      return '▪';
    case 0xf06f: // Wingdings hollow square
      return '▫';
    case 0xf0d8: // Wingdings arrowhead
      return '›';
    case 0xf02d: // Symbol en-dash bullet
      return '–';
    default:
      return raw;
  }
}

// ---------------------------------------------------------------------------
// Whole-document pass
// ---------------------------------------------------------------------------

/**
 * Compute labels for every numbered paragraph in a body, in document order.
 *
 * Descends into table cells: numbered clauses inside tables are ordinary in
 * contracts, and skipping them would both drop their labels and desynchronise
 * the counters for everything after.
 */
export function computeListLabels(
  blocks: readonly BlockNode[],
  registry: NumberingRegistry,
  styles?: StyleRegistry,
): Map<string, ListLabel> {
  const counter = new ListCounter(registry, styles);
  const labels = new Map<string, ListLabel>();

  const walk = (nodes: readonly BlockNode[]): void => {
    for (const node of nodes) {
      switch (node.kind) {
        case 'paragraph': {
          const label = counter.next(node);
          if (label !== null) labels.set(node.id, label);
          break;
        }
        case 'table':
          for (const row of node.rows) {
            for (const cell of row.cells) walk(cell.children);
          }
          break;
        case 'contentControlBlock':
          // Numbered clauses routinely sit inside a block-level control
          // (§7.53's own fixtures wrap one), so numbering has to see through
          // it the same way it sees through a table cell.
          walk(node.children);
          break;
        case 'rawBlock':
          break;
      }
    }
  };

  walk(blocks);
  return labels;
}
