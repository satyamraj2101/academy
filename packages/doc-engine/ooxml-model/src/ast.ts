/**
 * The Document AST.
 *
 * Mirrors WordprocessingML structure deliberately and closely. It is *not* an
 * HTML-shaped tree: HTML cannot represent sections, numbering definitions,
 * style inheritance, or revision marks, and every HTML round-trip loses data
 * irreversibly. That mistake is what kills in-house document engines, so the
 * shape here follows OOXML even where a flatter model would read more nicely.
 *
 * Tier A constructs (paragraphs, runs, styles, numbering, tables, images,
 * headers/footers, section properties) are modelled explicitly. Everything else
 * rides the opaque preservation layers in `raw.ts` and comes back out verbatim.
 */

import type { NamespaceMap, NodeBase, PropsBase, RawNode, XAttrs } from './raw.js';
import type { Emu, HalfPoint, Measured, Pct50, Twip } from './units.js';
import type { Toggle } from './toggle.js';

// ---------------------------------------------------------------------------
// Package level (L0)
// ---------------------------------------------------------------------------

/** How a ZIP entry was stored, so export can reproduce the archive faithfully. */
export interface ZipEntryMeta {
  readonly path: string;
  readonly compressionMethod: 'deflate' | 'store';
  /** Position in the original archive. Word does not require it; byte-diffs do. */
  readonly order: number;
}

/** A part we do not model, retained as bytes and re-emitted untouched (L0). */
export interface OpaquePart {
  readonly path: string;
  readonly contentType: string;
  readonly bytes: Uint8Array;
  readonly meta: ZipEntryMeta;
}

/** A single relationship from a `_rels` part. */
export interface Relationship {
  readonly id: string;
  readonly type: string;
  readonly target: string;
  readonly targetMode?: 'External' | 'Internal';
}

export interface RelationshipPart {
  /** Path of the part these relationships belong to, e.g. `word/document.xml`. */
  readonly ownerPath: string;
  readonly relationships: readonly Relationship[];
}

/** Media extracted during import; bytes live in blob storage, not in the AST. */
export interface MediaRef {
  readonly relId: string;
  readonly path: string;
  readonly contentType: string;
  readonly byteLength: number;
  /** Storage key assigned on import. Absent during an in-memory spike round-trip. */
  readonly storageKey?: string;
}

/**
 * A whole `.docx` package.
 *
 * `sourceBytes` backs the byte-identity fast path: a document with no committed
 * edits exports as exactly the bytes that came in. That makes "import then
 * immediately export must not degrade" provably true rather than merely tested,
 * and sharpens the real question to *import → one edit → export → diff*, where
 * every surviving difference is attributable to something we did.
 */
export interface OoxmlPackage {
  readonly document: DocumentPart;
  readonly styles: StyleRegistry;
  readonly numbering: NumberingRegistry;
  readonly settings: SettingsPart;
  readonly headers: readonly HeaderFooterPart[];
  readonly footers: readonly HeaderFooterPart[];
  readonly rels: readonly RelationshipPart[];
  readonly media: readonly MediaRef[];
  /** Parts we do not model, byte-preserved. */
  readonly opaqueParts: readonly OpaquePart[];
  /** `[Content_Types].xml` overrides and defaults, regenerated on export. */
  readonly contentTypes: ContentTypes;
  /** Original archive entry order and compression, for faithful reassembly. */
  readonly zipOrder: readonly ZipEntryMeta[];
  readonly sourceBytes?: Uint8Array;
}

export interface ContentTypes {
  readonly defaults: Readonly<Record<string, string>>;
  readonly overrides: Readonly<Record<string, string>>;
}

// ---------------------------------------------------------------------------
// Document body
// ---------------------------------------------------------------------------

export interface DocumentPart extends NodeBase {
  readonly kind: 'document';
  readonly namespaces: NamespaceMap;
  readonly body: Body;
}

export interface Body extends NodeBase {
  readonly kind: 'body';
  readonly children: readonly BlockNode[];
  /** The trailing `w:sectPr` governing the final (or only) section. */
  readonly sectPr?: SectionProperties;
}

/**
 * One comment from `word/comments.xml`.
 *
 * Its body is ordinary block content — Word writes paragraphs styled
 * `CommentText` — so it reuses the same importer the document body does rather
 * than a parallel one that would drift.
 *
 * `commentId` is Word's own `w:id`, the number the body's
 * `w:commentRangeStart`/`w:commentRangeEnd`/`w:commentReference` refer to. It is
 * kept distinct from `NodeBase.id`, which is this engine's stable node identity
 * and means nothing to the file.
 */
export interface Comment extends NodeBase {
  readonly kind: 'comment';
  readonly commentId: string;
  readonly author?: string;
  readonly initials?: string;
  /** `w:date`, left as the authored ISO-8601 string rather than parsed. */
  readonly date?: string;
  readonly children: readonly BlockNode[];
}

/**
 * Which kind of `w:footnote`/`w:endnote` entry this is.
 *
 * Word's own separator-line definitions (`separator`, `continuationSeparator`)
 * and the "(continued)" notice shown when a note spans a page break
 * (`continuationNotice`) are written as ordinary entries in the same part,
 * `w:id="-1"`/`"0"` by convention — every document has them, including ones
 * with zero real footnotes. `normal` (the default when `w:type` is absent) is
 * the only kind a reader should ever number or display.
 */
export type NoteKind = 'normal' | 'separator' | 'continuationSeparator' | 'continuationNotice';

/**
 * One footnote from `word/footnotes.xml`.
 *
 * Same shape and reasoning as `Comment` — a footnote's body is ordinary block
 * content Word styles `FootnoteText`, so importing it reuses `importBlock`
 * rather than a parallel importer. `footnoteId` is Word's own `w:id`, the
 * number `w:footnoteReference` in the body refers to; kept distinct from
 * `NodeBase.id` for the same reason `Comment.commentId` is.
 */
export interface Footnote extends NodeBase {
  readonly kind: 'footnote';
  readonly footnoteId: string;
  readonly type: NoteKind;
  readonly children: readonly BlockNode[];
}

/** `word/endnotes.xml`'s entries — endnotes collect at the document's end rather than the bottom of each page, but are otherwise identical to `Footnote`. */
export interface Endnote extends NodeBase {
  readonly kind: 'endnote';
  readonly endnoteId: string;
  readonly type: NoteKind;
  readonly children: readonly BlockNode[];
}

