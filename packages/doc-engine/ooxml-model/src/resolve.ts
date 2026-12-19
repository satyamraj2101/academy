/**
 * Style resolution.
 *
 * The plan is explicit that this must be inspectable rather than "whatever the
 * browser does", because the alternative is a renderer whose output nobody can
 * explain when it disagrees with Word. So the cascade is written out in one
 * place, in order, and every step is testable.
 *
 * The order, per ECMA-376:
 *
 *   docDefaults → paragraph style (its `w:basedOn` chain, outermost first)
 *               → numbering level properties
 *               → character style chain (runs only)
 *               → direct formatting
 *
 * **Resolved properties are for rendering and measurement only.** Export always
 * works from the original AST. Conflating the two would bake the cascade into
 * the file and destroy the round-trip guarantee — a document saved after opening
 * would have every inherited property written out explicitly on every run.
 */

import type {
  Borders,
  NumberingRegistry,
  NumberingRef,
  Paragraph,
  ParagraphProps,
  Run,
  RunProps,
  Shading,
  Style,
  StyleRegistry,
  Table,
  TableCell,
  TableStyleOverlay,
  TableStyleOverlayType,
  TblLook,
} from './ast.js';
import type { Toggle } from './toggle.js';

/**
 * Properties with the cascade applied. Structurally the same as the authored
 * form; the distinct name is a reminder that these must never reach the
 * serialiser.
 */
export type ResolvedParagraphProps = Omit<ParagraphProps, 'rawProps' | 'xattrs'>;
export type ResolvedRunProps = Omit<RunProps, 'rawProps' | 'xattrs'>;

/** Guards against `w:basedOn` cycles, which do occur in real files. */
const MAX_STYLE_DEPTH = 32;

/**
 * Walk a style's `w:basedOn` chain, outermost ancestor first.
 *
 * Cycles are real — a style based on itself, or two styles based on each other —
 * and a naive recursive resolver hangs the tab on them. Visited ids are tracked
 * and the chain simply stops, which yields a slightly wrong style instead of a
 * frozen preview.
 */
export function styleChain(registry: StyleRegistry, styleId: string | undefined): Style[] {
  if (styleId === undefined) return [];

  const chain: Style[] = [];
  const seen = new Set<string>();
  let current: string | undefined = styleId;

  while (current !== undefined && chain.length < MAX_STYLE_DEPTH) {
    if (seen.has(current)) break;
    seen.add(current);

    const style: Style | undefined = registry.styles[current];
    if (style === undefined) break;

    chain.push(style);
    current = style.basedOn;
  }

  // Collected leaf-first; the cascade applies ancestors first.
  return chain.reverse();
}

// ---------------------------------------------------------------------------
// Toggle merging
// ---------------------------------------------------------------------------

/**
 * OOXML toggle properties do not simply override — they XOR across the style
 * hierarchy (ECMA-376 §17.7.3).
 *
 * The consequence is genuinely surprising and genuinely correct: bold text
 * inside a bold heading renders *not bold* in Word, because the character
 * style's `w:b` cancels the paragraph style's. Treating toggles as plain
 * last-wins gets that backwards, and it shows up in exactly the headings a
 * contract uses most.
 *
 * Direct formatting is exempt: a `w:b` on the run itself wins outright.
 */
const TOGGLE_KEYS = [
  'bold',
  'italic',
  'caps',
  'smallCaps',
  'strike',
  'doubleStrike',
  'vanish',
] as const;

type ToggleKey = (typeof TOGGLE_KEYS)[number];

function xorToggle(a: Toggle | undefined, b: Toggle | undefined): Toggle | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  // Preserve neither side's `raw` — a resolved value is not going to be written
  // back out, and carrying a spelling here would only invite that mistake.
  return { value: a.value !== b.value };
}

// ---------------------------------------------------------------------------
// Merging
// ---------------------------------------------------------------------------

