import { describe, expect, it } from 'vitest';
import type { BlockNode, Paragraph, RunContent, Twip } from './ast.js';
import { computeEndnoteNumbers, computeFootnoteNumbers } from './notes.js';

let seq = 0;
const id = (p: string): string => `${p}${++seq}`;

const text = (t: string): RunContent => ({ kind: 'text', id: id('txt'), text: t });
const footnoteRef = (footnoteId: string): RunContent => ({
  kind: 'footnoteReference',
  id: id('ftr'),
  footnoteId,
});
const endnoteRef = (endnoteId: string): RunContent => ({
  kind: 'endnoteReference',
  id: id('edr'),
  endnoteId,
});

const para = (contents: RunContent[]): Paragraph => ({
  kind: 'paragraph',
  id: id('p'),
  children: contents.map((c): Paragraph['children'][number] => ({
    kind: 'run',
    id: id('r'),
    children: [c],
  })),
});

describe('computeFootnoteNumbers', () => {
  it('numbers footnote references sequentially in document order', () => {
    const p1 = para([text('a '), footnoteRef('3'), text(' b')]);
    const p2 = para([text('c '), footnoteRef('7')]);
    const numbers = computeFootnoteNumbers([p1, p2]);
    // Word numbers by *appearance*, not by the id the source document
    // happened to assign — a document authored with non-sequential ids
    // still shows 1, 2, not 3, 7.
    expect(numbers.get('3')).toBe(1);
    expect(numbers.get('7')).toBe(2);
  });

  it('gives a footnote referenced twice the same number both times', () => {
    const p = para([footnoteRef('1'), text(' and again '), footnoteRef('1')]);
    const numbers = computeFootnoteNumbers([p]);
    expect(numbers.get('1')).toBe(1);
    expect(numbers.size).toBe(1);
  });

  it('descends into table cells, same as computeListLabels', () => {
    const before = para([footnoteRef('1')]);
    const inCell = para([footnoteRef('2')]);
    const after = para([footnoteRef('3')]);
    const table: BlockNode = {
      kind: 'table',
      id: 'tbl1',
      grid: [{ value: 1000 as Twip }],
      rows: [
        {
          kind: 'tableRow',
          id: 'tr1',
          cells: [{ kind: 'tableCell', id: 'tc1', children: [inCell] }],
        },
      ],
    };
    const numbers = computeFootnoteNumbers([before, table, after]);
    expect(numbers.get('1')).toBe(1);
    expect(numbers.get('2')).toBe(2);
    expect(numbers.get('3')).toBe(3);
  });

  it('descends into content-control blocks', () => {
    const inControl = para([footnoteRef('1')]);
    const control: BlockNode = {
      kind: 'contentControlBlock',
      id: 'cc1',
      children: [inControl],
    };
    const numbers = computeFootnoteNumbers([control]);
    expect(numbers.get('1')).toBe(1);
  });

  it('ignores an endnote reference — separate sequence, not counted here', () => {
    const p = para([footnoteRef('1'), endnoteRef('99')]);
    const numbers = computeFootnoteNumbers([p]);
    expect(numbers.has('99')).toBe(false);
  });

  it('returns an empty map for a document with no footnotes', () => {
    const p = para([text('plain')]);
    expect(computeFootnoteNumbers([p]).size).toBe(0);
  });
});

describe('computeEndnoteNumbers', () => {
  it('numbers endnotes independently of any footnotes on the same paragraph', () => {
    const p = para([footnoteRef('1'), endnoteRef('50'), footnoteRef('2'), endnoteRef('51')]);
    const footnotes = computeFootnoteNumbers([p]);
    const endnotes = computeEndnoteNumbers([p]);
    expect(footnotes.get('1')).toBe(1);
    expect(footnotes.get('2')).toBe(2);
    // Endnotes start their own count at 1, not continuing the footnote count.
    expect(endnotes.get('50')).toBe(1);
    expect(endnotes.get('51')).toBe(2);
  });
});
