/**
 * The ProseMirror schema, derived from the OOXML model.
 *
 * The plan's reason for choosing bare ProseMirror over Tiptap is this file: the
 * schema is defined in terms of `@agmx/ooxml-model`'s own node kinds, so the
 * editor structurally cannot produce a document the serialiser has no case for.
 *
 * Two decisions shape everything here.
 *
 * **Runs are marks, not nodes.** `w:r` exists in OOXML to carry `w:rPr`, not
 * because a run is a meaningful unit of text — Word splits and merges them
 * freely as you type. Modelling a run as a node would make every keystroke a
 * structural edit and every collaborative merge a structural conflict. As a
 * mark, runs split and merge exactly as ProseMirror already splits and merges
 * marked text, and `w:ins`/`w:del` compose with formatting instead of fighting
 * it — which is what makes accept/reject a transform over marks rather than
 * surgery on the tree.
 *
 * **Everything not structural rides along in `ooxml`.** Each node and mark
 * carries the original AST node minus its children. That covers properties, the
 * stable id, the four preservation layers, and the `src` span — none of which
 * the editor needs to understand, all of which export does. Modelling them as
 * individual attributes would mean the schema silently drops anything it forgot
 * to enumerate, and the round-trip guarantee dies quietly the first time a file
 * uses something nobody thought of.
 */

import { Schema, type MarkSpec, type NodeSpec } from 'prosemirror-model';
import {
  classifyConditionalRegion,
  classifySignatureBlock,
  classifyVariantCase,
  classifyVariantTable,
  type ContentControlBlock,
} from '@agmx/ooxml-model';

/**
 * The payload every node and mark carries: the AST node with its children
 * removed. Opaque to ProseMirror, and deliberately so.
 */
export interface OoxmlAttr {
  readonly [key: string]: unknown;
}

const ooxmlAttr = { ooxml: { default: null as OoxmlAttr | null } };

/** An inline atom: something with no editable interior. */
const atom = (name: string): NodeSpec => ({
  inline: true,
  group: 'inline',
  atom: true,
  selectable: true,
  attrs: ooxmlAttr,
  toDOM: () => ['span', { 'data-agmx': name }, 0],
});

