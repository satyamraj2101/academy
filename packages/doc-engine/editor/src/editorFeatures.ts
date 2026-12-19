/**
 * The editor's whole feature surface, in one place.
 *
 * This is the map of what the editor is meant to be, declared before most of it
 * works. Everything the toolbar shows comes from here, and each entry says
 * plainly whether it is `live` or `planned` — a `planned` control renders
 * disabled and says why when you hover it.
 *
 * **A control that does nothing must not look like one that works.** That is the
 * whole reason this file exists rather than a toolbar that grows a button at a
 * time. On a tool for negotiating contracts, a Bold button that silently fails
 * is not a missing feature, it is a lie about what happened to the document —
 * and the same mistake as an untracked edit. So the surface is declared whole
 * and honest, and wiring one up is a one-line change here: give it a `command`
 * and flip `status`.
 *
 * **Not a copy of Word's ribbon.** Word's grouping is a general word processor's;
 * this is an editor for agreements, so the things a contract actually consists
 * of get their own group — clauses, their numbering, cross-references between
 * them, and the review conversation around them — rather than being scattered
 * across Home, Insert and References. Where Word has a feature we have no use
 * for, it is absent rather than reproduced.
 *
 * `note` is not UI garnish. It is what the control will do once wired, written
 * while the decision is fresh, so the wiring phase is not archaeology.
 */

import { Selection, type Command, type EditorState } from 'prosemirror-state';
import { redo, undo } from 'prosemirror-history';
import type { EditorCapabilities } from '@agmx/embed';
import { insertHyperlink } from './commands.js';
import { insertRow, deleteRow, insertColumn, deleteColumn, setTableCellProp, toggleTableRowProp, isTableRowPropActive, setTableBorders, splitTable, distributeColumns, findTable, insertTable, mergeCells, splitCells, sortTable, hasVMerge } from './tables.js';
import { cellMarginTwips } from '@agmx/layout';
import { uniformCellMargins, addAbstractNum, addNum, type NumberingRegistry } from '@agmx/ooxml-model';
import type { LoadedDocument } from './engine.js';
import {
  COMMON_STYLES,
  currentAlignment,
  currentStyle,
  currentFont,
  currentFontSize,
  isActive,
  setAlignment,
  setRunProp,
  setStyle,
  setParagraphProp,
  toggleRunProp,
  toggleParagraphProp,
  isParagraphPropActive,
  increaseIndent,
  decreaseIndent,
  isHangingIndentActive,
  toggleHangingIndent,
  clearFormatting,
  promoteListLevel,
  demoteListLevel,
  findListNumId,
  isActiveList,
  toggleList,
  type TrackedBy,
  pickupFormatPainter,
} from './commands.js';
import { formatPainterKey } from './formatPainterKey.js';
import { wrapInConditionalRegion } from './conditionalRegions.js';
import { wrapInSignatureBlock } from './signatureBlocks.js';
import { addVariantCase, findEnclosingVariantTable, insertVariantTable } from './variantTables.js';


/**
 * The three things a person does to a contract, and the reason they are modes
 * rather than a single toolbar.
 *
 * These are not filtered views of one surface. Each mode makes a different
 * promise about what can happen to the document, and the promise is enforced,
 * not merely implied by which buttons are showing:
 *
 *   edit    Prose is yours to change. Tagging is hidden, because a template
 *           binding created by accident is worse than one never created.
 *   review  Tracking cannot be turned off. The mode exists so a counterparty's
 *           draft cannot be quietly reworded, so letting the mode's own switch
 *           defeat that would make it decorative.
 *   tag     **The prose is locked.** You are binding regions to data, not
 *           writing. A configurator that also lets you reword the clause it is
 *           tagging silently forks the template from the agreement it came
 *           from, and nobody finds out until a generated document is wrong.
 *
 * The locking is the point. Modes that only hide buttons are a menu; modes that
 * change what the document will accept are a safeguard.
 */
export const MODES = [
  {
    id: 'edit',
    label: 'Edit',
    blurb: 'Write and format. Tagging hidden.',
  },
  {
    id: 'review',
    label: 'Review',
    blurb: 'Redline and comment. Tracking is forced on and cannot be switched off.',
  },
  {
    id: 'tag',
    label: 'Tag',
    blurb: 'Bind regions to data. The prose is locked — tagging cannot reword the template.',
  },
] as const;

export type Mode = (typeof MODES)[number]['id'];

/** Prose is read-only here, so tagging cannot change what it is tagging. */
export const isProseLocked = (mode: Mode): boolean => mode === 'tag';

/** Tracking cannot be turned off here. */
export const forcesTracking = (mode: Mode): boolean => mode === 'review';

/**
 * Which of this app's `edit`/`review`/`tag` modes a host's `EditorCapabilities`
 * (`DESIGN.md` §2, `@agmx/embed`) allows — `PROJECT-PLAN.md` Phase C item 2.
 *
 * The two mode systems don't name-match one to one. `DESIGN.md` §3's `author`
 * is "the configurator... places fields, writes conditions, defines
 * variants" — this app splits that across two modes (`edit` for prose,
 * `tag` for binding), so `author` allows both rather than mapping onto
 * either alone; `EditorView.tsx`'s conditional-region gutter rail already
 * treats `tag` as `author`'s closest analogue for the same reason. `review`
 * maps onto this app's own `review` 1:1. `readOnly` allows none — a
 * `readOnly` session gets no editing surface at all (see `App.tsx`), so
 * there is no mode for this list to name.
 *
 * `undefined` (no host wired up) is unrestricted — the honest default until
 * a real `HostContext` supplies one, same reasoning `fieldCatalog`'s
 * `undefined` → empty-catalog default already uses.
 */
export function allowedModes(capabilities: EditorCapabilities | undefined): readonly Mode[] {
  if (capabilities === undefined) return MODES.map((m) => m.id);
  switch (capabilities.mode) {
    case 'author':
      return ['edit', 'tag'];
    case 'review':
      return ['review'];
    case 'readOnly':
      return [];
  }
}

/**
 * The groups, in the order they appear, each belonging to one mode.
 *
 * `clause` sits third in `edit` because in a contract it is the most-used group
 * after plain text formatting, which is not where a general word processor
 * would put numbering.
 */
export const GROUPS = [
  { id: 'history', label: 'Undo', mode: 'edit' },
  { id: 'text', label: 'Text', mode: 'edit' },
  { id: 'paragraph', label: 'Paragraph', mode: 'edit' },
  { id: 'clause', label: 'Clauses', mode: 'edit' },
  { id: 'insert', label: 'Insert', mode: 'edit' },
  { id: 'table', label: 'Table', mode: 'edit' },
  { id: 'proofing', label: 'Proofing', mode: 'edit' },
  { id: 'document', label: 'Document', mode: 'edit' },

  { id: 'changes', label: 'Changes', mode: 'review' },
  { id: 'comments', label: 'Comments', mode: 'review' },
  { id: 'compare', label: 'Compare', mode: 'review' },
  { id: 'protect', label: 'Protect', mode: 'review' },

  { id: 'fields', label: 'Fields', mode: 'tag' },
  { id: 'logic', label: 'Logic', mode: 'tag' },
  { id: 'library', label: 'Clause library', mode: 'tag' },
  { id: 'signatures', label: 'Signatures', mode: 'tag' },
  { id: 'data', label: 'Data source', mode: 'tag' },
  { id: 'output', label: 'Generate', mode: 'tag' },
] as const;

export type GroupId = (typeof GROUPS)[number]['id'];

/** Which mode a group belongs to. */
export const groupMode = (id: GroupId): Mode =>
  (GROUPS.find((g) => g.id === id)?.mode ?? 'edit') as Mode;

/**
 * Which ribbon tab (#29/U1) a group surfaces under.
 *
 * A second, independent axis from `mode` above. `mode` gates the 42px
 * toolbar/command palette against the *local* edit/review/tag mode a session
 * is currently in; the ribbon instead shows Insert/Layout/Review/View/
 * Governance simultaneously to an `author`-capability session; regardless of
 * which local mode happens to be active; that's the whole reason `RibbonShell`
 * filters `FEATURES` by group id directly rather than calling `featuresFor(mode)`
 * — `author` only ever reaches local modes `edit`/`tag` (see `allowedModes`
 * below), so a tab built from `featuresFor('review')` would render empty for
 * every author session, the same class of bug `buildFeatureContext` was
 * extracted to close off in the toolbar itself.
 *
 * `'home'` is deliberately never assigned here — the Home tab renders the
 * existing `Toolbar` unchanged, not a group filter, so nothing needs routing
 * to it.
 */
export type RibbonTabId = 'insert' | 'layout' | 'review' | 'view' | 'governance';

const RIBBON_TAB_FOR_GROUP: Readonly<Partial<Record<GroupId, RibbonTabId>>> = {
  insert: 'insert',
  table: 'insert',
  clause: 'insert',
  library: 'insert',
  signatures: 'insert',
  fields: 'insert',

  document: 'layout',

  changes: 'review',
  comments: 'review',
  compare: 'review',
  protect: 'review',

  logic: 'governance',
  data: 'governance',
  output: 'governance',

  // history/text/paragraph/proofing stay Home-only (already in Toolbar);
  // 'view' has no group mapped to it yet — an honestly empty tab rather
  // than a placeholder invented to fill it, matching how a `planned()`
  // feature stays visibly unwired rather than pretending to be built.
};

export const ribbonTabFor = (id: GroupId): RibbonTabId | undefined => RIBBON_TAB_FOR_GROUP[id];

/** What has to be true of the selection before a control can act. */
export type Requires =
  /** Runs carry `w:rPr`, and a caret sits in no run yet. */
  | 'selection'
  /** The caret is inside a `w:tbl`. */
  | 'table'
  /** The caret is inside a numbered paragraph. */
  | 'list';

