/**
 * Map a scanned `document.xml` into the typed AST.
 *
 * The governing rule: model what we understand, and record everything else as a
 * `RawNode` holding verbatim source, in document order. There is no third
 * option — silently dropping an element we do not recognise is the exact failure
 * the whole preservation model exists to prevent.
 *
 * Every modelled node also records its source span, so export can re-emit
 * untouched subtrees by slicing rather than rebuilding. See `NodeBase.src`.
 */

import {
  IdFactory,
  type AttributedValue,
  emuToTwips,
  parseEighthPoints,
  parseEmu,
  parseHalfPoints,
  parsePct50,
  parseToggle,
  parseTwips,
  rawNode,
  type BlockNode,
  type Body,
  type Borders,
  type CellMargins,
  type BorderEdge,
  type ContentControlBlock,
  type DelMark,
  type DrawingAnchorAxis,
  type DrawingAnchorProps,
  type DrawingContent,
  type FloatingTableProps,
  type Indent,
  type InlineNode,
  type InsMark,
  type Justification,
  type NumberingRef,
  type OleObjectContent,
  type PageMargins,
  type PageSize,
  type Paragraph,
  type ParagraphProps,
  type ParagraphPropsChange,
  type RawNode,
  type Run,
  type RunContent,
  type RunFonts,
  type RunProps,
  type SectionProperties,
  type SdtDataBinding,
  type SdtProperties,
  type Shading,
  type Spacing,
  type Table,
  type Toggle,
  type TableCell,
  type TableCellProps,
  type TableProps,
  type TableRow,
  type TableRowProps,
  type TableRowPropsChange,
  type TableCellPropsChange,
  type TableWidth,
  type TblLook,
  type TableStyleOverlay,
  type TableStyleOverlayType,
  type XAttrs,
  type RunPropsChange,
  type Revision,
} from '@agmx/ooxml-model';

import {
  attrByLocal,
  childElements,
  sliceRaw,
  type XmlDocument,
  type XmlElement,
  type XmlNode,
} from '../xml/scan.js';

/** Diagnostics for the import report required by the platform contract. */
export interface ImportWarning {
  readonly code: string;
  readonly message: string;
  readonly element?: string;
}

export interface ImportContext {
  readonly doc: XmlDocument;
  readonly ids: IdFactory;
  readonly warnings: ImportWarning[];
  /** Qualified names met but not modelled, counted for the import report. */
  readonly preserved: Map<string, number>;
}

export function createContext(doc: XmlDocument): ImportContext {
  return { doc, ids: new IdFactory(), warnings: [], preserved: new Map() };
}

const span = (el: XmlElement): readonly [number, number] => [el.span[0], el.span[1]];

/** Record an element as opaquely preserved and return its verbatim raw node. */
function preserve(ctx: ImportContext, el: XmlElement): RawNode {
  ctx.preserved.set(el.name, (ctx.preserved.get(el.name) ?? 0) + 1);
  return rawNode(el.name, sliceRaw(ctx.doc, el));
}

/**
 * Collect attributes we did not model into the L2 bag.
 *
 * `known` lists local names consumed by the caller. Namespace declarations are
 * excluded because they are re-emitted with the element's own source, not from
 * the bag.
 */
function extraAttrs(el: XmlElement, known: readonly string[]): XAttrs | undefined {
  const out: Record<string, string> = {};
  let any = false;
  for (const a of el.attrs) {
    if (a.prefix === 'xmlns' || a.name === 'xmlns') continue;
    if (known.includes(a.local)) continue;
    out[a.name] = a.value;
    any = true;
  }
  return any ? out : undefined;
}

const val = (el: XmlElement, local = 'val'): string | undefined => attrByLocal(el, local)?.value;

/**
 * Read an on/off property, keeping the spelling the producer used.
 *
 * `"0"`, `"false"`, and `"off"` all mean off — treating a present
 * `<w:b w:val="0"/>` as bold is a classic way to render a whole contract in
 * bold. See `parseToggle` for why the source text is retained rather than
 * collapsed to a boolean.
 */
const toggle = (el: XmlElement) => parseToggle(val(el));

const num = (s: string | undefined): number | undefined => {
  if (s === undefined) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
};

// ---------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------

export function importBody(ctx: ImportContext, bodyEl: XmlElement): Body {
  const children: BlockNode[] = [];
  let sectPr: SectionProperties | undefined;

  for (const child of childElements(bodyEl)) {
    if (child.local === 'sectPr') {
      // The trailing sectPr governs the final section; it is body-level, not a
      // block in the flow.
      sectPr = importSectPr(ctx, child);
      continue;
    }
    children.push(importBlock(ctx, child));
  }

  const base = {
    kind: 'body' as const,
    id: ctx.ids.next('bdy'),
    children,
    src: span(bodyEl),
  };
  const xattrs = extraAttrs(bodyEl, []);
  return {
    ...base,
    ...(sectPr === undefined ? {} : { sectPr }),
    ...(xattrs === undefined ? {} : { xattrs }),
  };
}

export function importBlock(ctx: ImportContext, el: XmlElement): BlockNode {
  switch (el.local) {
    case 'p':
      return importParagraph(ctx, el);
    case 'tbl':
      return importTable(ctx, el);
    case 'sdt':
      return importContentControlBlock(ctx, el);
    default:
      // Bookmarks at block level, alternate content, and anything else we
      // have not modelled. Preserved verbatim.
      return { kind: 'rawBlock', id: ctx.ids.next('raw'), raw: preserve(ctx, el), src: span(el) };
  }
}

/**
 * A content control (`w:sdt`) wrapping whole blocks rather than runs — the
 * block twin of the inline case below, differing only in what `w:sdtContent`
 * holds and in recursing through `importBlock` rather than `importInline`.
 * That recursion is what makes a control nested inside another, or one nested
 * inside a table cell (`importTableCell` also calls `importBlock`), come out
 * the same shape as the source.
 */
function importContentControlBlock(ctx: ImportContext, el: XmlElement): ContentControlBlock {
  const sdtPrEl = childElements(el).find((c) => c.local === 'sdtPr');
  const sdtEndPr = childElements(el).find((c) => c.local === 'sdtEndPr');
  const sdtContent = childElements(el).find((c) => c.local === 'sdtContent');
  const ccExtra = extraAttrs(el, []);
  return {
    kind: 'contentControlBlock',
    id: ctx.ids.next('sdt'),
    children:
      sdtContent === undefined ? [] : childElements(sdtContent).map((c) => importBlock(ctx, c)),
    ...(sdtPrEl === undefined ? {} : { sdtPr: importSdtProps(ctx, sdtPrEl) }),
    ...(sdtEndPr === undefined ? {} : { sdtEndPr: preserve(ctx, sdtEndPr) }),
    ...(ccExtra === undefined ? {} : { xattrs: ccExtra }),
    src: span(el),
  };
}

/**
 * `w:sdtPr` — id/tag/alias/dataBinding parsed out for direct access; every
 * child preserved individually and in source order so a rebuild replays them
 * exactly without assuming a canonical element order across every producer.
 * See `SdtProperties` for why the type-choice element and friends are not
 * split into further named fields yet.
 */
function importSdtProps(ctx: ImportContext, el: XmlElement): SdtProperties {
  let sdtId: string | undefined;
  let tag: string | undefined;
  let alias: string | undefined;
  let lock: string | undefined;
  let dataBinding: SdtDataBinding | undefined;
  const children: RawNode[] = [];

  for (const c of childElements(el)) {
    switch (c.local) {
      case 'id':
        sdtId = val(c);
        break;
      case 'tag':
        tag = val(c);
        break;
      case 'alias':
        alias = val(c);
        break;
      case 'lock':
        lock = val(c);
        break;
      case 'dataBinding': {
        const xpath = attrByLocal(c, 'xpath')?.value;
        const storeItemId = attrByLocal(c, 'storeItemID')?.value;
        const prefixMappings = attrByLocal(c, 'prefixMappings')?.value;
        if (xpath !== undefined && storeItemId !== undefined) {
          dataBinding = {
            xpath,
            storeItemId,
            ...(prefixMappings === undefined ? {} : { prefixMappings }),
          };
        }
        break;
      }
      default:
        break;
    }
    children.push(preserve(ctx, c));
  }

  return {
    ...(sdtId === undefined ? {} : { sdtId }),
    ...(tag === undefined ? {} : { tag }),
    ...(alias === undefined ? {} : { alias }),
    ...(lock === undefined ? {} : { lock }),
    ...(dataBinding === undefined ? {} : { dataBinding }),
    children,
  };
}