const nodes: Record<string, NodeSpec> = {
  doc: { content: 'block+' },

  paragraph: {
    group: 'block',
    content: 'inline*',
    attrs: ooxmlAttr,
    toDOM: () => ['p', 0],
  },

  table: {
    group: 'block',
    content: 'tableRow+',
    attrs: ooxmlAttr,
    // `isolating` keeps edits and selections from leaking across the boundary,
    // which is what stops a backspace at the start of a cell from dissolving
    // the table into its surroundings.
    isolating: true,
    toDOM: () => ['table', ['tbody', 0]],
  },

  tableRow: {
    content: 'tableCell+',
    attrs: ooxmlAttr,
    toDOM: () => ['tr', 0],
  },

  tableCell: {
    // Cells hold block content, nested tables included.
    content: 'block+',
    attrs: ooxmlAttr,
    isolating: true,
    toDOM: () => ['td', 0],
  },

  /**
   * A block we do not model. Atomic and non-editable: the user may move or
   * delete it, but there is nothing inside for them to change, and pretending
   * otherwise would let an edit corrupt bytes we promised to return untouched.
   */
  rawBlock: {
    group: 'block',
    atom: true,
    selectable: true,
    attrs: ooxmlAttr,
    toDOM: () => ['div', { 'data-agmx': 'rawBlock' }],
  },

  /**
   * A content control wrapping whole blocks (`w:sdt` at body/cell level,
   * `HANDOFF.md` §7.53) — structural, not atomic, unlike `rawBlock`.
   *
   * The difference matters the moment the control is a conditional region
   * (`DESIGN.md` §5): the clause inside has to stay ordinary, editable prose —
   * a gutter rail decorates a boundary, it does not wrap the text in
   * something inert. `isolating` for the same reason a table cell is: a
   * backspace at the start of the wrapped content must not dissolve the
   * control into its surroundings.
   *
   * `data-cond`/`data-locked`/`data-variant`/`data-case`/`data-fallback`/
   * `data-sig` are set here, from the node's own `sdtPr`, because they are a
   * fact about the document (its tag, its `w:lock`) and need no host context
   * to compute — unlike a field's five states, which do. Whether any of it is
   * actually *visible* is a CSS rule scoped by an ancestor class the app
   * toggles for its own current mode; the schema stays host- and app-agnostic
   * and only ever states what is true. A table (`DESIGN.md` §6), a condition
   * (§5) and a signature block (issue #31) set disjoint attributes — the tag
   * conventions they read (`variant.`/`case.`, `cond.`, `sig.`) never overlap
   * — so nothing here has to choose between them.
   */
  contentControlBlock: {
    group: 'block',
    content: 'block+',
    attrs: ooxmlAttr,
    isolating: true,
    toDOM: (node) => {
      const ooxml = node.attrs['ooxml'] as ContentControlBlock | null;
      const attrs: Record<string, string> = { 'data-agmx': 'contentControlBlock' };
      if (ooxml !== null) {
        const region = classifyConditionalRegion(ooxml);
        if (region !== undefined) {
          attrs['data-cond'] = region.label;
          if (region.locked) attrs['data-locked'] = 'true';
        }
        const table = classifyVariantTable(ooxml);
        if (table !== undefined) attrs['data-variant'] = table.label;
        const kase = classifyVariantCase(ooxml);
        if (kase !== undefined) {
          attrs['data-case'] = kase.label;
          if (kase.isFallback) attrs['data-fallback'] = 'true';
        }
        const sig = classifySignatureBlock(ooxml);
        if (sig !== undefined) attrs['data-sig'] = sig.label;
      }
      return ['div', attrs, 0];
    },
  },

  text: { group: 'inline' },

  lineBreak: {
    group: 'inline',
    inline: true,
    selectable: false,
    attrs: ooxmlAttr,
    toDOM: (node) => {
      // The AST break node carries `breakType` as a flat field on the node itself.
      // pmToAst's payload() spreads the whole AST node into ooxml verbatim, so
      // an imported break has { ooxml: { breakType: 'page', ... } } — not nested
      // under a `br` object. Check the flat field here to match what's actually stored.
      const breakType = (node.attrs['ooxml'] as any)?.breakType;
      if (breakType === 'page' || breakType === 'column') {
        return ['div', {
          'data-agmx': `break-${breakType}`,
          style: 'page-break-after:always; border-bottom: 2px dashed #ccc; margin: 1em 0; text-align: center; color: #888; font-family: monospace; font-size: 0.8em;',
        }, `--- ${breakType} break ---`];
      }
      return ['br'];
    },
  },

  tab: atom('tab'),
  drawing: atom('drawing'),
  fieldChar: atom('fieldChar'),
  instrText: atom('instrText'),
  bookmarkStart: atom('bookmarkStart'),
  bookmarkEnd: atom('bookmarkEnd'),
  rawInline: atom('rawInline'),
  rawRunContent: atom('rawRunContent'),

  /**
   * Comment anchors.
   *
   * They have to be nodes, and they have to be here. `inlineToPm` silently
   * drops any kind it does not recognise, so modelling these in the AST without
   * teaching the schema about them deleted every one of them on the way through
   * ProseMirror — the comments survived in `comments.xml`, the marks saying
   * which words they were about did not. The corpus caught it on the three
   * files that have comments; nothing else would have.
   *
   * Atoms rather than marks because they are positions, not spans: a range is
   * a start and an end that can sit in different paragraphs, and a mark cannot
   * straddle a block boundary.
   */
  commentRangeStart: atom('commentRangeStart'),
  commentRangeEnd: atom('commentRangeEnd'),
  commentReference: atom('commentReference'),

  /**
   * A wrapper that contains nothing ProseMirror can hold.
   *
   * `<w:r/>` with no content is real and common — Word leaves them behind as
   * you edit, and one corpus file carries a chain of them. A mark needs text to
   * attach to, so an empty wrapper has no mark representation at all and would
   * simply evaporate. Parking the whole node in an atom keeps it, at the cost
   * of it being inert until something is typed into it.
   */
  emptyInline: atom('emptyInline'),
};

/**
 * Mark order is load-bearing, not cosmetic.
 *
 * ProseMirror keeps a node's marks sorted by their position in this spec, and
 * that order is the only record of how the original OOXML wrappers nested. The
 * conversion back out rebuilds the nesting in exactly this sequence, so it is
 * declared outermost-first and `run` — the innermost thing there is, since
 * `w:rPr` applies to the text itself — comes last.
 */
