/**
 * Editing commands, expressed against the OOXML model.
 *
 * This is where the choice of bare ProseMirror over a stock HTML editor pays
 * for itself. A rich-text editor's `toggleBold` sets `<strong>`, which then has
 * to be guessed back into `w:b` on the way out. Here bold *is* `w:rPr/w:b` on
 * the run mark: the command edits the thing that gets exported, so there is no
 * translation step to lose anything in.
 *
 * Two shapes of command, matching the two shapes of OOXML formatting:
 *
 *   run properties  `w:rPr` — bold, italic, underline, size. Carried on the
 *                   `run` mark, so applying one to a selection means rewriting
 *                   that mark over the range.
 *   paragraph props `w:pPr` — style, alignment, indent. Carried on the
 *                   paragraph node's attributes.
 *
 * **Formatting is tracked too.** Word records a formatting change as
 * `w:rPrChange` holding the *previous* properties, so it can be rejected back
 * to exactly what it was. With tracking on, a toggle here writes that record —
 * otherwise "they made this clause bold" would be a change the counterparty
 * could neither see nor refuse, which on a negotiated contract is the same
 * class of problem as an untracked edit to the text.
 */

import { type Command, type EditorState, type Transaction } from 'prosemirror-state';
import type { Mark } from 'prosemirror-model';
import { schema } from '@agmx/pm-schema';
import type { RunProps } from '@agmx/ooxml-model';
import { formatPainterKey } from './formatPainterKey.js';
import type { LoadedDocument } from './engine.js';

type Props = Record<string, unknown>;

/** The `run` mark's OOXML payload for the selection, if it is consistent. */
function runPropsAt(state: EditorState): Props | undefined {
  const { from, $from, to, empty } = state.selection;
  const mark = empty
    ? (state.storedMarks ?? $from.marks()).find((m) => m.type.name === 'run')
    : firstRunMark(state, from, to);
  if (mark === undefined) return undefined;
  const ooxml = mark.attrs['ooxml'] as Props | null;
  return (ooxml?.['rPr'] as Props | undefined) ?? {};
}

function firstRunMark(state: EditorState, from: number, to: number): Mark | undefined {
  let found: Mark | undefined;
  state.doc.nodesBetween(from, to, (node) => {
    if (found !== undefined || !node.isText) return;
    found = node.marks.find((m) => m.type.name === 'run');
  });
  return found;
}

/**
 * What a run property is set to when it is on.
 *
 * Two shapes, because OOXML has two. `w:b` and `w:smallCaps` are toggles and
 * carry `{ value: true }`; `w:vertAlign` and `w:highlight` carry a word, and
 * the word matters — superscript and subscript are the same property with
 * different values, which is why turning one on turns the other off for free.
 */
export type RunPropValue = true | string | number | Record<string, unknown>;

/** Is this run property on, anywhere in the selection? */
export function isActive(state: EditorState, key: string, want: RunPropValue = true): boolean {
  const rPr = runPropsAt(state);
  const current = rPr?.[key];
  if (want === true) return (current as { value?: boolean } | undefined)?.value === true;
  return current === want;
}

/**
 * Toggle a `w:rPr` boolean across the selection.
 *
 * Every run mark in the range is rewritten rather than a single mark added,
 * because a selection normally spans several runs with different properties and
 * each has to keep its own — bolding a mixed selection must not flatten the
 * italic half.
 */
export interface TrackedBy {
  readonly author: string;
  readonly date?: string;
  /**
   * Whether formatting-only changes (run/paragraph property writes) record
   * their own `rPrChange`/`pPrChange` revision. Defaults to `true` when
   * omitted — every existing caller that doesn't know about this field keeps
   * its current behavior unchanged. `false` is Word's "don't track
   * formatting changes" preference (#89/trackFormatting): content edits
   * still track normally, only property-only changes are exempted, since a
   * click-happy formatting pass can otherwise drown the substantive edits
   * in the same review.
   */
  readonly trackFormatting?: boolean;
}

