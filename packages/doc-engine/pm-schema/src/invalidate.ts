/**
 * Drop `src` from everything an edit touched.
 *
 * This is the rule §7.8 of the handoff flags as the first thing the editor layer
 * has to get right, and it is worth being precise about why.
 *
 * Every imported node carries the span of source bytes it came from. Export with
 * `preferSource: true` re-emits any node that still has one by slicing those
 * bytes verbatim — that is what makes an untouched document come back
 * byte-identical, and it is the whole basis of the lossless guarantee. The span
 * is only true while the node's subtree is unchanged. Edit a paragraph and leave
 * its `src` in place and export does not produce the edit at all: it slices the
 * original bytes straight over the new content, silently, and the document
 * reverts.
 *
 * Slicing is decided per node, so a stale span anywhere in the chain is enough.
 * Typing one character has to clear `src` from the text's own `w:t` payload, the
 * `w:r` around it, the paragraph, and every table cell, row and table above it —
 * each of those spans covers the edited bytes. Clearing only the paragraph would
 * leave the run to slice the old text back in.
 *
 * **Only the changed path is cleared.** Everything else keeps its span and stays
 * byte-identical, which is the point: damage is confined to what the user
 * actually touched, exactly as `RawBase.src` describes.
 *
 * Finding that path costs nothing, because ProseMirror documents are persistent.
 * A transaction rebuilds only the spine from the root to the change and reuses
 * every other subtree by reference, so `before === after` is not an optimisation
 * here — it is the definition of "nobody touched this", and it is exact rather
 * than a heuristic. Comparing by value would be both slower and weaker: two
 * structurally equal subtrees can have different source spans, and only identity
 * tells us the bytes are still the ones we imported.
 *
 * Nothing calls this automatically yet, because nothing can edit yet. An editor
 * must run it on every document change, before converting back with `pmToAst`:
 *
 * ```ts
 * const next = invalidateSrc(view.state.doc, tr.doc);
 * ```
 */

import { Fragment, type Mark, type Node as PMNode } from 'prosemirror-model';
import type { OoxmlAttr } from './schema.js';

/**
 * The payload without its source span, or the very same object when it had
 * none. Returning the original on the common path is what lets every caller
 * above decide "nothing changed here" by identity instead of by comparison.
 */
function withoutSrc(payload: OoxmlAttr | null): OoxmlAttr | null {
  if (payload === null || !('src' in payload)) return payload;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload)) {
    if (k !== 'src') out[k] = v;
  }
  return out as OoxmlAttr;
}

function cleanMarks(marks: readonly Mark[]): readonly Mark[] {
  let changed = false;
  const out = marks.map((mark) => {
    const payload = (mark.attrs['ooxml'] ?? null) as OoxmlAttr | null;
    const stripped = withoutSrc(payload);
    if (stripped === payload) return mark;
    changed = true;
    return mark.type.create({ ...mark.attrs, ooxml: stripped });
  });
  return changed ? out : marks;
}

/** Rebuild a node only if its span, its marks, or its content actually moved. */
function clean(node: PMNode, content: Fragment): PMNode {
  const marks = cleanMarks(node.marks);

  // A text node has no attributes; its `w:t` payload rides in the `textMeta`
  // mark, so marks are the only thing to clear.
  if (node.isText) {
    return marks === node.marks ? node : node.mark(marks as Mark[]);
  }

  const payload = (node.attrs['ooxml'] ?? null) as OoxmlAttr | null;
  const stripped = withoutSrc(payload);
  if (stripped === payload && marks === node.marks && content === node.content) return node;

  return node.type.create({ ...node.attrs, ooxml: stripped }, content, marks as Mark[]);
}

function invalidateNode(before: PMNode | undefined, after: PMNode): PMNode {
  // Same object: this subtree was carried over untouched, so every span inside
  // it still describes the bytes it came from.
  if (before === after) return after;
  return clean(after, invalidateFragment(before?.content, after.content));
}

function invalidateFragment(before: Fragment | undefined, after: Fragment): Fragment {
  if (after.childCount === 0) return after;

  // No counterpart at all — a wholly new subtree. Anything carrying a span here
  // was pasted or duplicated from elsewhere, and that span describes the bytes
  // it was copied *from*, not where it now sits.
  if (before === undefined) {
    const stripped: PMNode[] = [];
    let changed = false;
    after.forEach((child) => {
      const next = invalidateNode(undefined, child);
      if (next !== child) changed = true;
      stripped.push(next);
    });
    return changed ? Fragment.fromArray(stripped) : after;
  }

  // Align by identity from both ends. An edit inside one child leaves every
  // sibling before and after it untouched, so this narrows to the child that
  // actually changed without comparing any content.
  let start = 0;
  while (
    start < before.childCount &&
    start < after.childCount &&
    before.child(start) === after.child(start)
  ) {
    start++;
  }

  let endBefore = before.childCount;
  let endAfter = after.childCount;
  while (
    endBefore > start &&
    endAfter > start &&
    before.child(endBefore - 1) === after.child(endAfter - 1)
  ) {
    endBefore--;
    endAfter--;
  }

  if (start === after.childCount && endAfter === after.childCount) return after;

  // Children can only be paired up when the run between the matched ends is the
  // same length on both sides — the ordinary case, an edit within one child.
  // When it is not, something was inserted or removed and there is no honest
  // correspondence, so the whole middle is treated as new.
  const pairable = endBefore - start === endAfter - start;

  const out: PMNode[] = [];
  let changed = false;
  after.forEach((child, _offset, index) => {
    if (index < start || index >= endAfter) {
      out.push(child);
      return;
    }
    const counterpart = pairable ? before.child(index) : undefined;
    const next = invalidateNode(counterpart, child);
    if (next !== child) changed = true;
    out.push(next);
  });

  return changed ? Fragment.fromArray(out) : after;
}

/**
 * Clear the source spans of every node and mark the edit reached.
 *
 * `before` is the document as it was, `after` the document as it now is. The
 * two must share structure — one has to descend from the other by transactions.
 * Handing in two independently built documents makes every node look changed
 * and throws away byte-identity for the whole file.
 *
 * **Prefer the document as imported over the previous keystroke's.** Structure
 * sharing is transitive: a paragraph nobody has touched after a thousand
 * transactions is still the very same object it was on load. So holding the
 * pristine document and calling this once, on the way out to export, clears
 * exactly what has been edited since the file was opened — and leaves the
 * editor's own document alone, which is worth far more than it sounds. Cleaning
 * in place instead means swapping the document under the editor on every
 * keystroke, and that is how you lose undo history and walk the selection.
 *
 * Returns `after` itself when the edit touched nothing carrying a span.
 */
export function invalidateSrc(before: PMNode, after: PMNode): PMNode {
  return invalidateNode(before, after);
}
