/**
 * A ProseMirror editing surface over the imported document.
 *
 * The first thing in this project that can actually change a contract, and it
 * exists to answer one question: does an edit made in a real editor still export
 * correctly? `corpus:pm-edit` proves that headlessly by synthesising an edit;
 * this is the same data path driven by a keyboard.
 *
 * The loop on every transaction is deliberately the whole story:
 *
 *   doc -> invalidateSrc(previous, next) -> pmToAst -> emitBodyXml(preferSource)
 *
 * `invalidateSrc` is what stops export slicing the original bytes back over the
 * new content — without it the typing appears to work and the save silently
 * reverts. The panel reports how many source spans survived, because "the edit
 * came out" and "the rest of the document is still byte-identical" are two
 * different claims and both have to hold.
 *
 * **Not the paginated *renderer*, but it does paginate live.** It still
 * renders as flat HTML from the schema's own `toDOM`, not at real page
 * geometry (`PageView.tsx` owns that) — but page-boundary decorations
 * (issue #57), including real header/footer content, are recomputed on a
 * ~250ms debounce after each doc-changing transaction, reusing a persisted
 * `DomMeasurer` (see `liveMeasurerRef` below) so `repaginate()` stays cheap
 * even on the 969 KB reference contract. `pageBreakDecorations.ts` owns the
 * actual position/rendering logic; this file only wires the debounce and
 * holds the measurer.
 */

import type { JSX } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { EditorState, type Command, type Transaction } from 'prosemirror-state';
import { EditorView as PMEditorView } from 'prosemirror-view';
import { keymap } from 'prosemirror-keymap';
import { baseKeymap } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { ySyncPlugin, yUndoPlugin, undo as yUndo, redo as yRedo, yCursorPlugin } from 'y-prosemirror';
import { isRemoteYjsOrigin } from './yjsOrigin.js';
import { astToPm, invalidateSrc, pmToAst } from '@agmx/pm-schema';
import { emitBodyXml } from '@agmx/ooxml-serialize';
import { listRevisions, acceptRevisions, rejectRevisions } from '@agmx/redline';
import type { BlockNode, FieldCatalog, NumberingRegistry, Value } from '@agmx/ooxml-model';
import type { CollabTransport } from '@agmx/collab';
import type { LoadedDocument } from './engine.js';
import { trackTransaction } from './trackChanges.js';
import { formatPainterPlugin, dropFormatPainter } from './formatPainter.js';
import { fieldChipPlugin, refreshFieldChips } from './fieldChips.js';
import { pageBreakPlugin, refreshPageBreaks } from './pageBreakDecorations.js';
import type { Page, DocumentSection } from '@agmx/layout';
import { DomMeasurer } from '@agmx/layout-dom';
import { repaginate } from './engine.js';
import { crossRolePresencePlugin } from './crossRolePresencePlugin.js';
import { touchesReadOnlyField } from './fieldReadOnlyGuard.js';
import { CommandPalette } from './CommandPalette.js';
import { satisfies as satisfiesShared, explain as explainShared } from './featureLogic.js';
import { iconFor } from './icons.js';
import { SelectionToolbar } from './SelectionToolbar.js';
import { buildFeatureContext } from './featureContext.js';
import { RibbonShell } from './ribbon/RibbonShell.js';
import { CollapsibleSection } from './ribbon/RibbonPrimitives.js';
import { PanelDock } from './panels/PanelDock.js';
import { OutlinePanel } from './panels/OutlinePanel.js';
import { MetadataPanel } from './panels/MetadataPanel.js';
import { ClauseLibraryPanel } from './panels/ClauseLibraryPanel.js';
import { ReviewStatusPanel } from './panels/ReviewStatusPanel.js';
import { LogicPanel } from './panels/LogicPanel.js';
import { RedlinesPanel } from './panels/RedlinesPanel.js';
import { ChangesSummaryPanel } from './panels/ChangesSummaryPanel.js';
import { NavigatorPanel } from './panels/NavigatorPanel.js';
import { StylesManagerPanel } from './panels/StylesManagerPanel.js';
import { HistoryPanel } from './panels/HistoryPanel.js';
import {
  resolveDocument,
  type EditorCapabilities,
  type ClauseLibraryEntry,
  type ReviewInfo,
  type HistoryInfo,
  type ProvenanceMap,
} from '@agmx/embed';
import {
  allowedModes,
  coverage,
  featuresFor,
  forcesTracking,
  GROUPS,
  isLive,
  isProseLocked,
  MODES,
  type Feature,
  type FeatureContext,
  type Mode,
  type Requires,
} from './editorFeatures.js';

/**
 * The toolbar, rendered from the feature registry rather than written out.
 *
 * `editorFeatures.ts` declares the whole surface and says which parts are wired;
 * this only knows how to draw a control and whether the selection lets it act.
 * Adding a feature is therefore an entry there, not a button here, which is what
 * keeps the two from drifting.
 *
 * Nothing here fakes an action. A control that is not wired is disabled and says
 * so on hover, distinctly from one that is wired but needs a selection first —
 * "not built" and "select some text" are different problems and a plain greyed
 * button tells you neither.
 */
