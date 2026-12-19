/**
 * @agmx/editor
 *
 * The embeddable document editor (issue #28, `DESIGN.md` §2, `PROJECT-PLAN.md`
 * Phase C item 1's other half — `@agmx/embed` shipped the data contract,
 * this package ships the component that speaks it). Formerly
 * `apps/studio/src/EditorView.tsx` and its dependency cluster; `apps/studio`
 * now imports from here instead of owning the editor locally, so the dev
 * harness and a real host consume the exact same code, not a fork of it.
 *
 * `AgmxEditor` is the packaged surface — `document` bytes + `HostContext` in,
 * `onChange`/`onGenerate` out, no dev-panel state, no corpus plugin. The
 * lower-level pieces (`EditorSurface`, `loadDocx`, `serializeDocx`, …) stay
 * exported for `apps/studio`'s own harness, which needs the load/save/repaginate
 * primitives `AgmxEditor` doesn't expose on its own narrower surface.
 */

export { AgmxEditor } from './AgmxEditor.js';
export type { AgmxEditorProps, AgmxEditorHandle } from './AgmxEditor.js';

export { EditorSurface } from './EditorView.js';

/**
 * Paginated (`Page`) renderer — promoted from `apps/studio/src/PageView.tsx`
 * (issue #57 §7.2), the same move `EditorSurface` itself already went
 * through. `apps/studio`'s Pages view and a production print/PDF-export
 * render route (needed since `AgmxEditor`/`EditorSurface` only ever draw the
 * flat editing view, per `HANDOFF.md` §7.43's "two permanent views" split)
 * both need the exact same paginated geometry, not two independent copies of
 * it.
 */
export { PageView } from './PageView.js';

export { createBlankDocx } from './blank.js';

export {
  loadDocx,
  saveDocx,
  serializeDocx,
  parseDocx,
  repaginate,
  relabel,
  releaseDocument,
  exportWithSentinelEdit,
  type LoadedDocument,
  type DocxCore,
  type ImportReport,
  type SaveOptions,
} from './engine.js';

export {
  MODES,
  allowedModes,
  coverage,
  featuresFor,
  forcesTracking,
  isLive,
  isProseLocked,
  GROUPS,
  type Feature,
  type FeatureContext,
  type Mode,
  type Requires,
} from './editorFeatures.js';

export { buildFeatureContext } from './featureContext.js';

/**
 * Issue #57 live-pagination spike (2026-08-05 sign-off) — proves page-break
 * decorations position correctly against real documents before the full
 * header/footer + debounce build. `pageBreakPlugin`/`refreshPageBreaks` are
 * wired into `EditorSurface` behind a debug hook
 * (`window.__agmxPageBreakSpike`), not a real prop yet; exported here mainly
 * so `computePageBreakDecorations`/`findPageBreakPosition` are unit-testable
 * from outside the package.
 */
export {
  computePageBreakDecorations,
  findPageBreakPosition,
  pageBreakPlugin,
  refreshPageBreaks,
} from './pageBreakDecorations.js';
