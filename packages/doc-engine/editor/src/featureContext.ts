import type { NumberingRegistry } from '@agmx/ooxml-model';
import type { LoadedDocument } from './engine.js';
import type { FeatureContext } from './editorFeatures.js';

/**
 * The single builder for `FeatureContext`.
 *
 * Before this, `EditorView.tsx` built the same object three separate times —
 * once inside `Toolbar`, and once each in the JSX handed to `SelectionToolbar`
 * and `CommandPalette` — and they had already drifted once (`doc` absent from
 * every one of them, `onNumberingAuthored` from one; see the comment this
 * replaces). Every field on `FeatureContext` is optional, so a control reading
 * a field one copy omits still typechecks and renders disabled or empty —
 * indistinguishable from a control with nothing to show.
 *
 * Auditing the three copies while extracting this found a second, live
 * instance of exactly that drift: `SelectionToolbar`'s literal never included
 * `displayMode`/`onDisplayModeChange`, which both `Toolbar` and
 * `CommandPalette` already had. Not currently observable — the floating
 * toolbar's own feature allowlist happens not to include the one control that
 * reads those fields — but it is the same gap, just not yet stepped on, and
 * closing it here is the direct payoff of one builder instead of three.
 */
export function buildFeatureContext(parts: {
  readonly doc: LoadedDocument;
  // Every field below accepts an explicit `| undefined` rather than just
  // `?:` — callers pass already-optional props straight through (e.g.
  // `onAcceptAll` from a component whose own prop is `onAcceptAll?: () =>
  // void`), and `exactOptionalPropertyTypes` treats "key omitted" and "key
  // present with value `undefined`" as distinct. Accepting both is the
  // point: it's what lets every call site hand this function its raw props
  // unfiltered instead of re-deriving its own conditional spread.
  readonly tracked?: { readonly author: string; readonly trackFormatting?: boolean } | undefined;
  readonly onAcceptAll?: (() => void) | undefined;
  readonly onRejectAll?: (() => void) | undefined;
  readonly onCompare?: (() => void) | undefined;
  readonly onVersionHistory?: (() => void) | undefined;
  readonly onNewComment?: (() => void) | undefined;
  readonly onNumberingAuthored?: ((registry: NumberingRegistry) => void) | undefined;
  readonly displayMode?: 'all' | 'final' | 'original' | undefined;
  readonly onDisplayModeChange?: ((mode: 'all' | 'final' | 'original') => void) | undefined;
  readonly onToggleResolved?: ((commentId: string) => void) | undefined;
  readonly onStartReply?: ((commentId: string) => void) | undefined;
  readonly onDeleteAllComments?: (() => void) | undefined;
  readonly onFilterAuthor?: ((author: string) => void) | undefined;
  readonly onCommentFilter?: ((value: string) => void) | undefined;
  readonly onSetTrackFormatting?: ((enabled: boolean) => void) | undefined;
}): FeatureContext {
  const {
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
  } = parts;

  return {
    doc,
    ...(tracked === undefined ? {} : { tracked }),
    ...(onAcceptAll ? { onAcceptAll } : {}),
    ...(onRejectAll ? { onRejectAll } : {}),
    ...(onCompare ? { onCompare } : {}),
    ...(onVersionHistory ? { onVersionHistory } : {}),
    ...(onNewComment ? { onNewComment } : {}),
    ...(onNumberingAuthored ? { onNumberingAuthored } : {}),
    ...(displayMode ? { displayMode } : {}),
    ...(onDisplayModeChange ? { onDisplayModeChange } : {}),
    ...(onToggleResolved ? { onToggleResolved } : {}),
    ...(onStartReply ? { onStartReply } : {}),
    ...(onDeleteAllComments ? { onDeleteAllComments } : {}),
    ...(onFilterAuthor ? { onFilterAuthor } : {}),
    ...(onCommentFilter ? { onCommentFilter } : {}),
    ...(onSetTrackFormatting ? { onSetTrackFormatting } : {}),
  };
}