// ---------------------------------------------------------------------------
// Paragraphs
// ---------------------------------------------------------------------------

function importParagraph(ctx: ImportContext, el: XmlElement): Paragraph {
  let pPr: ParagraphProps | undefined;
  let pPrOffset = 0;
  const children: InlineNode[] = [];

  for (const child of childElements(el)) {
    if (child.local === 'pPr') {
      pPr = importParagraphProps(ctx, child);
      // Remember where it actually sat, so export can put it back there.
      pPrOffset = children.length;
      continue;
    }
    children.push(importInline(ctx, child));
  }

  const xattrs = extraAttrs(el, []);
  return {
    kind: 'paragraph',
    id: ctx.ids.next('p'),
    children,
    src: span(el),
    ...(pPr === undefined ? {} : { pPr }),
    ...(pPrOffset === 0 ? {} : { pPrOffset }),
    ...(xattrs === undefined ? {} : { xattrs }),
  };
}

export function importParagraphProps(ctx: ImportContext, el: XmlElement): ParagraphProps {
  let styleId: string | undefined;
  let justification: Justification | undefined;
  let indent: Indent | undefined;
  let spacing: Spacing | undefined;
  let numbering: NumberingRef | undefined;
  let outlineLevel: number | undefined;
  let borders: Borders | undefined;
  let shading: Shading | undefined;
  let keepNext: Toggle | undefined;
  let keepLines: Toggle | undefined;
  let pageBreakBefore: Toggle | undefined;
  let widowControl: Toggle | undefined;
  let sectPr: SectionProperties | undefined;
  let markRunProps: RunProps | undefined;
  let pPrChange: ParagraphPropsChange | undefined;
  const rawProps: RawNode[] = [];

  for (const p of childElements(el)) {
    switch (p.local) {
      case 'pStyle':
        styleId = val(p);
        break;
      case 'jc':
        justification = val(p) as Justification | undefined;
        break;
      case 'ind':
        indent = importIndent(p);
        break;
      case 'spacing':
        spacing = importSpacing(p);
        break;
      case 'numPr':
        numbering = importNumPr(p);
        break;
      case 'outlineLvl':
        outlineLevel = num(val(p));
        break;
      case 'pBdr':
        borders = importBorders(p);
        break;
      case 'shd':
        shading = importShading(p);
        break;
      case 'keepNext':
        keepNext = toggle(p);
        break;
      case 'keepLines':
        keepLines = toggle(p);
        break;
      case 'pageBreakBefore':
        pageBreakBefore = toggle(p);
        break;
      case 'widowControl':
        widowControl = toggle(p);
        break;
      case 'sectPr':
        // A sectPr inside pPr ends a section at this paragraph.
        sectPr = importSectPr(ctx, p);
        break;
      case 'rPr':
        markRunProps = importRunProps(ctx, p);
        break;
      case 'pPrChange': {
        // A tracked change to the paragraph's own properties, holding them as
        // they were before. Recursing into the nested `w:pPr` reuses this same
        // importer, so the previous state is modelled as richly as the current
        // one — which is what lets rejecting restore it exactly.
        const revisionId = attrByLocal(p, 'id')?.value;
        const author = attrByLocal(p, 'author')?.value;
        const date = attrByLocal(p, 'date')?.value;
        const inner = childElements(p).find((c) => c.local === 'pPr');
        if (revisionId !== undefined && author !== undefined) {
          pPrChange = {
            revisionId,
            author,
            ...(date === undefined ? {} : { date }),
            ...(inner === undefined ? {} : { pPr: importParagraphProps(ctx, inner) }),
          };
        }
        break;
      }
      default:
        rawProps.push(preserve(ctx, p));
    }
  }

  const xattrs = extraAttrs(el, []);
  return {
    ...(styleId === undefined ? {} : { styleId }),
    ...(justification === undefined ? {} : { justification }),
    ...(indent === undefined ? {} : { indent }),
    ...(spacing === undefined ? {} : { spacing }),
    ...(numbering === undefined ? {} : { numbering }),
    ...(outlineLevel === undefined ? {} : { outlineLevel }),
    ...(borders === undefined ? {} : { borders }),
    ...(shading === undefined ? {} : { shading }),
    ...(keepNext === undefined ? {} : { keepNext }),
    ...(keepLines === undefined ? {} : { keepLines }),
    ...(pageBreakBefore === undefined ? {} : { pageBreakBefore }),
    ...(widowControl === undefined ? {} : { widowControl }),
    ...(sectPr === undefined ? {} : { sectPr }),
    ...(markRunProps === undefined ? {} : { markRunProps }),
    ...(pPrChange === undefined ? {} : { pPrChange }),
    ...(rawProps.length === 0 ? {} : { rawProps }),
    ...(xattrs === undefined ? {} : { xattrs }),
  };
}

function importIndent(el: XmlElement): Indent {
  // `w:left`/`w:right` are the pre-2010 spellings of `w:start`/`w:end`. Both are
  // legal and Word writes the legacy pair, so we normalise the *model* to one
  // name but remember which spelling arrived. Emitting `w:start` where the
  // source said `w:left` rewrites the file to say the same thing differently,
  // which is precisely the gratuitous change the engine promises not to make.
  const legacy = attrByLocal(el, 'left') !== undefined || attrByLocal(el, 'right') !== undefined;
  const start = parseTwips(attrByLocal(el, 'start')?.value ?? attrByLocal(el, 'left')?.value);
  const end = parseTwips(attrByLocal(el, 'end')?.value ?? attrByLocal(el, 'right')?.value);
  const firstLine = parseTwips(attrByLocal(el, 'firstLine')?.value);
  const hanging = parseTwips(attrByLocal(el, 'hanging')?.value);
  const xattrs = extraAttrs(el, ['start', 'end', 'left', 'right', 'firstLine', 'hanging']);
  return {
    ...(start === null ? {} : { start }),
    ...(end === null ? {} : { end }),
    ...(firstLine === null ? {} : { firstLine }),
    ...(hanging === null ? {} : { hanging }),
    ...(legacy ? { legacyEdgeNames: true } : {}),
    ...(xattrs === undefined ? {} : { xattrs }),
  };
}

function importSpacing(el: XmlElement): Spacing {
  const before = parseTwips(attrByLocal(el, 'before')?.value);
  const after = parseTwips(attrByLocal(el, 'after')?.value);
  const line = parseTwips(attrByLocal(el, 'line')?.value);
  const lineRule = attrByLocal(el, 'lineRule')?.value as Spacing['lineRule'];
  const xattrs = extraAttrs(el, ['before', 'after', 'line', 'lineRule']);
  return {
    ...(before === null ? {} : { before }),
    ...(after === null ? {} : { after }),
    ...(line === null ? {} : { line }),
    ...(lineRule === undefined ? {} : { lineRule }),
    ...(xattrs === undefined ? {} : { xattrs }),
  };
}

function importNumPr(el: XmlElement): NumberingRef | undefined {
  let numId: string | undefined;
  let level: number | undefined;
  for (const c of childElements(el)) {
    if (c.local === 'numId') numId = val(c);
    else if (c.local === 'ilvl') level = num(val(c));
  }
  return numId === undefined ? undefined : { numId, level: level ?? 0 };
}

function importBorders(el: XmlElement): Borders {
  const out: Record<string, BorderEdge> = {};
  let legacyEdgeNames = false;
  for (const c of childElements(el)) {
    const style = val(c);
    if (style === undefined) continue;
    const size = parseEighthPoints(attrByLocal(c, 'sz')?.value);
    const space = parseEighthPoints(attrByLocal(c, 'space')?.value);
    const color = attrByLocal(c, 'color')?.value;
    // `left`/`right` are the pre-2010 spellings of `start`/`end`; normalise so
    // downstream code has one name per edge, and remember which spelling
    // arrived so export can write the same one back. LibreOffice writes
    // `start`/`end` for table cell borders where Word tends to write the
    // legacy pair, and a model rebuild that always chose one would change a
    // file to say the same thing differently — the same rule `importIndent`
    // already follows for `w:ind`.
    if (c.local === 'left' || c.local === 'right') legacyEdgeNames = true;
    const edge = c.local === 'left' ? 'start' : c.local === 'right' ? 'end' : c.local;
    const edgeExtra = extraAttrs(c, ['val', 'sz', 'space', 'color']);
    out[edge] = {
      style,
      ...(size === null ? {} : { size }),
      ...(space === null ? {} : { space }),
      ...(color === undefined ? {} : { color }),
      ...(edgeExtra === undefined ? {} : { xattrs: edgeExtra }),
    };
  }
  return { ...out, ...(legacyEdgeNames ? { legacyEdgeNames: true } : {}) } as Borders;
}