export interface HeaderFooterPart extends NodeBase {
  readonly kind: 'headerFooter';
  readonly which: 'header' | 'footer';
  readonly relId: string;
  readonly path: string;
  readonly namespaces: NamespaceMap;
  readonly children: readonly BlockNode[];
}

// ---------------------------------------------------------------------------
// Block level
// ---------------------------------------------------------------------------

export type BlockNode = Paragraph | Table | ContentControlBlock | RawBlock;

/** L1 preservation at block level — an unmodelled element among block siblings. */
export interface RawBlock extends NodeBase {
  readonly kind: 'rawBlock';
  readonly raw: RawNode;
}

/**
 * A content control (`w:sdt`) appearing among a body's (or cell's) block-level
 * children — whole paragraphs, or a table, wrapped as a single selectable unit.
 *
 * The block twin of `ContentControlInline`, differing only in what
 * `w:sdtContent` holds: blocks rather than runs. Real files hold none of these
 * (see `SdtProperties`), so this is modelled against synthetic fixtures
 * authored and verified in Word — `corpus/sdt/`, `HANDOFF.md` §7.53.
 */
export interface ContentControlBlock extends NodeBase {
  readonly kind: 'contentControlBlock';
  readonly children: readonly BlockNode[];
  /** `w:sdtPr` — id/tag/alias/dataBinding parsed; the rest preserved in order. */
  readonly sdtPr?: SdtProperties;
  /** `w:sdtEndPr` — run properties applied after the control, when present. */
  readonly sdtEndPr?: RawNode;
  readonly xattrs?: XAttrs;
}

