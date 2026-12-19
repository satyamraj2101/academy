/**
 * Serialise the AST back to WordprocessingML.
 *
 * Two modes, and the distinction is the whole point of the Phase 0 spike:
 *
 *   preferSource: true   (production) A node whose subtree nobody edited is
 *                        re-emitted by slicing its original source bytes. Output
 *                        is byte-identical wherever nothing changed, so the
 *                        lossless guarantee costs nothing and risks nothing.
 *
 *   preferSource: false  (measurement) Source spans are ignored and every node
 *                        is rebuilt from the model. This is the honest test of
 *                        whether the AST actually captured the document, because
 *                        under source-slicing an *empty* AST would still round-
 *                        trip perfectly and tell us nothing.
 *
 * Running the corpus in the second mode is what converts "we believe the model
 * is complete" into a number.
 */

import {
  emitMeasure,
  emitToggle,
  type BlockNode,
  type Body,
  type Borders,
  type CellMargins,
  type BorderEdge,
  type ContentControlBlock,
  type FloatingTableProps,
  type InlineNode,
  type Paragraph,
  type ParagraphProps,
  type RawNode,
  type Revision,
  type Run,
  type RunContent,
  type RunProps,
  type SdtProperties,
  type SectionProperties,
  type Shading,
  type Table,
  type TableCell,
  type TableCellProps,
  type TableProps,
  type TableRow,
  type TblLook,
  type TableRowProps,
  type TableRowPropsChange,
  type TableCellPropsChange,
  type TableWidth,
  type Toggle,
  type XAttrs,
} from '@agmx/ooxml-model';

import { encodeAttrValue, encodeText } from './splice.js';

export interface EmitOptions {
  /** The original part text, required when slicing unedited subtrees. */
  readonly source?: string;
  /**
   * Slice unedited subtrees from `source` instead of rebuilding them.
   * Defaults to true when `source` is supplied.
   */
  readonly preferSource?: boolean;
  /** Namespace prefix for the main WordprocessingML namespace. */
  readonly prefix?: string;
}

export interface Ctx {
  readonly source: string | undefined;
  readonly preferSource: boolean;
  readonly w: string;
}

export function ctxOf(o: EmitOptions): Ctx {
  return {
    source: o.source,
    preferSource: o.preferSource ?? o.source !== undefined,
    w: o.prefix ?? 'w',
  };
}

/** Node types that carry an id and possibly a source span. */
interface Sliceable {
  readonly id: string;
  readonly src?: readonly [number, number];
}

/**
 * Try to re-emit a node verbatim from source.
 *
 * Returns null when rebuilding is required: no source available, or no recorded
 * span. **Absence of a span is the one and only signal that a node was edited.**
 *
 * There was briefly a second one — a `dirty` set of edited node ids on
 * `EmitOptions` — which nothing ever passed. Two mechanisms for one decision
 * drift apart the moment only one of them is maintained, and the surviving edit
 * silently slices stale bytes. `@agmx/pm-schema`'s `invalidateSrc` clears spans
 * on the changed path, so the AST carries its own edit state and there is
 * nothing to keep in step.
 */
function trySlice(ctx: Ctx, node: Sliceable): string | null {
  if (!ctx.preferSource || ctx.source === undefined) return null;
  if (node.src === undefined) return null;
  return ctx.source.slice(node.src[0], node.src[1]);
}

// ---------------------------------------------------------------------------
// Element construction
// ---------------------------------------------------------------------------

interface Attr {
  readonly name: string;
  readonly value: string;
}

export const attr = (name: string, value: string | undefined | null): Attr[] =>
  value === undefined || value === null ? [] : [{ name, value }];

/** Emit `w:val` for the extremely common single-attribute property element. */
export const valAttr = (ctx: Ctx, value: string | undefined): Attr[] => attr(`${ctx.w}:val`, value);

/**
 * Emit an on/off property's `w:val`.
 *
 * Writes back the spelling that arrived. Collapsing `w:val="false"` to
 * `w:val="0"`, or dropping `w:val="1"` because presence already means on, are
 * both semantically correct and both rewrite the file to say the same thing
 * differently — which the differ then reports, on every run, forever.
 */
export const onOff = (ctx: Ctx, t: Toggle | undefined): Attr[] => {
  const v = emitToggle(t);
  return v === null ? [] : [{ name: `${ctx.w}:val`, value: v }];
};

export function el(name: string, attrs: readonly Attr[], children?: string): string {
  const a = attrs.map((x) => ` ${x.name}="${encodeAttrValue(x.value, '"')}"`).join('');
  return children === undefined || children === '' ? `<${name}${a}/>` : `<${name}${a}>${children}</${name}>`;
}

/** Append L2-preserved attributes after the modelled ones. */
export const withExtra = (attrs: Attr[], xattrs: XAttrs | undefined): Attr[] => {
  if (xattrs === undefined) return attrs;
  for (const [name, value] of Object.entries(xattrs)) attrs.push({ name, value });
  return attrs;
};

export const emitRawNode = (node: RawNode): string => node.xml;

export const rawXml = (nodes: readonly RawNode[] | undefined): string =>
  nodes === undefined ? '' : nodes.map((r) => r.xml).join('');

