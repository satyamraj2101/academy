/**
 * The unit system for the document engine.
 *
 * OOXML expresses length in at least five different units depending on which
 * attribute you are reading. Getting this wrong is silent: the document still
 * opens, it is just subtly the wrong shape. So there are two rules, and this
 * module exists to enforce both.
 *
 *   1. The AST stores native OOXML units, unconverted. Normalising to pixels on
 *      import introduces rounding drift that compounds across round-trips and
 *      quietly violates the lossless requirement.
 *   2. This file is the only place in the codebase where a conversion constant
 *      may appear. If you find yourself writing `/ 1440` anywhere else, stop.
 *
 * Conversion to CSS pixels happens at the render boundary and nowhere earlier.
 */

// ---------------------------------------------------------------------------
// Branded unit types
// ---------------------------------------------------------------------------

/**
 * Branding makes the units non-interchangeable at the type level. A `Twip` and a
 * `HalfPoint` are both `number` at runtime, but assigning one where the other is
 * expected is a compile error — which is the entire point, because that mistake
 * is otherwise invisible until someone opens the document and the margins are
 * off by a factor of 40.
 */
declare const brand: unique symbol;
type Brand<T, B extends string> = T & { readonly [brand]: B };

/** Twentieth of a point; 1/1440 inch. Page size, margins, indents, spacing, tabs. */
export type Twip = Brand<number, 'Twip'>;
/** Half of a point. Font sizes (`w:sz`, `w:szCs`). */
export type HalfPoint = Brand<number, 'HalfPoint'>;
/** Eighth of a point. Border widths (`w:sz` inside border elements). */
export type EighthPoint = Brand<number, 'EighthPoint'>;
/** English Metric Unit; 914400 per inch. DrawingML extents, image sizes. */
export type Emu = Brand<number, 'Emu'>;
/** Fiftieth of a percent; 5000 means 100%. Table and cell widths of type `pct`. */
export type Pct50 = Brand<number, 'Pct50'>;
/** Typographic point. Not an OOXML storage unit — an intermediate for conversion. */
export type Point = Brand<number, 'Point'>;
/** CSS pixel at 96 DPI. Render boundary only; never stored in the AST. */
export type CssPx = Brand<number, 'CssPx'>;

// ---------------------------------------------------------------------------
// Constants — the only magic numbers permitted in this codebase
// ---------------------------------------------------------------------------

export const POINTS_PER_INCH = 72;
export const TWIPS_PER_POINT = 20;
export const TWIPS_PER_INCH = TWIPS_PER_POINT * POINTS_PER_INCH; // 1440
export const EMU_PER_INCH = 914400;
export const EMU_PER_POINT = EMU_PER_INCH / POINTS_PER_INCH; // 12700
export const EMU_PER_CM = 360000;
export const EMU_PER_MM = EMU_PER_CM / 10; // 36000
export const HALF_POINTS_PER_POINT = 2;
export const EIGHTH_POINTS_PER_POINT = 8;
export const CSS_PX_PER_INCH = 96;
/** `w:tblW` with `w:type="pct"` counts fiftieths of a percent, so 100% is 5000. */
export const PCT50_FULL = 5000;

// ---------------------------------------------------------------------------
// Constructors
// ---------------------------------------------------------------------------

export const twip = (n: number): Twip => n as Twip;
export const halfPoint = (n: number): HalfPoint => n as HalfPoint;
export const eighthPoint = (n: number): EighthPoint => n as EighthPoint;
export const emu = (n: number): Emu => n as Emu;
export const pct50 = (n: number): Pct50 => n as Pct50;
export const point = (n: number): Point => n as Point;
export const cssPx = (n: number): CssPx => n as CssPx;

// ---------------------------------------------------------------------------
// Conversions
// ---------------------------------------------------------------------------

