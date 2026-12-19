/**
 * Field codes.
 *
 * A field in OOXML is not an element — it is a *sequence* of runs delimited by
 * `w:fldChar` markers:
 *
 *   begin → instruction runs → separate → cached result runs → end
 *
 * Both halves are ordinary runs holding ordinary text, which is the trap. Render
 * the sequence naively and the document displays its own field instructions:
 * a literal `PAGE \* MERGEFORMAT` sitting inline with the prose, and the page
 * number shown twice. The instruction half has to be recognised and hidden, and
 * the result half is only a *cache* of what Word last computed.
 *
 * For a viewer that paginates the document itself, the cache is often wrong —
 * `PAGE` in a footer holds whatever page it was when the file was last saved.
 * So `PAGE`, `NUMPAGES` and `SECTIONPAGES` are evaluated live and everything
 * else falls back to the cached result, which is the honest split: show what we
 * can compute, show what Word computed otherwise, and never show the code.
 */

import type { InlineNode, Paragraph, Run, RunContent } from './ast.js';

/** What the renderer should do with a piece of run content. */
export type FieldAction =
  | { readonly kind: 'render' }
  /** Instruction text or a field marker: occupies no space, shows nothing. */
  | { readonly kind: 'hide' }
  /** Replace with a computed value; used for the first node of a live result. */
  | { readonly kind: 'substitute'; readonly text: string };

/** Values a field can be evaluated against. */
export interface FieldContext {
  /** One-based page number for the page being rendered. */
  readonly pageNumber?: number;
  /** Total pages in the document. */
  readonly pageCount?: number;
  /** Pages in the current section. */
  readonly sectionPageCount?: number;
}

/** Field instruction keywords we evaluate rather than trusting the cache for. */
const LIVE_FIELDS = new Set(['PAGE', 'NUMPAGES', 'SECTIONPAGES']);

/**
 * Extract the field's keyword from its instruction text.
 *
 * Instructions look like ` PAGE \* MERGEFORMAT ` or ` REF _Ref12345 \h `. The
 * keyword is the first token; switches follow. Quoted arguments can contain
 * spaces, but the keyword itself never does, so first-token is sufficient here.
 */
export function fieldKeyword(instruction: string): string {
  return instruction.trim().split(/\s+/)[0]?.toUpperCase() ?? '';
}

/**
 * Format a number per the field's `\*` switch.
 *
 * Only the numeric formats are handled; anything else falls through to digits,
 * which is always readable.
 */
function applyNumberFormat(value: number, instruction: string): string {
  const match = /\\\*\s+(\w+)/.exec(instruction);
  const format = match?.[1]?.toLowerCase();
  switch (format) {
    case 'roman':
      return toRomanUpper(value);
    case 'alphabetic':
      return String.fromCharCode(64 + ((value - 1) % 26) + 1);
    default:
      return String(value);
  }
}

function toRomanUpper(n: number): string {
  const table: ReadonlyArray<readonly [number, string]> = [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];
  if (n <= 0 || n > 3999) return String(n);
  let out = '';
  let rest = n;
  for (const [value, numeral] of table) {
    while (rest >= value) {
      out += numeral;
      rest -= value;
    }
  }
  return out;
}

/** Evaluate a field, or return null when we do not compute this kind. */
export function evaluateField(instruction: string, ctx: FieldContext): string | null {
  const keyword = fieldKeyword(instruction);
  if (!LIVE_FIELDS.has(keyword)) return null;

  const value =
    keyword === 'PAGE'
      ? ctx.pageNumber
      : keyword === 'NUMPAGES'
        ? ctx.pageCount
        : ctx.sectionPageCount;

  if (value === undefined) return null;
  return applyNumberFormat(value, instruction);
}

// ---------------------------------------------------------------------------
// Planning a paragraph
// ---------------------------------------------------------------------------

/**
 * Decide what to do with every piece of run content in a paragraph.
 *
 * Returns a map keyed by node id. Nested fields are handled with a depth
 * counter: a `PAGE` field inside an `IF` field is common in page-number
 * footers, and treating `end` as unconditionally closing would leave the outer
 * field's result rendering as instruction text.
 */
export function planFields(
  paragraph: Paragraph,
  ctx: FieldContext,
): ReadonlyMap<string, FieldAction> {
  const plan = new Map<string, FieldAction>();
  const contents = flattenRunContent(paragraph.children);

  interface Frame {
    instruction: string;
    /** Ids of the result nodes, in order. */
    result: string[];
    sawSeparator: boolean;
  }
  const stack: Frame[] = [];

  for (const content of contents) {
    const top = stack[stack.length - 1];

    switch (content.kind) {
      case 'fieldChar': {
        plan.set(content.id, { kind: 'hide' });

        if (content.charType === 'begin') {
          stack.push({ instruction: '', result: [], sawSeparator: false });
        } else if (content.charType === 'separate') {
          if (top !== undefined) top.sawSeparator = true;
        } else {
          const frame = stack.pop();
          if (frame !== undefined) applyFrame(plan, frame, ctx, content.id);
        }
        break;
      }

      case 'instrText': {
        // Instruction text never renders, whether or not we understand it.
        plan.set(content.id, { kind: 'hide' });
        if (top !== undefined && !top.sawSeparator) top.instruction += content.text;
        break;
      }

      default: {
        if (top === undefined) {
          // Outside any field entirely. Nothing to plan — the renderer's own
          // default is to render, so an explicit entry would only be noise.
        } else if (top.sawSeparator) {
          // Cached result of the innermost open field. Whether it actually
          // displays depends on more than this field alone: a field can be
          // nested *inside an ancestor's instruction* — `IF { PAGE } > 1 …` —
          // and that nested field's own result is never meant to reach the
          // page, no matter that this field itself has separated. It is
          // consumed as an operand of the outer instruction, not shown as
          // body text. So visibility requires every enclosing field to have
          // *also* passed its own separator.
          const ancestorsResolved = stack.slice(0, -1).every((f) => f.sawSeparator);
          top.result.push(content.id);
          plan.set(content.id, ancestorsResolved ? { kind: 'render' } : { kind: 'hide' });
        } else {
          // Content between `begin` and `separate` that is not instruction
          // text — some producers put the instruction in ordinary `w:t` runs.
          plan.set(content.id, { kind: 'hide' });
          if (content.kind === 'text') top.instruction += content.text;
        }
        break;
      }
    }
  }

  // A field left unclosed by a malformed document must not swallow the rest of
  // the paragraph, so anything still open is treated as closed here.
  while (stack.length > 0) {
    const frame = stack.pop();
    if (frame !== undefined) applyFrame(plan, frame, ctx);
  }

  // `w:fldSimple` is the other encoding OOXML uses for a field: one wrapper
  // element carrying the instruction as an attribute, with the cached result
  // as its children — no begin/separate/end sequence to track at all. It sits
  // outside the stack machine above entirely, so it is planned as a second,
  // independent pass over the paragraph's real tree (not the flattened run
  // content, since the wrapper itself is an inline node, not a run).
  planFieldSimpleNodes(paragraph.children, ctx, plan);

  return plan;
}