let formatCounter = 0;

/**
 * explicitly strip fields that would corrupt the target or fabricate history.
 * We do not copy:
 * - rPrChange: would falsely claim the target was edited by the source's author.
 * - markInserted/markDeleted: paragraph-mark revisions meaningless on runs.
 * - rawProps/xattrs: unmodelled XML that cannot safely be duplicated blind.
 */
export function stripRunProps(rPr: RunProps): RunProps {
  const { rPrChange, markInserted, markDeleted, rawProps, xattrs, ...rest } = rPr;
  return rest;
}

export function pickupFormatPainter(): Command {
  return (state, dispatch) => {
    const { empty, $from } = state.selection;
    let existing = empty
      ? (state.storedMarks ?? $from.marks()).find((m) => m.type.name === 'run')
      : undefined;

    if (!existing && !empty) {
      state.doc.nodesBetween(state.selection.from, state.selection.to, (node) => {
        if (!existing && node.isText) {
          existing = node.marks.find((m) => m.type.name === 'run');
        }
      });
    }

    if (!existing) return false;

    const ooxml = (existing.attrs['ooxml'] ?? {}) as Props;
    const rPr = (ooxml['rPr'] as RunProps | undefined) ?? {};

    if (dispatch) {
      dispatch(state.tr.setMeta(formatPainterKey, stripRunProps(rPr)));
    }
    return true;
  };
}

export function applyRunProps(rPr: RunProps, tracked?: TrackedBy): Command {
  return (state, dispatch) => {
    const runType = schema.marks['run'];
    if (runType === undefined) return false;

    const { from, to, empty } = state.selection;

    if (empty) {
      if (dispatch === undefined) return true;
      const existing = (state.storedMarks ?? state.selection.$from.marks()).find(
        (m) => m.type.name === 'run',
      );
      const ooxml = (existing?.attrs['ooxml'] ?? {}) as Props;

      // No `w:rPrChange` here, and that is deliberate, exactly like toggleRunProp.
      const { src: _dropped, rPrChange: _notAChange, ...rest } = ooxml as Props & {
        rPrChange?: unknown;
      };
      
      const next = runType.create({ ...existing?.attrs, ooxml: { ...rest, rPr } });

      const others = (state.storedMarks ?? state.selection.$from.marks()).filter(
        (m) => m.type.name !== 'run',
      );
      dispatch(state.tr.setStoredMarks([...others, next]));
      return true;
    }

    if (dispatch === undefined) return true;
    const tr: Transaction = state.tr;

    state.doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isText) return;
      const existing = node.marks.find((m) => m.type.name === 'run');
      const start = Math.max(pos, from);
      const end = Math.min(pos + node.nodeSize, to);
      if (end <= start) return;

      const ooxml = (existing?.attrs['ooxml'] ?? {}) as Props;
      const before = (ooxml['rPr'] as Props | undefined) ?? {};
      const newRPr: Props = { ...rPr };

      if (tracked !== undefined) {
        const { rPrChange: existingChange, ...beforeWithout } = before;
        newRPr['rPrChange'] = existingChange ?? {
          revisionId: `fmt${++formatCounter}`,
          author: tracked.author,
          date: tracked.date ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
          ...beforeWithout,
        };
      }

      const { src: _dropped, ...rest } = ooxml as Props & { src?: unknown };
      const next = runType.create({ ...existing?.attrs, ooxml: { ...rest, rPr: newRPr } });

      if (existing) tr.removeMark(start, end, existing);
      tr.addMark(start, end, next);
    });

    dispatch(tr);
    return true;
  };
}

