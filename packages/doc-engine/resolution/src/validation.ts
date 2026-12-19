/**
 * The validation report (`DESIGN.md` §2, §10; `PROJECT-PLAN.md` Phase B item
 * 9): errors that block publish, separate from warnings that don't.
 *
 * **Runs on the template alone — no `values` required.** That is the one
 * requirement stronger than anything `resolveDocument` itself checks:
 * validation has to catch a broken template before anyone has supplied data
 * to resolve against, so every check here is either structural (which
 * conditions enclose which node) or a fact about the expression alone
 * (does it parse, does it type-check, is it a constant), never a question
 * that needs an actual value set to answer.
 */

import {
  classifyConditionalRegion,
  classifyVariantTable,
  collectVariantTables,
  type BlockNode,
  type FieldCatalog,
} from '@agmx/ooxml-model';
import { collectFieldPaths, evaluate, parseExpression, scopeFromCatalog, typeCheck } from '@agmx/expression';
import { computeDataManifest } from './manifest.js';
import { bookmarksInParagraph, refTargetsInParagraph } from './references.js';

export type ValidationIssueKind =
  | 'unbound-field'
  | 'condition-parse-error'
  | 'condition-type-error'
  | 'unreachable-condition'
  | 'variant-no-fallback'
  | 'dangling-reference-risk';

export interface ValidationIssue {
  readonly kind: ValidationIssueKind;
  readonly message: string;
  readonly nodeId?: string;
}

export interface ValidationReport {
  /** Blocks publish. */
  readonly errors: readonly ValidationIssue[];
  /** Does not block publish — `PROJECT-PLAN.md` Phase E's linting item goes here, later. */
  readonly warnings: readonly ValidationIssue[];
}

export function computeValidationReport(
  blocks: readonly BlockNode[],
  fieldCatalog: FieldCatalog,
  conditions: Readonly<Record<string, string>> = {},
): ValidationReport {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const scope = scopeFromCatalog(fieldCatalog);

  // --- unbound fields: every DataManifest requirement the catalog doesn't recognize ---
  const manifest = computeDataManifest(blocks, fieldCatalog, conditions);
  for (const req of manifest.requirements) {
    if (req.source === 'unknown') {
      errors.push({
        kind: 'unbound-field',
        message: `'${req.key}' is not in the field catalog`,
        ...(req.usedAt[0] === undefined ? {} : { nodeId: req.usedAt[0] }),
      });
    }
  }

  // --- every condition's expression: parse, type, and constant-false checks ---
  for (const [tag, source] of Object.entries(conditions)) {
    const parsed = parseExpression(source);
    if (parsed.ok === false) {
      errors.push({ kind: 'condition-parse-error', message: `'${tag}': ${parsed.error.message}` });
      continue;
    }
    const checked = typeCheck(parsed.expr, scope);
    if (checked.ok === false) {
      errors.push({
        kind: 'condition-type-error',
        message: `'${tag}': ${checked.errors.map((e) => e.message).join('; ')}`,
      });
      continue;
    }
    if (checked.type.kind !== 'boolean') {
      errors.push({ kind: 'condition-type-error', message: `'${tag}' does not evaluate to boolean` });
      continue;
    }
    // A pure-literal expression (no field reference at all) needs no
    // `values` to evaluate — the one case validation can actually run the
    // expression rather than only parse/type-check it.
    if (collectFieldPaths(parsed.expr).length === 0) {
      const result = evaluate(parsed.expr, {});
      if (result.ok && result.value === false) {
        errors.push({
          kind: 'unreachable-condition',
          message: `'${tag}' has no field references and evaluates to a constant false — this clause can never be included`,
        });
      }
    }
  }

  // --- variant tables with no case.default fallback ---
  for (const entry of collectVariantTables(blocks)) {
    if (!entry.table.hasFallback) {
      errors.push({
        kind: 'variant-no-fallback',
        message: `variant table '${entry.table.tag}' has no case.default fallback`,
        nodeId: entry.region.id,
      });
    }
  }

  errors.push(...findDanglingReferenceRisks(blocks));

  return { errors, warnings };
}

/**
 * A `REF`/`PAGEREF` risks dangling if its target bookmark sits inside a
 * conditional region (or non-fallback variant case) that does not also
 * enclose the reference itself — some value set then excludes the target's
 * clause while the reference to it survives, `DESIGN.md` §10's correctness
 * bug exactly. No `values` needed: this asks *which conditions guard which
 * node*, not *which conditions hold*.
 *
 * Deliberately conservative, not exhaustive `SAT`-style reachability: a
 * reference nested inside the *same* condition (or case) as its target
 * clears; a reference guarded by a *different* condition that happens to
 * always agree with the target's own is a false positive this accepts
 * rather than solves — general boolean-expression equivalence is
 * undecidable in the general case, and this stops well short of trying.
 */
function findDanglingReferenceRisks(blocks: readonly BlockNode[]): ValidationIssue[] {
  const bookmarkGuards = new Map<string, ReadonlySet<string>>();
  const refs: { readonly target: string; readonly guard: ReadonlySet<string> }[] = [];

  function walk(list: readonly BlockNode[], path: readonly string[]): void {
    for (const block of list) {
      switch (block.kind) {
        case 'paragraph': {
          const guard = new Set(path);
          for (const name of bookmarksInParagraph(block.children)) {
            if (!bookmarkGuards.has(name)) bookmarkGuards.set(name, guard);
          }
          for (const target of refTargetsInParagraph(block.children)) refs.push({ target, guard });
          break;
        }
        case 'table':
          for (const row of block.rows) for (const cell of row.cells) walk(cell.children, path);
          break;
        case 'contentControlBlock': {
          const region = classifyConditionalRegion(block);
          if (region !== undefined) {
            walk(block.children, [...path, region.tag]);
            break;
          }
          const table = classifyVariantTable(block);
          if (table !== undefined) {
            // Each case is mutually exclusive with its siblings — content
            // inside any one of them is exactly as conditionally present as
            // content inside a `cond.` region, just keyed by match value
            // instead of a boolean expression.
            for (const c of table.cases) walk(c.region.children, [...path, `${table.tag}=${c.matchValue}`]);
            break;
          }
          walk(block.children, path);
          break;
        }
        case 'rawBlock':
          break;
      }
    }
  }

  walk(blocks, []);

  const issues: ValidationIssue[] = [];
  for (const ref of refs) {
    const bookmarkGuard = bookmarkGuards.get(ref.target);
    // No bookmark at all is `references.ts`'s `findDanglingReferences`
    // problem (needs the resolved tree to be sure it never existed); this
    // check only has an opinion when there *is* a target to compare guards
    // against.
    if (bookmarkGuard === undefined) continue;

    const notSharedHere = [...bookmarkGuard].filter((tag) => !ref.guard.has(tag));
    if (notSharedHere.length > 0) {
      issues.push({
        kind: 'dangling-reference-risk',
        message: `cross-reference to '${ref.target}' is not guarded by the same condition(s) as its target (${notSharedHere.join(', ')}) — some value set excludes the clause while the reference to it survives`,
      });
    }
  }
  return issues;
}