function Toolbar({
  view,
  doc,
  tick,
  mode,
  tracked,
  onAcceptAll,
  onRejectAll,
  onCompare,
  onVersionHistory,
  onNewComment,
  onNumberingAuthored,
  displayMode,
  onDisplayModeChange,
  onToggleResolved,
  onStartReply,
  onDeleteAllComments,
  onFilterAuthor,
  onCommentFilter,
  onSetTrackFormatting,
}: {
  view: PMEditorView | null;
  doc: LoadedDocument;
  tick: number;
  /** Which mode's controls to show. */
  mode: Mode;
  /** Set when changes are being recorded, so formatting is recorded too. */
  tracked?: { author: string; trackFormatting?: boolean };
  onAcceptAll?: () => void;
  onRejectAll?: () => void;
  onCompare?: () => void;
  onVersionHistory?: () => void;
  onNewComment?: () => void;
  onNumberingAuthored?: (registry: NumberingRegistry) => void;
  displayMode?: 'all' | 'final' | 'original';
  onDisplayModeChange?: (mode: 'all' | 'final' | 'original') => void;
  onToggleResolved?: (commentId: string) => void;
  onStartReply?: (commentId: string) => void;
  onDeleteAllComments?: () => void;
  onFilterAuthor?: (author: string) => void;
  onCommentFilter?: (value: string) => void;
  onSetTrackFormatting?: (enabled: boolean) => void;
}): JSX.Element {
  void tick; // re-render trigger; state is read from the view below
  const state = view?.state;

  /**
   * What a feature is handed, assembled once.
   *
   * This was three separate inline literals — one per call site — and they had
   * already drifted: `doc` was absent from every one of them and
   * `onNumberingAuthored` from one, so a `select` computing its options from the
   * document rendered **empty here while working correctly** in the command
   * palette and the selection toolbar, which built their context with `doc`.
   * Nothing failed loudly: `doc` is optional on `FeatureContext`, so it
   * typechecks, and the control looks built.
   *
   * That is the same failure this editor keeps coming back to — a control that
   * shows nothing is indistinguishable from one with nothing to show. `buildFeatureContext`
   * (`featureContext.ts`) is now the only place this object is assembled, used
   * identically here and at both other call sites below, so a field one of them
   * needs is a field all of them get.
   */
  const ctx: FeatureContext = buildFeatureContext({
    doc,
    tracked,
    onAcceptAll,
    onRejectAll,
    onCompare,
    onVersionHistory,
    onNewComment,
    onNumberingAuthored,
    displayMode,
    onDisplayModeChange,
    onToggleResolved,
    onStartReply,
    onDeleteAllComments,
    onFilterAuthor,
    onCommentFilter,
    onSetTrackFormatting,
  });

  /**
   * Whether the unbuilt controls are on show.
   *
   * Declaring the whole surface is what stops gaps being rediscovered one at a
   * time, but 107 controls in a pane pushed the document itself off the screen —
   * and the document is the subject. So the default is the toolbar that works,
   * with the count of what does not kept in view and one click away. Hiding the
   * number instead of the buttons would be the dishonest way round.
   */
  const [showPlanned, setShowPlanned] = useState(false);

  /**
   * Keyboard navigation, as the ARIA toolbar pattern prescribes.
   *
   * A toolbar is **one** tab stop, and the arrow keys move between its
   * controls. That is not a nicety here: this toolbar has over a hundred
   * controls, so making each one tabbable puts a hundred stops between the
   * document and anything after it — a keyboard user who wants the editor has
   * to hold Tab down. One stop in, one stop out, arrows within.
   *
   * `barRef` reads the rendered controls rather than the feature list, because
   * disabled controls are skipped and which ones are disabled depends on the
   * selection.
   */
  const barRef = useRef<HTMLDivElement>(null);

  /**
   * The resting control, by id rather than by position.
   *
   * Position was the obvious choice and it was wrong: the index handed to each
   * control counts *rendered* controls, while the arrow keys walk *enabled*
   * ones, and the two diverge the moment anything is disabled — which is most
   * of the time, since half the toolbar depends on the selection. Keying on
   * identity means the resting stop survives controls enabling and disabling
   * underneath it.
   */
  const [focusId, setFocusId] = useState<string | null>(null);

  const focusables = (): HTMLElement[] =>
    barRef.current === null
      ? []
      : [
          ...barRef.current.querySelectorAll<HTMLElement>(
            // Scoped to the groups: the coverage chip sits in the bar but is
            // not a document tool, and letting the arrows land on it leaves the
            // roving stop pointing at something no feature can claim.
            '[role="group"] button, [role="group"] select',
          ),
        ].filter((el) => !(el as HTMLButtonElement).disabled);

  const idOf = (el: HTMLElement): string => el.dataset['feature'] ?? el.className;

  const onBarKeyDown = (e: React.KeyboardEvent): void => {
    const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];
    if (!keys.includes(e.key)) return;
    const items = focusables();
    if (items.length === 0) return;
    e.preventDefault();

    // Prefer the real focus; fall back to the recorded resting control, so the
    // keys still work when focus sits somewhere the browser has not told us
    // about yet.
    const active = items.findIndex((el) => el === document.activeElement);
    const resting = items.findIndex((el) => idOf(el) === focusId);
    const from = active !== -1 ? active : resting !== -1 ? resting : 0;
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? items.length - 1
          : e.key === 'ArrowRight'
            ? (from + 1) % items.length
            : (from - 1 + items.length) % items.length;

    const target = items[next];
    if (target === undefined) return;
    target.focus();
    setFocusId(idOf(target));
  };

  /**
   * Only the resting control is tabbable; the rest are reached by arrow.
   *
   * `count` clamps the resting index: switching mode replaces the whole bar and
   * can leave `focusIndex` past the end, at which point nothing would be
   * tabbable and the toolbar would drop out of the tab order entirely.
   */
  const rovingTabIndex = (feature: Feature): number => (feature.id === restingId ? 0 : -1);
  const run = (command: Command): void => {
    if (view === null) return;
    command(view.state, view.dispatch);
    view.focus();
  };

  // Both of these live in `featureLogic.ts` so the toolbar, the context menu and
  // the command palette answer the same two questions identically.
  const satisfies = (
    requires: Requires | ((state: EditorState, doc?: LoadedDocument) => string | true) | undefined
  ): boolean | string => satisfiesShared(requires, state, doc);
  const explain = (feature: Feature): string => explainShared(feature, state, doc);


  const shown = featuresFor(mode).filter((f) => showPlanned || isLive(f));

  /**
   * The control that holds the tab stop right now.
   *
   * Falls back to the first shown control whenever the remembered one is not
   * on screen — after a mode switch, or when `show all` is toggled off. Without
   * the fallback the toolbar silently drops out of the tab order altogether,
   * which is worse than starting from the left again.
   */
  const restingId = shown.some((f) => f.id === focusId) ? focusId : shown[0]?.id;

  const control = (feature: Feature): JSX.Element => {
    const usable = isLive(feature) && satisfies(feature.requires) === true;
    const enabled = usable && view !== null;
    const title = enabled ? (typeof feature.title === 'string' ? feature.title : feature.title()) : explain(feature);

    if (feature.kind === 'select') {
      return (
        <select
          key={feature.id}
          className="tool-style"
          data-feature={feature.id}
          tabIndex={rovingTabIndex(feature)}
          aria-label={title}
          onFocus={() => setFocusId(feature.id)}
          value={state === undefined || feature.value === undefined ? '' : feature.value(state, ctx)}
          title={title}
          disabled={!enabled}
          onChange={(e) => {
            if (view === null || feature.command === undefined) return;
            run(feature.command(ctx, e.target.value));
          }}
        >
          {(typeof feature.options === 'function'
            ? state === undefined ? [] : feature.options(state, ctx)
            : feature.options
          ).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    }

    const on = enabled && state !== undefined && feature.active?.(state, doc) === true;
    return (
      <button
        key={feature.id}
        className={`tool${on ? ' on' : ''}${isLive(feature) ? '' : ' planned'}`}
        data-feature={feature.id}
        title={title}
        aria-label={title}
        {...(feature.active === undefined ? {} : { 'aria-pressed': on })}
        tabIndex={rovingTabIndex(feature)}
        onFocus={() => setFocusId(feature.id)}
        disabled={!enabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          if (view === null || feature.command === undefined) return;
          run(feature.command(ctx));
        }}
      >
        {/* An icon where a conventional one exists, the registry's own label
            everywhere else — see `icons.tsx` for why the set is deliberately
            partial. `aria-label` already carries the real name either way. */}
        {iconFor(feature.id) ?? <span className="tool-text">{feature.label}</span>}
      </button>
    );
  };

  const { live, total } = coverage(mode);

  return (
    <div
      className="toolbar"
      role="toolbar"
      aria-label={`${MODES.find((m) => m.id === mode)?.label ?? ''} tools`}
      aria-orientation="horizontal"
      ref={barRef}
      onKeyDown={onBarKeyDown}
    >
      {GROUPS.filter((g) => g.mode === mode).map((group) => {
        const members = shown.filter((f) => f.group === group.id);
        if (members.length === 0) return null;
        return (
          <div
            className="tool-group"
            key={group.id}
            data-group={group.id}
            role="group"
            aria-label={group.label}
          >
            <span className="tool-group-label" aria-hidden="true">
              {group.label}
            </span>
            <div className="tool-group-items">
              {members.map((f) => control(f))}
            </div>
          </div>
        );
      })}
      {/* Says how much of the declared surface is real, so the gap between what
          the toolbar shows and what it does is stated rather than discovered —
          and doubles as the way to see the rest. */}
      <button
        className="tool-coverage"
        tabIndex={-1}
        title={
          showPlanned
            ? 'Hide the controls that are not wired yet'
            : `Show the ${total - live} controls that are declared but not wired yet`
        }
        onClick={() => setShowPlanned((v) => !v)}
      >
        {live}/{total} wired{showPlanned ? ' — hide rest' : ' — show all'}
      </button>
    </div>
  );
}