export interface Paragraph extends NodeBase {
  readonly kind: 'paragraph';
  readonly pPr?: ParagraphProps;
  readonly children: readonly InlineNode[];
  /**
   * How many inline children preceded `w:pPr` in the source.
   *
   * Normally zero — the schema puts `w:pPr` first. But real files, including
   * ones Word itself writes, sometimes place range markers such as
   * `w:commentRangeStart` ahead of it, and Word reads them happily. Since `pPr`
   * is lifted out of `children` into its own field, without this the element
   * silently migrates across the paragraph on export. Harmless to meaning,
   * still a change we never needed to make.
   */
  readonly pPrOffset?: number;
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

export interface Table extends NodeBase {
  readonly kind: 'table';
  readonly tblPr?: TableProps;
  /** L1: `w:tblPrEx`, table-level revision marks, anything else unmodelled. */
  readonly rawChildren?: readonly RawNode[];
  /** `w:tblGrid` column widths. Cell spans are resolved against this. */
  readonly grid: readonly Measured<Twip>[];
  readonly rows: readonly TableRow[];
}

export interface TableRow extends NodeBase {
  readonly kind: 'tableRow';
  readonly trPr?: TableRowProps;
  /** L1: `w:tblPrEx` and row-level revision marks. */
  readonly rawChildren?: readonly RawNode[];
  readonly cells: readonly TableCell[];
}

export interface TableCell extends NodeBase {
  readonly kind: 'tableCell';
  readonly tcPr?: TableCellProps;
  /** Cells contain block content, including nested tables. */
  readonly children: readonly BlockNode[];
}

export interface TableProps extends PropsBase {
  readonly styleId?: string;
  readonly width?: TableWidth;
  readonly indent?: Measured<Twip>;
  readonly justification?: Justification;
  readonly layout?: 'fixed' | 'autofit';
  readonly borders?: Borders;
  readonly shading?: Shading;
  readonly cellMargins?: CellMargins;
  /**
   * `w:tblpPr` — this table floats at fixed page coordinates instead of
   * flowing with the surrounding paragraphs, the same idea as an anchored
   * image but for a whole table. Absent means the table is an ordinary
   * in-flow block.
   *
   * This is not a corner case to skip: contract templates built around a tab-
   * strip navigation design routinely float a checkbox list or a
   * defined-parties box beside the main text on every section page. A
   * paginator that doesn't know a table is floating will consume flow height
   * for it anyway, which drags every page break after it out of position for
   * the rest of the document — the floating table itself ends up looking
   * merely misplaced, but the real damage is everything downstream of it.
   */
  readonly floating?: FloatingTableProps;
  /**
   * `w:tblLook` — which of a table style's conditional-formatting overlays
   * (`w:tblStylePr`, on the `Style` this table's `styleId` names) actually
   * apply to this particular table. A style can define first-row/last-row/
   * banding/etc. overlays without every table that uses it wanting all of
   * them switched on — this is the per-table on/off switch (ECMA-376
   * §17.4.65). Absent means none apply, matching Word's own default when a
   * table has no explicit `w:tblLook`.
   */
  readonly tblLook?: TblLook;
  /** `w:tblStyleRowBandSize` — rows per horizontal band, default 1 (every other row alternates). */
  readonly rowBandSize?: number;
  /** `w:tblStyleColBandSize` — columns per vertical band, default 1. */
  readonly colBandSize?: number;
}

export interface TblLook {
  readonly firstRow?: boolean;
  readonly lastRow?: boolean;
  readonly firstColumn?: boolean;
  readonly lastColumn?: boolean;
  readonly noHBand?: boolean;
  readonly noVBand?: boolean;
}

/**
 * `w:tblStylePr/@w:type` — which cells of the table a conditional-formatting
 * overlay applies to. `wholeTable` always applies (once, as the style's own
 * base look); every other value is gated by the matching `TblLook` flag on
 * the table that uses the style (ECMA-376 §17.7.6.6).
 */
export type TableStyleOverlayType =
  | 'wholeTable'
  | 'firstRow'
  | 'lastRow'
  | 'firstCol'
  | 'lastCol'
  | 'band1Horz'
  | 'band2Horz'
  | 'band1Vert'
  | 'band2Vert'
  | 'nwCell'
  | 'neCell'
  | 'swCell'
  | 'seCell';

/**
 * One `w:tblStylePr` — a table style's conditional-formatting overlay for
 * one region of the table (its header row, its banded rows, its first
 * column, and so on). A named table style ships several of these; which
 * ones actually paint a given cell depends on the cell's position *and*
 * the table's own `TblLook` gating — see `resolveTableCellFormatting` in
 * `@agmx/ooxml-model`'s `resolve.ts`, not this type.
 */
export interface TableStyleOverlay {
  readonly type: TableStyleOverlayType;
  readonly pPr?: ParagraphProps;
  readonly rPr?: RunProps;
  readonly tblPr?: TableProps;
  readonly tcPr?: TableCellProps;
}

/**
 * Floating table position (`w:tblpPr`), ECMA-376 §17.4.59.
 *
 * `horzAnchor`/`vertAnchor` say what the offsets are measured from. The
 * position along each axis is *either* an absolute twips offset (`tblpX`/
 * `tblpY`) *or* a named alignment keyword (`tblpXSpec`/`tblpYSpec`) — never
 * both for the same axis, though a document may mix an absolute X with a
 * keyword Y.
 */
export interface FloatingTableProps {
  readonly horzAnchor?: 'text' | 'margin' | 'page';
  readonly vertAnchor?: 'text' | 'margin' | 'page';
  readonly tblpX?: Measured<Twip>;
  readonly tblpXSpec?: 'left' | 'center' | 'right' | 'inside' | 'outside';
  readonly tblpY?: Measured<Twip>;
  readonly tblpYSpec?: 'top' | 'center' | 'bottom' | 'inside' | 'outside' | 'inline';
  /** Minimum gap kept clear between the float and text that wraps around it. */
  readonly leftFromText?: Measured<Twip>;
  readonly rightFromText?: Measured<Twip>;
  readonly topFromText?: Measured<Twip>;
  readonly bottomFromText?: Measured<Twip>;
}

/**
 * `w:trPrChange` — this row's *properties* were changed, tracked.
 *
 * The row-level member of the same family as `RunPropsChange` and
 * `ParagraphPropsChange`: it records what the properties were before, so the
 * change can be rejected back to exactly that. Distinct from `rowInserted` /
 * `rowDeleted`, which say the row itself came or went — this says the row
 * stayed and something about it changed, such as whether it may split across
 * a page or repeat as a header.
 *
 * As with `w:pPrChange`, the schema forbids a nested change inside the
 * recorded properties, and that is enforced on the way out rather than trusted
 * on the way in.
 */
export interface TableRowPropsChange {
  readonly revisionId: string;
  readonly author: string;
  readonly date?: string;
  /** The properties in force before the change. Absent means "none". */
  readonly trPr?: TableRowProps;
}

/** `w:tcPrChange` — this cell's properties were changed, tracked. */
export interface TableCellPropsChange {
  readonly revisionId: string;
  readonly author: string;
  readonly date?: string;
  /** The properties in force before the change. Absent means "none". */
  readonly tcPr?: TableCellProps;
}

export interface TableRowProps extends PropsBase {
  /** `w:trPrChange` — this row's properties were changed, tracked. */
  readonly trPrChange?: TableRowPropsChange;
  readonly height?: { readonly value: Measured<Twip>; readonly rule?: 'auto' | 'atLeast' | 'exact' };
  /** Row repeats as a header on each page. Load-bearing for contract tables. */
  readonly isHeader?: Toggle;
  readonly cantSplit?: Toggle;
  /**
   * `w:ins` / `w:del` as direct children of `w:trPr` — the whole row was
   * inserted or deleted, tracked. The row-level twin of `RunProps.markInserted`
   * / `markDeleted`, and the thing that makes deleting a row of a pricing or
   * party-details table a change the counterparty can see and refuse, rather
   * than one that just happens.
   */
  readonly rowInserted?: Revision;
  readonly rowDeleted?: Revision;
}

export interface TableCellProps extends PropsBase {
  /** `w:tcPrChange` — this cell's properties were changed, tracked. */
  readonly tcPrChange?: TableCellPropsChange;
  readonly width?: TableWidth;
  /** Horizontal merge: `restart` begins a span, `continue` extends it. */
  readonly hMerge?: 'restart' | 'continue';
  /** Vertical merge, same convention. */
  readonly vMerge?: 'restart' | 'continue';
  readonly gridSpan?: number;
  readonly vAlign?: 'top' | 'center' | 'bottom';
  readonly borders?: Borders;
  readonly shading?: Shading;
  /**
   * `w:cellIns` / `w:cellDel` — this cell was inserted or deleted as part of a
   * tracked column change, independent of whether its row was. Modelled so it
   * round-trips; **accept/reject for these is not implemented yet** — folding
   * a cell out of every row while keeping the table rectangular is real work
   * of its own (the same reconciliation `columnInsert`/`columnDelete` already
   * do against `gridSpan`), and doing it half-right would be worse than
   * leaving it named. See `HANDOFF.md` for the open item.
   */
  readonly cellInserted?: Revision;
  readonly cellDeleted?: Revision;
  readonly margins?: CellMargins;
  readonly textDirection?: string;
}

export interface TableWidth {
  readonly type: 'auto' | 'dxa' | 'pct' | 'nil';
  readonly dxa?: Measured<Twip>;
  readonly pct?: Measured<Pct50>;
}

/**
 * `w:tcMar` / `w:tblCellMar` — the padding inside a cell.
 *
 * Each edge is a `CT_TblWidth` (a value *and* a unit type), not a bare twips
 * count: real files write `<w:top w:type="dxa" w:w="80"/>`. Modelling it as a
 * plain measurement loses the type and cannot be written back faithfully.
 *
 * `legacyEdgeNames` follows the same rule as `Indent` and `Borders` — Word
 * writes `w:left`/`w:right` where the modern spelling is `w:start`/`w:end`,
 * both are legal, and rewriting one as the other changes the file to say the
 * same thing differently.
 */
export interface CellMargins {
  readonly top?: TableWidth;
  readonly start?: TableWidth;
  readonly bottom?: TableWidth;
  readonly end?: TableWidth;
  readonly legacyEdgeNames?: boolean;
}

// ---------------------------------------------------------------------------
// Inline level
// ---------------------------------------------------------------------------

export type InlineNode =
  | Run
  | Hyperlink
  | FieldSimple
  | ContentControlInline
  | BookmarkStart
  | BookmarkEnd
  | CommentRangeStart
  | CommentRangeEnd
  | InsMark
  | DelMark
  | RawInline;

/** L1 preservation at inline level. */
export interface RawInline extends NodeBase {
  readonly kind: 'rawInline';
  readonly raw: RawNode;
}

export interface Run extends NodeBase {
  readonly kind: 'run';
  readonly rPr?: RunProps;
  readonly children: readonly RunContent[];
}

export interface Hyperlink extends NodeBase {
  readonly kind: 'hyperlink';
  /** Relationship id for external targets. */
  readonly relId?: string;
  /** Bookmark name for internal targets. */
  readonly anchor?: string;
  readonly tooltip?: string;
  readonly children: readonly InlineNode[];
}

/**
 * A "simple field" (`w:fldSimple`) — the other way OOXML encodes a field.
 *
 * Unlike the `w:fldChar` begin/separate/end sequence, this form is a single
 * wrapper element: the instruction lives in its own `w:instr` attribute, and
 * its children are the cached result, already fully-formed runs. Word,
 * LibreOffice and Google Docs all still emit it for the common case (a page
 * number in a footer), so it is not a rarity to fall back to opaque
 * preservation for — a raw node here renders nothing, which is exactly the
 * gap that first exposed it: a footer reading "2 of" with the page count
 * silently missing.
 */
export interface FieldSimple extends NodeBase {
  readonly kind: 'fieldSimple';
  readonly instruction: string;
  readonly children: readonly InlineNode[];
  /** `w:dirty` — Word should recalculate this field on next open. */
  readonly dirty?: boolean;
  readonly xattrs?: XAttrs;
}

/**
 * A content control (`w:sdt`) appearing among a paragraph's inline content.
 *
 * Word's checkbox form fields, plain-text fields, dropdown lists and date
 * pickers are all one of these. What we model is descending into
 * `w:sdtContent` and exposing its actual runs as ordinary inline children,
 * which is the difference between a checkbox glyph reaching the page and it
 * not: the character itself lives in an ordinary `w:r` inside `sdtContent`,
 * and treating the whole `w:sdt` as an opaque blob (the previous behaviour)
 * preserved it for export but made it invisible to every rendering and
 * measurement path.
 */
export interface ContentControlInline extends NodeBase {
  readonly kind: 'contentControlInline';
  readonly children: readonly InlineNode[];
  /** `w:sdtPr` — id/tag/alias/dataBinding parsed; the rest preserved in order. */
  readonly sdtPr?: SdtProperties;
  /** `w:sdtEndPr` — run properties applied after the control, when present. */
  readonly sdtEndPr?: RawNode;
  readonly xattrs?: XAttrs;
}

/** `w:dataBinding` — binds a content control to a node in a custom XML part. */
export interface SdtDataBinding {
  readonly xpath: string;
  readonly storeItemId: string;
  readonly prefixMappings?: string;
}

/**
 * `w:sdtPr` — a content control's properties.
 *
 * `sdtId`, `tag`, `alias` and `dataBinding` are the properties Phase A names
 * and are parsed out here for direct access. Everything else a control can
 * carry — the type-choice element (`w:text`, `w:date`, `w:dropDownList`,
 * `w14:checkbox`, `w15:repeatingSection`, `w15:repeatingSectionItem`, …),
 * `w:rPr`, `w:lock`, `w:placeholder`, extensions — rides `children`, each
 * child preserved whole and in source order.
 *
 * Deliberately not split into further named fields the way `ParagraphProps`
 * splits `w:jc`/`w:ind`/etc.: `CT_SdtPr` packs over a dozen mutually exclusive
 * control-type elements into one schema choice, and the real corpus holds none
 * of them (`HANDOFF.md` §7.53) — modelling their shapes now would be
 * speculative in exactly the way the rest of this file avoids. `children`
 * keeps the rebuild exact (replay in original order) without assuming a
 * canonical element order we have not verified against every producer.
 */
export interface SdtProperties {
  readonly sdtId?: string;
  readonly tag?: string;
  readonly alias?: string;
  readonly dataBinding?: SdtDataBinding;
  /**
   * `w:lock/@w:val` — `unlocked`, `sdtLocked` (can't delete the control),
   * `contentLocked` (can't edit its content) or `sdtContentLocked` (neither).
   * A real OOXML mechanism, not an engine convention — `DESIGN.md` §5's
   * teal/ochre gutter-rail authority split reads this rather than inventing a
   * parallel one.
   */
  readonly lock?: string;
  /** Every `w:sdtPr` child, in source order, preserved whole. */
  readonly children: readonly RawNode[];
}

export interface BookmarkStart extends NodeBase {
  readonly kind: 'bookmarkStart';
  readonly bookmarkId: string;
  readonly name: string;
}

export interface BookmarkEnd extends NodeBase {
  readonly kind: 'bookmarkEnd';
  readonly bookmarkId: string;
}

/**
 * The span of text a comment is about (`w:commentRangeStart`/`w:commentRangeEnd`).
 *
 * These are markers, not containers: the start and end are siblings of the runs
 * between them and can sit in different paragraphs, different table cells, or
 * even different sections, which is why a comment cannot be modelled as a node
 * wrapping its text. Two comments may also overlap arbitrarily. Resolving a
 * marker pair into the text it covers is `resolveCommentAnchors`' job.
 *
 * `commentId` is Word's `w:id` from `word/comments.xml`, not the engine's own
 * node id. Conflating them anchors comments to the wrong text the moment the
 * two disagree.
 */
export interface CommentRangeStart extends NodeBase {
  readonly kind: 'commentRangeStart';
  readonly commentId: string;
}

export interface CommentRangeEnd extends NodeBase {
  readonly kind: 'commentRangeEnd';
  readonly commentId: string;
}

/**
 * Tracked insertion (`w:ins`) / deletion (`w:del`) ranges.
 *
 * Note that deleted text is *retained* in the tree — `w:del` wraps runs whose
 * text elements are `w:delText`. That is how Word represents it, and keeping the
 * same representation means accept/reject is a transform over the tree rather
 * than a reconstruction, and it maps onto CRDT marks without two concurrent
 * accepts corrupting each other.
 */
export interface Revision {
  readonly revisionId: string;
  readonly author: string;
  readonly date?: string;
}

export interface InsMark extends NodeBase, Revision {
  readonly kind: 'ins';
  readonly children: readonly InlineNode[];
}

export interface DelMark extends NodeBase, Revision {
  readonly kind: 'del';
  readonly children: readonly InlineNode[];
}

// ---------------------------------------------------------------------------
// Run content
// ---------------------------------------------------------------------------

export type RunContent =
  | TextContent
  | BreakContent
  | TabContent
  | DrawingContent
  | FieldCharContent
  | InstrTextContent
  | CommentReferenceContent
  | FootnoteReferenceContent
  | EndnoteReferenceContent
  | OleObjectContent
  | RawRunContent;

/**
 * An embedded OLE object (`w:object`) — an Excel worksheet, a PDF, another
 * application's document, dropped into the page.
 *
 * Word always writes a static preview alongside the real embedded payload (an
 * EMF/WMF metafile referenced by the wrapped `v:shape`/`v:imagedata`), so that
 * non-OLE-aware consumers still show *something*. That preview format has no
 * native browser renderer, so it is deliberately not modelled here — only the
 * size and a human label are, enough to reserve the right footprint and show
 * a real placeholder instead of nothing. `raw` keeps the whole subtree,
 * preview bytes included, so round-trip export is unaffected either way.
 */
export interface OleObjectContent extends NodeBase {
  readonly kind: 'oleObject';
  /** `o:OLEObject`'s `ProgID`, e.g. `Excel.Sheet.12` — the source application. */
  readonly progId?: string;
  readonly width?: Twip;
  readonly height?: Twip;
  readonly raw: RawNode;
}

/**
 * The mark Word draws in the margin for a comment (`w:commentReference`).
 *
 * Run content rather than an inline node, because it lives inside a `w:r` and
 * carries that run's formatting. It usually sits just after the matching
 * `w:commentRangeEnd`, but nothing requires it to: a comment can have a
 * reference and no range at all, which is how Word stores one attached to a
 * single point rather than a span.
 */
export interface CommentReferenceContent extends NodeBase {
  readonly kind: 'commentReference';
  readonly commentId: string;
}

/**
 * The superscript marker Word draws in the body text (`w:footnoteReference`).
 *
 * Same reasoning as `CommentReferenceContent`: this lives inside a `w:r` and
 * carries that run's formatting (Word's `FootnoteReference` character style
 * usually sets superscript, but the run can override it), so it is run
 * content rather than an inline node in its own right. `footnoteId` is
 * Word's `w:id`, matching a `Footnote.footnoteId` in `word/footnotes.xml`.
 */
export interface FootnoteReferenceContent extends NodeBase {
  readonly kind: 'footnoteReference';
  readonly footnoteId: string;
}

/** `w:endnoteReference` — identical to `FootnoteReferenceContent`, for `word/endnotes.xml`. */
export interface EndnoteReferenceContent extends NodeBase {
  readonly kind: 'endnoteReference';
  readonly endnoteId: string;
}

export interface TextContent extends NodeBase {
  readonly kind: 'text';
  readonly text: string;
  /** `xml:space="preserve"`. Dropping this silently eats leading/trailing spaces. */
  readonly preserveSpace?: boolean;
  /** True when the source element was `w:delText` rather than `w:t`. */
  readonly deleted?: boolean;
}

export interface BreakContent extends NodeBase {
  readonly kind: 'break';
  readonly breakType?: 'page' | 'column' | 'textWrapping';
  readonly clear?: 'none' | 'left' | 'right' | 'all';
}

export interface TabContent extends NodeBase {
  readonly kind: 'tab';
}

/**
 * A DrawingML image.
 *
 * Only the extent and the relationship are modelled — enough to lay the image
 * out and keep the reference valid. The full `w:drawing` subtree is retained in
 * `raw` and re-emitted verbatim, because DrawingML carries effects, cropping,
 * and wrap geometry we have no intention of reimplementing.
 */
export interface DrawingContent extends NodeBase {
  readonly kind: 'drawing';
  readonly relId?: string;
  readonly extent?: { readonly cx: Measured<Emu>; readonly cy: Measured<Emu> };
  readonly anchored: boolean;
  readonly name?: string;
  readonly descr?: string;
  readonly raw: RawNode;
  /**
   * `a:graphicData` whose `uri` is the chart namespace carries a `c:chart
   * r:id="..."` pointing at `word/charts/chartN.xml` instead of an image
   * relationship. The id is captured here at parse time; resolving it to an
   * actual `ChartModel` needs the OPC package (relationships, the chart part's
   * own XML), which body-level parsing does not have — see
   * `resolveCharts` in `ooxml-parse/src/import/parts.ts`, mirroring how
   * `relId` above is resolved to bytes only at load time via `resolveMedia`.
   */
  readonly chartRelId?: string;
  /**
   * `a:graphicData` whose `uri` is the diagram namespace (SmartArt) carries
   * `dgm:relIds` — data/layout/quickStyle/colors, none of which alone is
   * a renderable picture. `r:dm` (this field) is kept only as the entry point:
   * resolving it requires first loading the data part to find its
   * `dsp:dataModelExt/@relId`, which is what actually names the pre-baked
   * fallback drawing Word computed for non-SmartArt-aware consumers. See
   * `resolveDiagrams`.
   */
  readonly diagramDataRelId?: string;
  /**
   * Paragraphs from a text-box shape's `w:txbxContent` (`wps:txbx` or the VML
   * `v:textbox`), when this drawing is one. A text box is a real, common way
   * for a document to carry primary content — a cover-page title, a callout —
   * not decoration, so leaving it opaque like the rest of DrawingML means the
   * text silently never renders at all rather than merely rendering imperfectly
   * positioned.
   */
  readonly textBoxContent?: readonly BlockNode[];
  /** Position of a floating drawing (`wp:anchor`). Absent for `wp:inline`. */
  readonly anchor?: DrawingAnchorProps;
}

/**
 * One axis of a floating drawing's anchor (`wp:positionH` / `wp:positionV`).
 *
 * `relativeFrom` names the frame the offset is measured in, and which frame it
 * is genuinely changes the answer: `margin` is the content box, `page` the
 * paper edge, and `paragraph`/`line` the flow position of whichever paragraph
 * carries the drawing. Collapsing them together puts a cover-page title
 * wherever its (usually empty) anchor paragraph happens to land instead of at
 * the top of the page where the document says it belongs.
 */
export interface DrawingAnchorAxis {
  readonly relativeFrom: string;
  /** Absolute offset within the frame. Mutually exclusive with `align`. */
  readonly offset?: Twip;
  /** Named alignment (`left`, `center`, `right`, `top`, `bottom`, …). */
  readonly align?: string;
}

export interface DrawingAnchorProps {
  readonly horizontal?: DrawingAnchorAxis;
  readonly vertical?: DrawingAnchorAxis;
  /** `@behindDoc` — drawn behind the text layer rather than above it. */
  readonly behindDoc?: boolean;
}

/**
 * A parsed `word/charts/chartN.xml` — enough to draw the three common chart
 * types from the values Word already cached in the part itself.
 *
 * Chart parts store both a live reference to the backing spreadsheet range
 * (`c:f`, e.g. `Sheet1!$B$2:$B$5`) and a cache of the values Word last read
 * from it (`c:numCache`/`c:strCache`) specifically so a consumer that cannot
 * open the workbook — every non-Excel one — still has real numbers to draw.
 * Only the cache is read here; the embedded `.xlsx` itself is never opened.
 */
export type ChartType = 'bar' | 'line' | 'pie' | 'unsupported';

export interface ChartSeries {
  readonly name?: string;
  readonly categories: readonly string[];
  readonly values: readonly number[];
}

export interface ChartModel {
  readonly chartType: ChartType;
  readonly title?: string;
  readonly series: readonly ChartSeries[];
}

/**
 * A parsed SmartArt fallback drawing (`word/diagrams/drawingN.xml`,
 * `dsp:drawing`).
 *
 * SmartArt's real content is a layout algorithm (`layoutN.xml`) applied to a
 * data model (`dataN.xml`) — reimplementing that is a project of its own. But
 * Word already runs that algorithm once at save time and writes the result as
 * a flat, static shape tree specifically so non-SmartArt-aware consumers can
 * still show an accurate picture instead of nothing. Rendering *that* is a
 * bounded, honest way to close most of the visual gap: real content, exactly
 * as Word laid it out, just frozen rather than re-editable.
 */
export interface DiagramShape {
  readonly x: Emu;
  readonly y: Emu;
  readonly cx: Emu;
  readonly cy: Emu;
  /**
   * Resolved to a literal color only when the source uses `a:srgbClr`. A
   * `a:schemeClr` fill (the common case — SmartArt themes are built from
   * scheme colors) resolves to `undefined`: this package has no theme color
   * table yet, and a wrong guess is worse than an honest neutral fallback the
   * renderer applies instead.
   */
  readonly fill?: string;
  readonly text: readonly string[];
}

export interface DiagramModel {
  readonly shapes: readonly DiagramShape[];
}

/**
 * A field boundary marker (`w:fldChar`).
 *
 * Word writes a field as a run sequence rather than one element:
 *
 *   begin -> instruction runs -> separate -> cached result runs -> end
 *
 * Both halves are ordinary runs, which is the trap: render the sequence naively
 * and the document shows its own field instructions — literal `PAGE \* MERGEFORMAT`
 * inline with the prose. The instruction half has to be recognised and hidden.
 *
 * `separate` is optional. A field with no separator has no cached result, so
 * there is nothing to show unless we evaluate it ourselves.
 */
export interface FieldCharContent extends NodeBase {
  readonly kind: 'fieldChar';
  readonly charType: 'begin' | 'separate' | 'end';
  /** `w:dirty` — Word should recalculate this field on next open. */
  readonly dirty?: boolean;
}

/** Field instruction text (`w:instrText`), e.g. ` PAGE \* MERGEFORMAT `. */
export interface InstrTextContent extends NodeBase {
  readonly kind: 'instrText';
  readonly text: string;
  readonly preserveSpace?: boolean;
  /** True when the source element was `w:delInstrText` — a deleted field. */
  readonly deleted?: boolean;
}

/** L1 preservation inside a run. */
export interface RawRunContent extends NodeBase {
  readonly kind: 'rawRunContent';
  readonly raw: RawNode;
}

// ---------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------

export type Justification = 'left' | 'center' | 'right' | 'both' | 'start' | 'end' | 'distribute';

/**
 * `w:pPrChange` — this paragraph's *properties* were changed, tracked.
 *
 * The paragraph-level twin of `RunPropsChange`, and the one that makes changing
 * a clause's indent, its numbering level or its style a change the counterparty
 * can see and refuse. Without it, demoting clause 4.1 to 4.1.1 renumbers
 * everything after it and leaves no record that anybody did anything.
 *
 * Note what it does *not* hold: `w:pPrChange/w:pPr` may not contain another
 * `w:pPrChange`, and the schema also forbids `w:rPr` inside it — the paragraph
 * mark's own run properties are not part of what a paragraph-property change
 * records. Both are enforced on the way out rather than trusted on the way in.
 */
export interface ParagraphPropsChange {
  readonly revisionId: string;
  readonly author: string;
  readonly date?: string;
  /** The properties in force before the change. Absent means "none". */
  readonly pPr?: ParagraphProps;
}

export interface ParagraphProps extends PropsBase {
  /** `w:pPrChange` — this paragraph's properties were changed, tracked. */
  readonly pPrChange?: ParagraphPropsChange;
  readonly styleId?: string;
  readonly justification?: Justification;
  readonly indent?: Indent;
  readonly spacing?: Spacing;
  readonly numbering?: NumberingRef;
  readonly outlineLevel?: number;
  readonly borders?: Borders;
  readonly shading?: Shading;
  readonly tabs?: readonly TabStop[];
  /** Keep this paragraph on the same page as the next. Honoured by pagination. */
  readonly keepNext?: Toggle;
  readonly keepLines?: Toggle;
  readonly pageBreakBefore?: Toggle;
  readonly widowControl?: Toggle;
  /** A `w:sectPr` inside `w:pPr` ends a section at this paragraph. */
  readonly sectPr?: SectionProperties;
  /** Run properties for the paragraph mark itself (`w:pPr/w:rPr`). */
  readonly markRunProps?: RunProps;
}

export interface Indent {
  /** L2: attributes we do not model, e.g. `w:firstLineChars`. */
  readonly xattrs?: XAttrs;
  /**
   * True when the source spelled the edges `w:left`/`w:right` rather than the
   * newer `w:start`/`w:end`. Both are legal and Word writes the legacy pair;
   * rewriting one as the other changes the file for no reason.
   */
  readonly legacyEdgeNames?: boolean;