// ---------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------

export function emitBody(body: Body, options: EmitOptions = {}): string {
  const ctx = ctxOf(options);
  const sliced = trySlice(ctx, body);
  if (sliced !== null) return sliced;

  const children = body.children.map((b) => emitBlock(ctx, b)).join('');
  const sect = body.sectPr === undefined ? '' : emitSectPr(ctx, body.sectPr);
  return el(`${ctx.w}:body`, withExtra([], body.xattrs), children + sect);
}

function emitBlock(ctx: Ctx, node: BlockNode): string {
  switch (node.kind) {
    case 'paragraph':
      return emitParagraph(ctx, node);
    case 'table':
      return emitTable(ctx, node);
    case 'contentControlBlock':
      return emitContentControlBlock(ctx, node);
    case 'rawBlock':
      return trySlice(ctx, node) ?? node.raw.xml;
  }
}

/**
 * `w:sdtPr` — replays `children` verbatim and in source order. The parsed
 * `sdtId`/`tag`/`alias`/`dataBinding` on `SdtProperties` are read views over
 * those same children, not separate storage, so there is nothing to keep in
 * sync and no schema order to get wrong.
 */
function emitSdtProps(ctx: Ctx, sdtPr: SdtProperties): string {
  return el(`${ctx.w}:sdtPr`, [], sdtPr.children.map((c) => c.xml).join(''));
}

function emitContentControlBlock(ctx: Ctx, node: ContentControlBlock): string {
  const sliced = trySlice(ctx, node);
  if (sliced !== null) return sliced;

  const sdtPr = node.sdtPr === undefined ? '' : emitSdtProps(ctx, node.sdtPr);
  const sdtEndPr = node.sdtEndPr === undefined ? '' : node.sdtEndPr.xml;
  const content = node.children.map((c) => emitBlock(ctx, c)).join('');
  return el(
    `${ctx.w}:sdt`,
    withExtra([], node.xattrs),
    `${sdtPr}${sdtEndPr}${el(`${ctx.w}:sdtContent`, [], content)}`,
  );
}

function emitParagraph(ctx: Ctx, p: Paragraph): string {
  const sliced = trySlice(ctx, p);
  if (sliced !== null) return sliced;

  const pPr = p.pPr === undefined ? '' : emitParagraphProps(ctx, p.pPr);
  const kids = p.children.map((c) => emitInline(ctx, c));

  // `w:pPr` normally leads, but restore it to wherever the source had it -
  // some producers place range markers ahead of it and Word accepts that.
  const at = Math.min(p.pPrOffset ?? 0, kids.length);
  const inner = [...kids.slice(0, at), pPr, ...kids.slice(at)].join('');
  return el(`${ctx.w}:p`, withExtra([], p.xattrs), inner);
}

/**
 * `w:pPr` children in schema order.
 *
 * ECMA-376 defines a strict sequence for these, and Word rejects a document that
 * gets it wrong — this is one of the more reliable ways to earn a repair prompt.
 * Modelled properties are emitted in the canonical order below; opaque L3
 * properties follow.
 *
 * Known limitation, measured rather than hidden: a preserved property's original
 * position *among* the modelled ones is not recorded, so rebuilding a `pPr`
 * moves it to the end. This is invisible in production, where an unedited `pPr`
 * slices from source, and it is exactly what the strict-mode corpus run exists
 * to quantify.
 */