function ContextMenu({
  view,
  doc,
  mode,
  tracked,
  onAcceptAll,
  onRejectAll,
  onCompare,
  onNewComment,
  onNumberingAuthored,
  pos,
  onClose,
}: {
  view: PMEditorView | null;
  doc: LoadedDocument;
  mode: Mode;
  tracked?: { author: string };
  onAcceptAll?: () => void;
  onRejectAll?: () => void;
  onCompare?: () => void;
  onNewComment?: () => void;
  onNumberingAuthored?: (registry: NumberingRegistry) => void;
  pos: { x: number; y: number } | null;
  onClose: () => void;
}): JSX.Element | null {
  if (pos === null || view === null) return null;
  const state = view.state;

  const run = (command: Command): void => {
    command(view.state, view.dispatch);
    view.focus();
    onClose();
  };

  const satisfies = (
    requires: Requires | ((state: EditorState, doc?: LoadedDocument) => string | true) | undefined
  ): boolean | string => {
    if (requires === undefined) return true;
    if (typeof requires === 'function') return requires(state, doc);
    if (requires === 'selection') return !state.selection.empty;
    const $from = state.selection.$from;
    for (let d = $from.depth; d > 0; d--) {
      const node = $from.node(d);
      if (requires === 'table' && node.type.name === 'tableCell') return true;
      if (requires === 'list' && node.type.name === 'paragraph') {
        const pPr = (node.attrs['ooxml'] as { pPr?: { numbering?: unknown } } | null)?.pPr;
        return pPr?.numbering !== undefined;
      }
    }
    return false;
  };

  // Build the menu out of core formatting and review actions
  const menuFeatures = featuresFor(mode).filter((f) => 
    isLive(f) && (f.group === 'text' || f.group === 'changes' || f.group === 'comments') && f.kind === 'button'
  ) as Extract<Feature, { kind: 'button' }>[];

  if (menuFeatures.length === 0) return null;

  return (
    <>
      <div className="context-menu-backdrop" onClick={onClose} onContextMenu={(e) => { e.preventDefault(); onClose(); }} />
      <div className="context-menu" style={{ left: pos.x, top: pos.y }}>
        {menuFeatures.map((f) => {
          const usable = satisfies(f.requires) === true;
          if (!usable) return null;
          const on = state !== undefined && f.active?.(state, doc) === true;
          const title = typeof f.title === 'string' ? f.title : f.title();
          return (
            <button
              key={f.id}
              className={`context-menu-item${on ? ' on' : ''}`}
              title={title}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (f.command === undefined) return;
                run(f.command({
                  ...(tracked === undefined ? {} : { tracked }),
                  ...(onAcceptAll ? { onAcceptAll } : {}),
                  ...(onRejectAll ? { onRejectAll } : {}),
                  ...(onCompare ? { onCompare } : {}),
                  ...(onNewComment ? { onNewComment } : {}),
                  ...(onNumberingAuthored ? { onNumberingAuthored } : {}),
                }));
              }}
            >
              <span className="context-menu-icon">{f.label}</span>
              <span className="context-menu-text">{title}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

/** Every node still carrying a source span, anywhere in the tree. */
function countSpans(blocks: readonly unknown[]): number {
  let n = 0;
  const visit = (node: unknown): void => {
    if (node === null || typeof node !== 'object') return;
    const record = node as Record<string, unknown>;
    if ('src' in record) n++;
    for (const key of ['children', 'rows', 'cells']) {
      const kids = record[key];
      if (Array.isArray(kids)) for (const child of kids) visit(child);
    }
  };
  for (const block of blocks) visit(block);
  return n;
}

interface ExportState {
  readonly spansKept: number;
  readonly spansTotal: number;
  readonly bytes: number;
  readonly edits: number;
  /** Tracked changes now in the document, recorded rather than made. */
  readonly revisions: number;
  readonly error: string | null;
}

export function EditorSurface({
  doc,
  onChange,
  onAcceptAll,
  onRejectAll,
  onCompare,
  onVersionHistory,
  onNewComment,
  onNumberingAuthored,
  displayMode,
  onDisplayModeChange,
  onToggleResolved,
  onStartReply,
  onDeleteAllComments,
  onFilterAuthor,
  onCommentFilter,
  fieldCatalog,
  fieldValues,
  capabilities,
  collab,
  conditions,
  onConditionsChange,
  clauseLibrary,
  review,
  onApproveReview,
  onDeclineReview,
  // Renamed from the prop's own `history` name (matching `HostContext.history`)
  // to avoid shadowing `prosemirror-history`'s `history` import above, which
  // this component's undo/redo keymap setup already calls by that name.
  history: historyInfo,
}: {
  doc: LoadedDocument;
  /**
   * The edited body, after every change.
   *
   * Without this the editor is a dead end: it changes its own copy while the
   * preview goes on rendering what came off disk, so typing something and
   * switching back shows nothing at all. The blocks handed over here are
   * already invalidated, so they are safe to export or lay out.
   */
  onChange?: (blocks: readonly BlockNode[]) => void;
  onAcceptAll?: () => void;
  onRejectAll?: () => void;
  onCompare?: () => void;
  onVersionHistory?: () => void;
  onNewComment?: () => void;
  /** A command authored a new numbering definition; hand the registry up to `App.tsx`. */
  onNumberingAuthored?: (registry: NumberingRegistry) => void;
  displayMode?: 'all' | 'final' | 'original';
  onDisplayModeChange?: (mode: 'all' | 'final' | 'original') => void;
  onToggleResolved?: (commentId: string) => void;
  onStartReply?: (commentId: string) => void;
  onDeleteAllComments?: () => void;
  onFilterAuthor?: (author: string) => void;
  onCommentFilter?: (value: string) => void;
  /**
   * `DESIGN.md` §2's `FieldCatalog` — host-supplied there, stood in here by
   * whatever `App.tsx`'s dev panel holds, since this app is not a host yet.
   * Absent means an empty catalog: every tagged content control renders
   * unbound, which is the honest default for a template nobody has declared.
   */
  fieldCatalog?: FieldCatalog;
  fieldValues?: Readonly<Record<string, Value>>;
  conditions?: Readonly<Record<string, string>>;
  /** #90's `LogicPanel` calls this with the full, updated map on any edit — the host owns persisting it (same `DESIGN.md` §1 split `conditions` itself already has: read-only platform data in, an edit event out). */
  onConditionsChange?: (next: Record<string, string>) => void;
  /** `DESIGN.md` §2's `EditorCapabilities` — which of `MODES` below is reachable. */
  capabilities?: EditorCapabilities;
  /**
   * D3 (`PHASE_D_SCOPE.md`): when present, this editor is Yjs-backed —
   * `ySyncPlugin` binds to `collab.doc`, `yUndoPlugin` gives per-user undo
   * (Yjs's `UndoManager` scopes by transaction origin; each client's local
   * edits carry a distinct origin, so remote peers' edits are automatically
   * excluded, no extra wiring needed). Absent (the default) means the
   * unchanged local-only path — `prosemirror-history`'s `history()`.
   * Connecting/disconnecting is treated the same as opening a different
   * document: the editor remounts, same as switching `doc`.
   */
  collab?: CollabTransport;
  /**
   * `DESIGN.md` §2's `HostContext.clauseLibrary` (#32/U4) — stood in here by
   * `App.tsx`'s dev panel, same as `fieldCatalog` above, since a real host
   * doesn't drive this app. Absent means no clause library:
   * `ClauseLibraryPanel` renders its own empty state rather than treating
   * the field as required.
   */
  clauseLibrary?: readonly ClauseLibraryEntry[];
  /**
   * `DESIGN.md` §2's `HostContext.review` (#33/U5) — workflow status and
   * approvers, read-only. Absent means no workflow yet: `ReviewStatusPanel`
   * renders its own empty state rather than treating the field as required.
   */
  review?: ReviewInfo;
  /**
   * Host callbacks for an approval step (#33/U5) — never engine commands,
   * per `DESIGN.md` §1: workflow decisions are entirely the platform's.
   * Absent means the review panel shows status only, no action buttons.
   */
  onApproveReview?: (approverId: string) => void;
  onDeclineReview?: (approverId: string) => void;
  /**
   * `DESIGN.md` §2's `HostContext.history` (#91) — a read-only version
   * timeline. Absent means no version data supplied yet: `HistoryPanel`
   * renders its own empty state rather than treating the field as required.
   */
  history?: HistoryInfo;
}): JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<PMEditorView | null>(null);
  const spansTotal = useMemo(() => countSpans(doc.body.children), [doc]);

  // Held in a ref so a caller passing an inline arrow does not tear down and
  // rebuild the editor — which would lose the selection and the undo history
  // on every render of the parent.
  const notify = useRef(onChange);
  notify.current = onChange;

  /**
   * Which modes `capabilities` (`DESIGN.md` §2, `PROJECT-PLAN.md` Phase C
   * item 2) allows reaching at all — `editorFeatures.ts`'s `allowedModes`.
   * `readOnly` capability yields an empty list; `App.tsx` does not mount
   * this component for a `readOnly` session, so `'edit'` here is just a
   * locally-safe fallback, never actually reached that way.
   */
  const allowed = useMemo(() => allowedModes(capabilities), [capabilities]);

  /**
   * Whether typing records changes or makes them.
   *
   * On by default: this engine's job is negotiating someone else's draft, and
   * an untracked edit to a counterparty's contract is a change nobody can see.
   * Read through a ref so toggling it does not rebuild the editor.
   */
  const [mode, setMode] = useState<Mode>(() => allowed[0] ?? 'edit');

  // `capabilities` can change after mount (the dev panel today; a real host's
  // session update later) — if the current mode is no longer reachable, snap
  // to the first one that is, same instinct as tracking snapping to forced-on
  // when review mode is entered.
  useEffect(() => {
    if (!allowed.includes(mode)) setMode(allowed[0] ?? 'edit');
  }, [allowed, mode]);

  /**
   * Tracking, as the mode allows it.
   *
   * Review mode forces it on rather than merely defaulting to it. The mode
   * exists so a counterparty's draft cannot be reworded silently, and a switch
   * that turns that off would make the guarantee worth nothing.
   */
  const [trackingPref, setTracking] = useState(true);
  const tracking = forcesTracking(mode) ? true : trackingPref;
  const trackingRef = useRef(tracking);
  trackingRef.current = tracking;

  // Independent of `tracking` itself (#89/trackFormatting) — whether
  // content changes are tracked at all, vs. whether formatting-only
  // changes get their own revision once tracking is on. Defaults to `true`
  // (today's always-on behavior) so this is purely additive.
  const [trackFormattingPref, setTrackFormattingPref] = useState(true);

  /**
   * Tag mode locks the prose, and this is where that is true rather than
   * implied by a hidden toolbar. `editable` is consulted by ProseMirror on
   * every transaction, so typing, pasting and dropping are all refused - the
   * tagging that is meant to happen here goes through commands, not keystrokes.
   */
  const proseLocked = isProseLocked(mode);
  const proseLockedRef = useRef(proseLocked);
  proseLockedRef.current = proseLocked;

  const [author, setAuthor] = useState('You');
  const authorRef = useRef(author);
  authorRef.current = author;

  const emptyCatalog = useRef<FieldCatalog>({ fields: [] }).current;
  const fieldCatalogRef = useRef(fieldCatalog ?? emptyCatalog);
  fieldCatalogRef.current = fieldCatalog ?? emptyCatalog;
  const fieldValuesRef = useRef(fieldValues);
  fieldValuesRef.current = fieldValues;
  const conditionsRef = useRef(conditions ?? {});
  conditionsRef.current = conditions ?? {};
  const headlessViewRef = useRef<PMEditorView | null>(null);

  /**
   * Issue #57 live pagination — the real build, following the #107 spike's
   * sign-off. Set automatically by the debounced repagination in the
   * author-mode `dispatchTransaction` below (not by an external caller
   * anymore — the spike's `window.__agmxPageBreakSpike.setPages` debug hook
   * is gone). `pageBreakPlugin` (registered alongside `fieldChipPlugin`
   * below) draws a page-boundary gap, with real header/footer content, at
   * each position this holds.
   */
  const pageBreaksRef = useRef<readonly Page[] | null>(null);
  /**
   * The sections `pageBreaksRef`'s pages belong to, from the same
   * `repaginate()` call — header/footer refs are declared per section
   * (`resolveSectionBands`), so the decoration plugin needs both together,
   * never `pages` from one repagination paired with `sections` from another.
   */
  const pageSectionsRef = useRef<readonly DocumentSection[] | null>(null);

  /**
   * Held across every live `repaginate()` call for the open document, same
   * reuse-across-calls reasoning as `apps/studio`'s own `measurerRef`
   * (`repaginate()`'s doc comment in `engine.ts`; ~150x faster on the
   * reference 969 KB contract with this held versus rebuilt every time).
   * Owned by `EditorSurface` itself, not the host, so live pagination works
   * out of the box for every host (`apps/web`'s `AgmxEditor` included), not
   * just `apps/studio`'s own dev harness which manages a separate one for
   * its Preview tab.
   */
  const liveMeasurerRef = useRef<DomMeasurer | null>(null);
  useEffect(() => {
    liveMeasurerRef.current = new DomMeasurer();
    return () => {
      liveMeasurerRef.current?.dispose();
      liveMeasurerRef.current = null;
    };
  }, [doc]);

  useEffect(() => {
    (window as unknown as { __agmxLivePagination?: unknown }).__agmxLivePagination = {
      getPages: () => pageBreaksRef.current,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Bumped on every transaction so the toolbar reflects the caret: which
  // formatting is on here, what style this paragraph is.
  const [tick, setTick] = useState(0);
  
  const [contextMenuPos, setContextMenuPos] = useState<{ x: number, y: number } | null>(null);

  /**
   * `Ctrl K` / `Cmd K` reaches every control by name.
   *
   * Bound at the window rather than in a ProseMirror keymap so it works with
   * focus anywhere in the editor chrome, not only inside the prose. Captured on
   * the way down so nothing else claims the chord first.
   */
  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const [state, setState] = useState<ExportState>({
    spansKept: spansTotal,
    spansTotal,
    bytes: 0,
    edits: 0,
    revisions: 0,
    error: null,
  });

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) return;

    const { src: _bodySrc, ...bodyShell } = doc.body as typeof doc.body & {
      src?: readonly [number, number];
    };

    let edits = 0;
    let revisions = 0;

    const pristine = astToPm(doc.body.children);
    const yXmlFragment = collab?.doc.getXmlFragment('prosemirror');
    const isReview = capabilities?.mode === 'review';
    // The collaboration role (author/review/readOnly), not `mode` — that's the
    // ribbon-tab UI state ('edit'/'review'/'tag') and shares only the 'review'
    // literal by coincidence. Defaults to 'author', matching `capabilities`'s
    // own documented default.
    const collabRole = capabilities?.mode ?? 'author';

    let view: PMEditorView;
    let headlessView: PMEditorView | undefined;
    let unsubscribeSynced: (() => void) | undefined;
    let debounceTimer: ReturnType<typeof setTimeout> | undefined;
    /**
     * Debounced live repagination (issue #57, full build after the #107
     * spike) — a separate timer from `debounceTimer` above, which debounces
     * the review branch's own `onChange` notification and is unrelated.
     * ~250ms: comfortably inside budget even for the worst-case warm
     * `repaginate()` call measured in Track 2 (22-27ms on the 969 KB
     * reference contract), while still not recomputing on every keystroke.
     */
    let pageLayoutTimer: ReturnType<typeof setTimeout> | undefined;

    if (isReview) {
      let currentProvenance: ProvenanceMap | undefined = undefined;

      // Review mode: headless view tracks pristine template, visible view renders resolved output
      const headlessPlugins = [
        ...(yXmlFragment !== undefined
          ? [ySyncPlugin(yXmlFragment)]
          : []),
      ];

      const updateVisibleView = (sourceAst: readonly BlockNode[]) => {
        try {
          const resolved = resolveDocument(sourceAst, {
            values: fieldValuesRef.current ?? {},
            fieldCatalog: fieldCatalogRef.current ?? { fields: [] },
            conditions: conditionsRef.current ?? {}
          });
          currentProvenance = resolved.provenance;
          const resolvedPm = astToPm(resolved.blocks);
          const tr = view.state.tr.replaceWith(0, view.state.doc.content.size, resolvedPm.content);
          view.dispatch(tr);
        } catch (e) {
          setState((s) => ({ ...s, error: e instanceof Error ? e.message : String(e) }));
        }
      };

      headlessView = new PMEditorView(null, {
        state: yXmlFragment !== undefined
          ? EditorState.create({ schema: pristine.type.schema, plugins: headlessPlugins })
          : EditorState.create({ doc: pristine, plugins: headlessPlugins }),
        dispatchTransaction(this: PMEditorView, tr: Transaction) {
          // Unconditionally apply every transaction generated by ySyncPlugin to keep mapping intact
          const next = this.state.apply(tr);
          this.updateState(next);
          
          if (!tr.docChanged) return;
          
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => {
            const children = pmToAst(invalidateSrc(pristine, next.doc));
            revisions = listRevisions(children).length;
            notify.current?.(children);
            
            try {
              const xml = emitBodyXml({ ...bodyShell, children } as typeof doc.body, {
                source: doc.xml,
                preferSource: true,
              });
              setState({
                spansKept: countSpans(children),
                spansTotal,
                bytes: xml.length,
                edits,
                revisions,
                error: null,
              });
            } catch (e) {
              setState((s) => ({ ...s, edits, revisions, error: e instanceof Error ? e.message : String(e) }));
            }
            
            if (view) updateVisibleView(children);
          }, 300);
        }
      });
      headlessViewRef.current = headlessView;

      if (collab !== undefined && yXmlFragment !== undefined) {
        unsubscribeSynced = collab.onSynced((synced) => {
          if (!synced || yXmlFragment.length > 0) return;
          const seeded = headlessView!.state.tr.replaceWith(0, headlessView!.state.doc.content.size, pristine.content);
          headlessView!.dispatch(seeded);
        });
        collab.connect();
      }

      const initialResolved = resolveDocument(doc.body.children, {
        values: fieldValuesRef.current ?? {},
        fieldCatalog: fieldCatalogRef.current ?? { fields: [] },
        conditions: conditionsRef.current ?? {}
      });
      currentProvenance = initialResolved.provenance;
      const initialResolvedPm = astToPm(initialResolved.blocks);

      const visiblePlugins = [
        history(), keymap({ 'Mod-z': undo, 'Mod-y': redo, 'Mod-Shift-z': redo }),
        keymap({ Escape: dropFormatPainter }),
        keymap(baseKeymap),
        formatPainterPlugin(() => trackingRef.current ? { author: authorRef.current } : undefined),
        fieldChipPlugin(() => fieldCatalogRef.current, () => fieldValuesRef.current),
        pageBreakPlugin(() => pageBreaksRef.current, () => pageSectionsRef.current, doc),
        ...(collab !== undefined ? [crossRolePresencePlugin(collab.awareness, collabRole, () => currentProvenance)] : []),
      ];

      view = new PMEditorView(host, {
        editable: () => !proseLockedRef.current,
        state: EditorState.create({ doc: initialResolvedPm, plugins: visiblePlugins }),
        handleDOMEvents: {
          contextmenu: (_view, event) => {
            event.preventDefault();
            setContextMenuPos({ x: event.clientX, y: event.clientY });
            return true;
          },
        },
        dispatchTransaction(tr: Transaction) {
          const next = view.state.apply(tr);
          view.updateState(next);
          setTick((n) => n + 1);
        }
      });
      viewRef.current = view;

    } else {
      // Normal flow (author mode)
      const plugins = [
        ...(yXmlFragment !== undefined
          ? [
              ySyncPlugin(yXmlFragment),
              yUndoPlugin(),
              keymap({ 'Mod-z': yUndo, 'Mod-y': yRedo, 'Mod-Shift-z': yRedo }),
              ...(collab !== undefined ? [yCursorPlugin(collab.awareness)] : [])
            ]
          : [history(), keymap({ 'Mod-z': undo, 'Mod-y': redo, 'Mod-Shift-z': redo })]),
        keymap({ Escape: dropFormatPainter }),
        keymap(baseKeymap),
        formatPainterPlugin(() => trackingRef.current ? { author: authorRef.current } : undefined),
        fieldChipPlugin(() => fieldCatalogRef.current, () => fieldValuesRef.current),
        pageBreakPlugin(() => pageBreaksRef.current, () => pageSectionsRef.current, doc),
        ...(collab !== undefined ? [crossRolePresencePlugin(collab.awareness, collabRole, () => undefined)] : []),
      ];

      view = new PMEditorView(host, {
        editable: () => !proseLockedRef.current,
        state: yXmlFragment !== undefined
          ? EditorState.create({ schema: pristine.type.schema, plugins })
          : EditorState.create({ doc: pristine, plugins }),
        handleDOMEvents: {
          contextmenu: (_view, event) => {
            event.preventDefault();
            setContextMenuPos({ x: event.clientX, y: event.clientY });
            return true;
          },
        },
        dispatchTransaction(this: PMEditorView, tr: Transaction) {
          const isRemoteOrigin = isRemoteYjsOrigin(tr);
          // Set by `RedlinesPanel`'s accept/reject apply — the whole-document
          // replace that resolves a revision is itself a doc change, but it
          // must not be re-tracked as a brand-new pending change (found live:
          // without this, clicking Accept on one revision produced ten new
          // ones — the accept transaction's own delete-old/insert-new got
          // wrapped by `trackTransaction` same as any other edit).
          const skipTracking = tr.getMeta('skipTracking') === true;

          if (!isRemoteOrigin && touchesReadOnlyField(this.state.doc, tr, fieldCatalogRef.current, fieldValuesRef.current)) {
            return;
          }

          const recorded = (!isRemoteOrigin && !skipTracking && trackingRef.current)
            ? trackTransaction(this.state, tr, { author: authorRef.current })
            : null;
          const applied = recorded ?? tr;

          const next = this.state.apply(applied);
          this.updateState(next);
          setTick((n) => n + 1);

          if (!applied.docChanged) return;
          edits++;

          try {
            const children = pmToAst(invalidateSrc(pristine, next.doc));
            revisions = listRevisions(children).length;
            notify.current?.(children);
            const xml = emitBodyXml({ ...bodyShell, children } as typeof doc.body, {
              source: doc.xml,
              preferSource: true,
            });
            setState({
              spansKept: countSpans(children),
              spansTotal,
              bytes: xml.length,
              edits,
              revisions,
              error: null,
            });

            // Live pagination (issue #57) — debounced, not per-keystroke.
            // `children` here is the same AST the synchronous work above
            // already derived; no extra `pmToAst` call needed.
            if (pageLayoutTimer) clearTimeout(pageLayoutTimer);
            pageLayoutTimer = setTimeout(() => {
              try {
                const layout = repaginate(doc, children, liveMeasurerRef.current ?? undefined);
                pageBreaksRef.current = layout.pages;
                pageSectionsRef.current = layout.sections;
                refreshPageBreaks(viewRef.current);
              } catch {
                // A mid-edit AST that fails to paginate (e.g. transiently
                // malformed while a large paste is still settling) just
                // skips this refresh — the next debounced tick tries again
                // with newer content. Never lets a layout error surface as
                // an editing error.
              }
            }, 250);
          } catch (e) {
            setState((s) => ({ ...s, edits, revisions, error: e instanceof Error ? e.message : String(e) }));
          }
        },
      });
      viewRef.current = view;

      // Seed live pagination immediately on load, not only after the first
      // edit — the editing surface is meant to read as paginated from the
      // moment it opens, matching a real page-layout view rather than only
      // reacting once the user starts typing. `doc.layout` is already the
      // computed layout for the document as loaded (`parseDocx`/`loadDocx`
      // compute it once up front) — reused directly rather than paying for
      // a redundant `repaginate()` pass before anything has changed.
      pageBreaksRef.current = doc.layout.pages;
      pageSectionsRef.current = doc.layout.sections;
      refreshPageBreaks(view);

      if (collab !== undefined && yXmlFragment !== undefined) {
        unsubscribeSynced = collab.onSynced((synced) => {
          if (!synced || yXmlFragment.length > 0) return;
          const seeded = view.state.tr.replaceWith(0, view.state.doc.content.size, pristine.content);
          view.updateState(view.state.apply(seeded));
        });
        collab.connect();
      }
    }

    setTick((n) => n + 1);

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      if (pageLayoutTimer) clearTimeout(pageLayoutTimer);
      unsubscribeSynced?.();
      view.destroy();
      viewRef.current = null;
      if (headlessView) {
        headlessView.destroy();
        headlessViewRef.current = null;
      }
    };
  }, [doc, spansTotal, collab, capabilities?.mode]);

  const displayHostRef = useRef<HTMLDivElement>(null);
  const displayViewRef = useRef<PMEditorView | null>(null);

  useEffect(() => {
    if (displayMode === 'all' || displayMode === undefined) {
      if (displayViewRef.current) {
        displayViewRef.current.destroy();
        displayViewRef.current = null;
      }
      return;
    }
    
    const host = displayHostRef.current;
    if (!host) return;

    const pristine = astToPm(doc.body.children);
    const pmDocInvalidated = viewRef.current ? invalidateSrc(pristine, viewRef.current.state.doc) : pristine;
    const blocks = pmToAst(pmDocInvalidated);
    const transformed = displayMode === 'final' ? acceptRevisions(blocks) : rejectRevisions(blocks);
    const pmDoc = astToPm(transformed);

    const view = new PMEditorView(host, {
      editable: () => false,
      state: EditorState.create({
        doc: pmDoc,
      })
    });
    displayViewRef.current = view;

    return () => {
      view.destroy();
      displayViewRef.current = null;
    };
  }, [displayMode, doc]);

  // ProseMirror reads `editable` when its props change, not on every render, so
  // switching mode has to tell the view. Without this the lock is decorative:
  // the toolbar swaps but `contenteditable` stays true and the prose is still
  // typeable - which is exactly the sort of guarantee that is worse for looking
  // like it holds.
  useEffect(() => {
    viewRef.current?.setProps({ editable: () => !proseLocked });
  }, [proseLocked]);

  // The catalog can change with no transaction of its own — it comes from a
  // dev panel in `App.tsx`, not from typing — so decorations are refreshed
  // explicitly rather than waiting for `dispatchTransaction` to run again.
  useEffect(() => {
    refreshFieldChips(viewRef.current);
  }, [fieldCatalog, fieldValues]);

  // Re-resolve in review mode when conditions or field values change
  useEffect(() => {
    if (capabilities?.mode === 'review' && viewRef.current && headlessViewRef.current) {
      const pristine = astToPm(doc.body.children);
      const pmDocInvalidated = invalidateSrc(pristine, headlessViewRef.current.state.doc);
      const blocks = pmToAst(pmDocInvalidated);
      const resolved = resolveDocument(blocks, {
        values: fieldValuesRef.current ?? {},
        fieldCatalog: fieldCatalogRef.current ?? { fields: [] },
        conditions: conditionsRef.current ?? {}
      });
      const resolvedPm = astToPm(resolved.blocks);
      const tr = viewRef.current.state.tr.replaceWith(0, viewRef.current.state.doc.content.size, resolvedPm.content);
      viewRef.current.dispatch(tr);
    }
  }, [fieldValues, conditions, fieldCatalog, capabilities?.mode, doc]);

  const cleared = state.spansTotal - state.spansKept;

  // Shared with SelectionToolbar and CommandPalette below — see
  // `buildFeatureContext`'s own doc comment for why this must be the one
  // place this object is assembled, not one literal per consumer.
  const ctx = buildFeatureContext({
    doc,
    ...(tracking ? { tracked: { author, trackFormatting: trackFormattingPref } } : {}),
    onAcceptAll,
    onRejectAll,
    onCompare,
    onVersionHistory,
    onNewComment,
    onNumberingAuthored,
    displayMode,
    onDisplayModeChange,
    onToggleResolved,
    onStartReply,
    onDeleteAllComments,
    onFilterAuthor,
    onCommentFilter,
    onSetTrackFormatting: setTrackFormattingPref,
  });

  return (
    <div className="editor-pane">
      {/*
        Mode, tracking state and the tools were three stacked bars. They are one
        row now: the mode decides what the tools mean, tracking decides what
        typing means, and reading all three at a glance is the point. Everything
        that is telemetry rather than a fact about the contract sits at the far
        right, folded away.
      */}
      <div className="editor-sticky-header">
        <div className="chrome-row">
          <div className="mode-bar" role="tablist" aria-label="What you are doing to this document">
            {MODES.filter((m) => allowed.includes(m.id)).map((m) => (
              <button
                key={m.id}
                role="tab"
                aria-selected={mode === m.id}
                className={mode === m.id ? 'mode on' : 'mode'}
                title={m.blurb}
                onClick={() => setMode(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>

          <label
            className={`${tracking ? 'track-toggle on' : 'track-toggle'}${forcesTracking(mode) ? ' locked' : ''}`}
            title={
              forcesTracking(mode)
                ? 'Review mode records every change — it cannot be turned off here'
                : 'Record edits as tracked changes instead of making them silently'
            }
          >
            <input
              type="checkbox"
              checked={tracking}
              disabled={forcesTracking(mode)}
              onChange={(e) => setTracking(e.target.checked)}
            />
            <span>Track{forcesTracking(mode) ? ' · locked' : ''}</span>
          </label>
          {tracking && (
            <input
              className="track-author"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              size={8}
              aria-label="Author recorded on your changes"
              title="Author recorded on your changes"
            />
          )}

          <span className="chrome-spacer" />

          {state.revisions > 0 && (
            <span className="rev-chip ins" title="Tracked changes in this document">
              {state.revisions} tracked
            </span>
          )}
          <span className="edit-count" title="Edits made this session">
            {state.edits} edit{state.edits === 1 ? '' : 's'}
          </span>
          {/*
            Engine telemetry, not a fact about a contract. It found most of this
            project's bugs and it is staying — behind a disclosure, at the end of
            the row, rather than in the line someone reads before drafting.
          */}
          <details className="editor-telemetry">
            <summary title="Engine detail: how much of the original file has been rewritten">
              {cleared === 0 ? 'Untouched' : `${cleared.toLocaleString()} rewritten`}
            </summary>
            <span>
              <strong>{state.spansKept.toLocaleString()}</strong>/
              {state.spansTotal.toLocaleString()} source spans kept
            </span>
            {state.bytes > 0 && <span>exports {state.bytes.toLocaleString()} bytes</span>}
          </details>
          {state.error !== null && <span className="bad">{state.error}</span>}
        </div>

        {(() => {
          const toolbar = (
            <Toolbar
              view={viewRef.current}
              doc={doc}
              tick={tick}
              mode={mode}
              {...(tracking ? { tracked: { author, trackFormatting: trackFormattingPref } } : {})}
              {...(onAcceptAll ? { onAcceptAll } : {})}
              {...(onRejectAll ? { onRejectAll } : {})}
              {...(onCompare ? { onCompare } : {})}
              {...(onVersionHistory ? { onVersionHistory } : {})}
              {...(onNewComment ? { onNewComment } : {})}
              {...(onNumberingAuthored ? { onNumberingAuthored } : {})}
              {...(displayMode ? { displayMode } : {})}
              {...(onDisplayModeChange ? { onDisplayModeChange } : {})}
              {...(onToggleResolved ? { onToggleResolved } : {})}
              {...(onStartReply ? { onStartReply } : {})}
              {...(onDeleteAllComments ? { onDeleteAllComments } : {})}
              {...(onFilterAuthor ? { onFilterAuthor } : {})}
              {...(onCommentFilter ? { onCommentFilter } : {})}
              onSetTrackFormatting={setTrackFormattingPref}
            />
          );
          // Ribbon only for an author-capability session (`EDITOR_UX_ANALYSIS.md`
          // §4: "author is a configuration workstation, density is an asset" —
          // `review`/`readOnly` keep the lean 42px row unchanged). `RibbonShell`
          // renders `toolbar` verbatim as its Home tab rather than reconstructing
          // it, so Toolbar's own prop plumbing above is untouched either way.
          return capabilities?.mode === 'author' ? (
            <RibbonShell view={viewRef.current} doc={doc} tick={tick} ctx={ctx} homeContent={toolbar} />
          ) : (
            toolbar
          );
        })()}
      </div>
      <SelectionToolbar
        view={viewRef.current}
        doc={doc}
        mode={mode}
        tick={tick}
        enabled={!proseLocked}
        ctx={ctx}
      />
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        view={viewRef.current}
        doc={doc}
        mode={mode}
        ctx={ctx}
      />
      <ContextMenu
        view={viewRef.current}
        doc={doc}
        mode={mode}
        {...(tracking ? { tracked: { author } } : {})}
        {...(onAcceptAll ? { onAcceptAll } : {})}
        {...(onRejectAll ? { onRejectAll } : {})}
        {...(onCompare ? { onCompare } : {})}
        {...(onNewComment ? { onNewComment } : {})}
        {...(onNumberingAuthored ? { onNumberingAuthored } : {})}
        pos={contextMenuPos}
        onClose={() => setContextMenuPos(null)}
      />
      <div className="editor-body-row">
        {/* #30/U2: outline + metadata, docked left. Density follows
            capabilities the same way the ribbon above does (§4) — permanent
            for author, a drawer for review, absent for readOnly. */}
        <PanelDock capabilities={capabilities}>
          <CollapsibleSection title="Outline">
            <OutlinePanel doc={doc} view={viewRef.current} />
          </CollapsibleSection>
          <CollapsibleSection title="Metadata" defaultOpen={false}>
            <MetadataPanel report={doc.report} />
          </CollapsibleSection>
          <CollapsibleSection title="Clauses" defaultOpen={false}>
            <ClauseLibraryPanel clauses={clauseLibrary ?? []} view={viewRef.current} />
          </CollapsibleSection>
          <CollapsibleSection title="Review" defaultOpen={false}>
            <ReviewStatusPanel review={review} onApprove={onApproveReview} onDecline={onDeclineReview} />
          </CollapsibleSection>
          <CollapsibleSection title="Logic" defaultOpen={false}>
            <LogicPanel
              doc={doc}
              view={viewRef.current}
              fieldCatalog={fieldCatalog}
              conditions={conditions}
              onConditionsChange={onConditionsChange}
            />
          </CollapsibleSection>
          <CollapsibleSection title="Redlines" defaultOpen={false}>
            <RedlinesPanel doc={doc} view={viewRef.current} tick={tick} />
          </CollapsibleSection>
          <CollapsibleSection title="Changes Summary" defaultOpen={false}>
            <ChangesSummaryPanel doc={doc} />
          </CollapsibleSection>
          <CollapsibleSection title="Navigator" defaultOpen={false}>
            <NavigatorPanel doc={doc} view={viewRef.current} />
          </CollapsibleSection>
          <CollapsibleSection title="Styles" defaultOpen={false}>
            <StylesManagerPanel doc={doc} view={viewRef.current} tick={tick} />
          </CollapsibleSection>
          <CollapsibleSection title="History" defaultOpen={false}>
            <HistoryPanel history={historyInfo} />
          </CollapsibleSection>
        </PanelDock>
        <div className="editor-content-column">
          <div
            // `mode-${mode}` gates the conditional-region gutter rail (DESIGN.md
            // §5: "only visible at all in author mode"). Studio has no literal
            // 'author' mode — Tag is the closest analogue, since that is where
            // regions actually get placed and bound — so the rail shows there and
            // stays invisible in Edit and Review, matching "not a highlight" in
            // every other mode.
            className={`editor-host mode-${mode}${proseLocked ? ' locked' : ''}`}
            ref={hostRef}
            style={{ display: displayMode === 'all' || displayMode === undefined ? 'block' : 'none' }}
          />
          <div
            className="editor-host display-mode-host"
            ref={displayHostRef}
            style={{ display: displayMode !== 'all' && displayMode !== undefined ? 'block' : 'none' }}
          />
          {proseLocked && (
            <p className="editor-lock-note">
              The prose is locked in Tag mode. Tagging binds regions to data; if it could also
              reword them, the template would quietly stop matching the agreement it came from.
            </p>
          )}
          <p className="dim editor-note">
            Flat HTML from the schema, not page geometry — nothing re-paginates as you type. Every
            keystroke runs the real export path; spans clear only along what you touched.
          </p>
        </div>
      </div>
    </div>
  );
}
