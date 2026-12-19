/**
 * `numbering.xml` emitter.
 *
 * Uses the same two-mode strategy as `ast.ts`:
 *
 *   preferSource: true   (production, default when source is available)
 *                        An `AbstractNum` or `NumInstance` that has a `src`
 *                        span is re-emitted by slicing its original bytes —
 *                        byte-identical by construction regardless of producer
 *                        formatting conventions. Only definitions without a
 *                        span (newly authored, or explicitly edited by clearing
 *                        `src`) are rebuilt from the model.
 *
 *   preferSource: false  (measurement / strict mode)
 *                        Every definition is rebuilt from the model. This is
 *                        what the `numbering-write` harness uses in its second
 *                        pass to verify that the AST actually captured the
 *                        document.
 *
 * The rule is the same as everywhere else: **absence of `src` is the one and
 * only signal that a node was edited.** Authoring and editing code must clear
 * `src` (or never set it) on the nodes they touch.
 */

import type {
  AbstractNum,
  NumberingLevel,
  NumberingRegistry,
  NumInstance,
} from '@agmx/ooxml-model';
import {
  attr,
  type Ctx,
  ctxOf,
  el,
  emitParagraphProps,
  emitRunProps,
  type EmitOptions,
  rawXml,
  valAttr,
  withExtra,
} from './ast.js';

// ---------------------------------------------------------------------------
// Internal slicing helpers (mirrors trySlice in ast.ts — one mechanism)
// ---------------------------------------------------------------------------

type Sliceable = { readonly src?: readonly [number, number] };

function trySlice(source: string | undefined, node: Sliceable): string | null {
  if (source === undefined || node.src === undefined) return null;
  return source.slice(node.src[0], node.src[1]);
}

// ---------------------------------------------------------------------------
// Rebuild helpers (used only when no src span is available)
// ---------------------------------------------------------------------------

function rebuildLevel(ctx: Ctx, level: NumberingLevel): string {
  const w = ctx.w;
  const attrs = withExtra(
    [...attr(`${w}:ilvl`, String(level.level))],
    level.xattrs,
  );

  const children: string[] = [];

  if (level.start !== undefined) {
    children.push(el(`${w}:start`, valAttr(ctx, String(level.start))));
  }
  if (level.numFmt !== undefined) {
    children.push(el(`${w}:numFmt`, valAttr(ctx, level.numFmt)));
  }
  if (level.restart !== undefined) {
    children.push(el(`${w}:lvlRestart`, valAttr(ctx, String(level.restart))));
  }
  if (level.isLegal) {
    children.push(el(`${w}:isLgl`, []));
  }
  if (level.suffix !== undefined) {
    children.push(el(`${w}:suff`, valAttr(ctx, level.suffix)));
  }
  if (level.lvlText !== undefined) {
    children.push(el(`${w}:lvlText`, valAttr(ctx, level.lvlText)));
  }
  if (level.justification !== undefined) {
    children.push(el(`${w}:lvlJc`, valAttr(ctx, level.justification)));
  }
  if (level.pPr !== undefined) {
    children.push(emitParagraphProps(ctx, level.pPr));
  }
  if (level.rPr !== undefined) {
    children.push(emitRunProps(ctx, level.rPr));
  }

  children.push(rawXml(level.rawProps));

  return el(`${w}:lvl`, attrs, children.join(''));
}

function emitLevel(
  ctx: Ctx,
  source: string | undefined,
  preferSource: boolean,
  level: NumberingLevel,
): string {
  if (preferSource) {
    const sliced = trySlice(source, level);
    if (sliced !== null) return sliced;
  }
  return rebuildLevel(ctx, level);
}

