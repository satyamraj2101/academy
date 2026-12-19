/**
 * The host interface, `DESIGN.md` §2. Shapes here are the contract that
 * document calls "the highest-value thing to get right" — field names may
 * still move, but the boundary they describe (what a host supplies, what the
 * engine hands back) is Phase C's actual deliverable.
 *
 * `FieldCatalog`/`FieldDef`/`Value` and `DataManifest`/`ValidationReport`
 * already exist, in `@agmx/ooxml-model` and `@agmx/resolution` respectively —
 * re-exported here rather than redefined, since they were built to this same
 * spec already (`PROJECT_CONTEXT.md`'s Phase B1/B8/B9 notes). What's new in
 * this package is everything §2 names that had no home yet: `HostContext`
 * itself, `EditorCapabilities`, and `GenerationResult`.
 */

import type { FieldCatalog, Value } from '@agmx/ooxml-model';
import type { FunctionImpls } from '@agmx/expression';

export type { FieldCatalog, FieldDef, FieldType, Value, ValueRecord } from '@agmx/ooxml-model';
export type {
  DataManifest,
  FieldRequirement,
  ValidationReport,
  ValidationIssue,
  ValidationIssueKind,
} from '@agmx/resolution';

/**
 * Which of the three modes this session may use. The engine *enforces* this;
 * the platform *decides* it (`DESIGN.md` §2) — enforcement itself is
 * `PROJECT-PLAN.md` Phase C item 2, not this one. This type exists now so a
 * host can already declare intent; per-field read-only enforcement for a
 * `readOnly` mode session is not yet wired to anything in the editor.
 */
export type EditorCapabilities =
  | { readonly mode: 'author' }
  | { readonly mode: 'review' }
  | { readonly mode: 'readOnly' };

/**
 * `DESIGN.md` §2 names `theme` and `locale` but the document that names them
 * is itself explicit that "shapes below are the contract, not final field
 * names" — and nothing downstream of `HostContext` consumes either yet. A
 * theme system and a locale/RTL layer are real, named future work
 * (`PROJECT-PLAN.md` Phase E2), not this phase's. Typing them in detail now,
 * with no consumer to validate the shape against, is exactly the speculative
 * abstraction `CONVENTIONS.md` says not to build. They stay as opaque
 * host-supplied bags until whichever phase actually reads them forces the
 * real shape out — narrowing a type later is compatible; guessing wrong now
 * and having to widen it is not.
 */
export type ThemePack = Readonly<Record<string, unknown>>;
export type LocaleConfig = Readonly<Record<string, unknown>>;

/**
 * `clauseLibrary`'s real shape (issue #32/U4) — narrowed from the same
 * opaque-bag placeholder `theme`/`locale` above still use, now that a real
 * consumer (`@agmx/editor`'s clause library panel and `insertClauseAtCursor`)
 * forces the shape out.
 *
 * `content` is plain prose text, not HTML/Markdown/OOXML — checked against
 * the real `Clause` entity (a Postgres `text` column), its DTOs (`@IsString`,
 * nothing richer), and real seed data before typing this: every stored
 * clause is a bare sentence or paragraph, no markup anywhere in the
 * pipeline. `insertClauseAtCursor` treats a blank line as a paragraph
 * break and nothing else — there is no markup to parse.
 */
export interface ClauseLibraryEntry {
  readonly id: string;
  readonly name: string;
  readonly category?: string;
  readonly content: string;
  readonly riskLevel?: 'low' | 'medium' | 'high' | 'critical';
  readonly isApproved: boolean;
}

/**
 * `HostContext.review`'s real shape (issue #33/U5) — workflow status and
 * approvers, read-only. Per `DESIGN.md` §1's ownership table, workflow and
 * users/roles/permissions are entirely the platform's; nothing here is an
 * engine concern to model, decide, or act on. This type states facts the
 * platform has already computed (a workflow instance's status/progress, an
 * approval chain's per-step decisions) for the review panel to render —
 * approving or rejecting is a host callback the panel calls out to, never
 * an engine command, the same "declare, don't decide" split every other
 * `HostContext` field already keeps.
 *
 * `status` mirrors `apps/api`'s real `InstanceStatus` enum values verbatim
 * (checked directly, not guessed) rather than inventing a coarser engine-side
 * vocabulary — a status this type doesn't recognize is a mapping bug to fix,
 * not a case to silently collapse.
 */
export interface WorkflowStatus {
  readonly status:
    | 'pending'
    | 'running'
    | 'paused'
    | 'waiting_approval'
    | 'waiting_external'
    | 'completed'
    | 'failed'
    | 'cancelled'
    | 'timed_out';
  /** 0–100, the workflow's own progress figure — not derived here. */
  readonly progress: number;
}