export function toggleRunProp(
  key: string,
  tracked?: TrackedBy,
  want: RunPropValue = true,
): Command {
  return (state, dispatch) => {
    const runType = schema.marks['run'];
    if (runType === undefined) return false;

    const { from, to, empty } = state.selection;
    const turningOn = !isActive(state, key, want);

    // A caret formats what you type next rather than nothing at all. Word calls
    // this pending formatting; ProseMirror calls it a stored mark, and it is the
    // difference between a toolbar that works and one that appears broken until
    // you remember to select something first.
    if (empty) {
      if (dispatch === undefined) return true;
      const existing = (state.storedMarks ?? state.selection.$from.marks()).find(
        (m) => m.type.name === 'run',
      );
      const ooxml = (existing?.attrs['ooxml'] ?? {}) as Props;
      const rPr = { ...((ooxml['rPr'] as Props | undefined) ?? {}) };
      if (turningOn) rPr[key] = want === true ? { value: true } : want;
      else delete rPr[key];

      // No `w:rPrChange` here, and that is deliberate. This formats text that
      // does not exist yet, so there is no previous state to reject back to —
      // rejecting the insertion removes the text and the formatting with it.
      // Recording a formatting revision on brand-new text would invent a
      // history the document never had.
      const { src: _dropped, rPrChange: _notAChange, ...rest } = ooxml as Props & {
        rPrChange?: unknown;
      };
      const next = runType.create({ ...existing?.attrs, ooxml: { ...rest, rPr } });

      const others = (state.storedMarks ?? state.selection.$from.marks()).filter(
        (m) => m.type.name !== 'run',
      );
      dispatch(state.tr.setStoredMarks([...others, next]));
      return true;
    }

    if (dispatch === undefined) return true;
    const tr: Transaction = state.tr;

    state.doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isText) return;
      const existing = node.marks.find((m) => m.type.name === 'run');
      const start = Math.max(pos, from);
      const end = Math.min(pos + node.nodeSize, to);
      if (end <= start) return;

      const ooxml = (existing?.attrs['ooxml'] ?? {}) as Props;
      const before = (ooxml['rPr'] as Props | undefined) ?? {};
      const rPr = { ...before };
      if (turningOn) rPr[key] = want === true ? { value: true } : want;
      else delete rPr[key];

      // Record what it was, so the change can be rejected back to exactly that.
      // An existing record is kept rather than overwritten: the first one holds
      // the state before *any* of this session's formatting, which is what
      // rejecting has to restore.
      if (tracked !== undefined && tracked.trackFormatting !== false) {
        const { rPrChange: existingChange, ...beforeWithout } = before;
        rPr['rPrChange'] = existingChange ?? {
          revisionId: `fmt${++formatCounter}`,
          author: tracked.author,
          date: tracked.date ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
          ...(Object.keys(beforeWithout).length === 0 ? {} : { rPr: beforeWithout }),
        };
      }

      // A run that came from the file has a source span describing bytes that
      // no longer describe it. Dropping it here is the same rule `invalidateSrc`
      // applies to edited text — formatting is an edit.
      const { src: _dropped, ...rest } = ooxml;
      const next = runType.create({ ...existing?.attrs, ooxml: { ...rest, rPr } });

      if (existing !== undefined) tr.removeMark(start, end, existing);
      tr.addMark(start, end, next);
    });

    if (tr.steps.length === 0) return false;
    dispatch(tr);
    return true;
  };
}

