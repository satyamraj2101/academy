/**
 * Record edits instead of making them.
 *
 * For a tool whose job is negotiating someone else's draft, editing text
 * outright is the wrong default: the counterparty has to be able to see what
 * you changed, and "track changes" is how that conversation is conducted. With
 * tracking on, typing does not replace text — it marks the old text deleted and
 * the new text inserted, exactly as Word records it, so what comes out is a
 * redline rather than a silently different document.
 *
 * The mechanism is a rewritten transaction. ProseMirror expresses every edit as
 * a `ReplaceStep`: remove `[from, to)`, put `slice` in its place. Tracking turns
 * that into two operations that destroy nothing —
 *
 *   insert `slice` at `to`, and mark it `ins`
 *   mark `[from, to)` as `del`, leaving the text where it is
 *
 * — so the document still holds both versions and `@agmx/redline` can accept or
 * reject afterwards. Marks rather than nodes is what makes this a few lines
 * instead of tree surgery, which is the reason `schema.ts` made runs marks in
 * the first place.
 *
 * **Deliberately narrow.** Only single-step replacements are tracked, which is
 * every ordinary keystroke, paste and selection replacement. A transaction with
 * several steps at once — a complex structural command — falls through
 * untracked rather than being half-recorded, because a redline that captured
 * some of an edit and not the rest would be worse than one that captured none
 * and said so.
 */

import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import { ReplaceStep } from 'prosemirror-transform';
import { schema } from '@agmx/pm-schema';

/** Revision ids only have to be unique within the document. */
let counter = 0;
const nextRevisionId = (): string => `agmx${++counter}`;

export interface TrackOptions {
  readonly author: string;
  /** ISO-8601, in the shape Word writes. */
  readonly date?: string;
}

const revisionAttrs = (options: TrackOptions): Record<string, unknown> => ({
  ooxml: {
    kind: 'ins',
    id: nextRevisionId(),
    revisionId: nextRevisionId(),
    author: options.author,
    date: options.date ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
  },
});

/**
 * Rewrite a transaction so it records the edit rather than performing it.
 *
 * Returns `null` when the transaction should be applied unchanged: it changed
 * no content, or it is a shape this does not handle.
 */