/** Shallow-merge nested property objects field by field, later winning. */
export function mergeNested<T extends object>(a: T | undefined, b: T | undefined): T | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) {
    if (v !== undefined) (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

const NESTED_RUN_KEYS = ['fonts', 'underline', 'shading'] as const;
const NESTED_PARA_KEYS = ['indent', 'spacing', 'borders', 'shading'] as const;

export interface MergeOptions {
  /**
   * True when `b` is direct formatting rather than another style level.
   * Direct formatting overrides toggles outright instead of XOR-ing them.
   */
  readonly direct?: boolean;
}

export function mergeRunProps(
  a: ResolvedRunProps | undefined,
  b: RunProps | ResolvedRunProps | undefined,
  options: MergeOptions = {},
): ResolvedRunProps | undefined {
  if (a === undefined && b === undefined) return undefined;
  if (a === undefined) return stripAuthoring(b as RunProps);
  if (b === undefined) return a;

  const out: Record<string, unknown> = { ...a };

  for (const [k, v] of Object.entries(b)) {
    if (v === undefined) continue;
    if (k === 'rawProps' || k === 'xattrs') continue;
    out[k] = v;
  }

  for (const key of NESTED_RUN_KEYS) {
    const merged = mergeNested(a[key] as object | undefined, b[key] as object | undefined);
    if (merged !== undefined) out[key] = merged;
  }

  if (options.direct !== true) {
    for (const key of TOGGLE_KEYS) {
      const merged = xorToggle(a[key as ToggleKey], (b as RunProps)[key as ToggleKey]);
      if (merged !== undefined) out[key] = merged;
      else delete out[key];
    }
  }

  return out as ResolvedRunProps;
}

export function mergeParagraphProps(
  a: ResolvedParagraphProps | undefined,
  b: ParagraphProps | ResolvedParagraphProps | undefined,
): ResolvedParagraphProps | undefined {
  if (a === undefined && b === undefined) return undefined;
  if (a === undefined) return stripAuthoring(b as ParagraphProps);
  if (b === undefined) return a;

  const out: Record<string, unknown> = { ...a };

  for (const [k, v] of Object.entries(b)) {
    if (v === undefined) continue;
    if (k === 'rawProps' || k === 'xattrs') continue;
    out[k] = v;
  }

  for (const key of NESTED_PARA_KEYS) {
    const merged = mergeNested(a[key] as object | undefined, b[key] as object | undefined);
    if (merged !== undefined) out[key] = merged;
  }

  // A paragraph's own run properties (the paragraph mark) cascade too.
  const marks = mergeRunProps(a.markRunProps, b.markRunProps);
  if (marks !== undefined) out['markRunProps'] = marks;

  return out as ResolvedParagraphProps;
}

/** Drop fields that exist only for export fidelity. */
function stripAuthoring<T extends { rawProps?: unknown; xattrs?: unknown }>(
  props: T,
): Omit<T, 'rawProps' | 'xattrs'> {
  const { rawProps: _r, xattrs: _x, ...rest } = props;
  return rest;
}

// ---------------------------------------------------------------------------
// The cascade
// ---------------------------------------------------------------------------

export interface ResolveContext {
  readonly styles: StyleRegistry;
  readonly numbering?: NumberingRegistry;
}

/**
 * A paragraph's numbering reference, direct or inherited from its style.
 *
 * Word's built-in `List Bullet`/`List Number` styles (and anything a
 * template author or `python-docx` derives from them) put `w:numPr` on the
 * *style's* `w:pPr`, never on the paragraph itself — so a paragraph in one
 * of these lists carries no `w:numPr` of its own at all. Direct formatting
 * still wins when both are present, matching every other property's
 * direct-beats-style precedence, and the nearest style in the `w:basedOn`
 * chain wins over an ancestor's.
 */
export function effectiveNumbering(
  styles: StyleRegistry,
  paragraph: Paragraph,
): NumberingRef | undefined {
  if (paragraph.pPr?.numbering !== undefined) return paragraph.pPr.numbering;

  let found: NumberingRef | undefined;
  for (const style of paragraphStyleChain(styles, paragraph)) {
    if (style.pPr?.numbering !== undefined) found = style.pPr.numbering;
  }
  return found;
}

/** Numbering level properties for a paragraph's `w:numPr`, if any. */
export function numberingLevelProps(
  ctx: ResolveContext,
  ref: NumberingRef | undefined,
): { pPr?: ParagraphProps; rPr?: RunProps } | undefined {
  if (ref === undefined || ctx.numbering === undefined) return undefined;

  const instance = ctx.numbering.nums[ref.numId];
  if (instance === undefined) return undefined;

  const override = instance.levelOverrides[ref.level];
  if (override !== undefined) {
    return {
      ...(override.pPr === undefined ? {} : { pPr: override.pPr }),
      ...(override.rPr === undefined ? {} : { rPr: override.rPr }),
    };
  }

  const abstract = ctx.numbering.abstractNums[instance.abstractNumId];
  const level = abstract?.levels[ref.level];
  if (level === undefined) return undefined;

  return {
    ...(level.pPr === undefined ? {} : { pPr: level.pPr }),
    ...(level.rPr === undefined ? {} : { rPr: level.rPr }),
  };
}

/**
 * A numbering level's `w:rPr`, resolved the way the *marker* actually needs
 * it — as its own leaf value, through any character style it names
 * (`w:rPr/w:rStyle`), never through the paragraph's own run cascade. This is
 * deliberately a separate path from `resolveRun`: merging a level's `w:rPr`
 * into `resolveRun`'s output applies the marker's font (often Symbol or
 * Wingdings) to the paragraph's real text too, which is issue #66 — see the
 * comment in `resolveRunUncached` above. `ListCounter.next()` (`list.ts`)
 * puts this on `ListLabel.rPr` for the marker widget to style itself with,
 * independent of the paragraph's own runs.
 */
export function resolveNumberingLevelRunProps(
  ctx: ResolveContext,
  ref: NumberingRef | undefined,
): ResolvedRunProps | undefined {
  const level = numberingLevelProps(ctx, ref);
  if (level?.rPr === undefined) return undefined;

  let acc = stripAuthoring(ctx.styles.docDefaults.rPr ?? {}) as ResolvedRunProps;
  for (const style of styleChain(ctx.styles, level.rPr.styleId)) {
    acc = mergeRunProps(acc, style.rPr) ?? acc;
  }
  return mergeRunProps(acc, level.rPr, { direct: true }) ?? acc;
}

// ---------------------------------------------------------------------------
// Memoisation
// ---------------------------------------------------------------------------

/**
 * Resolution is pure and gets asked the same questions relentlessly.
 *
 * Measuring a paragraph resolves it, the cache key resolves it again, and every
 * React re-render resolves it once more per run — each walking the whole
 * `basedOn` chain and rebuilding merged objects. Unmemoised, adding style
 * resolution took layout on the 969 KB corpus file from 179 ms to 2248 ms, back
 * over the time-to-first-page budget.
 *
 * Keyed on the context first so two documents open at once cannot collide, and
 * WeakMaps throughout so nothing here keeps a closed document alive.
 */
const paragraphCache = new WeakMap<
  ResolveContext,
  WeakMap<Paragraph, ResolvedParagraphProps>
>();
const runCache = new WeakMap<ResolveContext, WeakMap<Run, ResolvedRunProps>>();

function memo<K extends object, V>(
  outer: WeakMap<ResolveContext, WeakMap<K, V>>,
  ctx: ResolveContext,
  key: K,
  compute: () => V,
): V {
  let inner = outer.get(ctx);
  if (inner === undefined) {
    inner = new WeakMap<K, V>();
    outer.set(ctx, inner);
  }
  const hit = inner.get(key);
  if (hit !== undefined) return hit;
  const value = compute();
  inner.set(key, value);
  return value;
}

/** Resolve a paragraph's effective properties. */
export function resolveParagraph(
  ctx: ResolveContext,
  paragraph: Paragraph,
): ResolvedParagraphProps {
  return memo(paragraphCache, ctx, paragraph, () => resolveParagraphUncached(ctx, paragraph));
}

function resolveParagraphUncached(
  ctx: ResolveContext,
  paragraph: Paragraph,
): ResolvedParagraphProps {
  let acc = stripAuthoring(ctx.styles.docDefaults.pPr ?? {}) as ResolvedParagraphProps;

  for (const style of paragraphStyleChain(ctx.styles, paragraph)) {
    acc = mergeParagraphProps(acc, style.pPr) ?? acc;
  }

  const numbering = numberingLevelProps(ctx, effectiveNumbering(ctx.styles, paragraph));
  if (numbering?.pPr !== undefined) acc = mergeParagraphProps(acc, numbering.pPr) ?? acc;

  return mergeParagraphProps(acc, paragraph.pPr) ?? acc;
}

/**
 * Resolve a run's effective properties within its paragraph.
 *
 * Note the paragraph style contributes its `w:rPr` here as well as its `w:pPr`
 * above: a Heading style makes its runs bold, and a run that names no character
 * style still inherits it.
 */
export function resolveRun(ctx: ResolveContext, paragraph: Paragraph, run: Run): ResolvedRunProps {
  // Keyed on the run alone: a run belongs to exactly one paragraph, so the
  // paragraph adds nothing to the identity.
  return memo(runCache, ctx, run, () => resolveRunUncached(ctx, paragraph, run));
}

function resolveRunUncached(
  ctx: ResolveContext,
  paragraph: Paragraph,
  run: Run,
): ResolvedRunProps {
  let acc = stripAuthoring(ctx.styles.docDefaults.rPr ?? {}) as ResolvedRunProps;

  for (const style of paragraphStyleChain(ctx.styles, paragraph)) {
    acc = mergeRunProps(acc, style.rPr) ?? acc;
  }

  // A numbering level's `w:rPr` is deliberately never consulted here — it is
  // where Word records the *marker's* own font, not the paragraph's real
  // text (bullet levels routinely pin it to Symbol or Wingdings so the glyph
  // in `w:lvlText` renders as a dot rather than a literal "F";
  // `lists.docx`'s "List Bullet" level does exactly this, confirmed live —
  // issue #66). It has its own resolution path, `resolveNumberingLevelRunProps`
  // below, consumed by `ListLabel.rPr` (`list.ts`) for the marker widget to
  // style itself independently.
  for (const style of styleChain(ctx.styles, run.rPr?.styleId)) {
    acc = mergeRunProps(acc, style.rPr) ?? acc;
  }

  return mergeRunProps(acc, run.rPr, { direct: true }) ?? acc;
}

/**
 * The style chain a paragraph actually resolves through.
 *
 * A paragraph that names no `w:pStyle` still gets the document's default
 * paragraph style — the one flagged `w:default="1"` (ECMA-376 §17.7.4.17), not
 * merely `docDefaults`. Skipping it is not a small error: in a contract whose
 * `Normal` is 10pt Times New Roman with single spacing and no space after,
 * while `docDefaults` says 11pt with 1.08 line spacing and 160 twips after,
 * every unstyled body paragraph measured about 65% taller than it renders in
 * Word, and the whole document paginated long.
 */
function paragraphStyleChain(registry: StyleRegistry, paragraph: Paragraph): Style[] {
  const named = paragraph.pPr?.styleId ?? defaultStyleId(registry, 'paragraph');
  return styleChain(registry, named);
}

/** The default paragraph style, used when a paragraph names none. */
export function defaultStyleId(registry: StyleRegistry, type: Style['type']): string | undefined {
  for (const style of Object.values(registry.styles)) {
    if (style.type === type && style.isDefault === true) return style.styleId;
  }
  return undefined;
}

/** Synthetic paragraph-mark runs, memoised so the resolver's cache still hits. */
const markRuns = new WeakMap<Paragraph, Run>();

/**
 * The font size, in half-points, that should govern a paragraph's line boxes.
 *
 * A line in Word is as tall as the tallest run sitting on it, and no taller.
 * Both the measurer and the renderer express that through a block-level font
 * size which every line inherits as its floor — CSS calls the result a strut —
 * so that floor has to be the *smallest* run in the paragraph. Anything larger
 * silently inflates every line that does not happen to contain it, and because
 * a line box is `max(strut, tallest inline)`, taking the minimum is what makes
 * each line size itself to its own content, which is precisely Word's rule.
 *
 * Getting this wrong is expensive and invisible: against a fixed 11pt default,
 * a résumé set in 8.5–9.5pt Arial measured every one of its lines about 22%
 * too tall and spilled onto a second page that does not exist.
 *
 * An empty paragraph has no runs to take a minimum over, so it falls back to
 * the paragraph mark's own properties (`w:pPr/w:rPr`) — which is what Word
 * sizes an empty paragraph by — and finally to the caller's default.
 */
export function paragraphLineBoxSize(
  ctx: ResolveContext,
  paragraph: Paragraph,
  fallbackHalfPoints: number,
): number {
  let smallest: number | undefined;

  const walk = (nodes: readonly { kind: string }[]): void => {
    for (const node of nodes) {
      const n = node as { kind: string; children?: readonly { kind: string }[] };
      if (n.kind === 'run') {
        const size = resolveRun(ctx, paragraph, node as unknown as Run).size?.value;
        if (size !== undefined && (smallest === undefined || size < smallest)) smallest = size;
        continue;
      }
      if (n.children !== undefined) walk(n.children);
    }
  };
  walk(paragraph.children);
  if (smallest !== undefined) return smallest;

  let mark = markRuns.get(paragraph);
  if (mark === undefined) {
    const markProps = paragraph.pPr?.markRunProps;
    mark = {
      kind: 'run',
      id: `${paragraph.id}~mark`,
      children: [],
      ...(markProps === undefined ? {} : { rPr: markProps }),
    };
    markRuns.set(paragraph, mark);
  }
  return resolveRun(ctx, paragraph, mark).size?.value ?? fallbackHalfPoints;
}

/**
 * The font family that governs a paragraph's line-height *ratio* probe —
 * the companion `paragraphLineBoxSize` needs but does not itself return.
 *
 * A line box's height is `ratio × size`, and both factors have to come from
 * the same run: the strut's size is already taken from the paragraph's
 * smallest run (see `paragraphLineBoxSize`'s own comment), so the ratio must
 * be probed against *that run's* font, not a document-wide guess. Probing a
 * fixed default family instead is the same class of bug the size fix closed:
 * a document set in Arial (natural ratio ≈1.15) measured against Calibri's
 * ratio (≈1.22) runs every line about 6% too tall — small per line, a whole
 * extra page by the time a dense single-page résumé's lines add up.
 *
 * Falls back the same way `paragraphLineBoxSize` does: the smallest run's
 * font when one exists, else the paragraph mark's own font, else the
 * caller's default — matching fallback chains is what keeps size and family
 * describing the same imagined run when a paragraph has no runs at all.
 */
export function paragraphStrutFontFamily(
  ctx: ResolveContext,
  paragraph: Paragraph,
  fallbackFamily: string,
): string {
  let smallestSize: number | undefined;
  let family: string | undefined;

  const walk = (nodes: readonly { kind: string }[]): void => {
    for (const node of nodes) {
      const n = node as { kind: string; children?: readonly { kind: string }[] };
      if (n.kind === 'run') {
        const resolved = resolveRun(ctx, paragraph, node as unknown as Run);
        const size = resolved.size?.value;
        if (size !== undefined && (smallestSize === undefined || size < smallestSize)) {
          smallestSize = size;
          family = resolved.fonts?.ascii;
        }
        continue;
      }
      if (n.children !== undefined) walk(n.children);
    }
  };
  walk(paragraph.children);
  if (smallestSize !== undefined) return family ?? fallbackFamily;

  let mark = markRuns.get(paragraph);
  if (mark === undefined) {
    const markProps = paragraph.pPr?.markRunProps;
    mark = {
      kind: 'run',
      id: `${paragraph.id}~mark`,
      children: [],
      ...(markProps === undefined ? {} : { rPr: markProps }),
    };
    markRuns.set(paragraph, mark);
  }
  return resolveRun(ctx, paragraph, mark).fonts?.ascii ?? fallbackFamily;
}

// ---------------------------------------------------------------------------
// Table style conditional formatting (`w:tblStyle` / `w:tblStylePr` / `w:tblLook`)
// ---------------------------------------------------------------------------

/**
 * A cell's position within its table, as understood by the caller (there is
 * nowhere on the AST itself that records this — see `TableCell` in
 * `ast.ts`). `rowIndex`/`columnIndex` are 0-based against the table's full
 * `rows`/grid, not a paginated slice: first-row/last-row/banding must be
 * computed against the whole table, since which page a row happens to fall
 * on has no bearing on which overlay Word applies to it.
 */
export interface TableCellPosition {
  readonly rowIndex: number;
  readonly rowCount: number;
  readonly columnIndex: number;
  readonly columnCount: number;
  /** `w:gridSpan`, defaulting to 1. */
  readonly span?: number;
}

export interface ResolvedTableCellProps {
  readonly shading?: Shading;
  readonly borders?: Borders;
}

/**
 * `w:tblStylePr` overlays applicable to one specific cell, in ascending
 * precedence order (later entries win when merged in order) — mirrors the
 * codebase's existing "band < firstCol/lastCol < firstRow/lastRow"
 * finding (issue #64), with corner overlays (the intersection of a
 * first/last row AND a first/last column) applying last since they are
 * the most specific match. `wholeTable` always applies first, as the
 * style's own base look before any positional overlay.
 *
 * Band index deliberately counts every table row by its raw position
 * (`rowIndex`), not excluding header rows or merged-away continuation
 * cells — the common case for real templates. A file where that
 * simplification visibly disagrees with Word's own banding is a real
 * finding worth its own follow-up, not something to guess a fix for here.
 */
function applicableOverlayTypes(
  position: TableCellPosition,
  tblLook: TblLook | undefined,
  rowBandSize: number,
  colBandSize: number,
): readonly TableStyleOverlayType[] {
  const span = position.span ?? 1;
  const isFirstRow = position.rowIndex === 0;
  const isLastRow = position.rowIndex === position.rowCount - 1;
  const isFirstCol = position.columnIndex === 0;
  const isLastCol = position.columnIndex + span - 1 === position.columnCount - 1;

  const types: TableStyleOverlayType[] = ['wholeTable'];

  if (tblLook?.noVBand !== true) {
    const band = Math.floor(position.columnIndex / Math.max(1, colBandSize)) % 2;
    types.push(band === 0 ? 'band1Vert' : 'band2Vert');
  }
  if (tblLook?.noHBand !== true) {
    const band = Math.floor(position.rowIndex / Math.max(1, rowBandSize)) % 2;
    types.push(band === 0 ? 'band1Horz' : 'band2Horz');
  }
  if (tblLook?.firstColumn === true && isFirstCol) types.push('firstCol');
  if (tblLook?.lastColumn === true && isLastCol) types.push('lastCol');
  if (tblLook?.firstRow === true && isFirstRow) types.push('firstRow');
  if (tblLook?.lastRow === true && isLastRow) types.push('lastRow');
  if (tblLook?.firstRow === true && tblLook.firstColumn === true && isFirstRow && isFirstCol) types.push('nwCell');
  if (tblLook?.firstRow === true && tblLook.lastColumn === true && isFirstRow && isLastCol) types.push('neCell');
  if (tblLook?.lastRow === true && tblLook.firstColumn === true && isLastRow && isFirstCol) types.push('swCell');
  if (tblLook?.lastRow === true && tblLook.lastColumn === true && isLastRow && isLastCol) types.push('seCell');

  return types;
}

function findOverlay(
  overlays: readonly TableStyleOverlay[] | undefined,
  type: TableStyleOverlayType,
): TableStyleOverlay | undefined {
  return overlays?.find((o) => o.type === type);
}

const tableCellCache = new WeakMap<ResolveContext, WeakMap<TableCell, ResolvedTableCellProps>>();

/**
 * A cell's effective shading and borders once its table's style chain,
 * that style's `w:tblStylePr` overlays (gated by `w:tblLook`, per the
 * cell's own position), and the cell's own direct formatting are all
 * merged — the resolution `PageView.tsx` reads instead of only ever
 * seeing a cell's direct `w:tcPr/w:shd` (issue #64: real templates get
 * their table look almost entirely from a named style, not inline
 * per-cell formatting).
 *
 * Deliberately scoped to shading/borders only, not `pPr`/`rPr` — the
 * rendering gap this closes is specifically "tables painted plain
 * black-on-white regardless of their assigned style"; propagating a table
 * style's run/paragraph overrides into `ParagraphView`/`RunView`'s own
 * resolution would need those to understand an ambient table-style
 * context they don't have today, a separate, larger change.
 */
export function resolveTableCellFormatting(
  ctx: ResolveContext,
  table: Table,
  cell: TableCell,
  position: TableCellPosition,
): ResolvedTableCellProps {
  return memo(tableCellCache, ctx, cell, () =>
    resolveTableCellFormattingUncached(ctx, table, cell, position),
  );
}

function resolveTableCellFormattingUncached(
  ctx: ResolveContext,
  table: Table,
  cell: TableCell,
  position: TableCellPosition,
): ResolvedTableCellProps {
  const chain = styleChain(ctx.styles, table.tblPr?.styleId);
  const tblLook = table.tblPr?.tblLook;

  // Row/column band size can be set on the style's own `tblPr` (the usual
  // place — Word writes it once, on the style) or, less commonly, directly
  // on the table; the nearer (more specific) value wins, table over style.
  let rowBandSize = 1;
  let colBandSize = 1;
  for (const style of chain) {
    if (style.tblPr?.rowBandSize !== undefined) rowBandSize = style.tblPr.rowBandSize;
    if (style.tblPr?.colBandSize !== undefined) colBandSize = style.tblPr.colBandSize;
  }
  if (table.tblPr?.rowBandSize !== undefined) rowBandSize = table.tblPr.rowBandSize;
  if (table.tblPr?.colBandSize !== undefined) colBandSize = table.tblPr.colBandSize;

  const applicable = applicableOverlayTypes(position, tblLook, rowBandSize, colBandSize);

  let shading: Shading | undefined;
  let borders: Borders | undefined;

  // Base look: the style chain's own `tblPr` (ancestors first).
  for (const style of chain) {
    if (style.tblPr?.shading !== undefined) shading = mergeNested(shading, style.tblPr.shading);
    if (style.tblPr?.borders !== undefined) borders = mergeNested(borders, style.tblPr.borders);
  }

  // Conditional overlays: each style in the chain, each applicable overlay
  // type in ascending precedence.
  for (const style of chain) {
    for (const type of applicable) {
      const overlay = findOverlay(style.tblStylePr, type);
      if (overlay?.tcPr?.shading !== undefined) shading = mergeNested(shading, overlay.tcPr.shading);
      if (overlay?.tcPr?.borders !== undefined) borders = mergeNested(borders, overlay.tcPr.borders);
    }
  }

  // Direct cell formatting always wins outright, same as every other
  // direct-vs-style precedence in this file.
  if (cell.tcPr?.shading !== undefined) shading = cell.tcPr.shading;
  if (cell.tcPr?.borders !== undefined) borders = cell.tcPr.borders;

  return {
    ...(shading === undefined ? {} : { shading }),
    ...(borders === undefined ? {} : { borders }),
  };
}