export function setRunProp(
  key: string,
  tracked: TrackedBy | undefined,
  value: unknown,
): Command {
  return (state, dispatch) => {
    const runType = schema.marks['run'];
    if (runType === undefined) return false;

    const { from, to, empty } = state.selection;

    if (empty) {
      if (dispatch === undefined) return true;
      const existing = (state.storedMarks ?? state.selection.$from.marks()).find(
        (m) => m.type.name === 'run',
      );
      const ooxml = (existing?.attrs['ooxml'] ?? {}) as Props;
      const rPr = { ...((ooxml['rPr'] as Props | undefined) ?? {}) };
      if (value === undefined) delete rPr[key];
      else rPr[key] = value;

      const { src: _dropped, rPrChange: _notAChange, ...rest } = ooxml as Props & {
        rPrChange?: unknown;
      };
      const next = runType.create({ ...existing?.attrs, ooxml: { ...rest, rPr } });

      const others = (state.storedMarks ?? state.selection.$from.marks()).filter(
        (m) => m.type.name !== 'run',
      );
      dispatch(state.tr.setStoredMarks([...others, next]));
      return true;
    }

    if (dispatch === undefined) return true;
    const tr: Transaction = state.tr;

    state.doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isText) return;
      const existing = node.marks.find((m) => m.type.name === 'run');
      const start = Math.max(pos, from);
      const end = Math.min(pos + node.nodeSize, to);
      if (end <= start) return;

      const ooxml = (existing?.attrs['ooxml'] ?? {}) as Props;
      const before = (ooxml['rPr'] as Props | undefined) ?? {};
      const rPr = { ...before };
      if (value === undefined) delete rPr[key];
      else rPr[key] = value;

      if (tracked !== undefined && tracked.trackFormatting !== false) {
        const { rPrChange: existingChange, ...beforeWithout } = before;
        rPr['rPrChange'] = existingChange ?? {
          revisionId: `fmt${++formatCounter}`,
          author: tracked.author,
          date: tracked.date ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
          ...(Object.keys(beforeWithout).length === 0 ? {} : { rPr: beforeWithout }),
        };
      }

      const { src: _dropped, ...rest } = ooxml;
      const next = runType.create({ ...existing?.attrs, ooxml: { ...rest, rPr } });

      if (existing !== undefined) tr.removeMark(start, end, existing);
      tr.addMark(start, end, next);
    });

    if (tr.steps.length === 0) return false;
    dispatch(tr);
    return true;
  };
}

/** `w:pPr` for the paragraph the caret is in. */
function paragraphAt(state: EditorState): { pos: number; attrs: Props; pPr: Props } | undefined {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (node.type.name !== 'paragraph') continue;
    const attrs = node.attrs as Props;
    const ooxml = (attrs['ooxml'] ?? {}) as Props;
    return { pos: $from.before(depth), attrs, pPr: (ooxml['pPr'] as Props | undefined) ?? {} };
  }
  return undefined;
}

/** The paragraph style in force at the caret, for showing in the toolbar. */
export function currentStyle(state: EditorState): string | undefined {
  const para = paragraphAt(state);
  return para?.pPr['styleId'] as string | undefined;
}

export function currentAlignment(state: EditorState): string | undefined {
  const para = paragraphAt(state);
  return para?.pPr['justification'] as string | undefined;
}

export function setParagraphProp(key: string, value: unknown, tracked?: TrackedBy): Command {
  return (state, dispatch) => {
    const { from, to } = state.selection;
    const tr = state.tr;
    let touched = false;

    state.doc.nodesBetween(from, to, (node, pos) => {
      if (node.type.name !== 'paragraph') return;
      const attrs = node.attrs as Props;
      const ooxml = (attrs['ooxml'] ?? {}) as Props;
      const before = (ooxml['pPr'] as Props | undefined) ?? {};
      const pPr = { ...before };
      
      if (value === undefined) delete pPr[key];
      else pPr[key] = value;

      if (tracked !== undefined && tracked.trackFormatting !== false) {
        const { pPrChange: existingChange, markRunProps: _skip1, ...beforeWithout } = before;
        pPr['pPrChange'] = existingChange ?? {
          revisionId: `fmt${++formatCounter}`,
          author: tracked.author,
          date: tracked.date ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
          ...(Object.keys(beforeWithout).length === 0 ? {} : { pPr: beforeWithout }),
        };
      }

      const { src: _dropped, ...rest } = ooxml;
      tr.setNodeMarkup(pos, undefined, { ...attrs, ooxml: { ...rest, pPr } });
      touched = true;
    });

    if (!touched) return false;
    if (dispatch !== undefined) dispatch(tr);
    return true;
  };
}

