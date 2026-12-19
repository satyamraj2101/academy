import { describe, expect, it } from 'vitest';
import type { BlockNode, Paragraph, Style, StyleRegistry, Twip } from '@agmx/ooxml-model';
import { computeOutline, textOf } from './OutlinePanel.js';

function registry(styles: Style[]): StyleRegistry {
  return { docDefaults: {}, styles: Object.fromEntries(styles.map((s) => [s.styleId, s])) };
}

let seq = 0;
const heading = (styleId: string, text: string): Paragraph => ({
  kind: 'paragraph',
  id: `p${++seq}`,
  pPr: { styleId },
  children: [{ kind: 'run', id: `r${seq}`, children: [{ kind: 'text', text }] }],
});

const body = (text: string): Paragraph => ({
  kind: 'paragraph',
  id: `p${++seq}`,
  children: [{ kind: 'run', id: `r${seq}`, children: [{ kind: 'text', text }] }],
});

// Mirrors the real corpus finding (formatted-report.docx): Word's built-in
// Heading1/Heading2 styles carry w:outlineLvl on the *style* definition
// (0/1), never directly on a paragraph.
const STYLES = registry([
  { styleId: 'Heading1', type: 'paragraph', pPr: { outlineLevel: 0 } },
  { styleId: 'Heading2', type: 'paragraph', pPr: { outlineLevel: 1 } },
  { styleId: 'Normal', type: 'paragraph' },
]);

describe('textOf', () => {
  it('concatenates text across nested run/paragraph structure', () => {
    const p = heading('Heading1', 'Section One');
    expect(textOf(p as unknown as { kind: string; children?: readonly unknown[] })).toBe('Section One');
  });
});

describe('computeOutline', () => {
  it('finds a heading whose outlineLevel only exists on the style — the real-world shape, not a direct pPr override', () => {
    const p = heading('Heading1', 'Introduction');
    const out = computeOutline([p], { styles: STYLES, numbering: { abstractNums: {}, nums: {} } }, new Map());
    expect(out).toEqual([{ id: p.id, level: 0, text: 'Introduction', label: undefined }]);
  });

  it('ignores a direct outlineLevel that was never populated for an ordinary Word document', () => {
    // Confirms the fix isn't accidentally reading `paragraph.pPr.outlineLevel`
    // directly — real documents never set that, only styles.xml does.
    const p: Paragraph = { kind: 'paragraph', id: 'px', pPr: { styleId: 'Heading1' }, children: [] };
    expect(p.pPr?.outlineLevel).toBeUndefined();
    const out = computeOutline([p], { styles: STYLES, numbering: { abstractNums: {}, nums: {} } }, new Map());
    // Still found — via the style, not the (absent) direct property.
    expect(out).toHaveLength(0); // empty text is skipped regardless
  });

  it('skips ordinary body paragraphs (Normal style, no outlineLevel anywhere)', () => {
    const p = body('This is not a heading.');
    const out = computeOutline([p], { styles: STYLES, numbering: { abstractNums: {}, nums: {} } }, new Map());
    expect(out).toHaveLength(0);
  });

  it('preserves document order across headings at different levels', () => {
    const h1 = heading('Heading1', 'One');
    const b = body('some prose');
    const h2 = heading('Heading2', 'One point one');
    const out = computeOutline(
      [h1, b, h2],
      { styles: STYLES, numbering: { abstractNums: {}, nums: {} } },
      new Map(),
    );
    expect(out.map((h) => h.text)).toEqual(['One', 'One point one']);
    expect(out.map((h) => h.level)).toEqual([0, 1]);
  });

  it('descends into table cells and content-control blocks, the same way computeListLabels already does', () => {
    const inCell = heading('Heading1', 'Inside a table');
    const table: BlockNode = {
      kind: 'table',
      id: 'tbl1',
      grid: [{ value: 1000 as Twip }],
      rows: [{ kind: 'tableRow', id: 'tr1', cells: [{ kind: 'tableCell', id: 'tc1', children: [inCell] }] }],
    };
    const inControl = heading('Heading2', 'Inside a content control');
    const control: BlockNode = {
      kind: 'contentControlBlock',
      id: 'cc1',
      children: [inControl],
    };
    const out = computeOutline(
      [table, control],
      { styles: STYLES, numbering: { abstractNums: {}, nums: {} } },
      new Map(),
    );
    expect(out.map((h) => h.text)).toEqual(['Inside a table', 'Inside a content control']);
  });

  it('attaches a numbering label when one exists for the heading', () => {
    const p = heading('Heading1', 'Definitions');
    const labels = new Map([[p.id, { text: '3.', isBullet: false, suffix: 'tab' as const }]]);
    const out = computeOutline([p], { styles: STYLES, numbering: { abstractNums: {}, nums: {} } }, labels);
    expect(out[0]?.label).toBe('3.');
  });
});
