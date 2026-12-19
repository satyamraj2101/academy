import type { BlockNode, FieldCatalog, Value } from '@agmx/ooxml-model';
import type { FunctionImpls } from '@agmx/expression';

export interface ResolveInput {
  /** The host's flat, fully-resolved value set (`DESIGN.md` §2). */
  readonly values: Readonly<Record<string, Value>>;
  readonly fieldCatalog: FieldCatalog;
  /**
   * A conditional region's tag (`cond.<name>`) to the boolean expression
   * source that decides it. Host-supplied at resolution time, the same way
   * `fieldCatalog` is — not something `resolveDocument` goes looking for
   * inside the document itself. Nothing in `w:sdtPr` has a slot for a full
   * expression body without inventing an OOXML extension untested against
   * real Word (`HANDOFF.md` §7.53's whole argument for gating modelling
   * decisions on Word-verified fixtures applies here too), so this stays an
   * explicit input. Absent means every condition reports `condition-missing`
   * and resolves to excluded — the conservative default, see `resolveDocument`.
   */
  readonly conditions?: Readonly<Record<string, string>>;
  /** Named functions an expression may call (`fx.convert`), beyond `min`/`max`. */
  readonly functions?: FunctionImpls;
}

export type ResolveIssueKind =
  | 'unresolved-field'
  | 'condition-missing'
  | 'condition-parse-error'
  | 'condition-type-error'
  | 'condition-not-boolean'
  | 'condition-eval-error'
  | 'variant-no-match'
  | 'dangling-reference';

export interface ResolveIssue {
  readonly kind: ResolveIssueKind;
  readonly message: string;
  /** The node the issue is about, when there is one specific node to point at. */
  readonly nodeId?: string;
}

/** Whether one conditional region was included, and by which node. */
export interface ConditionDecision {
  readonly tag: string;
  readonly included: boolean;
  readonly nodeId: string;
}

/** Which case a variant table picked. Absent from `ResolveOutput.decisions.variants` entirely when nothing matched and there was no fallback — that is a `variant-no-match` issue, not a decision. */
export interface VariantDecision {
  readonly tag: string;
  readonly matchValue: string;
  readonly nodeId: string;
}

/**
 * One resolved-output node traced back to the template construct that
 * produced it (`DESIGN.md` §9, `PROJECT-PLAN.md` Phase C item 3) — "every
 * element of resolved output back to the template construct that produced
 * it," the map that answers "where did this come from" on hover and, later
 * (Phase D), where a comment made on an *absence* gets routed.
 *
 * Records the single most immediate cause, not a full ancestor chain: a
 * paragraph nested inside `cond.eu-only` inside `cond.enterprise` is entered
 * here as produced by `cond.eu-only` — the innermost governing construct,
 * which is also the one a hover would actually want named. `sourceNodeId` is
 * that construct's own id (a conditional region or variant table's block
 * id, or a field's content-control id) — not `ResolveOutput.blocks`' id,
 * since the construct itself is frequently gone from the resolved output by
 * the time anyone asks (a decided condition's wrapper is spliced out; a
 * resolved field's chip becomes plain text with a new id).
 */
export interface ProvenanceEntry {
  readonly kind: 'condition' | 'variant' | 'field';
  readonly sourceNodeId: string;
  /** The construct's tag (`cond.<name>`, `variant.<field>`) or a field's key — the human-meaningful name to show. */
  readonly tag: string;
}

/** Keyed by a node's id in `ResolveOutput.blocks` (or one of its descendants) — absent means "not produced by anything the map tracks," not "unknown." Ordinary unconditional prose has no entry; that is the honest default; nothing produced it but the template itself. */
export type ProvenanceMap = ReadonlyMap<string, ProvenanceEntry>;

export interface ResolveOutput {
  readonly blocks: readonly BlockNode[];
  /**
   * Every problem found, from a field left unresolved to a cross-reference
   * left dangling. Not thrown, not fatal — `resolveDocument` stays total and
   * produces its best-effort output regardless; deciding whether any of
   * these blocks publish is `PROJECT-PLAN.md` Phase B item 9's job (the
   * validation report), separate from and downstream of this.
   */
  readonly issues: readonly ResolveIssue[];
  /**
   * Every condition/variant decision made, independent of `issues` (a
   * decision is not a problem). Exists because a resolved condition or
   * variant table *disappears* from `blocks` — its wrapper is gone, splice
   * done — so "was `cond.eu-only` actually included in this run" cannot be
   * answered by searching the output afterward. `harness.ts`'s template
   * test cases are the reason this exists, but it is not test-only: any
   * caller asking "why isn't clause 9.3 here" needs the same answer.
   */
  readonly decisions: {
    readonly conditions: readonly ConditionDecision[];
    readonly variants: readonly VariantDecision[];
  };
  /** See `ProvenanceMap`. */
  readonly provenance: ProvenanceMap;
}