export function isParagraphPropActive(state: EditorState, key: string, want: unknown = true): boolean {
  const pPr = paragraphAt(state)?.pPr;
  if (!pPr) return false;
  const current = pPr[key];
  if (want === true) return (current as { value?: boolean } | undefined)?.value === true || current === true;
  return current === want;
}

export function toggleParagraphProp(key: string, tracked?: TrackedBy, want: unknown = true): Command {
  return (state, dispatch) => {
    const turningOn = !isParagraphPropActive(state, key, want);
    return setParagraphProp(key, turningOn ? (want === true ? { value: true } : want) : undefined, tracked)(state, dispatch);
  };
}

export function increaseIndent(tracked?: TrackedBy): Command {
  return (state, dispatch) => {
    const pPr = paragraphAt(state)?.pPr;
    const currentIndent = (pPr?.['indent'] as any)?.start?.value ?? 0;
    const newIndent = currentIndent + 720; // 0.5 inch
    const updatedIndent = { ...(pPr?.['indent'] as any), start: { value: newIndent } };
    return setParagraphProp('indent', updatedIndent, tracked)(state, dispatch);
  };
}

export function decreaseIndent(tracked?: TrackedBy): Command {
  return (state, dispatch) => {
    const pPr = paragraphAt(state)?.pPr;
    const currentIndent = (pPr?.['indent'] as any)?.start?.value ?? 0;
    if (currentIndent <= 0) return false;
    
    const newIndent = Math.max(0, currentIndent - 720);
    const updatedIndent = { ...(pPr?.['indent'] as any) };
    if (newIndent === 0) {
      delete updatedIndent.start;
    } else {
      updatedIndent.start = { value: newIndent };
    }
    
    return setParagraphProp('indent', Object.keys(updatedIndent).length > 0 ? updatedIndent : undefined, tracked)(state, dispatch);
  };
}

export function isHangingIndentActive(state: EditorState): boolean {
  const pPr = paragraphAt(state)?.pPr;
  const currentIndent = (pPr?.['indent'] as any) ?? {};
  return !!currentIndent.hanging?.value;
}

export function toggleHangingIndent(tracked?: TrackedBy): Command {
  return (state, dispatch) => {
    const pPr = paragraphAt(state)?.pPr;
    const currentIndent = (pPr?.['indent'] as any) ?? {};
    const hasHanging = !!currentIndent.hanging?.value;
    
    const updatedIndent = { ...currentIndent };
    if (hasHanging) {
      delete updatedIndent.hanging;
    } else {
      updatedIndent.hanging = { value: 720 };
    }
    
    return setParagraphProp('indent', Object.keys(updatedIndent).length > 0 ? updatedIndent : undefined, tracked)(state, dispatch);
  };
}

export function clearFormatting(tracked?: TrackedBy): Command {
  return (state, dispatch) => {
    const { from, to, empty } = state.selection;
    if (empty) return false;
    
    if (dispatch === undefined) return true;
    const tr = state.tr;
    
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (!node.isText) return;
      const existing = node.marks.find((m) => m.type.name === 'run');
      const start = Math.max(pos, from);
      const end = Math.min(pos + node.nodeSize, to);
      if (end <= start || !existing) return;

      const ooxml = (existing.attrs['ooxml'] ?? {}) as Props;
      const before = (ooxml['rPr'] as Props | undefined) ?? {};
      if (Object.keys(before).length === 0) return; // Nothing to clear

      const rPr: Props = {}; // Strip everything

      if (tracked !== undefined) {
        const { rPrChange: existingChange, ...beforeWithout } = before;
        rPr['rPrChange'] = existingChange ?? {
          revisionId: `fmt${++formatCounter}`,
          author: tracked.author,
          date: tracked.date ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
          ...(Object.keys(beforeWithout).length === 0 ? {} : { rPr: beforeWithout }),
        };
      }

      const { src: _dropped, ...rest } = ooxml;
      const next = schema.marks['run']!.create({ ...existing.attrs, ooxml: { ...rest, ...(Object.keys(rPr).length > 0 ? { rPr } : {}) } });

      tr.removeMark(start, end, existing);
      tr.addMark(start, end, next);
    });

    if (tr.steps.length === 0) return false;
    dispatch(tr);
    return true;
  };
}