/**
 * One step of an approval chain. `id` is the raw approver id — no display
 * name is resolved here, since nothing in the approval record itself
 * carries one (a user lookup would be new work this phase didn't ask for,
 * and inventing a name field with nothing to fill it is exactly the
 * speculative shape `ThemePack`/`LocaleConfig` above already warn against).
 */
export interface Approver {
  readonly id: string;
  readonly stepNumber: number;
  readonly status: 'pending' | 'approved' | 'rejected' | 'escalated' | 'withdrawn';
  readonly decision?: 'approved' | 'rejected';
  /** ISO-8601, matching `values`' own date convention. */
  readonly decisionAt?: string;
  readonly comments?: string;
}

export interface ReviewInfo {
  readonly workflow?: WorkflowStatus;
  readonly approvers?: readonly Approver[];
}

/**
 * `HostContext.history`'s real shape (issue #91) — a read-only version
 * timeline, same "declare, don't decide" split `review` already keeps:
 * versioning itself (numbering, snapshotting, what counts as a new version)
 * is entirely the platform's (`DESIGN.md` §1), this just states the facts
 * for the panel to list.
 *
 * `author` is the raw `createdById` uuid, not a resolved display name —
 * same call `Approver.id` already made and for the same reason: neither
 * `ContractVersion` nor `TemplateVersion` carries a joined user relation,
 * only the bare id (checked directly), so resolving a name would be new
 * lookup work no version-history data source does today.
 */
export interface HistoryVersion {
  readonly id: string;
  readonly number: number;
  readonly author?: string;
  /** ISO-8601, matching `values`'/`Approver.decisionAt`'s own date convention. */
  readonly date: string;
  readonly description?: string;
  readonly isCurrent: boolean;
}

export interface HistoryInfo {
  readonly versions: readonly HistoryVersion[];
}

/**
 * Named, versioned functions an expression may call beyond the built-ins
 * (`min`/`max` — `@agmx/expression`'s `BUILTIN_FUNCTION_IMPLS`). Typed as
 * `@agmx/expression`'s own `FunctionImpls` directly rather than a new
 * `FunctionCatalog` shape invented for this package: `ResolveInput.functions`
 * already accepts exactly this, so a second shape here would only add a
 * translation step with nothing on either side to justify it.
 */
export type FunctionCatalog = FunctionImpls;

export interface HostContext {
  /** Every field the template may reference. The engine never invents one. */
  readonly fieldCatalog: FieldCatalog;
  /** A flat, fully-resolved value set. The host has already done all
   *  inheritance, overlay resolution, and locking; the engine performs none
   *  of its own. */
  readonly values: Readonly<Record<string, Value>>;
  readonly capabilities: EditorCapabilities;
  /**
   * A conditional region's tag (`cond.<name>`) to the boolean expression
   * source that decides it. Not named in `DESIGN.md` §2's `HostContext`
   * listing, but required by `@agmx/resolution`'s `ResolveInput` for the same
   * reason `fieldCatalog` and `values` are: nothing in real `w:sdtPr` has a
   * slot for an embedded expression body without inventing an untested OOXML
   * extension (`resolution/src/types.ts`'s `ResolveInput.conditions`), so the
   * governing expression has to be a declared input, not something the
   * engine goes looking for inside the document. Added here rather than left
   * as a gap between this package and the resolution layer it wraps.
   */
  readonly conditions?: Readonly<Record<string, string>>;
  readonly theme?: ThemePack;
  readonly locale?: LocaleConfig;
  readonly clauseLibrary?: readonly ClauseLibraryEntry[];
  /**
   * Omitted entirely (not an empty object) when no workflow has started for
   * this contract yet — "no workflow" and "an empty/blank workflow" are
   * different facts, and the review panel needs to tell them apart to show
   * nothing rather than a broken-looking empty state.
   */
  readonly review?: ReviewInfo;
  readonly history?: HistoryInfo;
  readonly functions?: FunctionCatalog;
}

/**
 * `document` is `Uint8Array`, not the DOM's `Blob` — this package has no
 * browser dependency (matches `@agmx/ooxml-model`'s own "runs in the
 * browser, in Node, and inside a 128 MB Worker isolate" discipline). A host
 * running in a browser wraps it in a `Blob` itself; that is a one-line,
 * environment-specific concern, not this package's.
 */
export interface GenerationResult {
  readonly document: Uint8Array;
  readonly resolvedValues: Readonly<Record<string, Value>>;
  readonly templateVersion: string;
  readonly manifestVersion: string;
}
