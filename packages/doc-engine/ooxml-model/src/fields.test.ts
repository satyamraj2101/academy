import { describe, expect, it } from 'vitest';
import type { FieldSimple, InlineNode, Paragraph, RunContent } from './ast.js';
import { evaluateField, fieldKeyword, hasFields, planFields } from './fields.js';

let seq = 0;
const id = (p: string): string => `${p}${++seq}`;

const text = (t: string): RunContent => ({ kind: 'text', id: id('txt'), text: t });
const fld = (charType: 'begin' | 'separate' | 'end'): RunContent => ({
  kind: 'fieldChar',
  id: id('fld'),
  charType,
});
const instr = (t: string): RunContent => ({ kind: 'instrText', id: id('txt'), text: t });
const run = (contents: RunContent[]): InlineNode => ({ kind: 'run', id: id('r'), children: contents });

/** One run per content node, which is how Word actually writes fields. */
const para = (contents: RunContent[]): Paragraph => ({
  kind: 'paragraph',
  id: id('p'),
  children: contents.map((c): InlineNode => run([c])),
});

/** A `w:fldSimple` wrapper — instruction as an attribute, cached text as its child. */
const fieldSimple = (instruction: string, cachedText: string): FieldSimple => ({
  kind: 'fieldSimple',
  id: id('fsm'),
  instruction,
  children: [run([text(cachedText)])],
});

/** Renders a subtree the way the studio does: walk wrappers, apply the plan. */
function renderNodes(nodes: readonly InlineNode[], plan: ReadonlyMap<string, unknown>): string {
  let out = '';
  for (const node of nodes) {
    if (node.kind === 'run') {
      for (const c of node.children) {
        const action = (plan.get(c.id) as
          | { kind: 'render' | 'hide' | 'substitute'; text?: string }
          | undefined) ?? { kind: 'render' };
        if (action.kind === 'hide') continue;
        if (action.kind === 'substitute') out += action.text ?? '';
        else if (c.kind === 'text' || c.kind === 'instrText') out += c.text;
      }
    } else if ('children' in node && Array.isArray(node.children)) {
      out += renderNodes(node.children as readonly InlineNode[], plan);
    }
  }
  return out;
}

/** Rendered text after applying the plan. */
function render(p: Paragraph, ctx = {}): string {
  return renderNodes(p.children, planFields(p, ctx));
}

describe('fieldKeyword', () => {
  it('takes the first token, ignoring switches', () => {
    expect(fieldKeyword(' PAGE \\* MERGEFORMAT ')).toBe('PAGE');
    expect(fieldKeyword(' REF _Ref12345 \\h ')).toBe('REF');
    expect(fieldKeyword('numpages')).toBe('NUMPAGES');
  });

  it('returns empty for an empty instruction', () => {
    expect(fieldKeyword('   ')).toBe('');
  });
});

describe('evaluateField', () => {
  it('computes PAGE, NUMPAGES and SECTIONPAGES', () => {
    const ctx = { pageNumber: 7, pageCount: 42, sectionPageCount: 5 };
    expect(evaluateField(' PAGE ', ctx)).toBe('7');
    expect(evaluateField(' NUMPAGES ', ctx)).toBe('42');
    expect(evaluateField(' SECTIONPAGES ', ctx)).toBe('5');
  });

  it('applies the \\* numeric format switch', () => {
    expect(evaluateField(' PAGE \\* roman ', { pageNumber: 4 })).toBe('IV');
    expect(evaluateField(' PAGE \\* alphabetic ', { pageNumber: 3 })).toBe('C');
    expect(evaluateField(' PAGE \\* MERGEFORMAT ', { pageNumber: 9 })).toBe('9');
  });

  it('declines fields it does not compute, so the cached result stands', () => {
    // TOC, REF, DATE and the rest: Word's cached value is better than nothing
    // and far better than a guess.
    expect(evaluateField(' TOC \\o "1-3" ', { pageNumber: 1 })).toBeNull();
    expect(evaluateField(' REF _Ref1 ', { pageNumber: 1 })).toBeNull();
  });

  it('declines when the context lacks the value', () => {
    expect(evaluateField(' NUMPAGES ', { pageNumber: 3 })).toBeNull();
  });
});