export function trackTransaction(
  state: EditorState,
  tr: Transaction,
  options: TrackOptions,
): Transaction | null {
  if (!tr.docChanged) return null;
  if (tr.steps.length !== 1) return null;

  const step = tr.steps[0];
  if (!(step instanceof ReplaceStep)) return null;

  const { from, to } = step;
  const slice = step.slice;
  const insertedSize = slice.size;
  const deleting = to > from;
  if (!deleting && insertedSize === 0) return null;

  /**
   * Is this step the one ProseMirror builds for Enter?
   *
   * `Transform.split` inserts nothing and replaces nothing: it is an empty
   * range replaced by a slice open at both ends, holding the two empty halves
   * the content gets redistributed into. Checking for those halves rather than
   * for `slice.size` is what tells a split apart from a paste that happens to
   * span a paragraph boundary.
   */
  const isParagraphSplit = (): boolean => {
    if (from !== to) return false;
    if (slice.openStart !== 1 || slice.openEnd !== 1) return false;
    if (slice.content.childCount !== 2) return false;
    for (let i = 0; i < 2; i++) {
      const half = slice.content.child(i);
      if (half.type.name !== 'paragraph' || half.content.size !== 0) return false;
    }
    return state.doc.resolve(from).parent.type.name === 'paragraph';
  };

  // Pressing Enter closes one paragraph and opens the next. It
  // has to be handled apart from typing, because the thing being inserted is a
  // *paragraph mark* and there is no text to hang an `ins` mark on. Word
  // records it as `w:ins` inside the first paragraph's `w:pPr/w:rPr`, so that
  // is what this writes; without it, splitting a clause in two is the one edit
  // that leaves no trace in the redline.
  if (isParagraphSplit()) {
    const next = state.tr;
    next.step(step);

    // `from` still points at the split, which is now the end of the first of
    // the two paragraphs — the one whose mark was just created.
    const $split = next.doc.resolve(from);
    const first = $split.parent;
    const at = $split.before();
    const ooxml = (first.attrs['ooxml'] ?? {}) as Record<string, unknown>;
    const pPr = (ooxml['pPr'] ?? {}) as Record<string, unknown>;
    const markRunProps = (pPr['markRunProps'] ?? {}) as Record<string, unknown>;
    const revision = (revisionAttrs(options)['ooxml'] ?? {}) as Record<string, unknown>;

    next.setNodeMarkup(at, undefined, {
      ...first.attrs,
      ooxml: {
        ...ooxml,
        pPr: {
          ...pPr,
          markRunProps: {
            ...markRunProps,
            markInserted: {
              revisionId: revision['revisionId'],
              author: revision['author'],
              date: revision['date'],
            },
          },
        },
      },
    });

    // Into the new paragraph, where the caret would have landed untracked.
    const caret = Math.min(from + 2, next.doc.content.size);
    next.setSelection(TextSelection.near(next.doc.resolve(caret)));
    next.setMeta('agmx-tracked', true);
    return next;
  }

  const insType = schema.marks['ins'];
  const delType = schema.marks['del'];
  if (insType === undefined || delType === undefined) return null;

  const attrs = revisionAttrs(options);
  const next = state.tr;

  // Academy change: carry on an existing revision instead of starting a new
  // one for every keystroke. Without this, typing "unless ended" produced
  // twelve separate one-letter redlines, each needing its own Accept. Word
  // treats a continuous run of typing (or deleting) by one author as one
  // revision, so when the text right next to the edit already carries this
  // author's mark of the same kind, reuse its attributes; equal attrs also make
  // ProseMirror merge the marks into one run.
  const sameAuthorMark = (pos: number, type: typeof insType, side: 'before' | 'after'): Record<string, unknown> | null => {
    if (pos < 0 || pos > state.doc.content.size) return null;
    const $pos = state.doc.resolve(pos);
    const node = side === 'before' ? $pos.nodeBefore : $pos.nodeAfter;
    const mark = node?.marks.find((m) => m.type === type);
    const ooxml = mark?.attrs['ooxml'] as Record<string, unknown> | undefined;
    return ooxml !== undefined && ooxml['author'] === options.author ? (mark!.attrs as Record<string, unknown>) : null;
  };
  const insAttrs = (insertedSize > 0 ? (sameAuthorMark(to, insType, 'before') ?? sameAuthorMark(to, insType, 'after')) : null)
    ?? { ...attrs, ooxml: { ...(attrs['ooxml'] as object), kind: 'ins' } };
  const delAttrs = (deleting ? (sameAuthorMark(from, delType, 'before') ?? sameAuthorMark(to, delType, 'after')) : null)
    ?? { ...attrs, ooxml: { ...(attrs['ooxml'] as object), kind: 'del' } };

  // Academy change: deleting or retyping text that this same author inserted
  // earlier in the session just edits that insertion, as Word does, instead of
  // striking out their own pending words. This also covers the browser's own
  // habit of typing a trailing space as a non-breaking space and swapping it
  // for a normal one on the next keystroke: without this, every space typed
  // with tracking on left a struck-out invisible character and its own
  // "removed" entry in the redlines list.
  if (deleting) {
    let ownInsertion: Record<string, unknown> | null = null;
    let allOwn = true;
    state.doc.nodesBetween(from, to, (node) => {
      if (!node.isInline) return true;
      const mark = node.marks.find((m) => m.type === insType);
      const ooxml = mark?.attrs['ooxml'] as Record<string, unknown> | undefined;
      if (ooxml === undefined || ooxml['author'] !== options.author) allOwn = false;
      else ownInsertion ??= mark!.attrs as Record<string, unknown>;
      return false;
    });
    if (allOwn && ownInsertion !== null) {
      next.replace(from, to, slice);
      if (insertedSize > 0) next.addMark(from, from + insertedSize, insType.create(ownInsertion));
      next.setSelection(TextSelection.create(next.doc, Math.min(from + insertedSize, next.doc.content.size)));
      next.setMeta('agmx-tracked', true);
      return next;
    }
  }

  // Insert first, at the far end of the range being replaced. Doing it here
  // rather than after the deletion mark keeps `[from, to)` where it is, so the
  // mark below needs no position mapping.
  if (insertedSize > 0) {
    next.replace(to, to, slice);
    next.addMark(to, to + insertedSize, insType.create(insAttrs));
  }

  // Then mark the old text deleted rather than removing it. `w:delText` is not
  // set here: it follows from sitting inside `w:del`, and the conversion back
  // to the AST derives it, so there is one source for that rather than two that
  // can disagree.
  if (deleting) {
    next.addMark(from, to, delType.create(delAttrs));
  }

  // Where the caret goes. After inserted text, so typing continues naturally;
  // otherwise before the text just struck out, so a held backspace keeps
  // walking backwards instead of striking the same words repeatedly.
  const caret = insertedSize > 0 ? to + insertedSize : from;
  next.setSelection(TextSelection.create(next.doc, Math.min(caret, next.doc.content.size)));

  // Marked so history and any other plugin can tell this was a tracked edit.
  next.setMeta('agmx-tracked', true);
  return next;
}