  readonly start?: Measured<Twip>;
  readonly end?: Measured<Twip>;
  readonly firstLine?: Measured<Twip>;
  readonly hanging?: Measured<Twip>;
}

export interface Spacing {
  readonly xattrs?: XAttrs;

  readonly before?: Measured<Twip>;
  readonly after?: Measured<Twip>;
  readonly line?: Measured<Twip>;
  readonly lineRule?: 'auto' | 'exact' | 'atLeast';
  readonly beforeAutospacing?: boolean;
  readonly afterAutospacing?: boolean;
}

export interface TabStop {
  readonly position: Measured<Twip>;
  readonly alignment: 'left' | 'center' | 'right' | 'decimal' | 'bar' | 'clear' | 'start' | 'end';
  readonly leader?: 'none' | 'dot' | 'hyphen' | 'underscore' | 'heavy' | 'middleDot';
}

export interface NumberingRef {
  readonly xattrs?: XAttrs;

  readonly numId: string;
  readonly level: number;
}

/**
 * A tracked formatting change (`w:rPrChange`).
 *
 * Holds the run's properties *as they were before*, which is what makes a
 * formatting change rejectable: accepting drops the record and keeps what is
 * there now, rejecting puts these back. Word stores the old state rather than a
 * diff for the same reason — reverting has to be exact, not reconstructed.
 *
 * Sits inside `w:rPr` in the file, so it rides along with the properties it
 * describes and needs no separate index.
 */
export interface RunPropsChange {
  readonly revisionId: string;
  readonly author: string;
  readonly date?: string;
  /** The properties in force before the change. Absent means "none". */
  readonly rPr?: RunProps;
}

export interface RunProps extends PropsBase {
  /** `w:rPrChange` — this run's formatting was changed, tracked. */
  readonly rPrChange?: RunPropsChange;
  /**
   * `w:ins` / `w:del` inside `w:pPr/w:rPr` — the *paragraph mark* was inserted
   * or deleted.
   *
   * Only meaningful on a paragraph mark, which is why they sit here rather than
   * on `ParagraphProps`: the mark is modelled as `markRunProps`, an ordinary
   * `RunProps`, and this is where the file puts them.
   *
   * They are what makes adding or removing a *clause* a tracked change rather
   * than a silent one. Splitting a paragraph creates a new paragraph mark, and
   * rejecting that insertion has to join the two halves back together; deleting
   * one means the paragraph merges into the next when accepted. Without them,
   * pressing Enter in a tracked document produces a new clause that nobody
   * agreed to and nobody can refuse.
   */
  readonly markInserted?: Revision;
  readonly markDeleted?: Revision;
  readonly styleId?: string;
  readonly fonts?: RunFonts;
  readonly size?: Measured<HalfPoint>;
  readonly sizeCs?: Measured<HalfPoint>;
  readonly bold?: Toggle;
  readonly italic?: Toggle;
  readonly underline?: Underline;
  readonly strike?: Toggle;
  readonly doubleStrike?: Toggle;
  readonly color?: AttributedValue;
  readonly highlight?: string;
  readonly shading?: Shading;
  readonly verticalAlign?: 'baseline' | 'superscript' | 'subscript';
  readonly caps?: Toggle;
  readonly smallCaps?: Toggle;
  readonly spacing?: Measured<Twip>;
  readonly lang?: AttributedValue;
  readonly vanish?: Toggle;
  /** `w:noProof` — skip spelling and grammar check on this run. */
  readonly noProof?: Toggle;
}

export interface RunFonts {
  readonly xattrs?: XAttrs;

