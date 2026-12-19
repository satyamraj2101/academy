/**
 * Resolution (`PROJECT-PLAN.md` Phase B item 6): document + `values` in,
 * final document out.
 *
 *   - A field (`DESIGN.md` §4) in the `resolved` state becomes plain text —
 *     no chip, no wrapper, "no template furniture left anywhere on the page."
 *   - A conditional region (§5) is decided by evaluating its governing
 *     expression (see `ResolveInput.conditions`) and either splices its
 *     content in place or disappears entirely, wrapper included.
 *   - A variant table (§6) picks its most-specific matching case — or its
 *     `case.default` fallback — and splices *that* in place; every other
 *     case, and the table wrapper itself, disappears.
 *   - Numbering recomputes for free: `computeListLabels` (`@agmx/ooxml-model`)
 *     already derives labels fresh from whatever paragraphs are actually
 *     present, so a resolved document numbers correctly the moment a caller
 *     re-runs it against `resolveDocument`'s output — nothing new to build
 *     for item 7's numbering half, only to remember to do it after, not
 *     before (`PROJECT-PLAN.md`'s own wording).
 *   - Cross-references are checked in `references.ts`, folded into `issues`.
 *
 * **Total, like the expression evaluator it calls into.** A missing
 * condition expression, a type error, an unbound field — none of these throw;
 * each becomes an `issues` entry and resolution proceeds on its most
 * conservative default (excluded, in place, respectively) rather than
 * guessing or halting. Whether any of that should have blocked publish in
 * the first place is Phase B item 9's job, not this one's.
 */

import {
  classifyConditionalRegion,
  classifyField,
  classifyVariantTable,
  type BlockNode,
  type ContentControlBlock,
  type ContentControlInline,
  type InlineNode,
  type Paragraph,
  type Table,
  type Value,
} from '@agmx/ooxml-model';
import { evaluate, parseExpression, scopeFromCatalog, typeCheck } from '@agmx/expression';
import { findDanglingReferences } from './references.js';
import type {
  ConditionDecision,
  ProvenanceEntry,
  ResolveInput,
  ResolveIssue,
  ResolveOutput,
  VariantDecision,
} from './types.js';

/**
 * How a resolved field's value renders as plain text — no chip, no wrapper.
 * Exported so `harness.ts`'s template test cases check a field's expected
 * text through the exact same formatting `resolveDocument` itself uses,
 * rather than a second implementation that could drift from it.
 */
export function formatFieldValue(value: Value): string {
  if (value === null) return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  return JSON.stringify(value);
}

