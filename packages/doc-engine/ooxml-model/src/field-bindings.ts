/**
 * `document_field_bindings` — the engine half (issue #18; design agreed on
 * issue #16). The Platform's relational table already exists (commit
 * `8542fc7`); this is what the engine owes it: a way to *write* an anchor
 * onto a content control, and a way to *report* every anchor currently in a
 * document so the Platform's reconciliation pass can diff against its rows.
 *
 * **Anchor = Option A, `w:sdtPr/w:id` (agreed on issue #16).** `node.id`
 * (`ids.ts`) is a positional counter — stable across an unchanged re-import,
 * but not across editing, so it cannot be the persistence anchor. `w:id` is
 * a real OOXML identifier Word maintains on the control itself, not reachable
 * from Word's own Content Control Properties UI (unlike `w:tag`, which is —
 * the argument that settled A over a tag-encoded uuid).
 *
 * **Nothing here decides what's orphaned.** `bindField` writes; the
 * `collect*` functions read. Whether a binding the Platform already has a
 * row for should be flagged orphaned, adopted, or corrected is entirely the
 * Platform's `DocumentBindingService.reconcile()` — this module only
 * supplies the raw `(anchorRef, fieldKey)` pairs it diffs against.
 *
 * **The Word copy-paste test issue #16 asked for (does Word renumber or
 * duplicate `w:id` on copy-paste) has not been run** — no Microsoft Word
 * available in this environment (no COM automation, no installed app to
 * drive). Flagged explicitly per the issue's own instruction to say so
 * rather than skip it silently. `bindField`'s collision avoidance
 * (`nextAnchorRef`, below) is deliberately robust to either outcome: it
 * always checks the full set of ids already in the document, so it treats a
 * duplicate the same as it treats a monotonically-issued one — it simply
 * won't reissue an id already present, regardless of how it got that way.
 */

import type { BlockNode, ContentControlBlock, ContentControlInline, InlineNode, SdtProperties } from './ast.js';
import { rawNode, type RawNode } from './raw.js';
import { CONDITIONAL_REGION_TAG_PREFIX } from './conditional-regions.js';
import { VARIANT_CASE_TAG_PREFIX, VARIANT_TABLE_TAG_PREFIX } from './variant-tables.js';

const escapeAttr = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** This engine's own reserved tag conventions — never real field-binding keys, so the reconciliation surface excludes them (`collectFieldBindings`, below). */
const RESERVED_TAG_PREFIXES = [CONDITIONAL_REGION_TAG_PREFIX, VARIANT_TABLE_TAG_PREFIX, VARIANT_CASE_TAG_PREFIX];

const isReservedTag = (tag: string): boolean => RESERVED_TAG_PREFIXES.some((prefix) => tag.startsWith(prefix));

// ---------------------------------------------------------------------------
// Collecting existing anchors — the read side, used both for reconciliation
// and to avoid colliding with an id already in the document.
// ---------------------------------------------------------------------------

function walkContentControls(
  blocks: readonly BlockNode[],
  visit: (control: ContentControlInline | ContentControlBlock) => void,
): void {
  const walkInline = (nodes: readonly InlineNode[]): void => {
    for (const node of nodes) {
      if (node.kind === 'contentControlInline') {
        visit(node);
        walkInline(node.children);
      } else if (node.kind === 'hyperlink') {
        walkInline(node.children);
      }
    }
  };
  const walkBlocks = (nodes: readonly BlockNode[]): void => {
    for (const block of nodes) {
      if (block.kind === 'paragraph') {
        walkInline(block.children);
      } else if (block.kind === 'table') {
        for (const row of block.rows) for (const cell of row.cells) walkBlocks(cell.children);
      } else if (block.kind === 'contentControlBlock') {
        visit(block);
        walkBlocks(block.children);
      }
    }
  };
  walkBlocks(blocks);
}

/** Every `w:sdtPr/w:id` already in the document, tagged or not — the id namespace is shared across every content control, so a fresh one must avoid all of them, not just field-tagged ones. */
export function collectSdtIds(blocks: readonly BlockNode[]): ReadonlySet<string> {
  const ids = new Set<string>();
  walkContentControls(blocks, (control) => {
    if (control.sdtPr?.sdtId !== undefined) ids.add(control.sdtPr.sdtId);
  });
  return ids;
}

export interface ObservedBinding {
  /** `w:sdtPr/w:id` — opaque as far as the Platform is concerned; matches `document_field_bindings.anchor_ref`. */
  readonly anchorRef: string;
  /** `w:sdtPr/w:tag` — matches `document_field_bindings.field_key`, validated against `field_definitions` on the Platform side, not here. */
  readonly fieldKey: string;
}

/**
 * The reconciliation surface: every content control currently in the
 * document that carries both a `tag` and an `id`, as `(anchorRef, fieldKey)`
 * pairs. `POST /document-bindings/document/:documentId/reconcile`'s `controls`
 * body is built from this.
 *
 * Excludes this engine's own reserved tag conventions (`cond.*`,
 * `variant.*`, `case.*`, `conditional-regions.ts`/`variant-tables.ts`) —
 * those are structural, not field bindings, and reporting them would have
 * the Platform either 404 on an unregistered field key or, worse, silently
 * persist one that happens to collide with a real field.
 *
 * A tagged control with no `id` yet (never bound through `bindField`, or
 * hand-authored some other way) is skipped — it has no anchor to report.
 */
export function collectFieldBindings(blocks: readonly BlockNode[]): readonly ObservedBinding[] {
  const out: ObservedBinding[] = [];
  walkContentControls(blocks, (control) => {
    const tag = control.sdtPr?.tag;
    const sdtId = control.sdtPr?.sdtId;
    if (tag === undefined || sdtId === undefined || isReservedTag(tag)) return;
    out.push({ anchorRef: sdtId, fieldKey: tag });
  });
  return out;
}