/**
 * `w:tcMar` / `w:tblCellMar`. Each edge is a `CT_TblWidth`, not a bare measure.
 *
 * Normalises `left`/`right` to `start`/`end` and remembers which spelling
 * arrived, the same rule `importIndent` and `importBorders` follow.
 */
function importCellMargins(el: XmlElement): CellMargins {
  const out: Record<string, unknown> = {};
  let legacyEdgeNames = false;
  for (const c of childElements(el)) {
    if (c.local === 'left' || c.local === 'right') legacyEdgeNames = true;
    const edge = c.local === 'left' ? 'start' : c.local === 'right' ? 'end' : c.local;
    if (edge !== 'top' && edge !== 'bottom' && edge !== 'start' && edge !== 'end') continue;
    out[edge] = importTableWidth(c);
  }
  return { ...out, ...(legacyEdgeNames ? { legacyEdgeNames: true } : {}) } as CellMargins;
}

function importShading(el: XmlElement): Shading {
  const pattern = val(el);
  const fill = attrByLocal(el, 'fill')?.value;
  const color = attrByLocal(el, 'color')?.value;
  // themeFill / themeFillTint / themeFillShade ride the L2 bag.
  const xattrs = extraAttrs(el, ['val', 'fill', 'color']);
  return {
    ...(pattern === undefined ? {} : { pattern }),
    ...(fill === undefined ? {} : { fill }),
    ...(color === undefined ? {} : { color }),
    ...(xattrs === undefined ? {} : { xattrs }),
  };
}

// ---------------------------------------------------------------------------
// Inline content
// ---------------------------------------------------------------------------

function importInline(ctx: ImportContext, el: XmlElement): InlineNode {
  switch (el.local) {
    case 'r':
      return importRun(ctx, el);
    case 'hyperlink': {
      const relId = attrByLocal(el, 'id')?.value;
      const anchor = attrByLocal(el, 'anchor')?.value;
      const tooltip = attrByLocal(el, 'tooltip')?.value;
      return {
        kind: 'hyperlink',
        id: ctx.ids.next('lnk'),
        children: childElements(el).map((c) => importInline(ctx, c)),
        src: span(el),
        ...(relId === undefined ? {} : { relId }),
        ...(anchor === undefined ? {} : { anchor }),
        ...(tooltip === undefined ? {} : { tooltip }),
        ...(() => {
          const x = extraAttrs(el, ['id', 'anchor', 'tooltip']);
          return x === undefined ? {} : { xattrs: x };
        })(),
      };
    }
    case 'bookmarkStart': {
      const bookmarkId = attrByLocal(el, 'id')?.value;
      const name = attrByLocal(el, 'name')?.value;
      if (bookmarkId === undefined || name === undefined) break;
      return { kind: 'bookmarkStart', id: ctx.ids.next('bms'), bookmarkId, name, src: span(el) };
    }
    case 'bookmarkEnd': {
      const bookmarkId = attrByLocal(el, 'id')?.value;
      if (bookmarkId === undefined) break;
      return { kind: 'bookmarkEnd', id: ctx.ids.next('bme'), bookmarkId, src: span(el) };
    }
    case 'commentRangeStart': {
      // A range marker with no id is meaningless — it can never be paired with
      // a comment — so it falls through to opaque preservation rather than
      // becoming an anchor that points nowhere.
      const commentId = attrByLocal(el, 'id')?.value;
      if (commentId === undefined) break;
      return { kind: 'commentRangeStart', id: ctx.ids.next('cms'), commentId, src: span(el) };
    }
    case 'commentRangeEnd': {
      const commentId = attrByLocal(el, 'id')?.value;
      if (commentId === undefined) break;
      return { kind: 'commentRangeEnd', id: ctx.ids.next('cme'), commentId, src: span(el) };
    }
    case 'ins':
      return importRevision(ctx, el, 'ins') as InsMark;
    case 'del':
      return importRevision(ctx, el, 'del') as DelMark;
    case 'sdt': {
      // w:sdtPr's id/tag/alias/dataBinding are parsed (see importSdtProps);
      // everything else about the control's type and binding rides its
      // `children`, unparsed. What we also model is descending into
      // w:sdtContent and exposing its actual runs as ordinary inline children,
      // which is the difference between a checkbox glyph reaching the page
      // and it not: the character itself lives in an ordinary `w:r` inside
      // sdtContent, and treating the whole w:sdt as an opaque blob (the
      // previous behaviour) preserved it for export but made it invisible to
      // every rendering and measurement path.
      const sdtPrEl = childElements(el).find((c) => c.local === 'sdtPr');
      const sdtEndPr = childElements(el).find((c) => c.local === 'sdtEndPr');
      const sdtContent = childElements(el).find((c) => c.local === 'sdtContent');
      const ccExtra = extraAttrs(el, []);
      return {
        kind: 'contentControlInline',
        id: ctx.ids.next('sdt'),
        children:
          sdtContent === undefined
            ? []
            : childElements(sdtContent).map((c) => importInline(ctx, c)),
        ...(sdtPrEl === undefined ? {} : { sdtPr: importSdtProps(ctx, sdtPrEl) }),
        ...(sdtEndPr === undefined ? {} : { sdtEndPr: preserve(ctx, sdtEndPr) }),
        ...(ccExtra === undefined ? {} : { xattrs: ccExtra }),
        src: span(el),
      };
    }
    case 'fldSimple': {
      const instr = attrByLocal(el, 'instr')?.value ?? '';
      const dirty = attrByLocal(el, 'dirty')?.value;
      const fsExtra = extraAttrs(el, ['instr', 'dirty']);
      return {
        kind: 'fieldSimple',
        id: ctx.ids.next('fsm'),
        instruction: instr,
        children: childElements(el).map((c) => importInline(ctx, c)),
        ...(dirty === '1' || dirty === 'true' ? { dirty: true } : {}),
        ...(fsExtra === undefined ? {} : { xattrs: fsExtra }),
        src: span(el),
      };
    }
    default:
      break;
  }
  return { kind: 'rawInline', id: ctx.ids.next('raw'), raw: preserve(ctx, el), src: span(el) };
}

/**
 * Tracked insertion or deletion.
 *
 * Deleted content is retained in the tree, exactly as Word retains it — a
 * `w:del` wraps runs whose text lives in `w:delText`. Discarding it on import
 * would make "reject this change" impossible and would silently destroy the
 * counterparty's markup.
 */
function importRevision(ctx: ImportContext, el: XmlElement, kind: 'ins' | 'del'): InlineNode {
  const revisionId = attrByLocal(el, 'id')?.value ?? '';
  const author = attrByLocal(el, 'author')?.value ?? '';
  const date = attrByLocal(el, 'date')?.value;
  const children = childElements(el).map((c) => importInline(ctx, c));
  const common = {
    id: ctx.ids.next(kind),
    revisionId,
    author,
    children,
    src: span(el),
    ...(date === undefined ? {} : { date }),
  };
  return kind === 'ins' ? { kind: 'ins', ...common } : { kind: 'del', ...common };
}

function importRun(ctx: ImportContext, el: XmlElement): Run {
  let rPr: RunProps | undefined;
  const children: RunContent[] = [];

  for (const child of childElements(el)) {
    if (child.local === 'rPr') {
      rPr = importRunProps(ctx, child);
      continue;
    }
    children.push(importRunContent(ctx, child));
  }

  const xattrs = extraAttrs(el, []);
  return {
    kind: 'run',
    id: ctx.ids.next('r'),
    children,
    src: span(el),
    ...(rPr === undefined ? {} : { rPr }),
    ...(xattrs === undefined ? {} : { xattrs }),
  };
}