export function resolveDocument(blocks: readonly BlockNode[], input: ResolveInput): ResolveOutput {
  const issues: ResolveIssue[] = [];
  const conditionDecisions: ConditionDecision[] = [];
  const variantDecisions: VariantDecision[] = [];
  /** `PROJECT-PLAN.md` Phase C item 3. Populated as a side effect of the same
   *  walk that builds `blocks` below — never consulted to decide what that
   *  walk produces, only recording why. */
  const provenance = new Map<string, ProvenanceEntry>();
  const scope = scopeFromCatalog(input.fieldCatalog);
  const conditions = input.conditions ?? {};
  const functions = input.functions ?? {};

  /** Whether a conditional region's governing expression holds. False on any failure — see file header. */
  function resolveCondition(tag: string, nodeId: string): boolean {
    const source = conditions[tag];
    if (source === undefined) {
      issues.push({ kind: 'condition-missing', message: `no expression supplied for '${tag}'`, nodeId });
      return false;
    }

    const parsed = parseExpression(source);
    if (parsed.ok === false) {
      issues.push({ kind: 'condition-parse-error', message: `'${tag}': ${parsed.error.message}`, nodeId });
      return false;
    }

    const checked = typeCheck(parsed.expr, scope);
    if (checked.ok === false) {
      issues.push({
        kind: 'condition-type-error',
        message: `'${tag}': ${checked.errors.map((e) => e.message).join('; ')}`,
        nodeId,
      });
      return false;
    }
    if (checked.type.kind !== 'boolean') {
      issues.push({ kind: 'condition-not-boolean', message: `'${tag}' does not evaluate to boolean`, nodeId });
      return false;
    }

    const result = evaluate(parsed.expr, input.values, functions);
    if (result.ok === false) {
      issues.push({ kind: 'condition-eval-error', message: `'${tag}': ${result.error}`, nodeId });
      return false;
    }
    return result.value === true;
  }

  function resolveContentControlBlock(
    block: ContentControlBlock,
    governedBy: ProvenanceEntry | undefined,
  ): readonly BlockNode[] {
    const region = classifyConditionalRegion(block);
    if (region !== undefined) {
      const included = resolveCondition(region.tag, block.id);
      conditionDecisions.push({ tag: region.tag, included, nodeId: block.id });
      if (!included) return [];
      return resolveBlocks(block.children, { kind: 'condition', sourceNodeId: block.id, tag: region.tag });
    }

    const table = classifyVariantTable(block);
    if (table !== undefined) {
      const fieldValue = input.values[table.fieldKey];
      const matched = table.cases.find((c) => !c.isFallback && c.matchValue === String(fieldValue));
      const winner = matched ?? table.cases.find((c) => c.isFallback);
      if (winner === undefined) {
        issues.push({
          kind: 'variant-no-match',
          message: `variant table '${table.tag}' has no matching case and no fallback`,
          nodeId: block.id,
        });
        return [];
      }
      variantDecisions.push({ tag: table.tag, matchValue: winner.matchValue, nodeId: block.id });
      return resolveBlocks(winner.region.children, { kind: 'variant', sourceNodeId: block.id, tag: table.tag });
    }

    // Neither a condition nor a variant table: an ordinary content control,
    // transparent in the final document the same way a resolved field's
    // chip is. Known limitation: this cannot yet distinguish "our own
    // template markup that never got a Phase-B classification" from "a
    // content control the document owner authored directly and means to
    // keep" — nothing in the tag scheme marks that distinction today.
    return resolveBlocks(block.children, governedBy);
  }

  function resolveBlocks(list: readonly BlockNode[], governedBy: ProvenanceEntry | undefined): BlockNode[] {
    const out: BlockNode[] = [];
    for (const block of list) {
      switch (block.kind) {
        case 'paragraph':
          out.push(resolveParagraph(block, governedBy));
          break;
        case 'table':
          out.push(resolveTable(block, governedBy));
          break;
        case 'contentControlBlock':
          out.push(...resolveContentControlBlock(block, governedBy));
          break;
        case 'rawBlock':
          if (governedBy !== undefined) provenance.set(block.id, governedBy);
          out.push(block);
          break;
      }
    }
    return out;
  }

  function resolveTable(table: Table, governedBy: ProvenanceEntry | undefined): Table {
    if (governedBy !== undefined) provenance.set(table.id, governedBy);
    return {
      ...table,
      rows: table.rows.map((row) => ({
        ...row,
        cells: row.cells.map((cell) => ({ ...cell, children: resolveBlocks(cell.children, governedBy) })),
      })),
    };
  }

  function resolveParagraph(p: Paragraph, governedBy: ProvenanceEntry | undefined): Paragraph {
    if (governedBy !== undefined) provenance.set(p.id, governedBy);
    return { ...p, children: resolveInline(p.children, governedBy) };
  }

  function resolveContentControlInline(
    node: ContentControlInline,
    governedBy: ProvenanceEntry | undefined,
  ): readonly InlineNode[] {
    const state = classifyField(node, input.fieldCatalog, input.values);
    if (state === undefined) {
      // No tag, or not in the catalog at all as a *field* — transparent,
      // same reasoning as the block case above.
      return resolveInline(node.children, governedBy);
    }
    if (state.kind !== 'resolved') {
      const key = state.kind === 'unbound' ? state.key : state.def.key;
      issues.push({ kind: 'unresolved-field', message: `'${key}' has no value`, nodeId: node.id });
      return [node]; // left visibly unresolved rather than guessed at
    }

    const resolvedId = `${node.id}~resolved`;
    // A resolved field's own provenance is the field itself — the most
    // immediate, most useful answer to "where did this come from" — even
    // when `governedBy` says it also sits inside a condition/variant; that
    // enclosing fact is recorded on the *paragraph* around it instead.
    provenance.set(resolvedId, { kind: 'field', sourceNodeId: node.id, tag: state.def.key });
    return [
      {
        kind: 'run',
        id: resolvedId,
        children: [{ kind: 'text', id: `${node.id}~resolved-text`, text: formatFieldValue(state.value) }],
      },
    ];
  }

  function resolveInline(nodes: readonly InlineNode[], governedBy: ProvenanceEntry | undefined): InlineNode[] {
    const out: InlineNode[] = [];
    for (const node of nodes) {
      switch (node.kind) {
        case 'run':
          out.push(node);
          break;
        case 'hyperlink':
        case 'fieldSimple':
        case 'ins':
        case 'del':
          out.push({ ...node, children: resolveInline(node.children, governedBy) });
          break;
        case 'contentControlInline':
          out.push(...resolveContentControlInline(node, governedBy));
          break;
        case 'bookmarkStart':
        case 'bookmarkEnd':
        case 'commentRangeStart':
        case 'commentRangeEnd':
          out.push(node);
          break;
      }
    }
    return out;
  }

  const resolvedBlocks = resolveBlocks(blocks, undefined);
  issues.push(...findDanglingReferences(resolvedBlocks));

  return {
    blocks: resolvedBlocks,
    issues,
    decisions: { conditions: conditionDecisions, variants: variantDecisions },
    provenance,
  };
}