describe('planFields', () => {
  it('hides instruction text and markers, showing only the result', () => {
    // The trap this exists to avoid: both halves of a field are ordinary runs,
    // so rendering naively displays `PAGE \* MERGEFORMAT` inline with the prose.
    const p = para([
      text('Page '),
      fld('begin'),
      instr(' PAGE \\* MERGEFORMAT '),
      fld('separate'),
      text('3'),
      fld('end'),
      text(' of many'),
    ]);
    expect(render(p)).toBe('Page 3 of many');
  });

  it('substitutes a live page number over the cached one', () => {
    // The cache holds whatever page it was when Word last saved. We paginate
    // ourselves, so ours is the correct answer.
    const p = para([fld('begin'), instr(' PAGE '), fld('separate'), text('99'), fld('end')]);
    expect(render(p, { pageNumber: 4 })).toBe('4');
  });

  it('keeps the cached result for a field it cannot compute', () => {
    const p = para([
      fld('begin'),
      instr(' DATE \\@ "dd/MM/yyyy" '),
      fld('separate'),
      text('01/01/2026'),
      fld('end'),
    ]);
    expect(render(p, { pageNumber: 1 })).toBe('01/01/2026');
  });

  it('collapses a multi-run cached result into one substituted value', () => {
    // Word often splits a cached number across runs; substituting into each
    // would print the page number several times over.
    const p = para([
      fld('begin'),
      instr(' PAGE '),
      fld('separate'),
      text('1'),
      text('2'),
      fld('end'),
    ]);
    expect(render(p, { pageNumber: 7 })).toBe('7');
  });

  it('handles a field with no separator and so no cached result', () => {
    const p = para([text('a'), fld('begin'), instr(' PAGE '), fld('end'), text('b')]);
    expect(render(p, { pageNumber: 2 })).toBe('ab');
  });

  it('handles nested fields without leaking the outer instruction', () => {
    // A PAGE inside an IF is ordinary in page-number footers. Treating `end` as
    // unconditionally closing leaves the outer result rendering as instructions.
    const p = para([
      fld('begin'),
      instr(' IF '),
      fld('begin'),
      instr(' PAGE '),
      fld('separate'),
      text('5'),
      fld('end'),
      instr(' > 1 "more" "" '),
      fld('separate'),
      text('more'),
      fld('end'),
    ]);
    expect(render(p, { pageNumber: 5 })).toBe('more');
  });

  it('hides plain text sitting in the instruction half', () => {
    // Some producers write the instruction in ordinary w:t runs rather than
    // w:instrText. It still must not render.
    const p = para([fld('begin'), text(' PAGE '), fld('separate'), text('2'), fld('end')]);
    expect(render(p, { pageNumber: 8 })).toBe('8');
  });

  it('substitutes onto the closing marker when a field has a separator but zero cached-result runs', () => {
    // Distinct from the "no separator at all" case above: this field *did*
    // reach result-space (there is a `separate`) but the producer wrote
    // nothing there — `separate` immediately followed by `end`. A computed
    // live value must still appear, not be dropped for lack of a run to
    // substitute into.
    const p = para([
      text('Confidential | Page '),
      fld('begin'),
      instr(' PAGE '),
      fld('separate'),
      fld('end'),
    ]);
    expect(render(p, { pageNumber: 3 })).toBe('Confidential | Page 3');
  });

  it('does not let an unclosed field swallow the rest of the paragraph', () => {
    // Malformed input should degrade to showing the visible text, not to a
    // blank paragraph.
    const p = para([fld('begin'), instr(' PAGE '), fld('separate'), text('tail')]);
    expect(render(p, { pageNumber: 3 })).toBe('3');
  });

  it('leaves a paragraph without fields untouched', () => {
    const p = para([text('Just prose.')]);
    expect(render(p)).toBe('Just prose.');
    expect(planFields(p, {}).size).toBe(0);
  });
});

describe('hasFields', () => {
  it('detects fields so the renderer can skip planning for ordinary paragraphs', () => {
    expect(hasFields(para([text('x')]))).toBe(false);
    expect(hasFields(para([fld('begin'), instr(' PAGE '), fld('end')]))).toBe(true);
  });
});

describe('w:fldSimple — the other field encoding', () => {
  // OOXML has two ways to write a field. This one is a single wrapper element:
  // the instruction lives in its own w:instr attribute, and the wrapper's
  // children are the cached result directly — no begin/separate/end sequence
  // to track. Word, LibreOffice and Google Docs all still emit it for the
  // common case of a page number in a footer. A raw/opaque fallback for it
  // renders nothing at all, which is how "Page 2 of" loses its page count.

  it('renders the cached value when the field is not one we compute', () => {
    const p: Paragraph = {
      kind: 'paragraph',
      id: id('p'),
      children: [run([text('Ref ')]), fieldSimple(' REF _Ref1 \h ', 'Section 3')],
    };
    expect(render(p, { pageNumber: 1 })).toBe('Ref Section 3');
  });

  it('substitutes a live NUMPAGES over the cached count', () => {
    // The cache holds however many pages the file had when Word last saved
    // it. We paginate ourselves, so ours is the number that matches what is
    // actually on screen.
    const p: Paragraph = {
      kind: 'paragraph',
      id: id('p'),
      children: [fieldSimple(' NUMPAGES  \* MERGEFORMAT ', '12')],
    };
    expect(render(p, { pageCount: 54 })).toBe('54');
  });

  it('substitutes PAGE the same way as the w:fldChar form', () => {
    const p: Paragraph = {
      kind: 'paragraph',
      id: id('p'),
      children: [
        run([text('Expert Agreement')]),
        fieldSimple(' PAGE  \* MERGEFORMAT ', '2'),
        run([text(' of ')]),
        fieldSimple(' NUMPAGES  \* MERGEFORMAT ', '12'),
      ],
    };
    expect(render(p, { pageNumber: 41, pageCount: 54 })).toBe('Expert Agreement41 of 54');
  });

  it('is detected by hasFields', () => {
    const p: Paragraph = {
      kind: 'paragraph',
      id: id('p'),
      children: [fieldSimple(' PAGE ', '1')],
    };
    expect(hasFields(p)).toBe(true);
  });

  it('does not report fields for a paragraph without any', () => {
    const p: Paragraph = { kind: 'paragraph', id: id('p'), children: [run([text('plain')])] };
    expect(hasFields(p)).toBe(false);
  });

  it('finds a fldSimple nested inside a hyperlink', () => {
    // Uncommon, but the recursive walk must not stop at the first wrapper kind
    // it does not specifically expect — hasFields and planFields both walk
    // through any node carrying a children array.
    const link: InlineNode = {
      kind: 'hyperlink',
      id: id('lnk'),
      children: [fieldSimple(' PAGE ', '3')],
    };
    const p: Paragraph = { kind: 'paragraph', id: id('p'), children: [link] };
    expect(hasFields(p)).toBe(true);
    expect(render(p, { pageNumber: 9 })).toBe('9');
  });
});