function importRunContent(ctx: ImportContext, el: XmlElement): RunContent {
  switch (el.local) {
    case 't':
    case 'delText': {
      const preserveSpace = attrByLocal(el, 'space')?.value === 'preserve';
      return {
        kind: 'text',
        id: ctx.ids.next('txt'),
        text: textOf(el),
        src: span(el),
        ...(preserveSpace ? { preserveSpace: true } : {}),
        ...(el.local === 'delText' ? { deleted: true } : {}),
      };
    }
    case 'br': {
      const breakType = attrByLocal(el, 'type')?.value as 'page' | 'column' | 'textWrapping' | undefined;
      const clear = attrByLocal(el, 'clear')?.value as 'none' | 'left' | 'right' | 'all' | undefined;
      return {
        kind: 'break',
        id: ctx.ids.next('brk'),
        src: span(el),
        ...(breakType === undefined ? {} : { breakType }),
        ...(clear === undefined ? {} : { clear }),
      };
    }
    case 'tab':
      return { kind: 'tab', id: ctx.ids.next('tab'), src: span(el) };

    case 'fldChar': {
      const charType = attrByLocal(el, 'fldCharType')?.value;
      const dirty = attrByLocal(el, 'dirty')?.value;
      const fldExtra = extraAttrs(el, ['fldCharType', 'dirty']);
      return {
        kind: 'fieldChar',
        id: ctx.ids.next('fld'),
        charType:
          charType === 'separate' || charType === 'end' ? charType : 'begin',
        ...(dirty === '1' || dirty === 'true' ? { dirty: true } : {}),
        src: span(el),
        ...(fldExtra === undefined ? {} : { xattrs: fldExtra }),
      };
    }

    case 'instrText':
    case 'delInstrText': {
      const preserve = attrByLocal(el, 'space')?.value === 'preserve';
      return {
        kind: 'instrText',
        id: ctx.ids.next('txt'),
        text: textOf(el),
        ...(preserve ? { preserveSpace: true } : {}),
        ...(el.local === 'delInstrText' ? { deleted: true } : {}),
        src: span(el),
      };
    }
    case 'commentReference': {
      const commentId = attrByLocal(el, 'id')?.value;
      // Unlike `importInline` there is no fallthrough after this switch, so an
      // id-less reference returns the opaque form directly rather than breaking.
      if (commentId !== undefined) {
        return { kind: 'commentReference', id: ctx.ids.next('cmr'), commentId, src: span(el) };
      }
      return { kind: 'rawRunContent', id: ctx.ids.next('raw'), raw: preserve(ctx, el), src: span(el) };
    }
    case 'footnoteReference': {
      const footnoteId = attrByLocal(el, 'id')?.value;
      if (footnoteId !== undefined) {
        return { kind: 'footnoteReference', id: ctx.ids.next('ftr'), footnoteId, src: span(el) };
      }
      return { kind: 'rawRunContent', id: ctx.ids.next('raw'), raw: preserve(ctx, el), src: span(el) };
    }
    case 'endnoteReference': {
      const endnoteId = attrByLocal(el, 'id')?.value;
      if (endnoteId !== undefined) {
        return { kind: 'endnoteReference', id: ctx.ids.next('edr'), endnoteId, src: span(el) };
      }
      return { kind: 'rawRunContent', id: ctx.ids.next('raw'), raw: preserve(ctx, el), src: span(el) };
    }
    case 'drawing':
      return importDrawing(ctx, el);
    case 'object':
      return importOleObject(ctx, el);
    case 'AlternateContent': {
      // Word writes the same shape twice: a modern `mc:Choice` (what we can
      // read) and a legacy VML `mc:Fallback`. Reading the Choice's drawing
      // for rendering while re-emitting the whole element verbatim on export
      // (see `importDrawing`'s `rawEl`) is what makes this safe: if we ever
      // read a Choice with different content than a client without our
      // support would show, the exported bytes are unaffected either way.
      const choice = childElements(el).find((c) => c.local === 'Choice');
      const drawing = choice === undefined ? undefined : childElements(choice).find((c) => c.local === 'drawing');
      if (drawing !== undefined) return importDrawing(ctx, drawing, el);
      return {
        kind: 'rawRunContent',
        id: ctx.ids.next('raw'),
        raw: preserve(ctx, el),
        src: span(el),
      };
    }
    default:
      return {
        kind: 'rawRunContent',
        id: ctx.ids.next('raw'),
        raw: preserve(ctx, el),
        src: span(el),
      };
  }
}

/** Concatenated character data of an element, entity-decoded. */
function textOf(el: XmlElement): string {
  let out = '';
  for (const c of el.children) {
    if (c.type === 'text' || c.type === 'cdata') out += c.text;
  }
  return out;
}

/**
 * A DrawingML image, or a `w:drawing` wrapping a text-box shape.
 *
 * Only the extent, relationship, anchor offset, and (for a text box) the
 * paragraphs inside it are lifted out — enough to lay it out and keep the
 * reference valid. The full subtree stays raw, because DrawingML carries
 * effects, cropping, and wrap geometry that we have no intention of
 * reimplementing and every intention of returning untouched.
 *
 * `rawEl` is separate from `el` for the `mc:AlternateContent` case: `el` is
 * the inner `w:drawing` this function reads shape data from, but export must
 * re-emit the *outer* `mc:AlternateContent` verbatim (Choice, Fallback, and
 * all), not just the branch we happened to read.
 */
function importDrawing(ctx: ImportContext, el: XmlElement, rawEl: XmlElement = el): DrawingContent {
  let relId: string | undefined;
  let cx: ReturnType<typeof parseTwips> = null;
  let cy: ReturnType<typeof parseTwips> = null;
  let name: string | undefined;
  let descr: string | undefined;
  let anchored = false;
  let behindDoc = false;
  let horizontal: DrawingAnchorAxis | undefined;
  let vertical: DrawingAnchorAxis | undefined;
  let textBoxContent: BlockNode[] | undefined;
  let chartRelId: string | undefined;
  let diagramDataRelId: string | undefined;

  const visit = (n: XmlNode): void => {
    if (n.type !== 'element') return;
    // `c:chart` (chart namespace) and `dgm:relIds` (diagram namespace) are
    // both alternatives to the plain `a:blip` image case below — a
    // `w:drawing` wraps exactly one of the three. See the `chartRelId`/
    // `diagramDataRelId` doc comments on `DrawingContent` for why only the
    // relationship id is captured here, not the chart/diagram itself.
    if (n.local === 'chart' && chartRelId === undefined) {
      chartRelId = attrByLocal(n, 'id')?.value;
    }
    if (n.local === 'relIds' && diagramDataRelId === undefined) {
      diagramDataRelId = attrByLocal(n, 'dm')?.value;
    }
    if (n.local === 'anchor') {
      anchored = true;
      const behind = attrByLocal(n, 'behindDoc')?.value;
      behindDoc = behind === '1' || behind === 'true';
    }
    if (n.local === 'extent') {
      cx = parseTwips(attrByLocal(n, 'cx')?.value);
      cy = parseTwips(attrByLocal(n, 'cy')?.value);
    }
    if (n.local === 'positionH' || n.local === 'positionV') {
      const axis = importAnchorAxis(n);
      if (n.local === 'positionH') horizontal = axis;
      else vertical = axis;
    }
    if (n.local === 'blip' && relId === undefined) {
      relId = attrByLocal(n, 'embed')?.value ?? attrByLocal(n, 'link')?.value;
    }
    if (n.local === 'docPr') {
      name ??= attrByLocal(n, 'name')?.value;
      descr ??= attrByLocal(n, 'descr')?.value;
    }
    if (n.local === 'txbxContent' && textBoxContent === undefined) {
      textBoxContent = childElements(n).map((c) => importBlock(ctx, c));
      return;
    }
    for (const c of n.children) visit(c);
  };
  visit(el);

  const extent =
    cx !== null && cy !== null
      ? { cx: { value: (cx as { value: number }).value as never }, cy: { value: (cy as { value: number }).value as never } }
      : undefined;
  // Only a `wp:anchor` floats. A `wp:inline` drawing sits in the text flow and
  // must keep doing so, so anchor data is deliberately not synthesised for it.
  const anchor: DrawingAnchorProps | undefined = anchored
    ? {
        ...(horizontal === undefined ? {} : { horizontal }),
        ...(vertical === undefined ? {} : { vertical }),
        ...(behindDoc ? { behindDoc: true } : {}),
      }
    : undefined;

  return {
    kind: 'drawing',
    id: ctx.ids.next('drw'),
    anchored,
    raw: preserve(ctx, rawEl),
    src: span(rawEl),
    ...(relId === undefined ? {} : { relId }),
    ...(extent === undefined ? {} : { extent }),
    ...(name === undefined ? {} : { name }),
    ...(descr === undefined ? {} : { descr }),
    ...(textBoxContent === undefined ? {} : { textBoxContent }),
    ...(anchor === undefined ? {} : { anchor }),
    ...(chartRelId === undefined ? {} : { chartRelId }),
    ...(diagramDataRelId === undefined ? {} : { diagramDataRelId }),
  };
}