export function emitParagraphProps(ctx: Ctx, pPr: ParagraphProps): string {
  const w = ctx.w;
  const parts: string[] = [];

  if (pPr.styleId !== undefined) parts.push(el(`${w}:pStyle`, valAttr(ctx, pPr.styleId)));
  if (pPr.keepNext !== undefined) parts.push(el(`${w}:keepNext`, onOff(ctx, pPr.keepNext)));
  if (pPr.keepLines !== undefined) parts.push(el(`${w}:keepLines`, onOff(ctx, pPr.keepLines)));
  if (pPr.pageBreakBefore !== undefined) {
    parts.push(el(`${w}:pageBreakBefore`, onOff(ctx, pPr.pageBreakBefore)));
  }
  if (pPr.widowControl !== undefined) {
    parts.push(el(`${w}:widowControl`, onOff(ctx, pPr.widowControl)));
  }
  if (pPr.numbering !== undefined) {
    parts.push(
      el(
        `${w}:numPr`,
        [],
        el(`${w}:ilvl`, valAttr(ctx, String(pPr.numbering.level))) +
          el(`${w}:numId`, valAttr(ctx, pPr.numbering.numId)),
      ),
    );
  }
  if (pPr.borders !== undefined) parts.push(emitBorders(ctx, `${w}:pBdr`, pPr.borders));
  if (pPr.shading !== undefined) parts.push(emitShading(ctx, pPr.shading));
  if (pPr.spacing !== undefined) {
    const s = pPr.spacing;
    parts.push(
      el(
        `${w}:spacing`,
        withExtra(
          [
            ...attr(`${w}:before`, emitMeasure(s.before)),
            ...attr(`${w}:after`, emitMeasure(s.after)),
            ...attr(`${w}:line`, emitMeasure(s.line)),
            ...attr(`${w}:lineRule`, s.lineRule),
          ],
          s.xattrs,
        ),
      ),
    );
  }
  if (pPr.indent !== undefined) {
    const i = pPr.indent;
    // Write back the spelling the source used. Word emits w:left/w:right, and
    // silently upgrading them to w:start/w:end changes the file to say the same
    // thing in different words.
    const startName = i.legacyEdgeNames === true ? 'left' : 'start';
    const endName = i.legacyEdgeNames === true ? 'right' : 'end';
    parts.push(
      el(
        `${w}:ind`,
        withExtra(
          [
            ...attr(`${w}:${startName}`, emitMeasure(i.start)),
            ...attr(`${w}:${endName}`, emitMeasure(i.end)),
            ...attr(`${w}:firstLine`, emitMeasure(i.firstLine)),
            ...attr(`${w}:hanging`, emitMeasure(i.hanging)),
          ],
          i.xattrs,
        ),
      ),
    );
  }
  if (pPr.justification !== undefined) parts.push(el(`${w}:jc`, valAttr(ctx, pPr.justification)));
  if (pPr.outlineLevel !== undefined) {
    parts.push(el(`${w}:outlineLvl`, valAttr(ctx, String(pPr.outlineLevel))));
  }

  parts.push(rawXml(pPr.rawProps));

  // rPr and sectPr close the sequence, in that order.
  if (pPr.markRunProps !== undefined) parts.push(emitRunProps(ctx, pPr.markRunProps));
  if (pPr.sectPr !== undefined) parts.push(emitSectPr(ctx, pPr.sectPr));

  // `w:pPrChange` is last in the schema, after even `w:sectPr`.
  //
  // The nested `w:pPr` is emitted through this same function, then stripped of
  // the two things the schema forbids inside it: another `w:pPrChange`, and the
  // paragraph mark's `w:rPr`. Building it from the model and removing what
  // cannot appear is safer than trusting the model never to hold them — this is
  // the one place in the emitter where the same element means something
  // different depending on where it sits.
  if (pPr.pPrChange !== undefined) {
    const c = pPr.pPrChange;
    let inner = '';
    if (c.pPr !== undefined) {
      const { pPrChange: _nested, markRunProps: _mark, ...allowed } = c.pPr;
      inner = emitParagraphProps(ctx, allowed);
    }
    parts.push(
      el(
        `${w}:pPrChange`,
        [
          ...attr(`${w}:id`, c.revisionId),
          ...attr(`${w}:author`, c.author),
          ...attr(`${w}:date`, c.date),
        ],
        inner,
      ),
    );
  }

  return el(`${w}:pPr`, withExtra([], pPr.xattrs), parts.join(''));
}

// ---------------------------------------------------------------------------
// Inline
// ---------------------------------------------------------------------------

function emitInline(ctx: Ctx, node: InlineNode): string {
  const w = ctx.w;
  const sliced = trySlice(ctx, node);
  if (sliced !== null) return sliced;

  switch (node.kind) {
    case 'run':
      return emitRun(ctx, node);
    case 'hyperlink':
      return el(
        `${w}:hyperlink`,
        withExtra(
          [
            ...attr('r:id', node.relId),
            ...attr(`${w}:anchor`, node.anchor),
            ...attr(`${w}:tooltip`, node.tooltip),
          ],
          node.xattrs,
        ),
        node.children.map((c) => emitInline(ctx, c)).join(''),
      );
    case 'bookmarkStart':
      return el(`${w}:bookmarkStart`, [
        { name: `${w}:id`, value: node.bookmarkId },
        { name: `${w}:name`, value: node.name },
      ]);
    case 'bookmarkEnd':
      return el(`${w}:bookmarkEnd`, [{ name: `${w}:id`, value: node.bookmarkId }]);
    case 'commentRangeStart':
      return el(`${w}:commentRangeStart`, [{ name: `${w}:id`, value: node.commentId }]);
    case 'commentRangeEnd':
      return el(`${w}:commentRangeEnd`, [{ name: `${w}:id`, value: node.commentId }]);
    case 'ins':
    case 'del':
      return el(
        `${w}:${node.kind}`,
        [
          { name: `${w}:id`, value: node.revisionId },
          { name: `${w}:author`, value: node.author },
          ...attr(`${w}:date`, node.date),
        ],
        node.children.map((c) => emitInline(ctx, c)).join(''),
      );
    case 'fieldSimple':
      return el(
        `${w}:fldSimple`,
        withExtra(
          [
            { name: `${w}:instr`, value: node.instruction },
            ...(node.dirty === true ? [{ name: `${w}:dirty`, value: '1' }] : []),
          ],
          node.xattrs,
        ),
        node.children.map((c) => emitInline(ctx, c)).join(''),
      );
    case 'contentControlInline': {
      // sdtEndPr is unparsed raw XML, re-emitted verbatim. sdtPr's children
      // replay in source order via emitSdtProps — see its comment for why
      // that is exact without assuming a schema order.
      //
      // Order is sdtPr, sdtEndPr, THEN sdtContent — verified against Word's
      // own output (`corpus/sdt/`, HANDOFF.md §7.53), not assumed. Emitting
      // sdtEndPr after sdtContent, as this once did, round-tripped every real
      // corpus file only because none of them carried one; the fixtures are
      // what exposed it.
      //
      // Known gap, unverified against any real file: a control with NO
      // sdtContent element at all (legal but unusual - most producers emit an
      // empty one rather than omitting it) rebuilds WITH an empty <w:sdtContent/>
      // in strict/model-rebuild mode. Production export is unaffected, since an
      // untouched control slices its original bytes verbatim via trySlice above
      // and never reaches this branch.
      const sdtPr = node.sdtPr === undefined ? '' : emitSdtProps(ctx, node.sdtPr);
      const sdtEndPr = node.sdtEndPr === undefined ? '' : node.sdtEndPr.xml;
      const content = node.children.map((c) => emitInline(ctx, c)).join('');
      return el(
        `${w}:sdt`,
        withExtra([], node.xattrs),
        `${sdtPr}${sdtEndPr}${el(`${w}:sdtContent`, [], content)}`,
      );
    }
    case 'rawInline':
      return node.raw.xml;
  }
}

