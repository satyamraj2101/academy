/**
 * `DataManifest` (`DESIGN.md` §8, `PROJECT-PLAN.md` Phase B item 8): walk a
 * template, emit every declared requirement — including external
 * (`@sf.…`-style) paths — with the type each is used at.
 *
 * **Declare, don't fetch** is the whole point: an author writes a field
 * reference (a tagged content control, or a bare path inside a condition
 * expression) *before* the host's `FieldCatalog` necessarily has an entry
 * for it — "an author who needs `Account.BillingCountry` from Salesforce
 * shouldn't file a ticket to get a field created first." So `fieldCatalog`
 * is optional here and a requirement with no matching entry is not an
 * error, it is the exact case this function exists to surface: `source:
 * 'unknown'`, no `label`, no `type`, but present in the manifest so the host
 * knows what to go declare.
 *
 * Two sources of requirements, both walked:
 *   - Tagged content controls classified as neither a condition nor a
 *     variant table/case (`resolve.ts`'s own priority order, reused here).
 *   - Field paths referenced inside a conditional region's governing
 *     expression (`@agmx/expression`'s `collectFieldPaths`) — a condition
 *     can require a field with no chip anywhere on the page.
 */

import {
  classifyConditionalRegion,
  classifyVariantTable,
  CONDITIONAL_REGION_TAG_PREFIX,
  VARIANT_CASE_TAG_PREFIX,
  VARIANT_TABLE_TAG_PREFIX,
  type BlockNode,
  type ContentControlBlock,
  type FieldCatalog,
  type FieldDef,
  type FieldType,
  type InlineNode,
} from '@agmx/ooxml-model';
import { collectFieldPaths, parseExpression } from '@agmx/expression';

export interface FieldRequirement {
  readonly key: string;
  /** Present only when `fieldCatalog` already declares this key. */
  readonly label?: string;
  readonly type?: FieldType;
  /** `'unknown'` when the catalog has no entry yet — the case §8 is for, not an error. */
  readonly source: 'clm' | `integration:${string}` | 'unknown';
  /** Every node id that references this key, for "where in the document is this used." */
  readonly usedAt: readonly string[];
}

export interface DataManifest {
  readonly requirements: readonly FieldRequirement[];
}

const isConditionOrVariantTag = (tag: string): boolean =>
  tag.startsWith(CONDITIONAL_REGION_TAG_PREFIX) ||
  tag.startsWith(VARIANT_TABLE_TAG_PREFIX) ||
  tag.startsWith(VARIANT_CASE_TAG_PREFIX);

interface Entry {
  readonly def?: FieldDef;
  readonly usedAt: Set<string>;
}

export function computeDataManifest(
  blocks: readonly BlockNode[],
  fieldCatalog: FieldCatalog = { fields: [] },
  conditions: Readonly<Record<string, string>> = {},
): DataManifest {
  const catalogByKey = new Map(fieldCatalog.fields.map((f) => [f.key, f]));
  const byKey = new Map<string, Entry>();

  function require_(key: string, nodeId?: string): void {
    let entry = byKey.get(key);
    if (entry === undefined) {
      const def = catalogByKey.get(key);
      entry = { usedAt: new Set(), ...(def === undefined ? {} : { def }) };
      byKey.set(key, entry);
    }
    if (nodeId !== undefined) entry.usedAt.add(nodeId);
  }

  function walkInline(nodes: readonly InlineNode[]): void {
    for (const node of nodes) {
      switch (node.kind) {
        case 'contentControlInline': {
          const tag = node.sdtPr?.tag;
          if (tag !== undefined && !isConditionOrVariantTag(tag)) require_(tag, node.id);
          walkInline(node.children);
          break;
        }
        case 'hyperlink':
        case 'fieldSimple':
        case 'ins':
        case 'del':
          walkInline(node.children);
          break;
        case 'run':
        case 'bookmarkStart':
        case 'bookmarkEnd':
        case 'commentRangeStart':
        case 'commentRangeEnd':
          break;
      }
    }
  }

  function walkContentControlBlock(block: ContentControlBlock): void {
    const region = classifyConditionalRegion(block);
    if (region !== undefined) {
      walkBlocks(block.children);
      return;
    }

    const table = classifyVariantTable(block);
    if (table !== undefined) {
      // The table's own lookup key is a requirement; each case's tag
      // (`case.<value>`) is structure, not data, so it is never `require_`d.
      require_(table.fieldKey, block.id);
      for (const c of table.cases) walkBlocks(c.region.children);
      return;
    }

    // Neither: an ordinary field-wrapping control (or one not yet
    // classified at all), the same "everything else is a field candidate"
    // reasoning `resolve.ts` applies.
    const tag = block.sdtPr?.tag;
    if (tag !== undefined && !isConditionOrVariantTag(tag)) require_(tag, block.id);
    walkBlocks(block.children);
  }

  function walkBlocks(list: readonly BlockNode[]): void {
    for (const block of list) {
      switch (block.kind) {
        case 'paragraph':
          walkInline(block.children);
          break;
        case 'table':
          for (const row of block.rows) for (const cell of row.cells) walkBlocks(cell.children);
          break;
        case 'contentControlBlock':
          walkContentControlBlock(block);
          break;
        case 'rawBlock':
          break;
      }
    }
  }

  walkBlocks(blocks);

  for (const source of Object.values(conditions)) {
    const parsed = parseExpression(source);
    // A malformed expression is Phase B item 9's problem (the validation
    // report), not this walker's — it contributes no requirements, silently,
    // rather than throwing partway through an otherwise-good manifest.
    if (!parsed.ok) continue;
    for (const path of collectFieldPaths(parsed.expr)) require_(path.join('.'));
  }

  const requirements: FieldRequirement[] = [];
  for (const [key, entry] of byKey) {
    requirements.push({
      key,
      ...(entry.def?.label !== undefined ? { label: entry.def.label } : {}),
      ...(entry.def?.type !== undefined ? { type: entry.def.type } : {}),
      source: entry.def?.source ?? 'unknown',
      usedAt: [...entry.usedAt],
    });
  }
  return { requirements };
}