export const twipsToPoints = (v: Twip): Point => point(v / TWIPS_PER_POINT);
export const pointsToTwips = (v: Point): Twip => twip(v * TWIPS_PER_POINT);
export const twipsToInches = (v: Twip): number => v / TWIPS_PER_INCH;
export const inchesToTwips = (n: number): Twip => twip(n * TWIPS_PER_INCH);

export const halfPointsToPoints = (v: HalfPoint): Point => point(v / HALF_POINTS_PER_POINT);
export const pointsToHalfPoints = (v: Point): HalfPoint => halfPoint(v * HALF_POINTS_PER_POINT);

export const eighthPointsToPoints = (v: EighthPoint): Point => point(v / EIGHTH_POINTS_PER_POINT);
export const pointsToEighthPoints = (v: Point): EighthPoint =>
  eighthPoint(v * EIGHTH_POINTS_PER_POINT);

export const emuToPoints = (v: Emu): Point => point(v / EMU_PER_POINT);
export const pointsToEmu = (v: Point): Emu => emu(v * EMU_PER_POINT);
export const emuToInches = (v: Emu): number => v / EMU_PER_INCH;
export const inchesToEmu = (n: number): Emu => emu(n * EMU_PER_INCH);
export const emuToTwips = (v: Emu): Twip => twip((v / EMU_PER_INCH) * TWIPS_PER_INCH);
export const twipsToEmu = (v: Twip): Emu => emu((v / TWIPS_PER_INCH) * EMU_PER_INCH);

/** 5000 (fiftieths of a percent) becomes 100. */
export const pct50ToPercent = (v: Pct50): number => (v / PCT50_FULL) * 100;
export const percentToPct50 = (n: number): Pct50 => pct50((n / 100) * PCT50_FULL);

// --- render boundary: everything below converts *out* of the AST -----------

export const pointsToCssPx = (v: Point): CssPx => cssPx((v / POINTS_PER_INCH) * CSS_PX_PER_INCH);
export const twipsToCssPx = (v: Twip): CssPx => cssPx((v / TWIPS_PER_INCH) * CSS_PX_PER_INCH);
export const emuToCssPx = (v: Emu): CssPx => cssPx((v / EMU_PER_INCH) * CSS_PX_PER_INCH);
export const halfPointsToCssPx = (v: HalfPoint): CssPx =>
  pointsToCssPx(halfPointsToPoints(v));
export const eighthPointsToCssPx = (v: EighthPoint): CssPx =>
  pointsToCssPx(eighthPointsToPoints(v));

// ---------------------------------------------------------------------------
// Parsing OOXML attribute values
// ---------------------------------------------------------------------------

/**
 * A parsed measurement that remembers how it was written.
 *
 * `ST_TwipsMeasure` and friends accept *either* a bare integer count of twips
 * *or* a `ST_UniversalMeasure` string such as `"1in"` or `"2.54cm"`. Both forms
 * appear in real documents. We keep `raw` whenever the source text is not the
 * canonical rendering of `value`, so export can re-emit exactly what came in
 * rather than helpfully rewriting `"1in"` as `"1440"` and lighting up the
 * canonical differ with changes nobody asked for.
 */
export interface Measured<T extends number> {
  readonly value: T;
  readonly raw?: string;
}

const UNIVERSAL_MEASURE = /^\s*(-?[0-9]+(?:\.[0-9]+)?)\s*(mm|cm|in|pt|pc|pi)\s*$/;

/** Points per unit, for each `ST_UniversalMeasure` suffix. `pc`/`pi` are picas. */
const POINTS_PER_UNIT: Readonly<Record<string, number>> = {
  mm: POINTS_PER_INCH / 25.4,
  cm: POINTS_PER_INCH / 2.54,
  in: POINTS_PER_INCH,
  pt: 1,
  pc: 12,
  pi: 12,
};

/**
 * Parse a universal measure (`"1in"`, `"12pt"`, `"2.54cm"`) to points.
 * Returns null if the text is not a universal measure.
 */