function emitRun(ctx: Ctx, run: Run): string {
  const rPr = run.rPr === undefined ? '' : emitRunProps(ctx, run.rPr);
  const children = run.children.map((c) => emitRunContent(ctx, c)).join('');
  return el(`${ctx.w}:r`, withExtra([], run.xattrs), rPr + children);
}

function emitRunContent(ctx: Ctx, node: RunContent): string {
  const w = ctx.w;
  const sliced = trySlice(ctx, node);
  if (sliced !== null) return sliced;

  switch (node.kind) {
    case 'text': {
      // `w:delText` carries the text a tracked deletion removed; emitting it as
      // `w:t` would silently accept the deletion.
      const name = node.deleted === true ? `${w}:delText` : `${w}:t`;
      const attrs = node.preserveSpace === true ? [{ name: 'xml:space', value: 'preserve' }] : [];
      // An empty text element must still be emitted with explicit tags: <w:t/>
      // and <w:t></w:t> differ to some consumers, and the source form is the
      // safer default.
      const body = encodeText(node.text);
      return `<${name}${attrs.map((a) => ` ${a.name}="${a.value}"`).join('')}>${body}</${name}>`;
    }
    case 'break':
      return el(`${w}:br`, [...attr(`${w}:type`, node.breakType), ...attr(`${w}:clear`, node.clear)]);
    case 'tab':
      return el(`${w}:tab`, []);
    case 'fieldChar':
      return el(`${w}:fldChar`, [
        { name: `${w}:fldCharType`, value: node.charType },
        ...(node.dirty === true ? [{ name: `${w}:dirty`, value: '1' }] : []),
      ]);
    case 'instrText': {
      // Instruction text is content like any other run text — it has to survive
      // export verbatim even though it never renders.
      const name = node.deleted === true ? `${w}:delInstrText` : `${w}:instrText`;
      const attrs = node.preserveSpace === true ? ' xml:space="preserve"' : '';
      return `<${name}${attrs}>${encodeText(node.text)}</${name}>`;
    }
    case 'commentReference':
      return el(`${w}:commentReference`, [{ name: `${w}:id`, value: node.commentId }]);
    case 'footnoteReference':
      return el(`${w}:footnoteReference`, [{ name: `${w}:id`, value: node.footnoteId }]);
    case 'endnoteReference':
      return el(`${w}:endnoteReference`, [{ name: `${w}:id`, value: node.endnoteId }]);
    case 'drawing':
      return node.raw.xml;
    case 'oleObject':
      // Only size and ProgID are lifted out for the placeholder render — the
      // real payload (embedded object plus its EMF preview) is never
      // reconstructed from the model, so export always re-emits it verbatim.
      return node.raw.xml;
    case 'rawRunContent':
      return node.raw.xml;
  }
}

/** A `CT_TrackChange` element: just `w:id`/`w:author`/`w:date`. */
function emitTrackChange(ctx: Ctx, name: string, revision: Revision): string {
  const w = ctx.w;
  return el(name, [
    { name: `${w}:id`, value: revision.revisionId },
    { name: `${w}:author`, value: revision.author },
    ...(revision.date === undefined ? [] : [{ name: `${w}:date`, value: revision.date }]),
  ]);
}