/**
 * Apply a paragraph style by id.
 *
 * Styles are the right way to make a heading in Word — the style carries the
 * size, weight, spacing and outline level, and the numbering scheme keys off
 * it. Setting bold and a font size directly would look the same and behave
 * differently: it would not appear in the navigation pane, would not be picked
 * up by a table of contents, and would not follow the document's own theme.
 */
export const setStyle = (styleId: string | undefined): Command =>
  setParagraphProp('styleId', styleId);

export const setAlignment = (justification: string | undefined): Command =>
  setParagraphProp('justification', justification);

/** Styles worth offering, when the document actually defines them. */
export const COMMON_STYLES = ['Heading1', 'Heading2', 'Heading3', 'ListParagraph', 'Quote'];

export function currentFont(state: EditorState): string | undefined {
  const rPr = runPropsAt(state);
  return (rPr?.['fonts'] as { ascii?: string } | undefined)?.ascii;
}

export function currentFontSize(state: EditorState): string | undefined {
  const rPr = runPropsAt(state);
  const size = (rPr?.['size'] as { value?: number } | undefined)?.value;
  return size === undefined ? undefined : String(size);
}

export function promoteListLevel(tracked?: TrackedBy): Command {
  return (state, dispatch) => {
    const { from, to } = state.selection;
    let touched = false;
    const tr = state.tr;

    state.doc.nodesBetween(from, to, (node, pos) => {
      if (node.type.name !== 'paragraph') return;
      const attrs = node.attrs as Props;
      const ooxml = (attrs['ooxml'] ?? {}) as Props;
      const before = (ooxml['pPr'] as Props | undefined) ?? {};
      const numbering = before['numbering'] as { numId: string; level: number } | undefined;
      if (!numbering || numbering.level === undefined) return;
      
      const currentLevel = numbering.level;
      if (currentLevel <= 0) return; // Cannot promote beyond 0

      const pPr: Props = { ...before, numbering: { ...numbering, level: currentLevel - 1 } };
      
      if (tracked !== undefined) {
        const { pPrChange: existingChange, markRunProps: _skip1, ...beforeWithout } = before;
        pPr['pPrChange'] = existingChange ?? {
          revisionId: `fmt${++formatCounter}`,
          author: tracked.author,
          date: tracked.date ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
          ...(Object.keys(beforeWithout).length === 0 ? {} : { pPr: beforeWithout }),
        };
      }

      const { src: _dropped, ...rest } = ooxml;
      tr.setNodeMarkup(pos, undefined, { ...attrs, ooxml: { ...rest, pPr } });
      touched = true;
    });

    if (!touched) return false;
    if (dispatch !== undefined) dispatch(tr);
    return true;
  };
}

export function demoteListLevel(tracked?: TrackedBy): Command {
  return (state, dispatch) => {
    const { from, to } = state.selection;
    let touched = false;
    const tr = state.tr;

    state.doc.nodesBetween(from, to, (node, pos) => {
      if (node.type.name !== 'paragraph') return;
      const attrs = node.attrs as Props;
      const ooxml = (attrs['ooxml'] ?? {}) as Props;
      const before = (ooxml['pPr'] as Props | undefined) ?? {};
      const numbering = before['numbering'] as { numId: string; level: number } | undefined;
      if (!numbering || numbering.level === undefined) return;
      
      const currentLevel = numbering.level;
      if (currentLevel >= 8) return; // Cannot demote beyond 8

      const pPr: Props = { ...before, numbering: { ...numbering, level: currentLevel + 1 } };
      
      if (tracked !== undefined) {
        const { pPrChange: existingChange, markRunProps: _skip1, ...beforeWithout } = before;
        pPr['pPrChange'] = existingChange ?? {
          revisionId: `fmt${++formatCounter}`,
          author: tracked.author,
          date: tracked.date ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
          ...(Object.keys(beforeWithout).length === 0 ? {} : { pPr: beforeWithout }),
        };
      }

      const { src: _dropped, ...rest } = ooxml;
      tr.setNodeMarkup(pos, undefined, { ...attrs, ooxml: { ...rest, pPr } });
      touched = true;
    });

    if (!touched) return false;
    if (dispatch !== undefined) dispatch(tr);
    return true;
  };
}

