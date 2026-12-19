/**
 * D3 (`PHASE_D_SCOPE.md`): whether a ProseMirror transaction is one
 * `y-prosemirror`'s `ySyncPlugin` generated from an already-converged remote
 * Yjs update, rather than local input.
 *
 * `EditorView.tsx`'s `dispatchTransaction` uses this to scope both the
 * read-only-field guard and tracked-changes recording to transactions
 * *originating* a local edit — never one already converged via Yjs. Silently
 * dropping or rewriting a remote-origin transaction corrupts `ySyncPlugin`'s
 * internal Yjs<->ProseMirror position mapping (verified against the
 * library's own source: that mapping is updated as a side effect of the
 * transaction actually reaching `state.apply`), breaking all future sync for
 * that client, not just the one edit.
 *
 * Extracted to its own function, rather than inlined at the one call site,
 * so `collab.test.ts` exercises the same logic `EditorView.tsx` actually
 * runs instead of a hand-rolled copy of it.
 */

import { ySyncPluginKey } from 'y-prosemirror';
import type { Transaction } from 'prosemirror-state';

export function isRemoteYjsOrigin(tr: Transaction): boolean {
  return tr.getMeta(ySyncPluginKey)?.isChangeOrigin === true;
}