/** `w:rPr` children in ECMA-376 sequence order. */
export function emitRunProps(ctx: Ctx, rPr: RunProps): string {
  const w = ctx.w;
  const parts: string[] = [];

  // `w:ins`/`w:del` lead `w:rPr` in the schema, and on a paragraph mark they
  // are the record that a clause was added or removed.
  for (const [name, revision] of [
    [`${w}:ins`, rPr.markInserted],
    [`${w}:del`, rPr.markDeleted],
  ] as const) {
    if (revision === undefined) continue;
    parts.push(emitTrackChange(ctx, name, revision));
  }

  if (rPr.styleId !== undefined) parts.push(el(`${w}:rStyle`, valAttr(ctx, rPr.styleId)));
  if (rPr.fonts !== undefined) {
    const f = rPr.fonts;
    parts.push(
      el(
        `${w}:rFonts`,
        withExtra(
          [
            ...attr(`${w}:ascii`, f.ascii),
            ...attr(`${w}:hAnsi`, f.hAnsi),
            ...attr(`${w}:eastAsia`, f.eastAsia),
            ...attr(`${w}:cs`, f.cs),
            ...attr(`${w}:asciiTheme`, f.asciiTheme),
            ...attr(`${w}:hAnsiTheme`, f.hAnsiTheme),
          ],
          f.xattrs,
        ),
      ),
    );
  }
  if (rPr.bold !== undefined) parts.push(el(`${w}:b`, onOff(ctx, rPr.bold)));
  if (rPr.italic !== undefined) parts.push(el(`${w}:i`, onOff(ctx, rPr.italic)));
  if (rPr.caps !== undefined) parts.push(el(`${w}:caps`, onOff(ctx, rPr.caps)));
  if (rPr.smallCaps !== undefined) parts.push(el(`${w}:smallCaps`, onOff(ctx, rPr.smallCaps)));
  if (rPr.strike !== undefined) parts.push(el(`${w}:strike`, onOff(ctx, rPr.strike)));
  if (rPr.doubleStrike !== undefined) parts.push(el(`${w}:dstrike`, onOff(ctx, rPr.doubleStrike)));
  // w:noProof precedes w:vanish in the CT_RPr sequence.
  if (rPr.noProof !== undefined) parts.push(el(`${w}:noProof`, onOff(ctx, rPr.noProof)));
  if (rPr.vanish !== undefined) parts.push(el(`${w}:vanish`, onOff(ctx, rPr.vanish)));
  if (rPr.color !== undefined) {
    parts.push(el(`${w}:color`, withExtra(valAttr(ctx, rPr.color.value), rPr.color.xattrs)));
  }
  if (rPr.spacing !== undefined) {
    parts.push(el(`${w}:spacing`, attr(`${w}:val`, emitMeasure(rPr.spacing))));
  }
  if (rPr.size !== undefined) parts.push(el(`${w}:sz`, attr(`${w}:val`, emitMeasure(rPr.size))));
  if (rPr.sizeCs !== undefined) parts.push(el(`${w}:szCs`, attr(`${w}:val`, emitMeasure(rPr.sizeCs))));
  if (rPr.highlight !== undefined) parts.push(el(`${w}:highlight`, valAttr(ctx, rPr.highlight)));
  if (rPr.underline !== undefined) {
    parts.push(
      el(
        `${w}:u`,
        withExtra(
          [...valAttr(ctx, rPr.underline.style), ...attr(`${w}:color`, rPr.underline.color)],
          rPr.underline.xattrs,
        ),
      ),
    );
  }
  if (rPr.shading !== undefined) parts.push(emitShading(ctx, rPr.shading));
  if (rPr.verticalAlign !== undefined) {
    parts.push(el(`${w}:vertAlign`, valAttr(ctx, rPr.verticalAlign)));
  }
  if (rPr.lang !== undefined) {
    const langVal = rPr.lang.value === '' ? undefined : rPr.lang.value;
    parts.push(el(`${w}:lang`, withExtra(valAttr(ctx, langVal), rPr.lang.xattrs)));
  }

  parts.push(rawXml(rPr.rawProps));

  // Last, because the schema puts `w:rPrChange` at the end of `w:rPr` — and it
  // nests a full `w:rPr` of its own, the properties as they were before.
  if (rPr.rPrChange !== undefined) {
    const change = rPr.rPrChange;
    parts.push(
      el(
        `${w}:rPrChange`,
        [
          { name: `${w}:id`, value: change.revisionId },
          { name: `${w}:author`, value: change.author },
          ...(change.date === undefined ? [] : [{ name: `${w}:date`, value: change.date }]),
        ],
        change.rPr === undefined ? '' : emitRunProps(ctx, change.rPr),
      ),
    );
  }

  return el(`${w}:rPr`, withExtra([], rPr.xattrs), parts.join(''));
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

function emitTable(ctx: Ctx, t: Table): string {
  const w = ctx.w;
  const sliced = trySlice(ctx, t);
  if (sliced !== null) return sliced;

  const tblPr = t.tblPr === undefined ? '' : emitTableProps(ctx, t.tblPr);
  const grid =
    t.grid.length === 0
      ? ''
      : el(
          `${w}:tblGrid`,
          [],
          t.grid.map((g) => el(`${w}:gridCol`, attr(`${w}:w`, emitMeasure(g)))).join(''),
        );
  const rows = t.rows.map((r) => emitTableRow(ctx, r)).join('');
  return el(`${w}:tbl`, withExtra([], t.xattrs), tblPr + grid + rawXml(t.rawChildren) + rows);
}

function emitTableProps(ctx: Ctx, p: TableProps): string {
  const w = ctx.w;
  const parts: string[] = [];
  if (p.styleId !== undefined) parts.push(el(`${w}:tblStyle`, valAttr(ctx, p.styleId)));
  if (p.floating !== undefined) parts.push(emitFloatingTableProps(ctx, p.floating));
  if (p.width !== undefined) parts.push(emitTableWidth(ctx, `${w}:tblW`, p.width));
  if (p.justification !== undefined) parts.push(el(`${w}:jc`, valAttr(ctx, p.justification)));
  if (p.indent !== undefined) {
    parts.push(
      el(`${w}:tblInd`, [
        ...attr(`${w}:w`, emitMeasure(p.indent)),
        { name: `${w}:type`, value: 'dxa' },
      ]),
    );
  }
  if (p.borders !== undefined) parts.push(emitBorders(ctx, `${w}:tblBorders`, p.borders));
  if (p.shading !== undefined) parts.push(emitShading(ctx, p.shading));
  if (p.layout !== undefined) {
    parts.push(el(`${w}:tblLayout`, [{ name: `${w}:type`, value: p.layout }]));
  }
  if (p.cellMargins !== undefined) parts.push(emitCellMargins(ctx, `${w}:tblCellMar`, p.cellMargins));
  if (p.tblLook !== undefined) parts.push(emitTblLook(ctx, p.tblLook));
  if (p.rowBandSize !== undefined) {
    parts.push(el(`${w}:tblStyleRowBandSize`, valAttr(ctx, String(p.rowBandSize))));
  }
  if (p.colBandSize !== undefined) {
    parts.push(el(`${w}:tblStyleColBandSize`, valAttr(ctx, String(p.colBandSize))));
  }
  parts.push(rawXml(p.rawProps));
  return el(`${w}:tblPr`, withExtra([], p.xattrs), parts.join(''));
}

/**
 * `w:tblLook` — writes both the six named boolean attributes and the legacy
 * `w:val` bitmask, matching what modern producers (including Word) write
 * redundantly. `importTblLook` (`ooxml-parse`) decodes either form into the
 * same six concrete booleans and prefers the named attributes when both are
 * present, so recomputing the bitmask from them here is lossless — this is
 * not a second, independently-tracked source of truth, just the same six
 * bits written in both spellings, same as the file that arrived.
 */
function emitTblLook(ctx: Ctx, look: TblLook): string {
  const w = ctx.w;
  const bit = (v: boolean | undefined): string => (v === true ? '1' : '0');
  const bitmask =
    (look.firstRow === true ? 0x0020 : 0) |
    (look.lastRow === true ? 0x0040 : 0) |
    (look.firstColumn === true ? 0x0080 : 0) |
    (look.lastColumn === true ? 0x0100 : 0) |
    (look.noHBand === true ? 0x0200 : 0) |
    (look.noVBand === true ? 0x0400 : 0);
  return el(`${w}:tblLook`, [
    { name: `${w}:firstRow`, value: bit(look.firstRow) },
    { name: `${w}:lastRow`, value: bit(look.lastRow) },
    { name: `${w}:firstColumn`, value: bit(look.firstColumn) },
    { name: `${w}:lastColumn`, value: bit(look.lastColumn) },
    { name: `${w}:noHBand`, value: bit(look.noHBand) },
    { name: `${w}:noVBand`, value: bit(look.noVBand) },
    { name: `${w}:val`, value: bitmask.toString(16).toUpperCase().padStart(4, '0') },
  ]);
}

function emitFloatingTableProps(ctx: Ctx, f: FloatingTableProps): string {
  const w = ctx.w;
  return el(`${w}:tblpPr`, [
    ...attr(`${w}:horzAnchor`, f.horzAnchor),
    ...attr(`${w}:vertAnchor`, f.vertAnchor),
    ...attr(`${w}:tblpXSpec`, f.tblpXSpec),
    ...attr(`${w}:tblpX`, emitMeasure(f.tblpX)),
    ...attr(`${w}:tblpYSpec`, f.tblpYSpec),
    ...attr(`${w}:tblpY`, emitMeasure(f.tblpY)),
    ...attr(`${w}:leftFromText`, emitMeasure(f.leftFromText)),
    ...attr(`${w}:rightFromText`, emitMeasure(f.rightFromText)),
    ...attr(`${w}:topFromText`, emitMeasure(f.topFromText)),
    ...attr(`${w}:bottomFromText`, emitMeasure(f.bottomFromText)),
  ]);
}

function emitTableWidth(ctx: Ctx, name: string, tw: TableWidth): string {
  const w = ctx.w;
  const value = tw.type === 'pct' ? emitMeasure(tw.pct) : emitMeasure(tw.dxa);
  return el(name, [
    ...attr(`${w}:w`, value ?? '0'),
    { name: `${w}:type`, value: tw.type },
  ]);
}

function emitTableRow(ctx: Ctx, r: TableRow): string {
  const sliced = trySlice(ctx, r);
  if (sliced !== null) return sliced;
  const trPr = r.trPr === undefined ? '' : emitTableRowProps(ctx, r.trPr);
  return el(
    `${ctx.w}:tr`,
    withExtra([], r.xattrs),
    trPr + rawXml(r.rawChildren) + r.cells.map((c) => emitTableCell(ctx, c)).join(''),
  );
}

/** A props object without its own change record, which may not nest. */
function stripChange<T extends object>(props: T, key: 'trPrChange' | 'tcPrChange'): T {
  if (!(key in props)) return props;
  const { [key]: _nested, ...rest } = props as Record<string, unknown>;
  return rest as T;
}

/**
 * A `*PrChange` element: the track-change attributes, wrapping the properties
 * as they were before. `inner` is already-emitted markup, or undefined for a
 * change from no properties at all.
 */
function emitPropsChange(
  ctx: Ctx,
  name: string,
  change: TableRowPropsChange | TableCellPropsChange,
  inner: string | undefined,
): string {
  const w = ctx.w;
  return el(
    name,
    [
      { name: `${w}:id`, value: change.revisionId },
      { name: `${w}:author`, value: change.author },
      ...(change.date === undefined ? [] : [{ name: `${w}:date`, value: change.date }]),
    ],
    inner ?? '',
  );
}

function emitTableRowProps(ctx: Ctx, p: TableRowProps): string {
  const w = ctx.w;
  const parts: string[] = [];
  // `w:ins`/`w:del` lead `w:trPr`, the same position they lead `w:rPr` from —
  // the whole row was inserted or deleted, tracked.
  if (p.rowInserted !== undefined) parts.push(emitTrackChange(ctx, `${w}:ins`, p.rowInserted));
  if (p.rowDeleted !== undefined) parts.push(emitTrackChange(ctx, `${w}:del`, p.rowDeleted));
  if (p.cantSplit !== undefined) parts.push(el(`${w}:cantSplit`, onOff(ctx, p.cantSplit)));
  if (p.height !== undefined) {
    parts.push(
      el(`${w}:trHeight`, [
        ...attr(`${w}:val`, emitMeasure(p.height.value)),
        ...attr(`${w}:hRule`, p.height.rule),
      ]),
    );
  }
  if (p.isHeader !== undefined) parts.push(el(`${w}:tblHeader`, onOff(ctx, p.isHeader)));
  parts.push(rawXml(p.rawProps));
  // `w:trPrChange` closes the sequence. Its recorded `w:trPr` is built through
  // this same function and then stripped of a nested change, which the schema
  // forbids — enforced here rather than trusted of the model.
  if (p.trPrChange !== undefined) {
    parts.push(emitPropsChange(ctx, `${w}:trPrChange`, p.trPrChange,
      p.trPrChange.trPr === undefined ? undefined : emitTableRowProps(ctx, stripChange(p.trPrChange.trPr, 'trPrChange'))));
  }
  return el(`${w}:trPr`, [], parts.join(''));
}

function emitTableCell(ctx: Ctx, c: TableCell): string {
  const sliced = trySlice(ctx, c);
  if (sliced !== null) return sliced;
  const tcPr = c.tcPr === undefined ? '' : emitTableCellProps(ctx, c.tcPr);
  return el(
    `${ctx.w}:tc`,
    withExtra([], c.xattrs),
    tcPr + c.children.map((b) => emitBlock(ctx, b)).join(''),
  );
}

function emitTableCellProps(ctx: Ctx, p: TableCellProps): string {
  const w = ctx.w;
  const parts: string[] = [];
  if (p.cellInserted !== undefined) parts.push(emitTrackChange(ctx, `${w}:cellIns`, p.cellInserted));
  if (p.cellDeleted !== undefined) parts.push(emitTrackChange(ctx, `${w}:cellDel`, p.cellDeleted));
  if (p.width !== undefined) parts.push(emitTableWidth(ctx, `${w}:tcW`, p.width));
  if (p.gridSpan !== undefined) parts.push(el(`${w}:gridSpan`, valAttr(ctx, String(p.gridSpan))));
  // A continuing vMerge is written with no w:val; writing val="continue"
  // is legal but differs from what Word emits.
  if (p.hMerge !== undefined) {
    parts.push(el(`${w}:hMerge`, p.hMerge === 'restart' ? valAttr(ctx, 'restart') : []));
  }
  if (p.vMerge !== undefined) {
    parts.push(el(`${w}:vMerge`, p.vMerge === 'restart' ? valAttr(ctx, 'restart') : []));
  }
  if (p.borders !== undefined) parts.push(emitBorders(ctx, `${w}:tcBorders`, p.borders));
  if (p.shading !== undefined) parts.push(emitShading(ctx, p.shading));
  if (p.margins !== undefined) parts.push(emitCellMargins(ctx, `${w}:tcMar`, p.margins));
  if (p.textDirection !== undefined) {
    parts.push(el(`${w}:textDirection`, valAttr(ctx, p.textDirection)));
  }
  if (p.vAlign !== undefined) parts.push(el(`${w}:vAlign`, valAttr(ctx, p.vAlign)));
  parts.push(rawXml(p.rawProps));
  if (p.tcPrChange !== undefined) {
    parts.push(emitPropsChange(ctx, `${w}:tcPrChange`, p.tcPrChange,
      p.tcPrChange.tcPr === undefined ? undefined : emitTableCellProps(ctx, stripChange(p.tcPrChange.tcPr, 'tcPrChange'))));
  }
  return el(`${w}:tcPr`, [], parts.join(''));
}

// ---------------------------------------------------------------------------
// Shared property emitters
// ---------------------------------------------------------------------------

/**
 * Tag names for the side edges, in each spelling. `top`/`bottom`/`insideH`/
 * `insideV`/`between` have one name and are not affected by the legacy flag.
 */
const BORDER_ORDER: ReadonlyArray<[keyof Borders, string]> = [
  ['top', 'top'],
  ['start', 'start'],
  ['bottom', 'bottom'],
  ['end', 'end'],
  ['insideH', 'insideH'],
  ['insideV', 'insideV'],
  ['between', 'between'],
];
const LEGACY_EDGE_TAG: Readonly<Record<string, string>> = { start: 'left', end: 'right' };

function emitBorders(ctx: Ctx, name: string, b: Borders): string {
  const w = ctx.w;
  const parts: string[] = [];
  for (const [key, defaultTag] of BORDER_ORDER) {
    const edge = b[key] as BorderEdge | undefined;
    if (edge === undefined) continue;
    const tag = b.legacyEdgeNames === true ? (LEGACY_EDGE_TAG[key] ?? defaultTag) : defaultTag;
    parts.push(
      el(
        `${w}:${tag}`,
        withExtra(
          [
            { name: `${w}:val`, value: edge.style },
            ...attr(`${w}:sz`, emitMeasure(edge.size)),
            ...attr(`${w}:space`, emitMeasure(edge.space)),
            ...attr(`${w}:color`, edge.color),
          ],
          edge.xattrs,
        ),
      ),
    );
  }
  return el(name, [], parts.join(''));
}

/** `w:tcMar` / `w:tblCellMar`, writing back the edge spelling that arrived. */
function emitCellMargins(ctx: Ctx, name: string, m: CellMargins): string {
  const w = ctx.w;
  const legacy = m.legacyEdgeNames === true;
  const parts: string[] = [];
  for (const [key, tag] of [
    ['top', 'top'],
    ['start', legacy ? 'left' : 'start'],
    ['bottom', 'bottom'],
    ['end', legacy ? 'right' : 'end'],
  ] as const) {
    const edge = m[key as keyof CellMargins] as TableWidth | undefined;
    if (edge === undefined) continue;
    parts.push(emitTableWidth(ctx, `${w}:${tag}`, edge));
  }
  return el(name, [], parts.join(''));
}

function emitShading(ctx: Ctx, s: Shading): string {
  const w = ctx.w;
  return el(
    `${w}:shd`,
    withExtra(
      [
        ...attr(`${w}:val`, s.pattern),
        ...attr(`${w}:color`, s.color),
        ...attr(`${w}:fill`, s.fill),
      ],
      s.xattrs,
    ),
  );
}

export function emitSectPr(ctx: Ctx, s: SectionProperties): string {
  const w = ctx.w;
  const parts: string[] = [];

  for (const ref of s.headerRefs ?? []) {
    parts.push(
      el(`${w}:headerReference`, [
        { name: `${w}:type`, value: ref.type },
        { name: 'r:id', value: ref.relId },
      ]),
    );
  }
  for (const ref of s.footerRefs ?? []) {
    parts.push(
      el(`${w}:footerReference`, [
        { name: `${w}:type`, value: ref.type },
        { name: 'r:id', value: ref.relId },
      ]),
    );
  }
  if (s.type !== undefined) parts.push(el(`${w}:type`, valAttr(ctx, s.type)));
  if (s.pageSize !== undefined) {
    parts.push(
      el(
        `${w}:pgSz`,
        withExtra(
          [
            ...attr(`${w}:w`, emitMeasure(s.pageSize.width)),
            ...attr(`${w}:h`, emitMeasure(s.pageSize.height)),
            ...attr(`${w}:orient`, s.pageSize.orientation),
          ],
          s.pageSize.xattrs,
        ),
      ),
    );
  }
  if (s.pageMargins !== undefined) {
    const m = s.pageMargins;
    parts.push(
      el(
        `${w}:pgMar`,
        withExtra(
          [
            ...attr(`${w}:top`, emitMeasure(m.top)),
            ...attr(`${w}:right`, emitMeasure(m.right)),
            ...attr(`${w}:bottom`, emitMeasure(m.bottom)),
            ...attr(`${w}:left`, emitMeasure(m.left)),
            ...attr(`${w}:header`, emitMeasure(m.header)),
            ...attr(`${w}:footer`, emitMeasure(m.footer)),
            ...attr(`${w}:gutter`, emitMeasure(m.gutter)),
          ],
          m.xattrs,
        ),
      ),
    );
  }
  if (s.titlePage !== undefined) parts.push(el(`${w}:titlePg`, onOff(ctx, s.titlePage)));
  parts.push(rawXml(s.rawProps));
  return el(`${w}:sectPr`, withExtra([], s.xattrs), parts.join(''));
}

/** Public entry point used by the round-trip harness. */
export function emitBodyXml(body: Body, options: EmitOptions = {}): string {
  return emitBody(body, options);
}

/**
 * One block, on its own.
 *
 * Exported so parts other than the document body — a comment's paragraphs, a
 * header's — can be written by the same code that writes the body, rather than
 * by a second implementation that would drift away from it.
 */
export function emitBlockXml(block: BlockNode, options: EmitOptions = {}): string {
  return emitBlock(ctxOf(options), block);
}