/**
 * An embedded OLE object (`w:object`).
 *
 * `w:dxaOrig`/`w:dyaOrig` (twips) are Word's own record of the object's
 * original size and are read in preference to the wrapped `v:shape`'s CSS-ish
 * `style="width:...pt;height:...pt"`, which not every producer writes. See
 * `OleObjectContent`'s doc comment for why the preview image inside is not
 * modelled — this only captures enough to size and label a placeholder.
 */
function importOleObject(ctx: ImportContext, el: XmlElement): OleObjectContent {
  const dxaOrig = parseTwips(attrByLocal(el, 'dxaOrig')?.value);
  const dyaOrig = parseTwips(attrByLocal(el, 'dyaOrig')?.value);

  let progId: string | undefined;
  const visit = (n: XmlNode): void => {
    if (n.type !== 'element') return;
    if (n.local === 'OLEObject' && progId === undefined) {
      progId = attrByLocal(n, 'ProgID')?.value;
    }
    for (const c of n.children) visit(c);
  };
  visit(el);

  return {
    kind: 'oleObject',
    id: ctx.ids.next('ole'),
    raw: preserve(ctx, el),
    src: span(el),
    ...(progId === undefined ? {} : { progId }),
    ...(dxaOrig === null ? {} : { width: dxaOrig.value }),
    ...(dyaOrig === null ? {} : { height: dyaOrig.value }),
  };
}

/**
 * One axis of a floating drawing's anchor.
 *
 * `wp:posOffset` (EMU) and `wp:align` (a keyword) are alternatives, never both,
 * and `@relativeFrom` says which frame either is measured against. Defaulting
 * the frame to `column` matches what Word assumes when the attribute is absent.
 */
function importAnchorAxis(el: XmlElement): DrawingAnchorAxis {
  const relativeFrom = attrByLocal(el, 'relativeFrom')?.value ?? 'column';
  const offsetEl = childElements(el).find((c) => c.local === 'posOffset');
  const alignEl = childElements(el).find((c) => c.local === 'align');
  const emuValue = offsetEl === undefined ? null : parseEmu(textOf(offsetEl));
  const alignText = alignEl === undefined ? '' : textOf(alignEl).trim();

  return {
    relativeFrom,
    ...(emuValue === null ? {} : { offset: emuToTwips(emuValue.value) }),
    ...(alignText === '' ? {} : { align: alignText }),
  };
}

// ---------------------------------------------------------------------------
// Run properties
// ---------------------------------------------------------------------------