function rebuildAbstractNum(
  ctx: Ctx,
  source: string | undefined,
  preferSource: boolean,
  abstract: AbstractNum,
): string {
  const w = ctx.w;
  const attrs = withExtra(
    [...attr(`${w}:abstractNumId`, abstract.abstractNumId)],
    abstract.xattrs,
  );

  const children: string[] = [];

  // ECMA-376 §17.9.1 sequence: nsid, multiLevelType, tmpl, name, styleLink,
  // numStyleLink, lvl. nsid and tmpl are unmodelled → in rawProps; inject them
  // at their schema positions rather than appending everything at the end.
  const findRaw = (localName: string) =>
    abstract.rawProps?.find(
      (r) => r.name === localName || r.name === `${w}:${localName}`,
    );

  const nsid = findRaw('nsid');
  if (nsid) children.push(nsid.xml);

  if (abstract.multiLevelType !== undefined) {
    children.push(el(`${w}:multiLevelType`, valAttr(ctx, abstract.multiLevelType)));
  }

  const tmpl = findRaw('tmpl');
  if (tmpl) children.push(tmpl.xml);

  const name = findRaw('name');
  if (name) children.push(name.xml);

  if (abstract.styleLink !== undefined) {
    children.push(el(`${w}:styleLink`, valAttr(ctx, abstract.styleLink)));
  }
  if (abstract.numStyleLink !== undefined) {
    children.push(el(`${w}:numStyleLink`, valAttr(ctx, abstract.numStyleLink)));
  }

  // Any other rawProps not already placed above
  const knownRawNames = new Set(['nsid', 'tmpl', 'name', `${w}:nsid`, `${w}:tmpl`, `${w}:name`]);
  const otherRaw = abstract.rawProps?.filter((r) => !knownRawNames.has(r.name)) ?? [];
  children.push(rawXml(otherRaw));

  // Levels in index order 0-9
  for (let i = 0; i <= 9; i++) {
    const lvl = abstract.levels[i];
    if (lvl !== undefined) {
      children.push(emitLevel(ctx, source, preferSource, lvl));
    }
  }

  return el(`${w}:abstractNum`, attrs, children.join(''));
}

function emitAbstractNum(
  ctx: Ctx,
  source: string | undefined,
  preferSource: boolean,
  abstract: AbstractNum,
): string {
  if (preferSource) {
    const sliced = trySlice(source, abstract);
    if (sliced !== null) return sliced;
  }
  return rebuildAbstractNum(ctx, source, preferSource, abstract);
}

function rebuildNumInstance(
  ctx: Ctx,
  source: string | undefined,
  preferSource: boolean,
  instance: NumInstance,
): string {
  const w = ctx.w;
  const attrs = withExtra(
    [...attr(`${w}:numId`, instance.numId)],
    instance.xattrs,
  );

  const children: string[] = [];
  children.push(el(`${w}:abstractNumId`, valAttr(ctx, instance.abstractNumId)));

  children.push(rawXml(instance.rawProps));

  // Level overrides and start-only overrides in index order
  const allLevels = new Set([
    ...Object.keys(instance.levelOverrides).map(Number),
    ...Object.keys(instance.startOverrides).map(Number),
  ]);
  for (const i of [...allLevels].sort((a, b) => a - b)) {
    const override = instance.levelOverrides[i];
    const startOverride = instance.startOverrides[i];
    const overrideChildren: string[] = [];
    if (startOverride !== undefined) {
      overrideChildren.push(el(`${w}:startOverride`, valAttr(ctx, String(startOverride))));
    }
    if (override !== undefined) {
      overrideChildren.push(emitLevel(ctx, source, preferSource, override));
    }
    children.push(
      el(`${w}:lvlOverride`, attr(`${w}:ilvl`, String(i)), overrideChildren.join('')),
    );
  }

  return el(`${w}:num`, attrs, children.join(''));
}