export function findListNumId(doc: LoadedDocument | undefined, kind: 'bullet' | 'decimal'): string | undefined {
  if (doc === undefined) return undefined;
  const numbering = doc.resolve.numbering;
  if (numbering === undefined) return undefined;

  for (const [numId, num] of Object.entries(numbering.nums)) {
    const abstract = numbering.abstractNums[num.abstractNumId];
    if (abstract === undefined) continue;

    const lvl0 = num.levelOverrides[0] ?? abstract.levels[0];
    if (lvl0 === undefined) continue;

    const isBullet = lvl0.numFmt === 'bullet';
    if (kind === 'bullet' && isBullet) return numId;
    if (kind === 'decimal' && !isBullet && lvl0.numFmt !== 'none') return numId;
  }
  return undefined;
}

export function isActiveList(state: EditorState, numId: string): boolean {
  const { from, to } = state.selection;
  let allOn = true;
  let foundParagraph = false;
  
  state.doc.nodesBetween(from, to, (node) => {
    if (node.type.name === 'paragraph') {
      foundParagraph = true;
      const ooxml = (node.attrs['ooxml'] ?? {}) as Props;
      const pPr = (ooxml['pPr'] as Props | undefined) ?? {};
      const numbering = pPr['numbering'] as { numId: string } | undefined;
      if (numbering?.numId !== numId) allOn = false;
    }
  });
  
  return foundParagraph && allOn;
}

export function toggleList(numId: string, tracked?: TrackedBy): Command {
  return (state, dispatch) => {
    const { from, to } = state.selection;
    const allOn = isActiveList(state, numId);

    let touched = false;
    const tr = state.tr;
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (node.type.name !== 'paragraph') return;
      const attrs = node.attrs as Props;
      const ooxml = (attrs['ooxml'] ?? {}) as Props;
      const before = (ooxml['pPr'] as Props | undefined) ?? {};
      const numbering = before['numbering'] as { numId: string; level: number } | undefined;
      
      const pPr: Props = { ...before };
      if (allOn) {
        delete pPr['numbering'];
      } else {
        pPr['numbering'] = { numId, level: numbering?.level ?? 0 };
      }

      if (tracked !== undefined) {
        const { pPrChange: existingChange, markRunProps: _skip, ...beforeWithout } = before;
        pPr['pPrChange'] = existingChange ?? {
          revisionId: `fmt${++formatCounter}`,
          author: tracked.author,
          date: tracked.date ?? new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
          ...(Object.keys(beforeWithout).length === 0 ? {} : { pPr: beforeWithout }),
        };
      }

      const { src: _dropped, ...rest } = ooxml;
      tr.setNodeMarkup(pos, undefined, { ...attrs, ooxml: { ...rest, pPr } });
      touched = true;
    });

    if (!touched) return false;
    if (dispatch !== undefined) dispatch(tr);
    return true;
  };
}

export function insertHyperlink(url: string, tracked?: TrackedBy): Command {
  return (state, dispatch) => {
    if (tracked !== undefined) return false;
    if (state.selection.empty) return false;
    if (dispatch) {
      dispatch(
        state.tr
          .addMark(state.selection.from, state.selection.to, state.schema.marks.hyperlink!.create({ ooxml: { hyperlink: { id: url } } }))
          .scrollIntoView()
      );
    }
    return true;
  };
}