// ---------------------------------------------------------------------------
// Authoring — the write side.
// ---------------------------------------------------------------------------

/**
 * The next unused `w:sdtPr/w:id`.
 *
 * Same "highest existing + 1" scheme as `comment-authoring.ts`'s
 * `nextCommentId`, for the same reason: `w:id` here is `ST_DecimalNumber`
 * (a real OOXML integer type per `CT_SdtPr`) — a non-numeric id is a file
 * Word repairs on open, and every id already in the document, `existing`,
 * must be strings of that same shape for this to mean anything.
 */
export function nextAnchorRef(existing: ReadonlySet<string>): string {
  let highest = -1;
  for (const id of existing) {
    const n = Number(id);
    if (Number.isInteger(n) && n > highest) highest = n;
  }
  return String(highest + 1);
}

/**
 * Where a new `sdtPr` child belongs relative to whatever's already there.
 *
 * `CT_SdtPr`'s own XSD is an `xsd:choice maxOccurs="unbounded"` — verified
 * directly against the raw schema (both the ECMA-376 Transitional and
 * Strict editions agree), not assumed — so no element order is actually
 * *required*. But every real Word-saved fixture in this repo's own
 * `corpus/sdt/` (`sdt-binding.docx`, `sdt-block-basic.docx`,
 * `sdt-controls.docx`, `sdt-nested.docx` — all opened, checked, and saved by
 * real Word, `HANDOFF.md` §7.53) uses the exact same order regardless:
 * `alias, tag, id`, then whatever type-choice element the control carries
 * (`dataBinding`, `w14:checkbox`, `w:dropDownList`, `w:date`,
 * `w15:repeatingSection`, `w:text`, …) always last. That is Word's real,
 * consistent convention, schema-permitted deviation or not — and this
 * project already treats "what real Word actually writes" as the ground
 * truth over what the schema merely allows (`HANDOFF.md`'s own verified-in-
 * Word bar). `lock`/`placeholder`/`showingPlcHdr`/`temporary` don't appear
 * in any available fixture, so their position here is inferred (between
 * `id` and the type-choice group) rather than empirically confirmed.
 *
 * Anything not listed — `rPr`, every type-choice member, any future/unknown
 * element — ranks last, matching every fixture's own pattern of "the
 * content-defining element comes after everything else."
 */
const SDT_PR_ORDER = ['w:rPr', 'w:alias', 'w:tag', 'w:id', 'w:lock', 'w:placeholder', 'w:showingPlcHdr', 'w:dataBinding', 'w:temporary'];

const sdtPrRank = (qualifiedName: string): number => {
  const idx = SDT_PR_ORDER.indexOf(qualifiedName);
  return idx === -1 ? SDT_PR_ORDER.length : idx;
};

/**
 * Builds (or replaces) one child of `sdtPr.children` by its qualified
 * element name — `w:tag`/`w:id` are each a single element `CT_SdtPr`'s
 * schema allows at most one of, so binding twice must overwrite, not append
 * a second one. A genuinely new child is inserted at its `SDT_PR_ORDER`
 * position relative to whatever's already present, not appended blindly —
 * appending a `w:tag`/`w:id` after an existing `w:dataBinding` or `w:lock`
 * would produce an order no real Word file has ever been observed to use.
 */
function upsertRawChild(children: readonly RawNode[], qualifiedName: string, node: RawNode): readonly RawNode[] {
  const idx = children.findIndex((c) => c.name === qualifiedName);
  if (idx !== -1) return children.map((c, i) => (i === idx ? node : c));

  const rank = sdtPrRank(qualifiedName);
  const insertAt = children.findIndex((c) => sdtPrRank(c.name) > rank);
  if (insertAt === -1) return [...children, node];
  return [...children.slice(0, insertAt), node, ...children.slice(insertAt)];
}

export interface BindFieldResult<C extends ContentControlInline | ContentControlBlock> {
  readonly control: C;
  /** The `w:id` value now on `control` — read back out so the caller can hand it to the Platform, per issue #18's "emit an anchorRef on bind/tag". */
  readonly anchorRef: string;
}

/**
 * Binds one content control to a field key — writes `w:tag`, and `w:id` if
 * the control doesn't already have one. Pure: returns a new control, does
 * not mutate `control`.
 *
 * `existingIds` must be every `w:id` already in the *whole document*
 * (`collectSdtIds`), not just this control's siblings — the id namespace is
 * document-wide, per `CT_SdtPr`'s schema.
 *
 * Rebinding an already-bound control (calling this again with a different
 * `fieldKey`) keeps its existing `anchorRef` — the anchor identifies the
 * control, not the binding, so changing which field it's bound to must not
 * change what the Platform's row keys off.
 */
export function bindField<C extends ContentControlInline | ContentControlBlock>(
  control: C,
  fieldKey: string,
  existingIds: ReadonlySet<string>,
): BindFieldResult<C> {
  const current: SdtProperties = control.sdtPr ?? { children: [] };
  const anchorRef = current.sdtId ?? nextAnchorRef(existingIds);

  let children = current.children;
  children = upsertRawChild(children, 'w:tag', rawNode('w:tag', `<w:tag w:val="${escapeAttr(fieldKey)}"/>`));
  if (current.sdtId === undefined) {
    children = upsertRawChild(children, 'w:id', rawNode('w:id', `<w:id w:val="${escapeAttr(anchorRef)}"/>`));
  }

  const sdtPr: SdtProperties = { ...current, sdtId: anchorRef, tag: fieldKey, children };
  return { control: { ...control, sdtPr }, anchorRef };
}