export function parseUniversalMeasureToPoints(raw: string): Point | null {
  const m = UNIVERSAL_MEASURE.exec(raw);
  if (!m) return null;
  const [, numText, unit] = m;
  if (numText === undefined || unit === undefined) return null;
  const factor = POINTS_PER_UNIT[unit];
  if (factor === undefined) return null;
  const n = Number(numText);
  return Number.isFinite(n) ? point(n * factor) : null;
}

function measured<T extends number>(value: T, raw: string, canonical: string): Measured<T> {
  // Only carry `raw` when it differs from what we would emit, so the common case
  // stays a bare value and export does not have to reason about redundant text.
  return raw.trim() === canonical ? { value } : { value, raw };
}

/**
 * Parse an `ST_TwipsMeasure` / `ST_SignedTwipsMeasure` attribute.
 * Accepts a bare twip count or a universal measure. Returns null if neither.
 */
export function parseTwips(raw: string | undefined | null): Measured<Twip> | null {
  if (raw == null) return null;
  const text = raw.trim();
  if (text === '') return null;

  if (/^-?[0-9]+$/.test(text)) {
    const n = Number(text);
    return Number.isFinite(n) ? measured(twip(n), raw, String(n)) : null;
  }

  const pts = parseUniversalMeasureToPoints(text);
  if (pts === null) return null;
  // A universal measure is never the canonical form, so `raw` is always retained.
  return { value: pointsToTwips(pts), raw };
}

/** Parse an `ST_HpsMeasure` attribute (`w:sz`, `w:szCs`) — half-points. */
export function parseHalfPoints(raw: string | undefined | null): Measured<HalfPoint> | null {
  if (raw == null) return null;
  const text = raw.trim();
  if (text === '') return null;

  if (/^-?[0-9]+$/.test(text)) {
    const n = Number(text);
    return Number.isFinite(n) ? measured(halfPoint(n), raw, String(n)) : null;
  }

  const pts = parseUniversalMeasureToPoints(text);
  if (pts === null) return null;
  return { value: pointsToHalfPoints(pts), raw };
}

/** Parse an eighth-point border width (`w:sz` on a border element). */
export function parseEighthPoints(raw: string | undefined | null): Measured<EighthPoint> | null {
  if (raw == null) return null;
  const text = raw.trim();
  if (!/^[0-9]+$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? measured(eighthPoint(n), raw, String(n)) : null;
}

/** Parse an EMU-valued attribute (`cx`, `cy`, `w:distT`, …). */
export function parseEmu(raw: string | undefined | null): Measured<Emu> | null {
  if (raw == null) return null;
  const text = raw.trim();
  if (!/^-?[0-9]+$/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? measured(emu(n), raw, String(n)) : null;
}

/** Parse a fiftieths-of-a-percent value. Tolerates the `"50.5%"` form OOXML also allows. */
export function parsePct50(raw: string | undefined | null): Measured<Pct50> | null {
  if (raw == null) return null;
  const text = raw.trim();
  if (/^-?[0-9]+$/.test(text)) {
    const n = Number(text);
    return Number.isFinite(n) ? measured(pct50(n), raw, String(n)) : null;
  }
  const pctMatch = /^(-?[0-9]+(?:\.[0-9]+)?)%$/.exec(text);
  if (pctMatch?.[1] !== undefined) {
    const n = Number(pctMatch[1]);
    if (Number.isFinite(n)) return { value: percentToPct50(n), raw };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Emitting OOXML attribute values
// ---------------------------------------------------------------------------

/**
 * Render a measurement back to attribute text.
 *
 * Preserves the original spelling when one was captured. Values are rounded to
 * integers because every OOXML unit here is defined as an integral count, and
 * emitting `"1440.0000000002"` after a float round-trip makes Word unhappy.
 */
export function emitMeasure<T extends number>(m: Measured<T> | null | undefined): string | null {
  if (m == null) return null;
  if (m.raw !== undefined) return m.raw;
  return String(Math.round(m.value));
}