/**
 * Plan every `w:fldSimple` reachable from a paragraph's inline content.
 *
 * Recurses into ordinary wrappers (hyperlink, tracked-change marks) and into a
 * field's own children, since simple fields can nest — an uncommon but legal
 * shape. Each occurrence is self-contained, so there is no stack to maintain:
 * evaluate the instruction, and if we can compute it, substitute into the
 * first piece of cached-result content and hide the rest, exactly as the
 * `w:fldChar` path does for the same reason (a multi-run cached number must
 * not print twice).
 */
function planFieldSimpleNodes(
  nodes: readonly InlineNode[],
  ctx: FieldContext,
  plan: Map<string, FieldAction>,
): void {
  for (const node of nodes) {
    if (node.kind === 'fieldSimple') {
      const computed = evaluateField(node.instruction, ctx);
      if (computed !== null) {
        const [first, ...rest] = flattenRunContent(node.children);
        if (first !== undefined) {
          plan.set(first.id, { kind: 'substitute', text: computed });
          for (const r of rest) plan.set(r.id, { kind: 'hide' });
        }
      }
      planFieldSimpleNodes(node.children, ctx, plan);
    } else if ('children' in node && Array.isArray(node.children)) {
      planFieldSimpleNodes(node.children as readonly InlineNode[], ctx, plan);
    }
  }
}

function applyFrame(
  plan: Map<string, FieldAction>,
  frame: { instruction: string; result: string[]; sawSeparator: boolean },
  ctx: FieldContext,
  endId?: string,
): void {
  const computed = evaluateField(frame.instruction, ctx);
  if (computed === null) return; // keep the cached result as-is

  // Substitute into the first result node and hide the rest, so the computed
  // value appears exactly once with the first run's formatting. Only nodes
  // currently marked to render are touched: a result already hidden because
  // it sits inside an unresolved ancestor's instruction must stay hidden —
  // substituting it would make a suppressed nested field visible again.
  const [first, ...rest] = frame.result;
  if (first === undefined) {
    // Two different reasons `result` can be empty, and only one calls for a
    // fallback: a field with no `separate` at all never entered result-space
    // (its content is instruction, correctly hidden — a locked or flag-only
    // field, nothing to show). But `separate` immediately followed by `end`
    // *did* enter result-space and cached literally nothing there — some
    // producers write it that way instead of an empty run (seen in the wild:
    // a `PAGE` field in a footer with zero result runs). That case has a
    // computed value with nowhere to go; substitute onto the field's own
    // closing marker rather than silently dropping it.
    if (frame.sawSeparator && endId !== undefined) {
      plan.set(endId, { kind: 'substitute', text: computed });
    }
    return;
  }
  if (plan.get(first)?.kind === 'render') {
    plan.set(first, { kind: 'substitute', text: computed });
  }
  for (const id of rest) {
    if (plan.get(id)?.kind === 'render') plan.set(id, { kind: 'hide' });
  }
}

/** Every piece of run content in a paragraph, in document order. */
export function flattenRunContent(nodes: readonly InlineNode[]): RunContent[] {
  const out: RunContent[] = [];

  const walk = (list: readonly InlineNode[]): void => {
    for (const node of list) {
      if (node.kind === 'run') {
        out.push(...(node as Run).children);
      } else if ('children' in node && Array.isArray(node.children)) {
        walk(node.children as readonly InlineNode[]);
      }
    }
  };

  walk(nodes);
  return out;
}

/**
 * Does this paragraph contain any field at all?
 *
 * Lets the renderer skip planning entirely for the overwhelming majority of
 * paragraphs, which contain none.
 */
export function hasFields(paragraph: Paragraph): boolean {
  return (
    flattenRunContent(paragraph.children).some(
      (c) => c.kind === 'fieldChar' || c.kind === 'instrText',
    ) || containsFieldSimple(paragraph.children)
  );
}

function containsFieldSimple(nodes: readonly InlineNode[]): boolean {
  for (const node of nodes) {
    if (node.kind === 'fieldSimple') return true;
    if ('children' in node && Array.isArray(node.children)) {
      if (containsFieldSimple(node.children as readonly InlineNode[])) return true;
    }
  }
  return false;
}