export interface FeatureContext {
  /**
   * Set when changes are being recorded. Formatting-only changes are
   * recorded too unless `tracked.trackFormatting` is explicitly `false`
   * (#89/trackFormatting — Word's "track formatting changes" preference).
   */
  readonly tracked?: TrackedBy;
  /** Flip whether formatting-only changes get their own revision, independent of whether content tracking itself is on (#89/trackFormatting). */
  readonly onSetTrackFormatting?: (enabled: boolean) => void;
  /** The loaded document, so commands can read styles and definitions. */
  readonly doc?: LoadedDocument;
  /** Accept all tracked changes in the document. */
  readonly onAcceptAll?: () => void;
  /** Reject all tracked changes in the document. */
  readonly onRejectAll?: () => void;
  /** Open a file picker to redline against another version. */
  readonly onCompare?: () => void;
  /** Reveal the host's own version-history UI (#89/#91) — platform data, not something this engine models itself; see `DESIGN.md` §1's ownership table. */
  readonly onVersionHistory?: () => void;
  /** Start a comment against the current text selection. */
  readonly onNewComment?: () => void;
  /** Called when a command authors a new numbering definition. */
  readonly onNumberingAuthored?: (registry: NumberingRegistry) => void;
  /** Current display mode for tracked changes. */
  readonly displayMode?: 'all' | 'final' | 'original';
  /** Toggle the display mode for tracked changes. */
  readonly onDisplayModeChange?: (mode: 'all' | 'final' | 'original') => void;
  /** Toggle a comment's resolved state */
  readonly onToggleResolved?: (commentId: string) => void;
  /** Start a reply to a comment */
  readonly onStartReply?: (commentId: string) => void;
  /** Delete all comments in the document */
  readonly onDeleteAllComments?: () => void;
  /** Filter the document by author */
  readonly onFilterAuthor?: (author: string) => void;
  /** Update comment filtering */
  readonly onCommentFilter?: (value: string) => void;
}

interface FeatureBase {
  readonly id: string;
  readonly group: GroupId;
  /** Short glyph or word shown on the control. */
  readonly label: string;
  /** Tooltip when the control is usable. */
  readonly title: string | ((reason?: string) => string);
  readonly requires?: Requires | ((state: EditorState, doc?: LoadedDocument) => string | true);
  /** What this will do once wired. Shown on hover while it is `planned`. */
  readonly note?: string;
}

export interface ButtonFeature extends FeatureBase {
  readonly kind: 'button';
  /** Present exactly when the feature is live. */
  readonly command?: (ctx: FeatureContext) => Command;
  /** Lit when the property is already on the selection. */
  readonly active?: (state: EditorState, doc?: LoadedDocument) => boolean;
}

export interface SelectFeature extends FeatureBase {
  readonly kind: 'select';
  readonly options: readonly { readonly value: string; readonly label: string; readonly disabled?: boolean }[] | ((state: EditorState, ctx: FeatureContext) => readonly { readonly value: string; readonly label: string; readonly disabled?: boolean }[]);
  readonly value?: (state: EditorState, ctx: FeatureContext) => string;
  readonly command?: (ctx: FeatureContext, value: string) => Command;
}

export type Feature = ButtonFeature | SelectFeature;

/** Live exactly when there is something to run. */
export const isLive = (f: Feature): boolean => f.command !== undefined;

export function findPrecedingNumId(state: EditorState): string | undefined {
  let precedingNumId: string | undefined;
  let pos = state.selection.from;
  while (pos > 0) {
    const $pos = state.doc.resolve(pos);
    const node = $pos.nodeBefore;
    if (!node) {
      if ($pos.depth === 0) break;
      pos = $pos.before();
      continue;
    }
    if (node.type.name === 'paragraph') {
      const pPr = (node.attrs['ooxml']?.pPr ?? {}) as Record<string, any>;
      if (pPr['numbering']) {
        precedingNumId = pPr['numbering'].numId;
        break;
      }
      pos = $pos.pos - node.nodeSize;
    } else if (node.isLeaf) {
      pos = $pos.pos - node.nodeSize;
    } else {
      pos = $pos.pos - 1;
    }
  }
  return precedingNumId;
}

export function getFocusedComment(state: EditorState): string | undefined {
  const { $from } = state.selection;
  let active = new Set<string>();
  state.doc.nodesBetween(0, $from.pos, (node) => {
    if (node.type.name === 'commentRangeStart') {
      const commentId = (node.attrs['ooxml'] as any)?.commentId;
      if (commentId !== undefined) active.add(commentId);
    }
    if (node.type.name === 'commentRangeEnd') {
      const commentId = (node.attrs['ooxml'] as any)?.commentId;
      if (commentId !== undefined) active.delete(commentId);
    }
  });
  const arr = Array.from(active);
  return arr.length > 0 ? arr[arr.length - 1] : undefined;
}

import { Fragment, Slice, type Node } from 'prosemirror-model';
import { listRevisions } from '@agmx/redline';

function findChange(state: EditorState, forward: boolean): number | undefined {
  const start = forward ? state.selection.to : state.selection.from;
  let found: number | undefined;

  const isChange = (node: Node) => {
    if (node.marks.some(m => m.type.name === 'ins' || m.type.name === 'del')) return true;
    
    const runMark = node.marks.find((m) => m.type.name === 'run');
    if ((runMark?.attrs['ooxml'] as any)?.rPr?.rPrChange) return true;

    const ooxml = node.attrs['ooxml'] as any;
    if (!ooxml) return false;
    if (node.type.name === 'paragraph') {
      const pPr = ooxml.pPr;
      if (pPr?.pPrChange || pPr?.markRunProps?.markInserted || pPr?.markRunProps?.markDeleted) return true;
    }
    if (node.type.name === 'tableRow') {
      if (ooxml.trPr?.rowInserted || ooxml.trPr?.rowDeleted || ooxml.trPr?.trPrChange) return true;
    }
    if (node.type.name === 'tableCell') {
      if (ooxml.tcPr?.cellInserted || ooxml.tcPr?.cellDeleted || ooxml.tcPr?.tcPrChange) return true;
    }
    return false;
  };

  if (forward) {
    state.doc.nodesBetween(start, state.doc.content.size, (node, pos) => {
      if (found !== undefined) return false;
      if (pos > start && isChange(node)) {
        found = pos;
        return false;
      }
    });
  } else {
    let lastFound: number | undefined;
    state.doc.nodesBetween(0, start, (node, pos) => {
      if (pos < start && isChange(node)) {
        if (node.isText) {
          if (pos + node.nodeSize <= start) lastFound = pos;
        } else {
          lastFound = pos;
        }
      }
    });
    found = lastFound;
  }
  return found;
}

const styleOptions = [
  { value: '', label: 'Body text' },
  ...COMMON_STYLES.map((s) => ({ value: s, label: s.replace(/([A-Z])/g, ' $1').trim() })),
];

/**
 * A control that is declared but not yet wired.
 *
 * Written as a helper so a planned entry cannot accidentally acquire a command
 * and go live without someone deleting this call.
 */
const planned = (f: Omit<ButtonFeature, 'kind' | 'command'>): ButtonFeature => ({
  ...f,
  kind: 'button',
});

/**
 * Opens (if collapsed) and scrolls to a `CollapsibleSection` in the dock.
 * The dock is a plain always-mounted list (`PanelDock.tsx` — no registry
 * to dispatch through), so a ribbon control whose entire job is "look at
 * an already-rendered section" reaches for the DOM directly, same as
 * `goToClause` reaching for `window.prompt`/`window.alert` rather than
 * inventing a modal system for one button.
 */
function revealPanel(sectionTitle: string): boolean {
  const header = Array.from(document.querySelectorAll<HTMLButtonElement>('.collapsible-section-header'))
    .find((el) => el.textContent?.includes(sectionTitle));
  if (header === undefined) return false;
  if (header.getAttribute('aria-expanded') === 'false') header.click();
  header.scrollIntoView({ block: 'center' });
  return true;
}

const FONT_OPTIONS = [
  { value: '', label: 'Default' },
  { value: 'Arial', label: 'Arial' },
  { value: 'Arial Black', label: 'Arial Black' },
  { value: 'Calibri', label: 'Calibri' },
  { value: 'Cambria', label: 'Cambria' },
  { value: 'Comic Sans MS', label: 'Comic Sans MS' },
  { value: 'Courier New', label: 'Courier New' },
  { value: 'Garamond', label: 'Garamond' },
  { value: 'Georgia', label: 'Georgia' },
  { value: 'Helvetica', label: 'Helvetica' },
  { value: 'Impact', label: 'Impact' },
  { value: 'Inter', label: 'Inter' },
  { value: 'Lato', label: 'Lato' },
  { value: 'Lucida Console', label: 'Lucida Console' },
  { value: 'Merriweather', label: 'Merriweather' },
  { value: 'Montserrat', label: 'Montserrat' },
  { value: 'Open Sans', label: 'Open Sans' },
  { value: 'Oswald', label: 'Oswald' },
  { value: 'Outfit', label: 'Outfit' },
  { value: 'PT Sans', label: 'PT Sans' },
  { value: 'PT Serif', label: 'PT Serif' },
  { value: 'Playfair Display', label: 'Playfair Display' },
  { value: 'Poppins', label: 'Poppins' },
  { value: 'Raleway', label: 'Raleway' },
  { value: 'Roboto', label: 'Roboto' },
  { value: 'Source Sans Pro', label: 'Source Sans Pro' },
  { value: 'Tahoma', label: 'Tahoma' },
  { value: 'Times New Roman', label: 'Times New Roman' },
  { value: 'Trebuchet MS', label: 'Trebuchet MS' },
  { value: 'Ubuntu', label: 'Ubuntu' },
  { value: 'Verdana', label: 'Verdana' },
];

const FONT_SIZE_OPTIONS = [
  { value: '', label: 'Size' },
  ...[8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72].map((s) => ({
    value: String(s * 2), // ooXML size is in half-points
    label: String(s),
  })),
];

