/**
 * @agmx/embed
 *
 * The host interface (`DESIGN.md` §2, `PROJECT-PLAN.md` Phase C item 1):
 * `HostContext` in, `DataManifest`/`ValidationReport`/`GenerationResult` out.
 * The engine-side substance already existed in `@agmx/resolution`
 * (`computeDataManifest`, `computeValidationReport`, `resolveDocument`) —
 * this package is what packages it behind one entry point instead of
 * apps/studio's internals, per `PROJECT_CONTEXT.md`'s Phase C note.
 *
 * `computeDataManifest`/`computeValidationReport` are re-exported from
 * `@agmx/resolution` unchanged — they already match §2's `DataManifest`/
 * `ValidationReport` shapes exactly, so there is nothing to wrap. What this
 * package adds is `HostContext`/`EditorCapabilities` (had no home before)
 * and `generateDocument` (the one output `@agmx/resolution` alone cannot
 * produce, since turning resolved blocks into document bytes needs the
 * loaded-package context only a host, not this package, owns).
 */

export * from './types.js';
export * from './generate.js';

export {
  computeDataManifest,
  computeValidationReport,
  resolveDocument,
  type ResolveInput,
  type ResolveOutput,
  type ResolveIssue,
  type ResolveIssueKind,
  type ConditionDecision,
  type VariantDecision,
  type ProvenanceEntry,
  type ProvenanceMap,
} from '@agmx/resolution';