function emitNumInstance(
  ctx: Ctx,
  source: string | undefined,
  preferSource: boolean,
  instance: NumInstance,
): string {
  if (preferSource) {
    const sliced = trySlice(source, instance);
    if (sliced !== null) return sliced;
  }
  return rebuildNumInstance(ctx, source, preferSource, instance);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface NumberingEmitOptions extends EmitOptions {
  /**
   * The opening root tag, including any namespace declarations, exactly as it
   * appeared in the original file. Required to reproduce e.g. attribute order
   * and spacing on `<w:numbering ...>`. Defaults to a minimal declaration.
   */
  readonly rootOpenTag?: string;
  /**
   * The XML prolog (`<?xml version="1.0" ...?>\r\n`) exactly as it appeared.
   * Defaults to a standard UTF-8 prolog.
   */
  readonly prolog?: string;
  /**
   * Everything after the closing root tag — typically a trailing newline or
   * CRLF. Preserved verbatim to avoid spurious diffs on the last byte.
   */
  readonly epilog?: string;
}

const DEFAULT_PROLOG = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n`;
const DEFAULT_ROOT = `<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">`;

/**
 * Emit `numbering.xml` from a `NumberingRegistry`.
 *
 * When `preferSource` is true (the default when `source` is available),
 * definitions with a `src` span are sliced verbatim from the source —
 * byte-identical by construction. Definitions without a span are rebuilt.
 *
 * Pass `preferSource: false` to force full rebuild (measurement / strict mode).
 */
export function emitNumberingXml(
  registry: NumberingRegistry,
  options: NumberingEmitOptions = {},
): string {
  // The source to slice from is either passed in options or falls back to the
  // one stored on the registry at import time.
  const source = options.source ?? registry.source;
  const preferSource = options.preferSource ?? source !== undefined;
  // Build ctx without mixing `undefined` into the typed optional fields
  // (exactOptionalPropertyTypes forbids assigning `T | undefined` to `T?`).
  const ctx: Ctx = ctxOf({
    ...(source !== undefined ? { source } : {}),
    ...(options.prefix !== undefined ? { prefix: options.prefix } : {}),
    preferSource,
  });
  const w = ctx.w;

  const prolog = options.prolog ?? DEFAULT_PROLOG;
  const openTag = options.rootOpenTag ?? DEFAULT_ROOT;
  const epilog = options.epilog ?? '';

  const children: string[] = [];

  // ECMA-376 §17.9.11 root sequence: numPicBullet*, abstractNum*, num*,
  // numIdMacAtCleanup?
  const numPicBullets =
    registry.rawProps?.filter(
      (r) => r.name === 'numPicBullet' || r.name === `${w}:numPicBullet`,
    ) ?? [];
  children.push(rawXml(numPicBullets));

  const abstractNumOrder =
    registry.abstractNumOrder ?? Object.keys(registry.abstractNums);
  for (const id of abstractNumOrder) {
    const abstract = registry.abstractNums[id];
    if (abstract !== undefined) {
      children.push(emitAbstractNum(ctx, source, preferSource, abstract));
    }
  }

  const numOrder = registry.numOrder ?? Object.keys(registry.nums);
  for (const id of numOrder) {
    const num = registry.nums[id];
    if (num !== undefined) {
      children.push(emitNumInstance(ctx, source, preferSource, num));
    }
  }

  const macAtCleanup =
    registry.rawProps?.filter(
      (r) =>
        r.name === 'numIdMacAtCleanup' || r.name === `${w}:numIdMacAtCleanup`,
    ) ?? [];
  children.push(rawXml(macAtCleanup));

  // Any other rawProps (not already handled above)
  const handledRaw = new Set([
    'numPicBullet',
    `${w}:numPicBullet`,
    'numIdMacAtCleanup',
    `${w}:numIdMacAtCleanup`,
  ]);
  const otherRaw =
    registry.rawProps?.filter((r) => !handledRaw.has(r.name)) ?? [];
  children.push(rawXml(otherRaw));

  const body = children.join('');

  // Match the exact open-tag form (self-closing or not)
  const open =
    openTag.endsWith('/>') ? openTag.slice(0, -2).trimEnd() + '>' : openTag;
  return `${prolog}${open}${body}</${w}:numbering>${epilog}`;
}