export const FEATURES: readonly Feature[] = [
  // --- History ------------------------------------------------------------
  {
    kind: 'button',
    id: 'undo',
    group: 'history',
    label: '↶',
    title: 'Undo (Ctrl+Z)',
    command: () => undo,
  },
  {
    kind: 'button',
    id: 'redo',
    group: 'history',
    label: '↷',
    title: 'Redo (Ctrl+Y)',
    command: () => redo,
  },

  // --- Text ---------------------------------------------------------------
  ...(
    [
      ['bold', 'B', 'Bold'],
      ['italic', 'I', 'Italic'],
      ['underline', 'U', 'Underline'],
      ['strike', 'S', 'Strikethrough'],
    ] as const
  ).map(
    ([key, label, title]): ButtonFeature => ({
      kind: 'button',
      id: key,
      group: 'text',
      label,
      title,
      // No `requires: 'selection'` any more: with a caret these set pending
      // formatting for the next thing typed, which is what Word does.
      command: (ctx) => toggleRunProp(key, ctx.tracked),
      active: (state) => isActive(state, key),
    }),
  ),

  /**
   * The rest of `w:rPr`, wired the same way.
   *
   * `verticalAlign` is one property with two values rather than two properties,
   * so turning superscript on turns subscript off without either knowing about
   * the other. `highlight` is a colour word; yellow is what a highlighter is.
   */
  ...(
    [
      ['verticalAlign', 'superscript', 'x2', 'Superscript'],
      ['verticalAlign', 'subscript', 'x,', 'Subscript'],
      ['smallCaps', true, 'Aa', 'Small capitals'],
      ['highlight', 'yellow', 'Hl', 'Highlight'],
      ['vanish', true, 'Hid', 'Hidden text'],
      ['doubleStrike', true, 'S̈', 'Double strikethrough'],
      ['caps', true, 'AA', 'All capitals'],
    ] as const
  ).map(
    ([key, want, label, title]): ButtonFeature => ({
      kind: 'button',
      id: `${key}-${String(want)}`,
      group: 'text',
      label,
      title,
      command: (ctx) => toggleRunProp(key, ctx.tracked, want),
      active: (state) => isActive(state, key, want),
    }),
  ),
  {
    kind: 'select',
    id: 'textColor',
    group: 'text',
    label: 'A',
    title: 'Text colour',
    options: [
      { value: '', label: 'Auto' },
      { value: '000000', label: 'Black' },
      { value: '1F2937', label: 'Dark grey' },
      { value: '374151', label: 'Grey' },
      { value: 'D1D5DB', label: 'Light grey' },
      { value: 'FFFFFF', label: 'White' },
      { value: 'EF4444', label: 'Red' },
      { value: 'B91C1C', label: 'Dark red' },
      { value: 'F97316', label: 'Orange' },
      { value: 'EAB308', label: 'Yellow' },
      { value: '22C55E', label: 'Green' },
      { value: '166534', label: 'Dark green' },
      { value: '3B82F6', label: 'Blue' },
      { value: '1E40AF', label: 'Dark blue' },
      { value: '8B5CF6', label: 'Purple' },
      { value: 'custom', label: 'Custom hex…' },
    ],
    value: (state) => {
      const $from = state.selection.$from;
      const marks = $from.marks();
      const run = marks.find((m) => m.type.name === 'run');
      const color = (run?.attrs['ooxml'] as any)?.rPr?.color?.value;
      return typeof color === 'string' ? color : '';
    },
    command: (ctx, value) => (state, dispatch) => {
      const hex = value === 'custom'
        ? window.prompt('Hex colour (without #):', '000000') ?? ''
        : value;
      if (hex === null) return false;
      return setRunProp('color', ctx.tracked, hex === '' ? undefined : { value: hex })(state, dispatch);
    },
  },
  {
    kind: 'select',
    id: 'fontFamily',
    group: 'text',
    label: 'Font',
    title: 'Font',
    options: FONT_OPTIONS,
    value: (state) => currentFont(state) ?? '',
    command: (ctx, value) => setRunProp('fonts', ctx.tracked, value === '' ? undefined : { ascii: value }),
  },
  {
    kind: 'select',
    id: 'fontSize',
    group: 'text',
    label: 'Size',
    title: 'Font size',
    options: FONT_SIZE_OPTIONS,
    value: (state) => currentFontSize(state) ?? '',
    command: (ctx, value) => setRunProp('size', ctx.tracked, value === '' ? undefined : { value: parseInt(value, 10) }),
  },
  {
    id: 'clearFormatting',
    kind: 'button',
    group: 'text',
    label: '⎚',
    title: 'Clear formatting',
    requires: 'selection',
    command: (ctx) => clearFormatting(ctx.tracked),
  },

  // --- Paragraph ----------------------------------------------------------
  {
    kind: 'select',
    id: 'style',
    group: 'paragraph',
    label: 'Style',
    title: 'Paragraph style',
    options: styleOptions,
    value: (state) => currentStyle(state) ?? '',
    command: (_ctx, value) => setStyle(value === '' ? undefined : value),
  },
  ...(
    [
      ['start', '⇤', 'Align left'],
      ['center', '≡', 'Centre'],
      ['end', '⇥', 'Align right'],
      ['both', '☰', 'Justify'],
    ] as const
  ).map(
    ([value, label, title]): ButtonFeature => ({
      kind: 'button',
      id: `align-${value}`,
      group: 'paragraph',
      label,
      title,
      // Toggling off returns the paragraph to its style's alignment rather than
      // forcing left, which is why this reads the current value first.
      command: (_ctx) => (state, dispatch) =>
        setAlignment(currentAlignment(state) === value ? undefined : value)(state, dispatch),
      active: (state) => currentAlignment(state) === value,
    }),
  ),
  {
    id: 'indent',
    kind: 'button',
    group: 'paragraph',
    label: ' |>',
    title: 'Increase indent',
    command: (ctx) => increaseIndent(ctx.tracked),
  },
  {
    id: 'outdent',
    kind: 'button',
    group: 'paragraph',
    label: '<| ',
    title: 'Decrease indent',
    command: (ctx) => decreaseIndent(ctx.tracked),
  },
  planned({
    id: 'lineSpacing',
    group: 'paragraph',
    label: '↕',
    title: 'Line spacing',
    note: '`w:spacing`. Blocked on the line-height question in HANDOFF — we do not yet reproduce Word\'s own line height exactly.',
  }),
  {
    kind: 'select',
    id: 'spaceBeforeAfter',
    group: 'paragraph',
    label: '⇕',
    title: 'Space before and after',
    options: [
      { value: '', label: 'None' },
      { value: '0/0', label: '0/0 pt' },
      { value: '80/80', label: '4/4 pt' },
      { value: '160/160', label: '8/8 pt' },
      { value: '240/240', label: '12/12 pt' },
      { value: '240/0', label: '12/0 pt' },
      { value: '0/240', label: '0/12 pt' },
      { value: '320/160', label: '16/8 pt' },
    ],
    value: (state) => {
      const $from = state.selection.$from;
      for (let d = $from.depth; d >= 0; d--) {
        const node = $from.node(d);
        if (node.type.name === 'paragraph') {
          const spacing = (node.attrs['ooxml'] as any)?.pPr?.spacing;
          if (!spacing) return '';
          const before = spacing.before?.value ?? 0;
          const after = spacing.after?.value ?? 0;
          return `${before}/${after}`;
        }
      }
      return '';
    },
    command: (ctx, value) => {
      if (value === '') return setParagraphProp('spacing', undefined, ctx.tracked);
      const [before, after] = value.split('/').map(Number);
      return setParagraphProp(
        'spacing',
        { before: { value: before }, after: { value: after } },
        ctx.tracked,
      );
    },
  },
  {
    id: 'keepWithNext',
    kind: 'button',
    group: 'paragraph',
    label: '⇊',
    title: 'Keep with next',
    active: (state: EditorState) => isParagraphPropActive(state, 'keepNext'),
    command: (ctx) => toggleParagraphProp('keepNext', ctx.tracked),
  },
  planned({
    id: 'shading',
    group: 'paragraph',
    label: '▤',
    title: 'Shading and borders',
    note: '`w:pBdr` and `w:shd`.',
  }),

  // --- Clauses ------------------------------------------------------------
  {
    id: 'numberedList',
    kind: 'button',
    group: 'clause',
    label: '1.',
    title: (reason?: string) => reason ? `Numbered clauses — ${reason}` : 'Numbered clauses',
    requires: 'selection',
    active: (state, doc) => {
      const numId = findListNumId(doc, 'decimal');
      if (numId === undefined) return false;
      return isActiveList(state, numId);
    },
    command: (ctx) => {
      let numId = findListNumId(ctx.doc, 'decimal');
      if (numId === undefined) {
        let registry = ctx.doc?.resolve.numbering ?? { abstractNums: {}, nums: {} };
        const abs = addAbstractNum(registry, {
          levels: { 0: { level: 0, numFmt: 'decimal', lvlText: '%1.', start: 1 } }
        });
        const num = addNum(abs.registry, abs.id);
        registry = num.registry;
        numId = num.id;
        ctx.onNumberingAuthored?.(registry);
      }
      return toggleList(numId, ctx.tracked);
    },
  },
  {
    id: 'bulletList',
    kind: 'button',
    group: 'clause',
    label: '•',
    title: (reason?: string) => reason ? `Bulleted list — ${reason}` : 'Bulleted list',
    requires: 'selection',
    active: (state, doc) => {
      const numId = findListNumId(doc, 'bullet');
      if (numId === undefined) return false;
      return isActiveList(state, numId);
    },
    command: (ctx) => {
      let numId = findListNumId(ctx.doc, 'bullet');
      if (numId === undefined) {
        let registry = ctx.doc?.resolve.numbering ?? { abstractNums: {}, nums: {} };
        const abs = addAbstractNum(registry, {
          levels: { 0: { level: 0, numFmt: 'bullet', lvlText: '•', start: 1 } }
        });
        const num = addNum(abs.registry, abs.id);
        registry = num.registry;
        numId = num.id;
        ctx.onNumberingAuthored?.(registry);
      }
      return toggleList(numId, ctx.tracked);
    },
  },
  {
    id: 'demote',
    kind: 'button',
    group: 'clause',
    label: '⇥',
    title: 'Demote clause (Tab)',
    requires: 'list',
    command: (ctx) => demoteListLevel(ctx.tracked),
  },
  {
    id: 'promote',
    kind: 'button',
    group: 'clause',
    label: '⇤',
    title: 'Promote clause (Shift+Tab)',
    requires: 'list',
    command: (ctx) => promoteListLevel(ctx.tracked),
  },
  {
    id: 'restartNumbering',
    kind: 'button',
    group: 'clause',
    label: '1↺',
    title: (reason?: string) => reason ? `Restart numbering here — ${reason}` : 'Restart numbering here',
    requires: 'list',
    command: (ctx) => (state, dispatch) => {
      const { from, to } = state.selection;
      let currentNumId: string | undefined;
      let currentLevel = 0;

      state.doc.nodesBetween(from, to, (node) => {
        if (currentNumId === undefined && node.type.name === 'paragraph') {
          const pPr = (node.attrs['ooxml']?.pPr ?? {}) as Record<string, any>;
          if (pPr['numbering']) {
            currentNumId = pPr['numbering'].numId;
            currentLevel = pPr['numbering'].level ?? 0;
          }
        }
      });

      if (currentNumId === undefined) return false;

      let registry = ctx.doc?.resolve.numbering;
      if (!registry) return false;
      
      const num = registry.nums[currentNumId];
      if (!num) return false;

      const abstractNumId = num.abstractNumId;
      const { registry: nextRegistry, id: newNumId } = addNum(
        registry, 
        abstractNumId, 
        {}, 
        { [currentLevel]: 1 }
      );

      if (dispatch) {
        ctx.onNumberingAuthored?.(nextRegistry);
      }

      return toggleList(newNumId, ctx.tracked)(state, dispatch);
    }
  },
  planned({
    id: 'crossReference',
    group: 'clause',
    label: '§→',
    title: 'Cross-reference a clause',
    note: 'A `REF` field to a bookmarked clause, so "as defined in clause 4.2" follows the clause when it renumbers. Fields are modelled; bookmarks would need authoring.',
  }),

  // --- Insert -------------------------------------------------------------
  {
    id: 'pageBreak',
    kind: 'button',
    group: 'insert',
    label: '⤓',
    title: 'Page break',
    command: (_ctx) => (state, dispatch) => {
      if (dispatch) {
        // The AST shape for a break is a flat `breakType` field, not nested under `br`.
        // pmToAst's payload() spreads ooxml verbatim, so `{ breakType: 'page' }` is
        // what the emitter reads on export.
        const br = state.schema.nodes.lineBreak!.create({ ooxml: { breakType: 'page' } });
        dispatch(state.tr.replaceSelectionWith(br).scrollIntoView());
      }
      return true;
    },
  },
  planned({
    id: 'sectionBreak',
    group: 'insert',
    label: '§',
    title: 'Section break',
    note: '`w:sectPr` in a paragraph. Changes headers, footers and page setup from that point.',
  }),
  {
    id: 'insertTable',
    kind: 'select',
    group: 'insert',
    label: '⊞',
    title: 'Insert table',
    // Note: a drag-to-size grid picker is a planned refinement.
    options: [
      { value: '2x2', label: '2 × 2' },
      { value: '3x3', label: '3 × 3' },
      { value: '3x2', label: '3 × 2' },
      { value: '4x2', label: '4 × 2' },
      { value: '5x2', label: '5 × 2' },
    ],
    command: (ctx, value) => {
      const parts = value.split('x');
      const cols = parseInt(parts[0]!, 10);
      const rows = parseInt(parts[1]!, 10);
      return insertTable(rows, cols, ctx);
    },
  },
  planned({
    id: 'insertImage',
    group: 'insert',
    label: '🖼',
    title: 'Insert image',
    note: 'Needs a new media part and a relationship — the same allocation the comments part already does.',
  }),
  {
    id: 'hyperlink',
    kind: 'button',
    group: 'insert',
    label: '🔗',
    title: (reason) => reason ? `Hyperlink — ${reason}` : 'Hyperlink',
    requires: (state) => state.selection.empty ? 'Select text to hyperlink' : true,
    command: (ctx) => insertHyperlink(window.prompt('URL:') || '', ctx.tracked),
  },
  planned({
    id: 'footnote',
    group: 'insert',
    label: '†',
    title: 'Footnote',
    note: 'footnotes.xml is carried through the package but not modelled.',
  }),

  // --- Table --------------------------------------------------------------
  {
    id: 'rowInsert',
    kind: 'button',
    group: 'table',
    label: '⊕—',
    title: (reason) => reason ? `Insert row — ${reason}` : 'Insert row',
    // Row insert/delete now record a tracked change (w:ins/w:del in trPr);
    // column insert/delete still refuse under tracking because cell-level
    // accept/reject is not yet built.
    command: (ctx) => insertRow('below', ctx.tracked),
  },
  {
    id: 'rowDelete',
    kind: 'button',
    group: 'table',
    label: '⊖—',
    title: (reason) => reason ? `Delete row — ${reason}` : 'Delete row',
    command: (ctx) => deleteRow(ctx.tracked),
  },
  {
    id: 'columnInsert',
    kind: 'button',
    group: 'table',
    label: '⊕|',
    title: (reason) => reason ? `Insert column — ${reason}` : 'Insert column',
    // Column insert/delete refuse under tracking because cell-level accept/reject
    // is not yet built — see tables.ts and HANDOFF §7.21.
    command: (ctx) => insertColumn('right', ctx.tracked),
  },
  {
    id: 'columnDelete',
    kind: 'button',
    group: 'table',
    label: '⊖|',
    title: (reason) => reason ? `Delete column — ${reason}` : 'Delete column',
    command: (ctx) => deleteColumn(ctx.tracked),
  },
  {
    id: 'mergeCells',
    kind: 'button',
    group: 'table',
    label: '⊟',
    title: 'Merge cells',
    requires: 'table',
    command: (ctx) => mergeCells(ctx.tracked),
  },
  {
    id: 'headerRow',
    kind: 'button',
    group: 'table',
    label: '⊤',
    title: 'Repeat as header row',
    requires: 'table',
    note: '`w:tblHeader`. Parsed and serialized, but nothing in layout repeats it — a named gap.',
    active: (state) => isTableRowPropActive(state, 'isHeader'),
    command: (ctx) => toggleTableRowProp('isHeader', ctx.tracked),
  },

  // --- Review -------------------------------------------------------------
  {
    kind: 'button',
    id: 'newComment',
    group: 'comments',
    label: '💬',
    title: 'New comment',
    requires: 'selection',
    command: (ctx) => () => {
      if (ctx.onNewComment) {
        ctx.onNewComment();
        return true;
      }
      return false;
    },
  },
  {
    id: 'prevChange',
    kind: 'button',
    group: 'changes',
    label: '‹',
    title: 'Previous change',
    command: () => (state, dispatch) => {
      const pos = findChange(state, false);
      if (pos === undefined) return false;
      if (dispatch) {
        const $pos = state.doc.resolve(pos);
        dispatch(state.tr.setSelection(Selection.near($pos)).scrollIntoView());
      }
      return true;
    }
  },
  {
    id: 'nextChange',
    kind: 'button',
    group: 'changes',
    label: '›',
    title: 'Next change',
    command: () => (state, dispatch) => {
      const pos = findChange(state, true);
      if (pos === undefined) return false;
      if (dispatch) {
        const $pos = state.doc.resolve(pos);
        dispatch(state.tr.setSelection(Selection.near($pos)).scrollIntoView());
      }
      return true;
    }
  },
  {
    id: 'displayMode',
    kind: 'select',
    group: 'changes',
    label: '👁',
    title: 'Show final / original / all markup',
    options: [
      { value: 'all', label: 'All markup' },
      { value: 'final', label: 'Final' },
      { value: 'original', label: 'Original' },
    ],
    value: (_state, ctx) => ctx.displayMode ?? 'all',
    command: (ctx, value) => () => {
      if (ctx.onDisplayModeChange) {
        ctx.onDisplayModeChange(value as 'all' | 'final' | 'original');
        return true;
      }
      return false;
    }
  },

  // --- Document -----------------------------------------------------------
  planned({
    id: 'find',
    group: 'document',
    label: '🔍',
    title: 'Find and replace',
    note: 'Has to search across run boundaries — a phrase is routinely split into several `w:r` by nothing more than a spellcheck marker.',
  }),
  {
    id: 'goToClause',
    kind: 'button',
    group: 'document',
    label: '§?',
    title: 'Go to clause',
    command: (ctx) => (state, dispatch) => {
      const targetLabel = window.prompt('Enter clause number (e.g. 1.1 or (a)):');
      if (!targetLabel) return true;
      
      let targetPos = -1;
      state.doc.descendants((node, pos) => {
        if (targetPos !== -1) return false;
        if (node.type.name === 'paragraph') {
          const ooxml = node.attrs['ooxml'] as any;
          if (ooxml && typeof ooxml.id === 'string') {
            const label = ctx.doc?.listLabels?.get(ooxml.id);
            if (label && label.text === targetLabel) {
              targetPos = pos;
              return false;
            }
          }
        }
      });
      
      if (targetPos !== -1 && dispatch) {
        dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(targetPos))).scrollIntoView());
      } else if (targetPos === -1) {
        window.alert(`Clause ${targetLabel} not found.`);
      }
      return true;
    }
  },
  {
    id: 'wordCount',
    kind: 'button',
    group: 'document',
    label: '#',
    title: 'Word count',
    command: () => (state) => {
      let text = '';
      state.doc.descendants((node) => {
        if (node.isText) {
          if (!node.marks.some(m => m.type.name === 'del')) {
            text += node.text;
          }
        } else if (node.isBlock) {
          text += ' ';
        }
      });
      const count = (text.match(/\S+/g) ?? []).length;
      window.alert(`Word count: ${count}`);
      return true;
    }
  },
  planned({
    id: 'pageSetup',
    group: 'document',
    label: '⎙',
    title: 'Page setup',
    note: '`w:sectPr` — margins, size, orientation. The paginator reads all of it; nothing writes it.',
  }),
  planned({
    id: 'headersFooters',
    group: 'document',
    label: '⌐',
    title: 'Headers and footers',
    note: 'Parsed, rendered in the preview, and not editable.',
  }),

  // --- Text, continued ----------------------------------------------------
  {
    kind: 'select',
    id: 'charStyle',
    group: 'text',
    label: 'aA',
    title: 'Character style',
    options: [
      { value: '', label: 'Default' },
      { value: 'Strong', label: 'Strong' },
      { value: 'Emphasis', label: 'Emphasis' },
    ],
    value: (state) => {
      const existing = (state.storedMarks ?? state.selection.$from.marks()).find((m) => m.type.name === 'run');
      const ooxml = existing?.attrs['ooxml'] as any;
      return ooxml?.rPr?.styleId ?? '';
    },
    command: (ctx, value) => setRunProp('styleId', ctx.tracked, value === '' ? undefined : value),
  },
  {
    id: 'changeCase',
    kind: 'button',
    group: 'text',
    label: 'Aa',
    title: 'Change case',
    requires: (state) => {
      if (state.selection.empty) return 'Select text to change case';
      if (state.selection.$from.parent !== state.selection.$to.parent) return 'Cross-paragraph selection not supported';
      return true;
    },
    note: 'Rewrites the text itself, tracked as insert-and-delete. Restricted to a single paragraph to avoid structural corruption.',
    command: (_ctx) => (state, dispatch) => {
      if (state.selection.empty) return false;
      if (state.selection.$from.parent !== state.selection.$to.parent) return false;
      const { from, to } = state.selection;
      
      const text = state.doc.textBetween(from, to);
      if (!text) return false;
      
      let transform: (s: string) => string;
      if (text === text.toLowerCase()) {
        transform = (s) => s.replace(/\b\w/g, c => c.toUpperCase());
      } else if (text === text.replace(/\b\w/g, c => c.toUpperCase())) {
        transform = (s) => s.toUpperCase();
      } else if (text === text.toUpperCase()) {
        transform = (s) => s.toLowerCase();
      } else {
        transform = (s) => s.toUpperCase();
      }

      if (dispatch) {
        const tr = state.tr;
        const nodes: Node[] = [];
        state.doc.nodesBetween(from, to, (node, pos) => {
          if (node.isText && node.text) {
            const start = Math.max(from, pos);
            const end = Math.min(to, pos + node.nodeSize);
            const sliceText = node.text.substring(start - pos, end - pos);
            nodes.push(state.schema.text(transform(sliceText), node.marks));
          }
        });
        
        const fragment = Fragment.from(nodes);
        tr.replace(from, to, new Slice(fragment, 0, 0));
        dispatch(tr);
      }
      return true;
    }
  },
  {
    kind: 'select',
    id: 'language',
    group: 'text',
    label: 'EN',
    title: 'Proofing language',
    options: [
      { value: '', label: 'Default' },
      { value: 'en-US', label: 'English (US)' },
      { value: 'en-GB', label: 'English (UK)' },
    ],
    value: (state) => {
      const existing = (state.storedMarks ?? state.selection.$from.marks()).find((m) => m.type.name === 'run');
      const ooxml = existing?.attrs['ooxml'] as any;
      return ooxml?.rPr?.lang?.value ?? '';
    },
    command: (ctx, value) => setRunProp('lang', ctx.tracked, value === '' ? undefined : { value }),
  },
  {
    id: 'noProof',
    kind: 'button',
    group: 'text',
    label: 'no',
    title: 'Do not check spelling',
    requires: 'selection',
    active: (state) => isActive(state, 'noProof'),
    command: (ctx) => toggleRunProp('noProof', ctx.tracked),
  },
  {
    id: 'pasteSpecial',
    kind: 'button',
    group: 'text',
    label: 'PT',
    title: 'Paste as plain text',
    command: (_ctx) => (_state, dispatch, view) => {
      if (dispatch && view) {
        navigator.clipboard.readText().then(text => {
          if (!text) return;
          view.dispatch(view.state.tr.insertText(text));
        }).catch(err => {
          console.error('Failed to read clipboard', err);
        });
      }
      return true;
    }
  },

  // --- Paragraph, continued -----------------------------------------------
  {
    id: 'keepLines',
    kind: 'button',
    group: 'paragraph',
    label: '≡',
    title: 'Keep lines together',
    active: (state: EditorState) => isParagraphPropActive(state, 'keepLines'),
    command: (ctx) => toggleParagraphProp('keepLines', ctx.tracked),
  },
  {
    id: 'pageBreakBefore',
    kind: 'button',
    group: 'paragraph',
    label: '⇟',
    title: 'Page break before',
    active: (state: EditorState) => isParagraphPropActive(state, 'pageBreakBefore'),
    command: (ctx) => toggleParagraphProp('pageBreakBefore', ctx.tracked),
  },
  {
    id: 'widowControl',
    kind: 'button',
    group: 'paragraph',
    label: 'W/O',
    title: 'Widow and orphan control',
    active: (state: EditorState) => isParagraphPropActive(state, 'widowControl'),
    command: (ctx) => toggleParagraphProp('widowControl', ctx.tracked),
  },
  planned({
    id: 'tabStops',
    group: 'paragraph',
    label: 'Tab',
    title: 'Tab stops',
    note: '`w:tabs`. How signature blocks and old-style numbered clauses are actually aligned - without it those documents cannot be edited faithfully.',
  }),

  // --- Clauses, continued -------------------------------------------------
  planned({
    id: 'listDefinition',
    group: 'clause',
    label: '1ai',
    title: 'Multilevel numbering scheme',
    note: 'Edit `w:abstractNum` levels directly - the format, start value and indent of each level. This is what makes a house numbering style, and it is the difference between a list and a contract structure.',
  }),
  planned({
    id: 'definedTerms',
    group: 'clause',
    label: 'T',
    title: 'Defined terms',
    note: 'Find every term defined in quotes, then flag uses that were never defined and definitions never used. A drafting check with no equivalent in Word.',
  }),

  // --- Insert, continued --------------------------------------------------
  planned({
    id: 'bookmark',
    group: 'insert',
    label: 'BM',
    title: 'Bookmark',
    note: '`w:bookmarkStart`/`End`. A prerequisite for cross-references - a REF field needs something to point at.',
  }),
  planned({
    id: 'toc',
    group: 'insert',
    label: 'TOC',
    title: 'Table of contents',
    note: 'A `TOC` field. Fields are already modelled and evaluated, so this is closer than it looks.',
  }),
  planned({
    id: 'insertField',
    group: 'insert',
    label: '{ }',
    title: 'Insert field',
    note: 'DATE, PAGE, NUMPAGES, DOCPROPERTY. `evaluateField` already computes these for the preview.',
  }),
  planned({
    id: 'signatureBlock',
    group: 'insert',
    label: 'Sig',
    title: 'Signature block',
    note: 'A table with the parties, names, titles and dates. Templated rather than drawn by hand, because everyone builds the same one badly.',
  }),
  planned({
    id: 'contentControl',
    group: 'insert',
    label: 'CC',
    title: 'Content control',
    note: '`w:sdt`. The bridge to Tag mode - this is the container a data binding attaches to.',
  }),

  // --- Table, continued ---------------------------------------------------
  {
    id: 'splitCells',
    kind: 'button',
    group: 'table',
    label: 'Spl',
    title: 'Split cells',
    requires: 'table',
    command: (ctx) => splitCells(ctx.tracked),
  },
  {
    kind: 'select',
    id: 'cellAlign',
    group: 'table',
    label: 'VA',
    title: 'Cell vertical alignment',
    requires: 'table',
    options: [
      { value: '', label: 'Default' },
      { value: 'top', label: 'Top' },
      { value: 'center', label: 'Center' },
      { value: 'bottom', label: 'Bottom' },
    ],
    value: (state) => {
      let align = '';
      const $from = state.selection.$from;
      for (let d = $from.depth; d > 0; d--) {
        if ($from.node(d).type.name === 'tableCell') {
          const ooxml = $from.node(d).attrs['ooxml'] as any;
          align = ooxml?.tcPr?.vAlign ?? '';
          break;
        }
      }
      return align;
    },
    command: (ctx, value) => setTableCellProp('vAlign', value === '' ? undefined : value, ctx.tracked),
  },
  {
    id: 'cellMargins',
    kind: 'button',
    group: 'table',
    label: 'CM',
    title: 'Cell margins',
    requires: 'table',
    note: '`w:tblCellMar`, and per-cell `w:tcMar`.',
    command: (ctx) => (state, dispatch) => {
      const found = findTable(state);
      if (!found) return false;
      
      const cellOoxml = (found.cellNode.attrs['ooxml'] ?? {}) as any;
      const tcPr = cellOoxml['tcPr'] ?? {};
      const margins = tcPr['margins'];
      
      const currentStart = cellMarginTwips(margins?.start) ?? 108;
      
      const v = window.prompt('Uniform cell margin (twips)?', currentStart.toString());
      if (v === null) return false;
      const num = parseInt(v, 10);
      if (isNaN(num)) return false;
      
      let newMargins: any = undefined;
      
      if (num !== 0 || margins !== undefined) {
        newMargins = uniformCellMargins(num, !!margins?.legacyEdgeNames);
      }
      
      return setTableCellProp('margins', newMargins, ctx.tracked)(state, dispatch);
    },
  },
  {
    kind: 'select',
    id: 'tableBorders',
    group: 'table',
    label: 'Borders',
    title: 'Table borders',
    requires: 'table',
    options: [
      { value: 'none', label: 'No borders' },
      { value: 'outside', label: 'Outside borders' },
      { value: 'all', label: 'All borders' },
      { value: 'custom', label: 'Custom...', disabled: true },
    ],
    value: () => '',
    command: (ctx, value) => (state, dispatch) => {
      const found = findTable(state);
      if (!found) return false;
      const tblPr = found.tableNode.attrs['ooxml']?.tblPr ?? {};
      const legacyEdgeNames = tblPr.borders?.legacyEdgeNames;
      
      const noBorder = { style: 'none' };
      
      let newBorders: any = {};
      if (legacyEdgeNames) newBorders.legacyEdgeNames = true;
      
      const stdBorder = { style: 'single', size: { value: 4 }, color: 'auto' };
      
      if (value === 'none') {
        newBorders = {
          top: noBorder, bottom: noBorder,
          insideH: noBorder, insideV: noBorder,
          between: noBorder
        };
        if (legacyEdgeNames) {
          newBorders.left = noBorder; newBorders.right = noBorder;
        } else {
          newBorders.start = noBorder; newBorders.end = noBorder;
        }
      } else if (value === 'outside') {
        newBorders = {
          top: stdBorder, bottom: stdBorder,
          insideH: noBorder, insideV: noBorder,
          between: noBorder
        };
        if (legacyEdgeNames) {
          newBorders.left = stdBorder; newBorders.right = stdBorder;
        } else {
          newBorders.start = stdBorder; newBorders.end = stdBorder;
        }
      } else if (value === 'all') {
        newBorders = {
          top: stdBorder, bottom: stdBorder,
          insideH: stdBorder, insideV: stdBorder,
        };
        if (legacyEdgeNames) {
          newBorders.left = stdBorder; newBorders.right = stdBorder;
        } else {
          newBorders.start = stdBorder; newBorders.end = stdBorder;
        }
      }
      
      return setTableBorders(newBorders, ctx.tracked)(state, dispatch);
    },
  },
  {
    kind: 'button',
    id: 'sortTable',
    group: 'table',
    label: 'Srt',
    title: 'Sort rows',
    requires: (state) => {
      const found = findTable(state);
      if (!found) return 'Put the caret in a table to sort rows';
      if (hasVMerge(found.tableNode)) return 'Table contains a merged column — sort is not supported';
      return true;
    },
    command: (ctx) => sortTable('asc', ctx.tracked),
  },

  // --- Document, continued ------------------------------------------------
  planned({
    id: 'pageNumbers',
    group: 'document',
    label: '#p',
    title: 'Page numbers',
    note: 'PAGE field in footer. Evaluation works, insertion needs a header/footer editing surface.',
  }),
  {
    id: 'stylesManager',
    kind: 'button',
    group: 'document',
    label: 'Sty',
    title: 'Styles — every style this document defines, not just the five in the dropdown',
    command: () => () => revealPanel('Styles'),
  },
  {
    id: 'navigator',
    kind: 'button',
    group: 'document',
    label: 'Nav',
    title: 'Navigator — jump to the clause list in the dock',
    command: () => () => revealPanel('Navigator'),
  },
  planned({
    id: 'documentProperties',
    group: 'document',
    label: 'Inf',
    title: 'Document properties',
    note: 'core.xml and app.xml. Carried through the package untouched today.',
  }),
  planned({
    id: 'inspect',
    group: 'document',
    label: 'Cln',
    title: 'Inspect and clean',
    note: "Find what should not be sent out: the other side's comments, resolved revisions, hidden text, author names, last-edited-by. Sending a draft with internal comments still in it is a real and expensive accident.",
  }),
  planned({
    id: 'exportPdf',
    group: 'document',
    label: 'PDF',
    title: 'Export as PDF',
    note: 'The layout engine already produces page geometry, which is most of the work.',
  }),
  planned({
    id: 'consistency',
    group: 'document',
    label: 'Chk',
    title: 'Consistency check',
    note: 'Numbering with gaps, cross-references pointing at nothing, defined terms used but never defined, two clauses numbered 7.2. The check a lawyer does by eye at 11pm.',
  }),

  // --- Review: changes ----------------------------------------------------
  {
    kind: 'button',
    id: 'acceptAll',
    group: 'changes',
    label: 'AA',
    title: 'Accept all changes',
    command: (ctx) => () => {
      if (ctx.onAcceptAll) {
        ctx.onAcceptAll();
        return true;
      }
      return false;
    },
  },
  {
    kind: 'button',
    id: 'rejectAll',
    group: 'changes',
    label: 'RA',
    title: 'Reject all changes',
    command: (ctx) => () => {
      if (ctx.onRejectAll) {
        ctx.onRejectAll();
        return true;
      }
      return false;
    },
  },
  {
    kind: 'select',
    id: 'filterAuthor',
    group: 'changes',
    label: 'By',
    title: 'Filter by author',
    options: (_state, ctx) => {
      if (!ctx.doc) return [];
      const revisions = listRevisions(ctx.doc.body.children);
      const authors = new Set(revisions.map(r => r.author).filter(Boolean));
      return Array.from(authors).map(a => ({ value: a, label: a }));
    },
    command: (ctx, value) => (_state, dispatch) => {
      if (dispatch) ctx.onFilterAuthor?.(value);
      return true;
    },
  },

  // --- Review: comments ---------------------------------------------------
  {
    kind: 'button',
    id: 'resolveComment',
    group: 'comments',
    label: 'Res',
    title: 'Resolve comment',
    requires: (state) => getFocusedComment(state) !== undefined ? true : 'Select a comment first',
    command: (ctx) => (state, dispatch) => {
      const commentId = getFocusedComment(state);
      if (dispatch && commentId) ctx.onToggleResolved?.(commentId);
      return true;
    }
  },
  {
    kind: 'button',
    id: 'replyComment',
    group: 'comments',
    label: 'Rep',
    title: 'Reply to comment',
    requires: (state) => getFocusedComment(state) !== undefined ? true : 'Select a comment first',
    command: (ctx) => (state, dispatch) => {
      const commentId = getFocusedComment(state);
      if (dispatch && commentId) ctx.onStartReply?.(commentId);
      return true;
    }
  },

  // --- Review: compare ----------------------------------------------------
  {
    kind: 'button',
    id: 'compareVersions',
    group: 'compare',
    label: 'Cmp',
    title: 'Compare with another version',
    command: (ctx) => () => {
      if (ctx.onCompare) {
        ctx.onCompare();
        return true;
      }
      return false;
    },
  },
  planned({
    id: 'compareToPlaybook',
    group: 'compare',
    label: 'Std',
    title: 'Compare against the standard',
    note: 'The question actually asked of a counterparty draft: how does this differ from our template? Same diff engine, different second document.',
  }),

  // --- Review: protect ----------------------------------------------------
  planned({
    id: 'lockTracking',
    group: 'protect',
    label: 'Lck',
    title: 'Lock tracked changes',
    note: '`w:documentProtection w:edit="trackedChanges"` with a hash. Stops the other side turning tracking off and editing silently - the single most useful protection setting in a negotiation, and the one nobody knows is there.',
  }),
  planned({
    id: 'restrictEditing',
    group: 'protect',
    label: 'Rst',
    title: 'Restrict editing',
    note: 'Read-only except for ranges marked editable - how you send a contract where only the commercial terms may be touched.',
  }),
  planned({
    id: 'finalise',
    group: 'protect',
    label: 'Fin',
    title: 'Finalise',
    note: 'Accept everything, resolve every comment, strip metadata, mark final. The execution-copy step, done in one place so none of it is forgotten.',
  }),

  // --- Tag: fields --------------------------------------------------------
  planned({
    id: 'bindField',
    group: 'fields',
    label: '{{}}',
    title: 'Bind selection to a field',
    requires: 'selection',
    note: 'Wrap the selection in a `w:sdt` with a `w:dataBinding` XPath into the custom XML part. `sdtPr` is preserved as raw XML rather than parsed today - parsing it is the first real step of the configurator.',
  }),
  planned({
    id: 'fieldPalette',
    group: 'fields',
    label: 'Fld',
    title: 'Available fields',
    note: 'The intake schema, listed, with each field showing where in the document it is used - and, more usefully, where it is not.',
  }),
  planned({
    id: 'fieldFormat',
    group: 'fields',
    label: 'Fmt',
    title: 'Field format',
    note: 'Dates, currency, numbers spelled out in words - "one hundred thousand pounds (100,000)" is one field rendered twice, and getting the two out of step is a classic contract defect.',
  }),
  planned({
    id: 'fieldDefault',
    group: 'fields',
    label: 'Def',
    title: 'Default and placeholder',
    note: 'What shows when there is no value, and whether that is allowed to reach a generated document at all.',
  }),
  planned({
    id: 'unboundReport',
    group: 'fields',
    label: 'Unb',
    title: 'Unbound and unused',
    note: 'Every placeholder with no binding, every field never placed. The report that decides whether a template is finished.',
  }),

  // --- Tag: logic ---------------------------------------------------------
  {
    id: 'conditional',
    kind: 'button',
    group: 'logic',
    label: 'if',
    title: 'Conditional region',
    note: 'Wraps the selection in a block-level `w:sdt` tagged `cond.<label>` (DESIGN.md §5). Placement and rendering only - deciding whether the condition actually holds is the rule builder, not this.',
    // Prompted rather than opening a dialog: matches insertHyperlink's URL
    // prompt just above and every other quick-text command in this file.
    // A cancelled or blank prompt is a no-op, not an unlabelled region nobody
    // can find again in the rail.
    command: () => {
      const label = window.prompt('Condition label (e.g. "EU governing law"):');
      if (label === null || label.trim() === '') return () => false;
      return wrapInConditionalRegion(label.trim());
    },
  },
  {
    id: 'variantTable',
    kind: 'button',
    group: 'logic',
    label: 'var',
    title: 'Variant table',
    note: 'A jurisdiction-driven lookup, not a condition (DESIGN.md §6) - "non-compete is 12 months, except 0 in California and 6 in the EU." Wraps the selection as the case.default fallback, then wraps that in a variant.<field> table, so the fallback is never absent even at creation.',
    command: () => {
      const label = window.prompt('What is this table keyed on? (e.g. "Non-compete term"):');
      if (label === null || label.trim() === '') return () => false;
      return insertVariantTable(label.trim());
    },
  },
  {
    id: 'variantCase',
    kind: 'button',
    group: 'logic',
    label: '+case',
    title: 'Add variant case',
    requires: (state) =>
      findEnclosingVariantTable(state.selection.$from) !== undefined ||
      'Place the caret inside a variant table first',
    note: 'Appends an empty case.<value> to the enclosing variant table, alongside its existing cases and fallback.',
    command: (): Command => (state, dispatch) => {
      const value = window.prompt('Match value for this case (e.g. "US-CA" or "EU"):');
      if (value === null || value.trim() === '') return false;
      return addVariantCase(value.trim())(state, dispatch);
    },
  },
  planned({
    id: 'repeat',
    group: 'logic',
    label: 'for',
    title: 'Repeating region',
    note: 'One row or clause per item - parties, deliverables, a schedule of fees. The other block-`w:sdt` case.',
  }),
  planned({
    id: 'optionalClause',
    group: 'logic',
    label: 'opt',
    title: 'Optional clause',
    note: 'A conditional the person assembling the contract answers, rather than the data.',
  }),
  planned({
    id: 'computed',
    group: 'logic',
    label: 'fx',
    title: 'Computed value',
    note: 'A value derived from others - end date from start plus term, total from a rate. Must be recomputed at generation, never typed.',
  }),

  // --- Tag: clause library ------------------------------------------------
  {
    id: 'insertFromLibrary',
    kind: 'button',
    group: 'library',
    label: 'Ins',
    title: 'Insert from library — reveals the Clauses panel in the dock',
    // `panels/ClauseLibraryPanel.tsx`'s own header comment: this button
    // "stays `planned()`; this panel... is the real interaction" — the
    // panel already does read+insert (#32/U4); this button just needs to
    // surface it, same `revealPanel` pattern as `stylesManager`/`navigator`.
    command: () => () => revealPanel('Clauses'),
  },
  planned({
    id: 'saveToLibrary',
    group: 'library',
    label: 'Sav',
    title: 'Save clause to library',
    note: 'Promote a clause that survived negotiation into the standard set.',
  }),
  planned({
    id: 'clauseVariants',
    group: 'library',
    label: 'Var',
    title: 'Clause variants',
    note: 'Preferred, fallback, walk-away. The playbook, in the document rather than in a PDF nobody opens.',
  }),

  // --- Tag: signatures (#31/U3) --------------------------------------------
  // Three conventional roles, proposed on #31 and not a closed enum -
  // `classifySignatureBlock` (@agmx/ooxml-model) reads any `sig.<role>` tag
  // back out, so a document is free to carry a role beyond these three.
  // These three get insert commands because they cover the two-party
  // framing the field catalog already assumes, plus the next most common
  // real case, without the editor trying to enumerate every signer type
  // (notary, guarantor, ...) up front.
  {
    id: 'sigCompany',
    kind: 'button',
    group: 'signatures',
    label: 'Co',
    title: 'Company signature block',
    note: 'Wraps the selection in a block-level `w:sdt` tagged `sig.company`. Placement only - signer routing is Platform\'s, not this engine\'s.',
    command: () => wrapInSignatureBlock('company', 'Company'),
  },
  {
    id: 'sigCounterparty',
    kind: 'button',
    group: 'signatures',
    label: 'Ctp',
    title: 'Counterparty signature block',
    note: 'Wraps the selection in a block-level `w:sdt` tagged `sig.counterparty`.',
    command: () => wrapInSignatureBlock('counterparty', 'Counterparty'),
  },
  {
    id: 'sigWitness',
    kind: 'button',
    group: 'signatures',
    label: 'Wit',
    title: 'Witness signature block',
    note: 'Wraps the selection in a block-level `w:sdt` tagged `sig.witness`.',
    command: () => wrapInSignatureBlock('witness', 'Witness'),
  },

  // --- Tag: data source ---------------------------------------------------
  planned({
    id: 'dataSchema',
    group: 'data',
    label: 'Src',
    title: 'Data source',
    note: 'The custom XML part the bindings point into. Retained byte-for-byte through a round-trip today, but never modelled - so we preserve it perfectly and cannot read it.',
  }),
  planned({
    id: 'sampleData',
    group: 'data',
    label: 'Smp',
    title: 'Sample data',
    note: 'A set of values to preview with, kept beside the template rather than typed in each time.',
  }),
  planned({
    id: 'validateBindings',
    group: 'data',
    label: 'Val',
    title: 'Validate bindings',
    note: 'Every XPath resolves, every required field is bound, no binding points at a node the schema does not have.',
  }),

  // --- Tag: generate ------------------------------------------------------
  planned({
    id: 'previewWithData',
    group: 'output',
    label: 'Prv',
    title: 'Preview with data',
    note: 'The template rendered with sample values - the only honest way to know a template works, and the same argument as rendering a real document rather than reasoning about the code.',
  }),
  planned({
    id: 'generate',
    group: 'output',
    label: 'Gen',
    title: 'Generate document',
    note: 'Produce the agreement: resolve bindings, run the logic, drop the tagging, leave a clean .docx. The `preferSource` slicing means everything untouched stays byte-identical.',
  }),
  planned({
    id: 'roundTripCheck',
    group: 'output',
    label: 'Chk',
    title: 'Check the generated file',
    note: 'Run the generated document back through import and fidelity, so a broken template is caught here rather than by the counterparty.',
  }),

  // --- Text: the rest of what a drafter reaches for ------------------------
  {
    kind: 'button',
    id: 'formatPainter',
    group: 'text',
    label: 'FP',
    title: 'Format painter',
    note: 'Lift `w:rPr` from one run and apply to another. Note: Single-use for now; double-click-to-stick is a planned refinement.',
    active: (state) => formatPainterKey.getState(state) !== null,
    command: () => pickupFormatPainter(),
  },
  {
    kind: 'button',
    id: 'letterSpacing',
    group: 'text',
    label: 'A-A',
    title: 'Character spacing',
    requires: 'selection',
    command: (ctx) => (state, dispatch) => {
      const existing = (state.storedMarks ?? state.selection.$from.marks()).find((m) => m.type.name === 'run');
      const ooxml = existing?.attrs['ooxml'] as any;
      const current = ooxml?.rPr?.spacing?.value ?? 0;
      const v = window.prompt('Letter spacing (in twips)?', String(current));
      if (v === null) return false;
      const num = parseInt(v, 10);
      const val = isNaN(num) || num === 0 ? undefined : { value: num };
      return setRunProp('spacing', ctx.tracked, val)(state, dispatch);
    },
  },
  {
    kind: 'select',
    id: 'insertSymbol',
    group: 'text',
    label: 'Sym',
    title: 'Symbol',
    options: [
      { value: '', label: '-- Symbol --' },
      { value: '§', label: '§  Section' },
      { value: '¶', label: '¶  Paragraph' },
      { value: '—', label: '—  Em dash' },
      { value: '–', label: '–  En dash' },
      { value: '£', label: '£  Pound' },
      { value: '€', label: '€  Euro' },
      { value: '¥', label: '¥  Yen' },
      { value: '®', label: '®  Registered' },
      { value: '©', label: '©  Copyright' },
      { value: '™', label: '™  Trademark' },
      { value: '…', label: '…  Ellipsis' },
      { value: '°', label: '°  Degree' },
      { value: '½', label: '½  Half' },
      { value: '≠', label: '≠  Not equal' },
    ],
    value: () => '',
    command: (_ctx, value) => (state, dispatch) => {
      if (!value || state.selection.empty === undefined) {
        // reset selection, nothing to insert
        if (!value) return false;
      }
      if (dispatch) {
        dispatch(state.tr.insertText(value).scrollIntoView());
      }
      return true;
    },
  },
  {
    id: 'nonBreaking',
    kind: 'button',
    group: 'text',
    label: 'NB',
    title: 'Non-breaking space / hyphen',
    // Inserts U+00A0 (non-breaking space) or U+2011 (non-breaking hyphen)
    // as plain Unicode text. Word stores non-breaking spaces this way in w:t.
    // Note: w:noBreakHyphen is not modelled; U+2011 is a simplification — in
    // edge cases (line-breaking rules) a real w:noBreakHyphen behaves differently,
    // but that distinction is disproportionate to model here.
    command: (_ctx) => (state, dispatch) => {
      const choice = window.prompt('Insert: [s]pace or [h]yphen?', 's');
      if (!choice) return false;
      const char = choice.toLowerCase().startsWith('h') ? '\u2011' : '\u00A0';
      if (dispatch) dispatch(state.tr.insertText(char).scrollIntoView());
      return true;
    },
  },

  // --- Paragraph: the rest ------------------------------------------------
  {
    id: 'hangingIndent',
    kind: 'button',
    group: 'paragraph',
    label: 'Hng',
    title: 'Hanging indent',
    active: (state) => isHangingIndentActive(state),
    command: (ctx) => toggleHangingIndent(ctx.tracked),
  },
  planned({
    id: 'lineNumbers',
    group: 'paragraph',
    label: 'Ln#',
    title: 'Line numbering',
    note: '`w:lnNumType`. Required in pleadings and used in some negotiations so both sides can say "line 14" and mean the same line.',
  }),
  planned({
    id: 'direction',
    group: 'paragraph',
    label: 'RTL',
    title: 'Text direction',
    note: '`w:bidi`. Round-tripped as a raw property today - every corpus paragraph carries one - but nothing can set it, so a bilingual contract cannot be authored here.',
  }),

  // --- Clauses: the rest --------------------------------------------------
  {
    id: 'continueNumbering',
    kind: 'button',
    group: 'clause',
    label: 'Cnt',
    title: (reason?: string) => reason ? `Continue previous numbering — ${reason}` : 'Continue previous numbering',
    requires: (state) => {
      const precedingNumId = findPrecedingNumId(state);
      if (precedingNumId === undefined) return 'No preceding list to continue';
      return true;
    },
    command: (ctx) => (state, dispatch) => {
      const precedingNumId = findPrecedingNumId(state);
      if (precedingNumId === undefined) return false;
      return toggleList(precedingNumId, ctx.tracked)(state, dispatch);
    }
  },
  planned({
    id: 'numberingScheme',
    group: 'clause',
    label: '1/a',
    title: 'Change numbering format',
    note: 'Switch a level between 1.1, (a), (i) and so on - `w:numFmt` on the level, not a new list.',
  }),
  planned({
    id: 'splitClause',
    group: 'clause',
    label: 'Spl',
    title: 'Split clause',
    note: 'Break one clause into two properly numbered ones. Tracked, this is a paragraph-mark insertion, which is now recorded - see 7.14.',
  }),
  planned({
    id: 'insertSchedule',
    group: 'clause',
    label: 'Sch',
    title: 'Insert schedule or annex',
    note: 'A new section with its own numbering sequence and page setup. Schedules are where numbering schemes usually collapse.',
  }),

  // --- Insert: the rest ---------------------------------------------------
  planned({
    id: 'endnote',
    group: 'insert',
    label: 'End',
    title: 'Endnote',
    note: 'endnotes.xml, carried through the package but not modelled.',
  }),
  planned({
    id: 'tableOfAuthorities',
    group: 'insert',
    label: 'TOA',
    title: 'Table of authorities',
    note: 'A `TOA` field over marked citations. Specific to legal documents, which is the point - a general word processor treats it as an afterthought.',
  }),
  planned({
    id: 'watermark',
    group: 'insert',
    label: 'WM',
    title: 'Watermark',
    note: 'DRAFT, SUBJECT TO CONTRACT, WITHOUT PREJUDICE. A header-anchored drawing, and a legally meaningful label rather than decoration.',
  }),
  {
    id: 'columnBreak',
    kind: 'button',
    group: 'insert',
    label: '⤓|',
    title: 'Column break',
    command: (_ctx) => (state, dispatch) => {
      if (dispatch) {
        const br = state.schema.nodes.lineBreak!.create({ ooxml: { breakType: 'column' } });
        dispatch(state.tr.replaceSelectionWith(br).scrollIntoView());
      }
      return true;
    },
  },

  planned({
    id: 'insertDocument',
    group: 'insert',
    label: 'Doc+',
    title: 'Insert another document',
    note: 'Append a schedule or annex from a second .docx, remapping its styles and numbering into this one rather than importing a second set that collides.',
  }),

  // --- Table: the rest ----------------------------------------------------
  {
    id: 'distribute',
    kind: 'button',
    group: 'table',
    label: 'Dst',
    title: 'Distribute columns evenly',
    requires: 'table',
    command: (_ctx) => distributeColumns(),
  },
  {
    id: 'cantSplit',
    kind: 'button',
    group: 'table',
    label: 'Keep',
    title: 'Keep row on one page',
    requires: 'table',
    active: (state) => isTableRowPropActive(state, 'cantSplit'),
    command: (ctx) => toggleTableRowProp('cantSplit', ctx.tracked),
  },
  {
    id: 'splitTable',
    kind: 'button',
    group: 'table',
    label: 'ST',
    title: 'Split table',
    requires: 'table',
    command: (_ctx) => splitTable(),
  },
  planned({
    id: 'convertTable',
    group: 'table',
    label: 'T<>',
    title: 'Convert text and table',
    note: 'Text to table and back. How pasted schedules of fees usually arrive.',
  }),
  planned({
    id: 'tableStyle',
    group: 'table',
    label: 'Sty',
    title: 'Table style',
    requires: 'table',
    note: '`w:tblStyle` plus conditional formatting bands. Styles resolve already; nothing applies one.',
  }),
  planned({
    id: 'tableFormula',
    group: 'table',
    label: 'Sum',
    title: 'Formula',
    requires: 'table',
    note: 'A `=SUM(ABOVE)` field in a cell. Payment schedules that do not add up are a real defect, and this is the check for it.',
  }),

  // --- Proofing -----------------------------------------------------------
  planned({
    id: 'spellCheck',
    group: 'proofing',
    label: 'Spl',
    title: 'Spelling and grammar',
    note: 'Respecting `w:lang` and `w:noProof`, and skipping deleted text - flagging a typo inside a revision the other side already struck is noise.',
  }),
  planned({
    id: 'autocorrect',
    group: 'proofing',
    label: 'Auto',
    title: 'Autocorrect and smart quotes',
    note: 'Off by default and per-document. Straight quotes silently becoming curly ones inside a defined term is a real diff-noise problem when two sides compare drafts.',
  }),
  planned({
    id: 'accessibility',
    group: 'proofing',
    label: 'A11y',
    title: 'Accessibility check',
    note: 'Missing alt text, tables without header rows, colour-only meaning. Increasingly a procurement requirement rather than a nicety.',
  }),
  planned({
    id: 'readability',
    group: 'proofing',
    label: 'Rd',
    title: 'Plain-language check',
    note: 'Sentence length, nesting depth, undefined capitalised terms. What a plain-English drafting policy is enforced with.',
  }),

  // --- Document: the rest -------------------------------------------------
  planned({
    id: 'print',
    group: 'document',
    label: 'Prn',
    title: 'Print',
    note: 'With or without markup - printing a draft that silently hides tracked changes is how a redline gets missed.',
  }),
  planned({
    id: 'saveVersion',
    group: 'document',
    label: 'Ver',
    title: 'Save a version',
    note: 'Stamp the current state so it can be compared later. `compareVersions` already does the diff; nothing keeps the versions.',
  }),
  {
    // The audit trail itself is real, working, platform-owned data
    // (`apps/api`'s `ContractVersion` + `GET/POST /contracts/:id/versions`,
    // #91) — this control only asks the host to reveal it, same reasoning
    // as `onCompare` above having always been a host callback rather than
    // the engine inventing its own version-storage. `saveVersion` (just
    // above) stays `planned`: creating a version is a heavier action
    // (needs a change-note prompt, and a real call on when creating one is
    // appropriate) that deserves its own decision, not a byproduct of
    // wiring this button.
    id: 'versionHistory',
    kind: 'button',
    group: 'document',
    label: 'Hst',
    title: 'Version history',
    command: (ctx) => () => {
      if (ctx.onVersionHistory) {
        ctx.onVersionHistory();
        return true;
      }
      return false;
    },
  },
  planned({
    id: 'viewMode',
    group: 'document',
    label: 'Vw',
    title: 'View mode',
    note: 'Draft, print layout, and web. Draft is the fast one; print layout is the one that has to match Word exactly.',
  }),

  // --- Review: the rest ---------------------------------------------------
  planned({
    id: 'combineReviews',
    group: 'changes',
    label: 'Mrg',
    title: 'Combine reviewers',
    note: 'Merge two returned copies of the same draft into one set of revisions, attributed separately. What happens when a document goes to two people at once.',
  }),
  {
    kind: 'select',
    id: 'trackFormatting',
    group: 'changes',
    label: 'TF',
    title: 'Track formatting changes',
    // A select rather than a toggle button: `ButtonFeature.active` only
    // receives `(state, doc)`, not `ctx` — there is no way for a button to
    // reflect state that lives on `ctx.tracked` rather than the document.
    // `SelectFeature.value` does receive `ctx`, which is exactly what
    // reflecting this needs — same reason `filterAuthor`/`commentFilter`
    // above are selects, not buttons.
    options: [
      { value: 'on', label: 'Track formatting: On' },
      { value: 'off', label: 'Track formatting: Off' },
    ],
    value: (_state, ctx) => (ctx.tracked?.trackFormatting === false ? 'off' : 'on'),
    command: (ctx, value) => (_state, dispatch) => {
      if (dispatch) ctx.onSetTrackFormatting?.(value === 'on');
      return true;
    },
  },
  planned({
    id: 'authorColours',
    group: 'changes',
    label: 'Col',
    title: 'Author colours',
    note: "Fix a colour per author, kept stable across sessions, so the third party's edits look the same tomorrow.",
  }),
  {
    id: 'changesSummary',
    kind: 'button',
    group: 'changes',
    label: 'Sum',
    title: 'Summary of changes — reveals the Changes Summary panel in the dock',
    command: () => () => revealPanel('Changes Summary'),
  },
  {
    kind: 'select',
    id: 'commentFilter',
    group: 'comments',
    label: 'Filter',
    title: 'Filter comments',
    options: (_state, ctx) => {
      if (!ctx.doc) return [];
      const authors = new Set(ctx.doc.comments.map(c => c.author));
      return [
        { value: 'status:all', label: 'All comments' },
        { value: 'status:open', label: 'Open' },
        { value: 'status:resolved', label: 'Resolved' },
        { value: 'author:all', label: 'All authors' },
        ...Array.from(authors).map(a => ({ value: `author:${a}`, label: `Author: ${a}` }))
      ];
    },
    command: (ctx, value) => (_state, dispatch) => {
      if (dispatch) ctx.onCommentFilter?.(value);
      return true;
    },
  },
  {
    kind: 'button',
    id: 'deleteAllComments',
    group: 'comments',
    label: 'Del',
    title: 'Delete all comments',
    note: 'Usually the last step before a draft leaves the building, which is why it belongs beside Inspect rather than buried.',
    command: (ctx) => (_state, dispatch) => {
      if (dispatch) ctx.onDeleteAllComments?.();
      return true;
    }
  },
  planned({
    id: 'redact',
    group: 'protect',
    label: 'Rdc',
    title: 'Redact',
    note: 'Remove text and everything under it - not a black rectangle drawn on top. The failure mode is famous and always the same: the text is still in the file.',
  }),
];

const seen = new Set<string>();
for (const f of FEATURES) {
  if (seen.has(f.id)) throw new Error(`duplicate feature id: ${f.id}`);
  seen.add(f.id);
}

/** The controls belonging to a mode, in declared order. */
export const featuresFor = (mode: Mode): readonly Feature[] =>
  FEATURES.filter((f) => groupMode(f.group) === mode);

/** How much of a mode's declared surface actually works. */
export function coverage(mode?: Mode): { readonly live: number; readonly total: number } {
  const list = mode === undefined ? FEATURES : featuresFor(mode);
  return { live: list.filter(isLive).length, total: list.length };
}