export function importRunProps(ctx: ImportContext, el: XmlElement): RunProps {
  let rPrChange: RunPropsChange | undefined;
  let markInserted: Revision | undefined;
  let markDeleted: Revision | undefined;
  let styleId: string | undefined;
  let fonts: RunFonts | undefined;
  let size: ReturnType<typeof parseHalfPoints> = null;
  let sizeCs: ReturnType<typeof parseHalfPoints> = null;
  let bold: Toggle | undefined;
  let italic: Toggle | undefined;
  let strike: Toggle | undefined;
  let doubleStrike: Toggle | undefined;
  let caps: Toggle | undefined;
  let smallCaps: Toggle | undefined;
  let vanish: Toggle | undefined;
  let noProof: Toggle | undefined;
  let color: AttributedValue | undefined;
  let highlight: string | undefined;
  let shading: Shading | undefined;
  let underline: { style: string; color?: string } | undefined;
  let verticalAlign: RunProps['verticalAlign'];
  let lang: AttributedValue | undefined;
  const rawProps: RawNode[] = [];

  for (const p of childElements(el)) {
    switch (p.local) {
      case 'rStyle':
        styleId = val(p);
        break;
      case 'rFonts': {
        const ascii = attrByLocal(p, 'ascii')?.value;
        const hAnsi = attrByLocal(p, 'hAnsi')?.value;
        const eastAsia = attrByLocal(p, 'eastAsia')?.value;
        const cs = attrByLocal(p, 'cs')?.value;
        const asciiTheme = attrByLocal(p, 'asciiTheme')?.value;
        const hAnsiTheme = attrByLocal(p, 'hAnsiTheme')?.value;
        // cstheme / eastAsiaTheme / hint are not modelled but are extremely
        // common; without the L2 bag they were the single largest source of
        // loss measured on the corpus.
        const fontsExtra = extraAttrs(p, [
          'ascii',
          'hAnsi',
          'eastAsia',
          'cs',
          'asciiTheme',
          'hAnsiTheme',
        ]);
        fonts = {
          ...(ascii === undefined ? {} : { ascii }),
          ...(hAnsi === undefined ? {} : { hAnsi }),
          ...(eastAsia === undefined ? {} : { eastAsia }),
          ...(cs === undefined ? {} : { cs }),
          ...(asciiTheme === undefined ? {} : { asciiTheme }),
          ...(hAnsiTheme === undefined ? {} : { hAnsiTheme }),
          ...(fontsExtra === undefined ? {} : { xattrs: fontsExtra }),
        };
        break;
      }
      case 'sz':
        size = parseHalfPoints(val(p));
        break;
      case 'szCs':
        sizeCs = parseHalfPoints(val(p));
        break;
      case 'b':
        bold = toggle(p);
        break;
      case 'i':
        italic = toggle(p);
        break;
      case 'strike':
        strike = toggle(p);
        break;
      case 'dstrike':
        doubleStrike = toggle(p);
        break;
      case 'caps':
        caps = toggle(p);
        break;
      case 'smallCaps':
        smallCaps = toggle(p);
        break;
      case 'vanish':
        vanish = toggle(p);
        break;
      case 'noProof':
        noProof = toggle(p);
        break;
      case 'color': {
        // Model the value and keep the theme attributes alongside it. Preserving
        // the element wholesale was byte-exact but left the colour unreadable,
        // so every coloured run rendered black.
        const v = val(p);
        if (v !== undefined) {
          const x = extraAttrs(p, ['val']);
          color = x === undefined ? { value: v } : { value: v, xattrs: x };
        }
        break;
      }
      case 'highlight':
        highlight = val(p);
        break;
      case 'shd':
        shading = importShading(p);
        break;
      case 'u': {
        const style = val(p);
        if (extraAttrs(p, ['val', 'color']) !== undefined) {
          rawProps.push(preserve(ctx, p));
        } else if (style !== undefined) {
          const uColor = attrByLocal(p, 'color')?.value;
          underline = uColor === undefined ? { style } : { style, color: uColor };
        }
        break;
      }
      case 'vertAlign':
        verticalAlign = val(p) as RunProps['verticalAlign'];
        break;
      case 'ins':
      case 'del': {
        // Inside `w:pPr/w:rPr` these mean the *paragraph mark* was inserted or
        // deleted — the tracked change that adds or removes a clause. Elsewhere
        // in an `rPr` they are not valid, so reading them here is safe.
        const revisionId = attrByLocal(p, 'id')?.value;
        const author = attrByLocal(p, 'author')?.value;
        const date = attrByLocal(p, 'date')?.value;
        if (revisionId !== undefined && author !== undefined) {
          const revision = {
            revisionId,
            author,
            ...(date === undefined ? {} : { date }),
          };
          if (p.local === 'ins') markInserted = revision;
          else markDeleted = revision;
        }
        break;
      }
      case 'rPrChange': {
        // A tracked formatting change, holding the properties as they were
        // before. Recursing into the nested `w:rPr` reuses this same importer,
        // so the old state is modelled exactly as richly as the current one.
        const revisionId = attrByLocal(p, 'id')?.value;
        const author = attrByLocal(p, 'author')?.value;
        const date = attrByLocal(p, 'date')?.value;
        const inner = childElements(p).find((c) => c.local === 'rPr');
        if (revisionId !== undefined && author !== undefined) {
          rPrChange = {
            revisionId,
            author,
            ...(date === undefined ? {} : { date }),
            ...(inner === undefined ? {} : { rPr: importRunProps(ctx, inner) }),
          };
        }
        break;
      }
      case 'lang': {
        // w:eastAsia and w:bidi sit alongside w:val here.
        const v = val(p);
        const x = extraAttrs(p, ['val']);
        if (v !== undefined || x !== undefined) {
          lang = { value: v ?? '', ...(x === undefined ? {} : { xattrs: x }) };
        }
        break;
      }
      default:
        rawProps.push(preserve(ctx, p));
    }
  }

  return {
    ...(styleId === undefined ? {} : { styleId }),
    ...(fonts === undefined ? {} : { fonts }),
    ...(size === null ? {} : { size }),
    ...(sizeCs === null ? {} : { sizeCs }),
    ...(bold === undefined ? {} : { bold }),
    ...(italic === undefined ? {} : { italic }),
    ...(strike === undefined ? {} : { strike }),
    ...(doubleStrike === undefined ? {} : { doubleStrike }),
    ...(caps === undefined ? {} : { caps }),
    ...(smallCaps === undefined ? {} : { smallCaps }),
    ...(vanish === undefined ? {} : { vanish }),
    ...(noProof === undefined ? {} : { noProof }),
    ...(color === undefined ? {} : { color }),
    ...(highlight === undefined ? {} : { highlight }),
    ...(shading === undefined ? {} : { shading }),
    ...(underline === undefined ? {} : { underline }),
    ...(verticalAlign === undefined ? {} : { verticalAlign }),
    ...(lang === undefined ? {} : { lang }),
    ...(rawProps.length === 0 ? {} : { rawProps }),
    ...(rPrChange === undefined ? {} : { rPrChange }),
    ...(markInserted === undefined ? {} : { markInserted }),
    ...(markDeleted === undefined ? {} : { markDeleted }),
  };
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

function importTable(ctx: ImportContext, el: XmlElement): Table {
  let tblPr: TableProps | undefined;
  const grid: Table['grid'] = [];
  const rows: TableRow[] = [];
  const rawChildren: RawNode[] = [];

  for (const child of childElements(el)) {
    switch (child.local) {
      case 'tblPr':
        tblPr = importTableProps(ctx, child);
        break;
      case 'tblGrid':
        for (const col of childElements(child)) {
          if (col.local !== 'gridCol') continue;
          const w = parseTwips(attrByLocal(col, 'w')?.value);
          if (w !== null) (grid as Array<typeof w>).push(w);
        }
        break;
      case 'tr':
        rows.push(importTableRow(ctx, child));
        break;
      default:
        // `w:tblPrEx` and table-level revision marks. These were previously
        // counted as preserved but never stored anywhere, which meant they were
        // counted as preserved and then lost — the one failure mode the whole
        // preservation model exists to prevent.
        rawChildren.push(preserve(ctx, child));
    }
  }

  const xattrs = extraAttrs(el, []);
  return {
    kind: 'table',
    id: ctx.ids.next('tbl'),
    grid,
    rows,
    src: span(el),
    ...(tblPr === undefined ? {} : { tblPr }),
    ...(rawChildren.length === 0 ? {} : { rawChildren }),
    ...(xattrs === undefined ? {} : { xattrs }),
  };
}

/** `w:firstRow="1"`/`"true"` style boolean attributes — distinct from `parseToggle`, which reads a nested element's `w:val`, not a bare attribute string. */
function attrBool(raw: string | undefined): boolean {
  return raw === '1' || raw?.toLowerCase() === 'true';
}

/**
 * `w:tblLook` (ECMA-376 §17.4.65) — per-table on/off switches for which of
 * the assigned table style's `w:tblStylePr` overlays actually apply.
 * Modern producers write both the named boolean attributes and a legacy
 * `w:val` bitmask redundantly; the named attributes take precedence per
 * spec, and `w:val` is only decoded when they're absent (real files may
 * omit either).
 */
function importTblLook(el: XmlElement): TblLook {
  const firstRowAttr = attrByLocal(el, 'firstRow')?.value;
  const lastRowAttr = attrByLocal(el, 'lastRow')?.value;
  const firstColumnAttr = attrByLocal(el, 'firstColumn')?.value;
  const lastColumnAttr = attrByLocal(el, 'lastColumn')?.value;
  const noHBandAttr = attrByLocal(el, 'noHBand')?.value;
  const noVBandAttr = attrByLocal(el, 'noVBand')?.value;

  if (
    firstRowAttr !== undefined ||
    lastRowAttr !== undefined ||
    firstColumnAttr !== undefined ||
    lastColumnAttr !== undefined ||
    noHBandAttr !== undefined ||
    noVBandAttr !== undefined
  ) {
    return {
      firstRow: attrBool(firstRowAttr),
      lastRow: attrBool(lastRowAttr),
      firstColumn: attrBool(firstColumnAttr),
      lastColumn: attrBool(lastColumnAttr),
      noHBand: attrBool(noHBandAttr),
      noVBand: attrBool(noVBandAttr),
    };
  }

  const bitmask = Number.parseInt(attrByLocal(el, 'val')?.value ?? '', 16);
  if (!Number.isFinite(bitmask)) return {};
  return {
    firstRow: (bitmask & 0x0020) !== 0,
    lastRow: (bitmask & 0x0040) !== 0,
    firstColumn: (bitmask & 0x0080) !== 0,
    lastColumn: (bitmask & 0x0100) !== 0,
    noHBand: (bitmask & 0x0200) !== 0,
    noVBand: (bitmask & 0x0400) !== 0,
  };
}

export function importTableProps(ctx: ImportContext, el: XmlElement): TableProps {
  let styleId: string | undefined;
  let width: TableWidth | undefined;
  let justification: Justification | undefined;
  let layout: 'fixed' | 'autofit' | undefined;
  let cellMargins: CellMargins | undefined;
  let borders: Borders | undefined;
  let shading: Shading | undefined;
  let indent: ReturnType<typeof parseTwips> = null;
  let floating: FloatingTableProps | undefined;
  let tblLook: TblLook | undefined;
  let rowBandSize: number | undefined;
  let colBandSize: number | undefined;
  const rawProps: RawNode[] = [];

  for (const p of childElements(el)) {
    switch (p.local) {
      case 'tblStyle':
        styleId = val(p);
        break;
      case 'tblW':
        width = importTableWidth(p);
        break;
      case 'jc':
        justification = val(p) as Justification | undefined;
        break;
      case 'tblLayout':
        layout = attrByLocal(p, 'type')?.value === 'fixed' ? 'fixed' : 'autofit';
        break;
      case 'tblBorders':
        borders = importBorders(p);
        break;
      case 'shd':
        shading = importShading(p);
        break;
      case 'tblInd':
        indent = parseTwips(attrByLocal(p, 'w')?.value);
        break;
      case 'tblCellMar':
        cellMargins = importCellMargins(p);
        break;
      case 'tblpPr':
        floating = importFloatingTableProps(p);
        break;
      case 'tblLook':
        tblLook = importTblLook(p);
        break;
      case 'tblStyleRowBandSize': {
        const n = Number.parseInt(val(p) ?? '', 10);
        if (Number.isFinite(n)) rowBandSize = n;
        break;
      }
      case 'tblStyleColBandSize': {
        const n = Number.parseInt(val(p) ?? '', 10);
        if (Number.isFinite(n)) colBandSize = n;
        break;
      }
      default:
        rawProps.push(preserve(ctx, p));
    }
  }

  return {
    ...(styleId === undefined ? {} : { styleId }),
    ...(width === undefined ? {} : { width }),
    ...(justification === undefined ? {} : { justification }),
    ...(layout === undefined ? {} : { layout }),
    ...(cellMargins === undefined ? {} : { cellMargins }),
    ...(borders === undefined ? {} : { borders }),
    ...(shading === undefined ? {} : { shading }),
    ...(indent === null ? {} : { indent }),
    ...(floating === undefined ? {} : { floating }),
    ...(tblLook === undefined ? {} : { tblLook }),
    ...(rowBandSize === undefined ? {} : { rowBandSize }),
    ...(colBandSize === undefined ? {} : { colBandSize }),
    ...(rawProps.length === 0 ? {} : { rawProps }),
  };
}

const TABLE_STYLE_OVERLAY_TYPES: ReadonlySet<string> = new Set([
  'wholeTable',
  'firstRow',
  'lastRow',
  'firstCol',
  'lastCol',
  'band1Horz',
  'band2Horz',
  'band1Vert',
  'band2Vert',
  'nwCell',
  'neCell',
  'swCell',
  'seCell',
]);

/**
 * `w:tblStylePr` — one conditional-formatting overlay inside a table
 * style (`w:style[@type='table']`). Delegates to the same property
 * importers a table/paragraph/run already uses; a `w:tblStylePr` is
 * schema-identical to those elements' own `w:pPr`/`w:rPr`/`w:tblPr`/
 * `w:tcPr`, just scoped to "cells matching this overlay's region."
 */
export function importTblStylePr(ctx: ImportContext, el: XmlElement): TableStyleOverlay | null {
  const typeAttr = attrByLocal(el, 'type')?.value;
  if (typeAttr === undefined || !TABLE_STYLE_OVERLAY_TYPES.has(typeAttr)) return null;
  const type = typeAttr as TableStyleOverlayType;

  let pPr: ParagraphProps | undefined;
  let rPr: RunProps | undefined;
  let tblPr: TableProps | undefined;
  let tcPr: TableCellProps | undefined;

  for (const child of childElements(el)) {
    switch (child.local) {
      case 'pPr':
        pPr = importParagraphProps(ctx, child);
        break;
      case 'rPr':
        rPr = importRunProps(ctx, child);
        break;
      case 'tblPr':
        tblPr = importTableProps(ctx, child);
        break;
      case 'tcPr':
        tcPr = importTableCellProps(ctx, child);
        break;
      default:
        // w:trPr also belongs here per the schema (CT_TblStylePr) — not
        // modelled, same "state it, don't guess" bar as everything else
        // this file preserves opaquely rather than silently drops. No
        // rawProps slot exists on TableStyleOverlay yet; nothing in the
        // real corpus (table-document.docx) uses it, so this is a real
        // known gap, not a silent one.
        break;
    }
  }

  return {
    type,
    ...(pPr === undefined ? {} : { pPr }),
    ...(rPr === undefined ? {} : { rPr }),
    ...(tblPr === undefined ? {} : { tblPr }),
    ...(tcPr === undefined ? {} : { tcPr }),
  };
}

const HORZ_VERT_ANCHOR = new Set(['text', 'margin', 'page']);
const X_SPEC = new Set(['left', 'center', 'right', 'inside', 'outside']);
const Y_SPEC = new Set(['top', 'center', 'bottom', 'inside', 'outside', 'inline']);

/**
 * `w:tblpPr` has no children — everything is an attribute — so this is a
 * plain attribute read, unlike most `*Props` importers here.
 */
function importFloatingTableProps(el: XmlElement): FloatingTableProps {
  const horzAnchor = attrByLocal(el, 'horzAnchor')?.value;
  const vertAnchor = attrByLocal(el, 'vertAnchor')?.value;
  const xSpec = attrByLocal(el, 'tblpXSpec')?.value;
  const ySpec = attrByLocal(el, 'tblpYSpec')?.value;

  const out: {
    horzAnchor?: 'text' | 'margin' | 'page';
    vertAnchor?: 'text' | 'margin' | 'page';
    tblpX?: ReturnType<typeof parseTwips>;
    tblpXSpec?: FloatingTableProps['tblpXSpec'];
    tblpY?: ReturnType<typeof parseTwips>;
    tblpYSpec?: FloatingTableProps['tblpYSpec'];
    leftFromText?: ReturnType<typeof parseTwips>;
    rightFromText?: ReturnType<typeof parseTwips>;
    topFromText?: ReturnType<typeof parseTwips>;
    bottomFromText?: ReturnType<typeof parseTwips>;
  } = {};

  if (horzAnchor !== undefined && HORZ_VERT_ANCHOR.has(horzAnchor)) {
    out.horzAnchor = horzAnchor as 'text' | 'margin' | 'page';
  }
  if (vertAnchor !== undefined && HORZ_VERT_ANCHOR.has(vertAnchor)) {
    out.vertAnchor = vertAnchor as 'text' | 'margin' | 'page';
  }
  if (xSpec !== undefined && X_SPEC.has(xSpec)) {
    out.tblpXSpec = xSpec as FloatingTableProps['tblpXSpec'];
  }
  if (ySpec !== undefined && Y_SPEC.has(ySpec)) {
    out.tblpYSpec = ySpec as FloatingTableProps['tblpYSpec'];
  }
  out.tblpX = parseTwips(attrByLocal(el, 'tblpX')?.value);
  out.tblpY = parseTwips(attrByLocal(el, 'tblpY')?.value);
  out.leftFromText = parseTwips(attrByLocal(el, 'leftFromText')?.value);
  out.rightFromText = parseTwips(attrByLocal(el, 'rightFromText')?.value);
  out.topFromText = parseTwips(attrByLocal(el, 'topFromText')?.value);
  out.bottomFromText = parseTwips(attrByLocal(el, 'bottomFromText')?.value);

  return {
    ...(out.horzAnchor === undefined ? {} : { horzAnchor: out.horzAnchor }),
    ...(out.vertAnchor === undefined ? {} : { vertAnchor: out.vertAnchor }),
    ...(out.tblpX === null || out.tblpX === undefined ? {} : { tblpX: out.tblpX }),
    ...(out.tblpXSpec === undefined ? {} : { tblpXSpec: out.tblpXSpec }),
    ...(out.tblpY === null || out.tblpY === undefined ? {} : { tblpY: out.tblpY }),
    ...(out.tblpYSpec === undefined ? {} : { tblpYSpec: out.tblpYSpec }),
    ...(out.leftFromText === null || out.leftFromText === undefined
      ? {}
      : { leftFromText: out.leftFromText }),
    ...(out.rightFromText === null || out.rightFromText === undefined
      ? {}
      : { rightFromText: out.rightFromText }),
    ...(out.topFromText === null || out.topFromText === undefined
      ? {}
      : { topFromText: out.topFromText }),
    ...(out.bottomFromText === null || out.bottomFromText === undefined
      ? {}
      : { bottomFromText: out.bottomFromText }),
  };
}

function importTableWidth(el: XmlElement): TableWidth {
  const type = (attrByLocal(el, 'type')?.value ?? 'auto') as TableWidth['type'];
  const raw = attrByLocal(el, 'w')?.value;
  if (type === 'pct') {
    const pct = parsePct50(raw);
    return { type, ...(pct === null ? {} : { pct }) };
  }
  const dxa = parseTwips(raw);
  return { type, ...(dxa === null ? {} : { dxa }) };
}

function importTableRow(ctx: ImportContext, el: XmlElement): TableRow {
  let trPr: TableRowProps | undefined;
  const cells: TableCell[] = [];
  const rawChildren: RawNode[] = [];

  for (const child of childElements(el)) {
    if (child.local === 'trPr') {
      trPr = importTableRowProps(ctx, child);
      continue;
    }
    if (child.local === 'tc') {
      cells.push(importTableCell(ctx, child));
      continue;
    }
    rawChildren.push(preserve(ctx, child));
  }

  const xattrs = extraAttrs(el, []);
  return {
    kind: 'tableRow',
    id: ctx.ids.next('tr'),
    cells,
    src: span(el),
    ...(trPr === undefined ? {} : { trPr }),
    ...(rawChildren.length === 0 ? {} : { rawChildren }),
    ...(xattrs === undefined ? {} : { xattrs }),
  };
}

/** A `CT_TrackChange`: just `w:id`/`w:author`/`w:date`, no nested properties. */
function importTrackChange(p: XmlElement): Revision | undefined {
  const revisionId = attrByLocal(p, 'id')?.value;
  const author = attrByLocal(p, 'author')?.value;
  if (revisionId === undefined || author === undefined) return undefined;
  const date = attrByLocal(p, 'date')?.value;
  return { revisionId, author, ...(date === undefined ? {} : { date }) };
}

function importTableRowProps(ctx: ImportContext, el: XmlElement): TableRowProps {
  let height: TableRowProps['height'];
  let isHeader: Toggle | undefined;
  let cantSplit: Toggle | undefined;
  let rowInserted: Revision | undefined;
  let rowDeleted: Revision | undefined;
  let trPrChange: TableRowPropsChange | undefined;
  const rawProps: RawNode[] = [];

  for (const p of childElements(el)) {
    switch (p.local) {
      case 'trHeight': {
        const v = parseTwips(attrByLocal(p, 'val')?.value);
        const rule = attrByLocal(p, 'hRule')?.value as 'auto' | 'atLeast' | 'exact' | undefined;
        if (v !== null) height = rule === undefined ? { value: v } : { value: v, rule };
        break;
      }
      case 'tblHeader':
        isHeader = toggle(p);
        break;
      case 'cantSplit':
        cantSplit = toggle(p);
        break;
      case 'ins':
        rowInserted = importTrackChange(p);
        break;
      case 'del':
        rowDeleted = importTrackChange(p);
        break;
      case 'trPrChange': {
        // The row's properties as they were before. Recursing through this same
        // importer models the previous state as richly as the current one.
        const inner = childElements(p).find((c) => c.local === 'trPr');
        const rev = importTrackChange(p);
        if (rev !== undefined) {
          trPrChange = {
            ...rev,
            ...(inner === undefined ? {} : { trPr: importTableRowProps(ctx, inner) }),
          };
        }
        break;
      }
      default:
        rawProps.push(preserve(ctx, p));
    }
  }

  return {
    ...(height === undefined ? {} : { height }),
    ...(isHeader === undefined ? {} : { isHeader }),
    ...(cantSplit === undefined ? {} : { cantSplit }),
    ...(rowInserted === undefined ? {} : { rowInserted }),
    ...(rowDeleted === undefined ? {} : { rowDeleted }),
    ...(trPrChange === undefined ? {} : { trPrChange }),
    ...(rawProps.length === 0 ? {} : { rawProps }),
  };
}

function importTableCell(ctx: ImportContext, el: XmlElement): TableCell {
  let tcPr: TableCellProps | undefined;
  const children: BlockNode[] = [];

  for (const child of childElements(el)) {
    if (child.local === 'tcPr') {
      tcPr = importTableCellProps(ctx, child);
      continue;
    }
    children.push(importBlock(ctx, child));
  }

  const xattrs = extraAttrs(el, []);
  return {
    kind: 'tableCell',
    id: ctx.ids.next('tc'),
    children,
    src: span(el),
    ...(tcPr === undefined ? {} : { tcPr }),
    ...(xattrs === undefined ? {} : { xattrs }),
  };
}

function importTableCellProps(ctx: ImportContext, el: XmlElement): TableCellProps {
  let width: TableWidth | undefined;
  let gridSpan: number | undefined;
  let vMerge: 'restart' | 'continue' | undefined;
  let hMerge: 'restart' | 'continue' | undefined;
  let vAlign: TableCellProps['vAlign'];
  let borders: Borders | undefined;
  let shading: Shading | undefined;
  let textDirection: string | undefined;
  let margins: CellMargins | undefined;
  let cellInserted: Revision | undefined;
  let cellDeleted: Revision | undefined;
  let tcPrChange: TableCellPropsChange | undefined;
  const rawProps: RawNode[] = [];

  for (const p of childElements(el)) {
    switch (p.local) {
      case 'tcW':
        width = importTableWidth(p);
        break;
      case 'gridSpan':
        gridSpan = num(val(p));
        break;
      case 'vMerge':
        // Absent w:val means "continue" — the cell joins the span above. Reading
        // it as "restart" splits merged cells apart on export.
        vMerge = val(p) === 'restart' ? 'restart' : 'continue';
        break;
      case 'hMerge':
        hMerge = val(p) === 'restart' ? 'restart' : 'continue';
        break;
      case 'vAlign':
        vAlign = val(p) as TableCellProps['vAlign'];
        break;
      case 'tcBorders':
        borders = importBorders(p);
        break;
      case 'shd':
        shading = importShading(p);
        break;
      case 'tcMar':
        margins = importCellMargins(p);
        break;
      case 'textDirection':
        textDirection = val(p);
        break;
      case 'cellIns':
        cellInserted = importTrackChange(p);
        break;
      case 'cellDel':
        cellDeleted = importTrackChange(p);
        break;
      case 'tcPrChange': {
        const inner = childElements(p).find((c) => c.local === 'tcPr');
        const rev = importTrackChange(p);
        if (rev !== undefined) {
          tcPrChange = {
            ...rev,
            ...(inner === undefined ? {} : { tcPr: importTableCellProps(ctx, inner) }),
          };
        }
        break;
      }
      default:
        rawProps.push(preserve(ctx, p));
    }
  }

  return {
    ...(width === undefined ? {} : { width }),
    ...(gridSpan === undefined ? {} : { gridSpan }),
    ...(vMerge === undefined ? {} : { vMerge }),
    ...(hMerge === undefined ? {} : { hMerge }),
    ...(vAlign === undefined ? {} : { vAlign }),
    ...(borders === undefined ? {} : { borders }),
    ...(shading === undefined ? {} : { shading }),
    ...(margins === undefined ? {} : { margins }),
    ...(textDirection === undefined ? {} : { textDirection }),
    ...(cellInserted === undefined ? {} : { cellInserted }),
    ...(cellDeleted === undefined ? {} : { cellDeleted }),
    ...(tcPrChange === undefined ? {} : { tcPrChange }),
    ...(rawProps.length === 0 ? {} : { rawProps }),
  };
}

// ---------------------------------------------------------------------------
// Section properties
// ---------------------------------------------------------------------------

export function importSectPr(ctx: ImportContext, el: XmlElement): SectionProperties {
  let pageSize: PageSize | undefined;
  let pageMargins: PageMargins | undefined;
  let type: SectionProperties['type'];
  let titlePage: Toggle | undefined;
  const headerRefs: Array<{ type: 'default' | 'first' | 'even'; relId: string }> = [];
  const footerRefs: Array<{ type: 'default' | 'first' | 'even'; relId: string }> = [];
  const rawProps: RawNode[] = [];

  for (const p of childElements(el)) {
    switch (p.local) {
      case 'pgSz': {
        const width = parseTwips(attrByLocal(p, 'w')?.value);
        const height = parseTwips(attrByLocal(p, 'h')?.value);
        const orient = attrByLocal(p, 'orient')?.value;
        // `w:code` is a paper-tray code that several producers emit; it rides
        // the L2 bag. An explicit `orient="portrait"` is also kept, because
        // dropping it as "the default anyway" still changes the file.
        const pgSzExtra = extraAttrs(p, ['w', 'h', 'orient']);
        pageSize = {
          ...(width === null ? {} : { width }),
          ...(height === null ? {} : { height }),
          ...(orient === 'landscape' || orient === 'portrait'
            ? { orientation: orient }
            : {}),
          ...(pgSzExtra === undefined ? {} : { xattrs: pgSzExtra }),
        };
        break;
      }
      case 'pgMar': {
        // Build from whatever is present. Demanding the full set meant a
        // `w:pgMar` written without `w:header`/`w:footer` produced nothing at
        // all, and the document silently lost its page margins entirely.
        const top = parseTwips(attrByLocal(p, 'top')?.value);
        const right = parseTwips(attrByLocal(p, 'right')?.value);
        const bottom = parseTwips(attrByLocal(p, 'bottom')?.value);
        const left = parseTwips(attrByLocal(p, 'left')?.value);
        const header = parseTwips(attrByLocal(p, 'header')?.value);
        const footer = parseTwips(attrByLocal(p, 'footer')?.value);
        const gutter = parseTwips(attrByLocal(p, 'gutter')?.value);
        const marExtra = extraAttrs(p, [
          'top',
          'right',
          'bottom',
          'left',
          'header',
          'footer',
          'gutter',
        ]);
        pageMargins = {
          ...(top === null ? {} : { top }),
          ...(right === null ? {} : { right }),
          ...(bottom === null ? {} : { bottom }),
          ...(left === null ? {} : { left }),
          ...(header === null ? {} : { header }),
          ...(footer === null ? {} : { footer }),
          ...(gutter === null ? {} : { gutter }),
          ...(marExtra === undefined ? {} : { xattrs: marExtra }),
        };
        break;
      }
      case 'type':
        type = val(p) as SectionProperties['type'];
        break;
      case 'titlePg':
        titlePage = toggle(p);
        break;
      case 'headerReference': {
        const relId = attrByLocal(p, 'id')?.value;
        const refType = (attrByLocal(p, 'type')?.value ?? 'default') as 'default' | 'first' | 'even';
        if (relId !== undefined) headerRefs.push({ type: refType, relId });
        break;
      }
      case 'footerReference': {
        const relId = attrByLocal(p, 'id')?.value;
        const refType = (attrByLocal(p, 'type')?.value ?? 'default') as 'default' | 'first' | 'even';
        if (relId !== undefined) footerRefs.push({ type: refType, relId });
        break;
      }
      default:
        rawProps.push(preserve(ctx, p));
    }
  }

  return {
    ...(pageSize === undefined ? {} : { pageSize }),
    ...(pageMargins === undefined ? {} : { pageMargins }),
    ...(type === undefined ? {} : { type }),
    ...(titlePage === undefined ? {} : { titlePage }),
    ...(headerRefs.length === 0 ? {} : { headerRefs }),
    ...(footerRefs.length === 0 ? {} : { footerRefs }),
    ...(rawProps.length === 0 ? {} : { rawProps }),
  };
}
