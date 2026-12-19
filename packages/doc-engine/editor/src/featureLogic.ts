/**
 * Whether a control can act, and what to say when it cannot.
 *
 * Extracted so the toolbar, the context menu and the command palette all answer
 * these two questions the same way. They used to be private to the toolbar; a
 * second copy appeared the moment a second surface needed them, and a third
 * would have appeared with the palette. Two implementations of one decision
 * drift apart the moment only one is maintained — this codebase has been bitten
 * by exactly that shape before (`HANDOFF.md` §7.42).
 */

import type { EditorState } from 'prosemirror-state';
import type { LoadedDocument } from './engine.js';
import { isLive, type Feature, type Requires } from './editorFeatures.js';

/** What the selection has to be before a control can act on it. */
export function satisfies(
  requires: Requires | ((state: EditorState, doc?: LoadedDocument) => string | true) | undefined,
  state: EditorState | undefined,
  doc?: LoadedDocument,
): boolean | string {
  if (state === undefined) return false;
  if (requires === undefined) return true;
  if (typeof requires === 'function') return requires(state, doc);
  if (requires === 'selection') return !state.selection.empty;
  const $from = state.selection.$from;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (requires === 'table' && node.type.name === 'tableCell') return true;
    if (requires === 'list' && node.type.name === 'paragraph') {
      const pPr = (node.attrs['ooxml'] as { pPr?: { numbering?: unknown } } | null)?.pPr;
      return pPr?.numbering !== undefined;
    }
  }
  return false;
}

/**
 * Why a control cannot be used, in the words that say what to do about it.
 *
 * A planned control says so outright. Distinguishing "not built" from "select
 * some text first" matters: one is a thing to wait for and the other is a thing
 * to do, and a single greyed-out button cannot tell you which.
 */
export function explain(
  feature: Feature,
  state: EditorState | undefined,
  doc?: LoadedDocument,
): string {
  const titleFunc =
    typeof feature.title === 'string' ? () => feature.title as string : feature.title;
  if (!isLive(feature)) {
    return titleFunc(`not built yet${feature.note === undefined ? '' : `. ${feature.note}`}`);
  }

  if (typeof feature.requires === 'function') {
    const result = satisfies(feature.requires, state, doc);
    if (typeof result === 'string') return titleFunc(result);
  }
  if (feature.requires === 'selection') return titleFunc('select some text first');
  if (feature.requires === 'table') return titleFunc('put the caret in a table');
  if (feature.requires === 'list') return titleFunc('put the caret in a numbered clause');
  return titleFunc();
}

/** The plain-language name a person would search for. */
export function featureName(feature: Feature): string {
  return typeof feature.title === 'string' ? feature.title : feature.title();
}
