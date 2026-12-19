/**
 * Per-field read-only enforcement (`DESIGN.md` §2, `PROJECT-PLAN.md` Phase C
 * item 2) — a `clm`-sourced `FieldDef.readOnly` field must genuinely refuse
 * an edit, not merely render differently. `fieldChips.ts` already computes
 * exactly which ranges are which field state, for decoration; this reuses
 * the same `classifyField` pass to compute which ranges are locked, for
 * enforcement.
 *
 * Not a ProseMirror `filterTransaction` plugin, deliberately — not because
 * plugin hooks don't fire here (an earlier version of this comment claimed
 * that; it's false: `EditorState.apply(tr)` calls `applyTransaction(tr)`
 * internally in the installed `prosemirror-state`, which does run
 * `filterTransaction`/`appendTransaction`). The real reason is ordering:
 * `EditorView.tsx`'s `dispatchTransaction` needs this check to run *before*
 * tracked-changes recording, in one place it fully controls, rather than
 * coordinating two independently-registered subsystems into the same
 * sequence. `touchesReadOnlyField` is called directly from
 * `dispatchTransaction` instead, before anything else happens to the
 * transaction — the same place `editable` already has to be for tag mode's
 * lock to be real rather than decorative (see that file's own comment on it).
 * D3 also has it skip transactions `y-prosemirror`'s `ySyncPlugin` generates
 * from a remote Yjs update (`isChangeOrigin` meta) — see `EditorView.tsx`'s
 * `dispatchTransaction` for why refusing one of those would corrupt sync.
 */

import type { Node as PMNode } from 'prosemirror-model';
import type { Transaction } from 'prosemirror-state';
import { AddMarkStep, RemoveMarkStep, ReplaceAroundStep, ReplaceStep, type Step } from 'prosemirror-transform';
import { classifyField, type ContentControlInline, type FieldCatalog, type Value } from '@agmx/ooxml-model';

interface Range {
  readonly from: number;
  readonly to: number;
}

/**
 * The ranges backed by a `readOnly`-classified field in `doc`. Mirrors
 * `fieldChips.ts`'s `decorationsFor` walk exactly — same mark, same
 * `classifyField` call — so a range is protected here if and only if it
 * would render the read-only chip there.
 */
export function readOnlyRanges(
  doc: PMNode,
  catalog: FieldCatalog,
  values: Readonly<Record<string, Value>> | undefined,
): readonly Range[] {
  const ranges: Range[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText) return;
    const mark = node.marks.find((m) => m.type.name === 'contentControl');
    if (mark === undefined) return;

    const ooxml = mark.attrs['ooxml'] as ContentControlInline | null;
    if (ooxml === null) return;

    const state = classifyField(ooxml, catalog, values);
    if (state?.kind !== 'readOnly') return;

    ranges.push({ from: pos, to: pos + node.nodeSize });
  });
  return ranges;
}

/** The step's affected `[from, to)`, or `null` for a step kind that cannot touch a field's text (e.g. a node-attribute change). */
function stepRange(step: Step): Range | null {
  if (
    step instanceof ReplaceStep ||
    step instanceof ReplaceAroundStep ||
    step instanceof AddMarkStep ||
    step instanceof RemoveMarkStep
  ) {
    return { from: step.from, to: step.to };
  }
  return null;
}

const overlaps = (a: Range, b: Range): boolean => a.from < b.to && b.from < a.to;

/**
 * Whether `tr`, built against `doc` (steps' `from`/`to` are in that
 * coordinate space — the same state a transaction was built from, not the
 * state it produces), would change anything inside a `readOnly` field's
 * range. A step landing exactly at a field's boundary (typing just before
 * or just after it) does not overlap — that edits the surrounding prose,
 * not the field.
 */
export function touchesReadOnlyField(
  doc: PMNode,
  tr: Transaction,
  catalog: FieldCatalog,
  values: Readonly<Record<string, Value>> | undefined,
): boolean {
  if (!tr.docChanged) return false;
  const ranges = readOnlyRanges(doc, catalog, values);
  if (ranges.length === 0) return false;
  return tr.steps.some((step) => {
    const r = stepRange(step);
    return r !== null && ranges.some((protectedRange) => overlaps(protectedRange, r));
  });
}