const marks: Record<string, MarkSpec> = {
  ins: { attrs: ooxmlAttr, toDOM: () => ['ins', 0] },
  del: { attrs: ooxmlAttr, toDOM: () => ['del', 0] },
  hyperlink: { 
    attrs: ooxmlAttr, 
    inclusive: false, 
    toDOM: () => ['a', { style: 'color: #0563c1; text-decoration: underline; cursor: pointer;' }, 0] 
  },
  fieldSimple: { attrs: ooxmlAttr, inclusive: false, toDOM: () => ['span', 0] },
  contentControl: { attrs: ooxmlAttr, inclusive: false, toDOM: () => ['span', 0] },
  /**
   * The run, carrying `w:rPr`.
   *
   * `toDOM` reads those properties rather than emitting a bare span, because an
   * editor that does not show bold as bold is not an editor — you cannot review
   * a contract you cannot read. The styles are derived from the OOXML the run
   * actually holds, so what is on screen and what will be exported are the same
   * thing rather than two representations that can drift.
   *
   * Only direct formatting shows here. A Heading whose weight comes from its
   * *style* renders plain, because resolving the style cascade needs the
   * document's style registry and this schema is deliberately free of it — the
   * paginated preview does resolve it, and is where the document is read.
   */
  run: {
    attrs: ooxmlAttr,
    toDOM: (mark) => ['span', { style: runStyle(mark.attrs['ooxml'] as OoxmlAttr | null) }, 0],
  },

  /**
   * The `w:t`'s own attributes, carried rather than recomputed.
   *
   * `xml:space="preserve"` looked derivable — set it exactly when the text has
   * edge whitespace — and the corpus disagreed in both directions: files that
   * write `<w:t> </w:t>` with no `xml:space` at all, and files that set it on
   * text having no edge whitespace. Deriving it rewrote a third of the corpus.
   *
   * Being a mark rather than an attribute also does useful work: two adjacent
   * `w:t` that differ in these flags carry different marks and therefore stay
   * two separate text nodes, instead of being merged into one and losing the
   * distinction.
   */
  textMeta: { attrs: ooxmlAttr, toDOM: () => ['span', 0] },
};


/** Inline CSS for a run's direct formatting, for the editing surface. */
function runStyle(ooxml: OoxmlAttr | null): string {
  const rPr = (ooxml?.['rPr'] ?? null) as Record<string, unknown> | null;
  if (rPr === null) return '';
  const on = (key: string): boolean =>
    (rPr[key] as { value?: boolean } | undefined)?.value === true;

  const out: string[] = [];
  if (on('bold')) out.push('font-weight:700');
  if (on('italic')) out.push('font-style:italic');
  if (on('caps')) out.push('text-transform:uppercase');
  if (on('smallCaps')) out.push('font-variant:small-caps');
  if (on('vanish')) out.push('opacity:.45');

  const decoration: string[] = [];
  if (on('strike') || on('doubleStrike')) decoration.push('line-through');
  const underline = rPr['underline'] as { style?: string } | undefined;
  if (underline !== undefined && underline.style !== 'none') decoration.push('underline');
  if (decoration.length > 0) out.push(`text-decoration:${decoration.join(' ')}`);

  const size = (rPr['size'] as { value?: number } | undefined)?.value;
  if (typeof size === 'number') out.push(`font-size:${size / 2}pt`);
  const fonts = rPr['fonts'] as { ascii?: string } | undefined;
  if (fonts?.ascii !== undefined) out.push(`font-family:${fonts.ascii}`);
  const color = rPr['color'] as { value?: string } | undefined;
  if (color?.value !== undefined && color.value !== 'auto') out.push(`color:#${color.value}`);
  const highlight = rPr['highlight'];
  if (typeof highlight === 'string') out.push(`background-color:${highlight}`);

  // Superscript and subscript, with the size reduction browsers do not apply on
  // their own for `vertical-align` alone. Without this a run marked superscript
  // exports correctly and looks identical on screen, which is the worst of both:
  // the document changed and the editor said nothing.
  const vertical = rPr['verticalAlign'];
  if (vertical === 'superscript' || vertical === 'subscript') {
    out.push(`vertical-align:${vertical === 'superscript' ? 'super' : 'sub'}`, 'font-size:0.8em');
  }

  // Letter spacing (`w:spacing` on the run), in twips. 1 twip = 1/20 pt.
  const spacing = (rPr['spacing'] as { value?: number } | undefined)?.value;
  if (typeof spacing === 'number') out.push(`letter-spacing:${spacing / 20}pt`);

  return out.join(';');
}

export const schema = new Schema({ nodes, marks });

/** Mark names in nesting order, outermost first. Mirrors `marks` above. */
export const MARK_ORDER = ['ins', 'del', 'hyperlink', 'fieldSimple', 'contentControl', 'run'] as const;

/** AST inline kinds that become marks, mapped to their mark name. */
export const WRAPPER_MARKS: Record<string, (typeof MARK_ORDER)[number]> = {
  ins: 'ins',
  del: 'del',
  hyperlink: 'hyperlink',
  fieldSimple: 'fieldSimple',
  contentControlInline: 'contentControl',
  run: 'run',
};

/** AST run-content and inline kinds that become atom nodes, by node name. */
export const ATOM_NODES: Record<string, string> = {
  break: 'lineBreak',
  tab: 'tab',
  drawing: 'drawing',
  fieldChar: 'fieldChar',
  instrText: 'instrText',
  bookmarkStart: 'bookmarkStart',
  bookmarkEnd: 'bookmarkEnd',
  rawInline: 'rawInline',
  rawRunContent: 'rawRunContent',
  commentRangeStart: 'commentRangeStart',
  commentRangeEnd: 'commentRangeEnd',
  commentReference: 'commentReference',
};
