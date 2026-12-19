/**
 * Field chips: `DESIGN.md` §4's five states, rendered as ProseMirror
 * decorations over `contentControl`-marked ranges.
 *
 * A decoration plugin rather than baking this into the schema's own mark
 * `toDOM` (`@agmx/pm-schema`): `FieldCatalog` and `values` are host-supplied
 * (`DESIGN.md` §2), and this app is not a host — it is the thing being tested,
 * standing in for one until Phase C packages the real interface. The schema
 * stays host-agnostic; only this app's own plugin knows a catalog exists.
 *
 * `classifyField` reads `sdtPr.tag` off a `ContentControlInline` AST node.
 * The mark's own `ooxml` attr *is* that node with `children` dropped
 * (`convert.ts`'s `payload()`) — `classifyField` never reads `children`, so
 * the attr can be passed straight through with no reshaping.
 *
 * `resolved` is deliberately given no decoration at all: "no template
 * furniture left anywhere on the page" (`DESIGN.md` §4) means the fifth state
 * has to actually look like ordinary text, not merely a chip in a fifth colour.
 */

import { Plugin } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';
import {
  classifyField,
  type ContentControlInline,
  type FieldCatalog,
  type FieldState,
  type Value,
} from '@agmx/ooxml-model';

const CHIP_CLASS: Partial<Record<FieldState['kind'], string>> = {
  bound: 'field-chip field-chip-bound',
  unbound: 'field-chip field-chip-unbound',
  readOnly: 'field-chip field-chip-readonly',
  external: 'field-chip field-chip-external',
  // 'resolved' intentionally absent — see file header.
};

function titleFor(state: FieldState): string {
  switch (state.kind) {
    case 'unbound':
      return `Unbound field "${state.key}" — not in the catalog, fails validation`;
    case 'bound':
      return `${state.def.label} — bound to ${state.def.key}`;
    case 'readOnly':
      return `${state.def.label} — read-only for this session`;
    case 'external':
      return `${state.def.label} — from ${state.def.source}, declared not fetched`;
    case 'resolved':
      return `${state.def.label} — resolved`;
  }
}

/** The short prefix an external chip shows before its label, e.g. `SF` from `integration:sf`. */
function sourceMarker(source: string): string | undefined {
  const m = /^integration:(.+)$/.exec(source);
  return m?.[1]?.toUpperCase();
}

function decorationsFor(
  doc: PMNode,
  catalog: FieldCatalog,
  values: Readonly<Record<string, Value>> | undefined,
): DecorationSet {
  const decos: Decoration[] = [];

  doc.descendants((node, pos) => {
    if (!node.isText) return;
    const mark = node.marks.find((m) => m.type.name === 'contentControl');
    if (mark === undefined) return;

    const ooxml = mark.attrs['ooxml'] as ContentControlInline | null;
    if (ooxml === null) return;

    const state = classifyField(ooxml, catalog, values);
    if (state === undefined) return;

    const cls = CHIP_CLASS[state.kind];
    if (cls === undefined) return; // resolved: no decoration, no furniture.

    const attrs: Record<string, string> = { class: cls, title: titleFor(state) };
    if (state.kind === 'external') {
      const marker = sourceMarker(state.def.source);
      if (marker !== undefined) attrs['data-source'] = marker;
    }

    decos.push(Decoration.inline(pos, pos + node.nodeSize, attrs));
  });

  return DecorationSet.create(doc, decos);
}

/**
 * `getCatalog`/`getValues` are read fresh on every recompute rather than
 * captured once, so the catalog can change (edited in a dev panel, say)
 * without tearing the editor down — the same ref-reading pattern
 * `EditorView.tsx` already uses for `tracking`/`author`.
 *
 * Recomputes on every doc-changing transaction. There is no signal here for
 * "the catalog itself changed but the doc didn't" — the caller forces that by
 * calling `view.updateState(view.state)` after such a change (see
 * `EditorSurface`'s catalog effect), which re-renders and re-reads `props.decorations`.
 */
export function fieldChipPlugin(
  getCatalog: () => FieldCatalog,
  getValues: () => Readonly<Record<string, Value>> | undefined,
): Plugin {
  return new Plugin({
    props: {
      decorations(state) {
        return decorationsFor(state.doc, getCatalog(), getValues());
      },
    },
  });
}

/** Re-renders decorations after a catalog/values change with no doc transaction of its own. */
export function refreshFieldChips(view: EditorView | null): void {
  view?.updateState(view.state);
}