  readonly ascii?: string;
  readonly hAnsi?: string;
  readonly eastAsia?: string;
  readonly cs?: string;
  /** Theme font references (`w:asciiTheme` …) resolve against `theme1.xml`. */
  readonly asciiTheme?: string;
  readonly hAnsiTheme?: string;
}

/**
 * A simple `w:val` property that also carries attributes we do not model.
 *
 * `w:color` is the motivating case and it is not a corner case: Word attaches
 * `w:themeColor`/`w:themeTint`/`w:themeShade` to most coloured runs. Preserving
 * the whole element as opaque XML kept it byte-exact but left `color` unset, so
 * every coloured run in the document rendered black — losslessly wrong.
 */
export interface AttributedValue {
  readonly value: string;
  readonly xattrs?: XAttrs;
}

export interface Underline {
  readonly xattrs?: XAttrs;

  readonly style: string;
  readonly color?: string;
}

export interface Shading {
  readonly xattrs?: XAttrs;

  readonly pattern?: string;
  readonly fill?: string;
  readonly color?: string;
}

export interface BorderEdge {
  readonly xattrs?: XAttrs;

  readonly style: string;
  /** Border widths are eighths of a point, unlike almost everything else. */
  readonly size?: Measured<number>;
  readonly space?: Measured<number>;
  readonly color?: string;
}

export interface Borders {
  readonly top?: BorderEdge;
  readonly bottom?: BorderEdge;
  readonly start?: BorderEdge;
  readonly end?: BorderEdge;
  readonly insideH?: BorderEdge;
  readonly insideV?: BorderEdge;
  readonly between?: BorderEdge;
  /**
   * True when the source spelled the side edges `w:left`/`w:right` rather
   * than `w:start`/`w:end`. Both are legal — LibreOffice writes the modern
   * pair for table cell borders where Word tends to write the legacy one —
   * and rewriting one as the other on a model rebuild changes the file to say
   * the same thing differently. Mirrors `Indent.legacyEdgeNames`, which this
   * was missing for years before a real LibreOffice-produced table exposed
   * the gap.
   */
  readonly legacyEdgeNames?: boolean;
}

// ---------------------------------------------------------------------------
// Section properties — page geometry
// ---------------------------------------------------------------------------

export interface SectionProperties extends PropsBase {
  readonly pageSize?: PageSize;
  readonly pageMargins?: PageMargins;
  readonly type?: 'nextPage' | 'nextColumn' | 'continuous' | 'evenPage' | 'oddPage';
  readonly columns?: Columns;
  /** Header/footer references by type; resolved to parts via `relId`. */
  readonly headerRefs?: readonly HeaderFooterRef[];
  readonly footerRefs?: readonly HeaderFooterRef[];
  readonly titlePage?: Toggle;
  readonly pageNumbering?: { readonly start?: number; readonly format?: string };
  readonly lineNumbering?: RawNode;
}

export interface PageSize {
  readonly width?: Measured<Twip>;
  readonly height?: Measured<Twip>;
  readonly orientation?: 'portrait' | 'landscape';
  /** `w:code` (paper-tray code) and anything else on the element. */
  readonly xattrs?: XAttrs;
}

export interface PageMargins {
  // All optional. Requiring the full set meant a `w:pgMar` written without
  // `w:header`/`w:footer` — which real producers do emit — failed to build and
  // the whole element was silently dropped, taking the page margins with it.
  readonly top?: Measured<Twip>;
  readonly right?: Measured<Twip>;
  readonly bottom?: Measured<Twip>;
  readonly left?: Measured<Twip>;
  readonly header?: Measured<Twip>;
  readonly footer?: Measured<Twip>;
  readonly gutter?: Measured<Twip>;
  readonly xattrs?: XAttrs;
}

export interface Columns {
  readonly count?: number;
  readonly space?: Measured<Twip>;
  readonly equalWidth?: boolean;
  readonly separator?: boolean;
}

export interface HeaderFooterRef {
  readonly type: 'default' | 'first' | 'even';
  readonly relId: string;
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

export type StyleType = 'paragraph' | 'character' | 'table' | 'numbering';

export interface Style {
  readonly styleId: string;
  readonly type: StyleType;
  readonly name?: string;
  /** `w:basedOn`. The inheritance chain; cycles occur in real files. */
  readonly basedOn?: string;
  readonly next?: string;
  /** `w:link` pairs a paragraph style with its character style. */
  readonly link?: string;
  readonly isDefault?: boolean;
  readonly pPr?: ParagraphProps;
  readonly rPr?: RunProps;
  readonly tblPr?: TableProps;
  /**
   * `w:tblStylePr` children — a table style's conditional-formatting
   * overlays (header row, banding, first/last column, etc.). Only
   * meaningful when `type === 'table'`.
   */
  readonly tblStylePr?: readonly TableStyleOverlay[];
  readonly xattrs?: XAttrs;
  readonly rawProps?: readonly RawNode[];
}

/**
 * The style registry, plus `w:docDefaults`.
 *
 * Resolution order is explicit and inspectable — never "whatever the browser
 * does" — and runs:
 *   docDefaults → basedOn chain (outermost first) → paragraph style →
 *   character style → numbering level properties → direct formatting.
 */
export interface StyleRegistry {
  readonly docDefaults: {
    readonly pPr?: ParagraphProps;
    readonly rPr?: RunProps;
  };
  readonly styles: Readonly<Record<string, Style>>;
  readonly namespaces?: NamespaceMap;
  /** `w:latentStyles`, preserved wholesale. */
  readonly latentStyles?: RawNode;
}

// ---------------------------------------------------------------------------
// Numbering
// ---------------------------------------------------------------------------

export interface NumberingLevel {
  readonly level: number;
  readonly start?: number;
  readonly numFmt?: string;
  readonly lvlText?: string;
  readonly justification?: Justification;
  readonly pPr?: ParagraphProps;
  readonly rPr?: RunProps;
  /** `w:lvlRestart` — restart this level when a higher one increments. */
  readonly restart?: number;
  readonly isLegal?: boolean;
  readonly suffix?: 'tab' | 'space' | 'nothing';
  readonly xattrs?: XAttrs;
  readonly rawProps?: readonly RawNode[];
  /**
   * Source span `[start, end)` into the original `numbering.xml` text.
   * Absence is the signal that this level was edited or authored; the emitter
   * rebuilds from the model in that case.
   */
  readonly src?: readonly [number, number];
}


export interface AbstractNum {
  readonly abstractNumId: string;
  readonly multiLevelType?: string;
  readonly levels: Readonly<Record<number, NumberingLevel>>;
  readonly numStyleLink?: string;
  readonly styleLink?: string;
  readonly xattrs?: XAttrs;
  readonly rawProps?: readonly RawNode[];
  /**
   * Source span `[start, end)` into the original `numbering.xml` text.
   * Cleared on any edit so the emitter rebuilds only what changed.
   */
  readonly src?: readonly [number, number];
}


/**
 * A concrete `w:num`, which points at an abstract definition and may override
 * individual levels. Two paragraphs sharing an abstract definition but different
 * `numId`s number independently — which is exactly how numbered clauses in
 * contracts restart, so the override table is load-bearing, not a detail.
 */
export interface NumInstance {
  readonly numId: string;
  readonly abstractNumId: string;
  readonly levelOverrides: Readonly<Record<number, NumberingLevel>>;
  readonly startOverrides: Readonly<Record<number, number>>;
  readonly xattrs?: XAttrs;
  readonly rawProps?: readonly RawNode[];
  /**
   * Source span `[start, end)` into the original `numbering.xml` text.
   * Cleared on any edit so the emitter rebuilds only what changed.
   */
  readonly src?: readonly [number, number];
}


export interface NumberingRegistry {
  readonly abstractNumOrder?: readonly string[];
  readonly numOrder?: readonly string[];
  readonly abstractNums: Readonly<Record<string, AbstractNum>>;
  readonly nums: Readonly<Record<string, NumInstance>>;
  readonly namespaces?: NamespaceMap;
  readonly rawProps?: readonly RawNode[];
  /**
   * The original `numbering.xml` source text, captured at import time.
   * Required for slice-based re-emission of unedited definitions.
   * Absent on a freshly-authored registry that was never imported.
   */
  readonly source?: string;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export interface SettingsPart {
  readonly namespaces?: NamespaceMap;
  /** True when `w:trackChanges` is on, so edits are recorded as revisions. */
  readonly trackChanges?: boolean;
  readonly defaultTabStop?: Measured<Twip>;
  readonly evenAndOddHeaders?: boolean;
  /** `w:rsid*` values and everything else, preserved verbatim. */
  readonly rawProps?: readonly RawNode[];
}

// ---------------------------------------------------------------------------
// Discriminated-union helpers
// ---------------------------------------------------------------------------

export type AnyNode =
  | DocumentPart
  | Body
  | HeaderFooterPart
  | BlockNode
  | InlineNode
  | RunContent
  | TableRow
  | TableCell;

export const isParagraph = (n: { readonly kind: string }): n is Paragraph =>
  n.kind === 'paragraph';
export const isTable = (n: { readonly kind: string }): n is Table => n.kind === 'table';
export const isRun = (n: { readonly kind: string }): n is Run => n.kind === 'run';
export const isTextContent = (n: { readonly kind: string }): n is TextContent =>
  n.kind === 'text';
