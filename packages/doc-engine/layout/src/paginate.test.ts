/**
 * Pagination tests.
 *
 * These run in Node with no browser, because the algorithm is pure and the
 * metrics come from a fixture. That is the entire reason for the `Measurer`
 * seam: a pagination regression shows up as an ordinary failing test with a
 * readable message, instead of a screenshot diff someone has to squint at.
 */

import { describe, expect, it } from 'vitest';
import type {
  BlockNode,
  DrawingContent,
  Paragraph,
  SectionProperties,
  Table,
  Twip,
} from '@agmx/ooxml-model';
import { createFixtureMeasurer, DEFAULT_FIXTURE_METRICS, type Measurer } from './measure.js';
import { geometryFor, paginate, resolveAnchorX, resolveAnchorY, type PageGeometry } from './paginate.js';

const M = DEFAULT_FIXTURE_METRICS; // 240twip lines, 80 chars/line
const measurer = createFixtureMeasurer();

let seq = 0;
const nextId = (p: string): string => `${p}${++seq}`;

/** A paragraph whose measured height is exactly `lines` lines. */
function para(lines: number, pPr?: Paragraph['pPr']): Paragraph {
  return {
    kind: 'paragraph',
    id: nextId('p'),
    children: [
      {
        kind: 'run',
        id: nextId('r'),
        children: [
          {
            kind: 'text',
            id: nextId('t'),
            // -1 so ceil() lands exactly on `lines`.
            text: 'x'.repeat(M.charsPerLine * lines - 1),
          },
        ],
      },
    ],
    ...(pPr === undefined ? {} : { pPr }),
  };
}

function table(rows: number, opts: { header?: boolean } = {}): Table {
  return {
    kind: 'table',
    id: nextId('tbl'),
    grid: [],
    rows: Array.from({ length: rows }, (_, i) => ({
      kind: 'tableRow' as const,
      id: nextId('tr'),
      cells: [{ kind: 'tableCell' as const, id: nextId('tc'), children: [] }],
      ...(opts.header === true && i === 0
        ? { trPr: { isHeader: { value: true } } }
        : {}),
    })),
  };
}

/** Letter page, 1in margins: 15840 - 2880 = 12960 twips of content = 54 lines. */
const LETTER: SectionProperties = {
  pageSize: { width: { value: 12240 as Twip }, height: { value: 15840 as Twip } },
  pageMargins: {
    top: { value: 1440 as Twip },
    right: { value: 1440 as Twip },
    bottom: { value: 1440 as Twip },
    left: { value: 1440 as Twip },
  },
};
const LINES_PER_PAGE = 54;

const run = (blocks: BlockNode[], section: SectionProperties = LETTER) =>
  paginate(blocks, section, measurer);

describe('page geometry', () => {
  it('derives the content box from page size and margins', () => {
    const g = geometryFor(LETTER);
    expect(g.contentHeight).toBe(12960);
    expect(g.contentWidth).toBe(9360);
  });

  it('falls back to US Letter when a section declares nothing', () => {
    const g = geometryFor(undefined);
    expect(g.width).toBe(12240);
    expect(g.height).toBe(15840);
  });

  it('honours landscape without double-swapping already-swapped dimensions', () => {
    // Word stores landscape by swapping the values itself, so a file can
    // legitimately arrive with width > height AND orient="landscape".
    // Swapping again would silently return the page to portrait.
    const already = geometryFor({
      pageSize: {
        width: { value: 15840 as Twip },
        height: { value: 12240 as Twip },
        orientation: 'landscape',
      },
    });
    expect(already.width).toBe(15840);
    expect(already.height).toBe(12240);
  });
});

describe('basic flow', () => {
  it('puts everything on one page when it fits', () => {
    const r = run([para(10), para(10)]);
    expect(r.pages).toHaveLength(1);
    expect(r.pages[0]?.blocks).toHaveLength(2);
    expect(r.overflow).toEqual([]);
  });

  it('starts a second page when content exceeds the first', () => {
    const r = run([para(40), para(40)]);
    expect(r.pages).toHaveLength(2);
  });

  it('stacks blocks with increasing y offsets within a page', () => {
    const r = run([para(2), para(3)]);
    const [a, b] = r.pages[0]!.blocks;
    expect(a?.y).toBe(0);
    expect(b?.y).toBe(2 * M.lineHeight);
  });

  it('never reports overflow for an ordinary document', () => {
    expect(run([para(200)]).overflow).toEqual([]);
  });
});

describe('explicit page breaks', () => {
  it('honours w:pageBreakBefore', () => {
    const r = run([para(2), para(2, { pageBreakBefore: { value: true } })]);
    expect(r.pages).toHaveLength(2);
    expect(r.pages[0]?.blocks).toHaveLength(1);
    expect(r.pages[1]?.blocks).toHaveLength(1);
  });

  it('ignores a page break on the very first block rather than emitting a blank page', () => {
    const r = run([para(2, { pageBreakBefore: { value: true } })]);
    expect(r.pages).toHaveLength(1);
  });

  /** A paragraph like `para`, plus a manual `w:br w:type="page"` run at the end. */
  function paraWithHardBreak(lines: number): Paragraph {
    const p = para(lines);
    return {
      ...p,
      children: [
        ...p.children,
        { kind: 'run', id: nextId('r'), children: [{ kind: 'break', id: nextId('brk'), breakType: 'page' }] },
      ],
    };
  }

  it('honours a manual w:br type="page" run inside a paragraph', () => {
    // This is the failure mode a cover page or checklist hits: the break is a
    // run, not a paragraph property, so it is invisible to pageBreakBefore.
    // Missing it means the section after the break renders on the same page,
    // overlapping whatever content precedes it.
    const r = run([paraWithHardBreak(2), para(2)]);
    expect(r.pages).toHaveLength(2);
    expect(r.pages[0]?.blocks).toHaveLength(1);
    expect(r.pages[1]?.blocks).toHaveLength(1);
  });

  it('does not emit a trailing blank page for a break with nothing after it', () => {
    const r = run([para(2), paraWithHardBreak(2)]);
    expect(r.pages).toHaveLength(1);
  });
});

describe('paragraph splitting', () => {
  it('splits a long paragraph across pages and records disjoint line ranges', () => {
    const r = run([para(LINES_PER_PAGE + 20)]);
    expect(r.pages.length).toBeGreaterThan(1);

    const parts = r.pages.flatMap((p) => p.blocks).filter((b) => b.lineRange !== undefined);
    expect(parts.length).toBeGreaterThan(1);

    // Ranges must tile the paragraph exactly: no line dropped, none duplicated.
    let expected = 0;
    for (const part of parts) {
      expect(part.lineRange?.start).toBe(expected);
      expected = part.lineRange!.end;
    }
    expect(expected).toBe(LINES_PER_PAGE + 20);
  });

  it('marks the tail of a split paragraph as continued', () => {
    const parts = run([para(LINES_PER_PAGE + 10)])
      .pages.flatMap((p) => p.blocks)
      .filter((b) => b.lineRange !== undefined);
    expect(parts[0]?.continued).toBeUndefined();
    expect(parts[1]?.continued).toBe(true);
  });

  it('keeps a w:keepLines paragraph whole by moving it to the next page', () => {
    const r = run([para(40), para(20, { keepLines: { value: true } })]);
    expect(r.pages).toHaveLength(2);
    // The kept paragraph is intact on page 2, not split across the boundary.
    const second = r.pages[1]!.blocks;
    expect(second).toHaveLength(1);
    expect(second[0]?.lineRange).toBeUndefined();
  });

  it('still splits a keepLines paragraph taller than a whole page', () => {
    // Otherwise there is no placement that terminates.
    const r = run([para(LINES_PER_PAGE + 30, { keepLines: { value: true } })]);
    expect(r.pages.length).toBeGreaterThan(1);
    expect(r.overflow).toEqual([]);
  });
});

describe('widow and orphan control', () => {
  it('does not strand a single line at the top of a page', () => {
    // The most visible pagination defect there is. Sweep paragraph sizes so the
    // break lands at every offset relative to the page boundary.
    for (let size = LINES_PER_PAGE - 3; size <= LINES_PER_PAGE + 3; size++) {
      const r = run([para(size)]);
      const parts = r.pages.flatMap((p) => p.blocks).filter((b) => b.lineRange !== undefined);
      for (const part of parts) {
        const count = part.lineRange!.end - part.lineRange!.start;
        expect(count, `paragraph of ${size} lines produced a ${count}-line fragment`).
          toBeGreaterThanOrEqual(2);
      }
    }
  });

  it('does not strand a single line at the bottom of a page', () => {
    for (let filler = LINES_PER_PAGE - 4; filler < LINES_PER_PAGE; filler++) {
      const r = run([para(filler), para(6)]);
      for (const page of r.pages) {
        for (const b of page.blocks) {
          if (b.lineRange === undefined) continue;
          const count = b.lineRange.end - b.lineRange.start;
          expect(count).toBeGreaterThanOrEqual(2);
        }
      }
    }
  });

  /**
   * Real-world repro from `corpus/files` (a "Key Highlights" bullet list, and
   * separately a "Geographic Expansion" one, in the same real document): a
   * short paragraph with no room at all on the current page — not one split
   * across the boundary, just relocated whole — was wrongly marked
   * `continued: true` on the fresh page it actually landed on.
   *
   * `PageView.tsx` renders `data-continued="true"` as "this is a wrapped
   * paragraph's later fragment, don't repeat its list bullet/number" — correct
   * for a genuinely split paragraph, wrong for one that was never split at
   * all. The list item's marker silently vanished as a result, even though
   * `listLabels` still had a correct label for it — the label was there, the
   * render path just refused to draw it, believing this was a continuation.
   */
  it('does not mark a paragraph as continued when it simply had zero room and moved whole to a fresh page', () => {
    // Page 1 exactly full: zero room left for anything else.
    const r = run([para(LINES_PER_PAGE), para(1)]);
    expect(r.pages).toHaveLength(2);
    const onPage2 = r.pages[1]?.blocks[0];
    expect(onPage2?.continued).not.toBe(true);
  });

  it('still marks the later fragment continued when a paragraph genuinely splits across the boundary', () => {
    // 3 lines of room on page 1 — enough to clear the widow-control floor
    // (>= 2 lines), so the paragraph's own content is what's cut here, not
    // just relocated whole the way the case above is.
    const r = run([para(LINES_PER_PAGE - 3), para(5)]);
    expect(r.pages).toHaveLength(2);
    const firstFragment = r.pages[0]?.blocks.at(-1);
    const secondFragment = r.pages[1]?.blocks[0];
    expect(firstFragment?.lineRange).toEqual({ start: 0, end: 3 });
    expect(firstFragment?.continued).not.toBe(true);
    expect(secondFragment?.lineRange).toEqual({ start: 3, end: 5 });
    expect(secondFragment?.continued).toBe(true);
  });
});

describe('keep with next', () => {
  it('moves a heading forward rather than stranding it above a page break', () => {
    // A clause title alone at the foot of a page reads as a formatting error,
    // which in a contract is the kind of thing counsel notices immediately.
    const r = run([para(52), para(1, { keepNext: { value: true } }), para(5)]);
    const lastOnFirst = r.pages[0]!.blocks.at(-1);
    const heading = r.pages
      .flatMap((p, i) => p.blocks.map((b) => ({ ...b, page: i })))
      .find((b) => b.height === M.lineHeight);
    expect(heading?.page).toBe(1);
    expect(lastOnFirst?.height).not.toBe(M.lineHeight);
  });

  it('leaves keepNext alone when there is ample room', () => {
    const r = run([para(2, { keepNext: { value: true } }), para(2)]);
    expect(r.pages).toHaveLength(1);
  });
});

describe('tables', () => {
  it('keeps a small table on one page', () => {
    const r = run([table(4)]);
    expect(r.pages).toHaveLength(1);
    expect(r.pages[0]?.blocks[0]?.rowRange).toEqual({ start: 0, end: 4 });
  });

  it('splits a long table at row boundaries and tiles the rows exactly', () => {
    const rowsPerPage = Math.floor(12960 / M.rowHeight); // 32
    const r = run([table(rowsPerPage + 10)]);
    expect(r.pages.length).toBeGreaterThan(1);

    const parts = r.pages.flatMap((p) => p.blocks).filter((b) => b.rowRange !== undefined);
    let expected = 0;
    for (const part of parts) {
      expect(part.rowRange?.start).toBe(expected);
      expected = part.rowRange!.end;
    }
    expect(expected).toBe(rowsPerPage + 10);
  });

  it('marks continued table fragments', () => {
    const rowsPerPage = Math.floor(12960 / M.rowHeight);
    const parts = run([table(rowsPerPage + 5)])
      .pages.flatMap((p) => p.blocks)
      .filter((b) => b.rowRange !== undefined);
    expect(parts[0]?.continued).toBeUndefined();
    expect(parts.at(-1)?.continued).toBe(true);
  });
});

describe('unmodelled content', () => {
  it('keeps position for a raw block without letting it affect page breaks', () => {
    // We cannot lay out what we did not model, so it contributes no height —
    // but it must still hold its place so export order survives.
    const raw: BlockNode = {
      kind: 'rawBlock',
      id: 'raw1',
      raw: { kind: 'raw', name: 'w:sdt', xml: '<w:sdt/>' },
    };
    const r = run([para(2), raw, para(2)]);
    expect(r.pages).toHaveLength(1);
    expect(r.pages[0]?.blocks.map((b) => b.kind)).toEqual(['paragraph', 'rawBlock', 'paragraph']);
    expect(r.pages[0]?.blocks[1]?.height).toBe(0);
  });
});

describe('termination guarantees', () => {
  it('terminates on a document of many long paragraphs', () => {
    const blocks = Array.from({ length: 40 }, () => para(30));
    const r = run(blocks);
    expect(r.pages.length).toBeGreaterThan(10);
    expect(r.overflow).toEqual([]);
  });

  it('terminates when a single line is taller than the page', () => {
    // Degenerate geometry: forcing the line through is the only option that
    // makes progress, and looping forever is the failure to avoid.
    const tiny: SectionProperties = {
      pageSize: { width: { value: 2000 as Twip }, height: { value: 300 as Twip } },
      pageMargins: {
        top: { value: 100 as Twip },
        right: { value: 100 as Twip },
        bottom: { value: 100 as Twip },
        left: { value: 100 as Twip },
      },
    };
    const r = paginate([para(5)], tiny, measurer, { maxPages: 50 });
    expect(r.pages.length).toBeGreaterThan(0);
    expect(r.pages.length).toBeLessThanOrEqual(50);
  });

  it('terminates when a table row is taller than the page', () => {
    const tiny: SectionProperties = {
      pageSize: { width: { value: 2000 as Twip }, height: { value: 300 as Twip } },
      pageMargins: {
        top: { value: 100 as Twip },
        right: { value: 100 as Twip },
        bottom: { value: 100 as Twip },
        left: { value: 100 as Twip },
      },
    };
    const r = paginate([table(3)], tiny, measurer, { maxPages: 50 });
    expect(r.pages.length).toBeGreaterThan(0);
    expect(r.pages.length).toBeLessThanOrEqual(50);
  });
});

describe('oversized content is reported, not hidden', () => {
  // Force-placing a unit taller than the page is what makes pagination
  // terminate. Reporting it is what stops that compromise from being silent.

  const shortPage: SectionProperties = {
    pageSize: { width: { value: 12240 as Twip }, height: { value: 2000 as Twip } },
    pageMargins: {
      top: { value: 200 as Twip },
      right: { value: 200 as Twip },
      bottom: { value: 200 as Twip },
      left: { value: 200 as Twip },
    },
  };

  it('reports a table row taller than the page', () => {
    // Content box is 1600 twips; an explicit 4000-twip row cannot fit anywhere.
    const tall: Table = {
      kind: 'table',
      id: 'tblBig',
      grid: [],
      rows: [
        {
          kind: 'tableRow',
          id: 'trBig',
          trPr: { height: { value: { value: 4000 as Twip }, rule: 'atLeast' } },
          cells: [{ kind: 'tableCell', id: 'tcBig', children: [] }],
        },
      ],
    };

    const r = paginate([tall], shortPage, measurer);
    expect(r.oversized).toHaveLength(1);
    expect(r.oversized[0]).toMatchObject({
      nodeId: 'tblBig',
      kind: 'table',
      reason: 'unsplittable-row',
    });
    expect(r.oversized[0]?.excess).toBeGreaterThan(0);
    // And the page it landed on admits that it overflows.
    expect(r.pages.some((p) => p.overflows === true)).toBe(true);
  });

  it('reports nothing for a document that fits', () => {
    const r = run([para(3), para(4)]);
    expect(r.oversized).toEqual([]);
    expect(r.pages.every((p) => p.overflows !== true)).toBe(true);
  });

  it('still terminates while reporting', () => {
    const r = paginate([table(4)], shortPage, measurer, { maxPages: 40 });
    expect(r.pages.length).toBeLessThanOrEqual(40);
    expect(r.overflow).toEqual([]);
  });
});

describe('header and footer distance', () => {
  it('reads the header/footer band from w:pgMar, not the page margins', () => {
    // These are distinct on purpose: the header sits INSIDE the top margin band,
    // above where body text starts. Using the top margin instead puts the header
    // on the first line of the document.
    const section: SectionProperties = {
      pageSize: { width: { value: 12240 as Twip }, height: { value: 15840 as Twip } },
      pageMargins: {
        top: { value: 1440 as Twip },
        right: { value: 1440 as Twip },
        bottom: { value: 1440 as Twip },
        left: { value: 1440 as Twip },
        header: { value: 720 as Twip },
        footer: { value: 576 as Twip },
      },
    };
    const g = geometryFor(section);
    expect(g.headerDistance).toBe(720);
    expect(g.footerDistance).toBe(576);
    expect(g.headerDistance).toBeLessThan(g.top);

    const page = paginate([para(2)], section, measurer).pages[0];
    expect(page?.headerDistance).toBe(720);
    expect(page?.footerDistance).toBe(576);
  });

  it('falls back to half an inch when the document does not say', () => {
    const g = geometryFor(undefined);
    expect(g.headerDistance).toBe(720);
    expect(g.footerDistance).toBe(720);
  });
});

describe('floating tables (w:tblpPr) do not join the normal flow', () => {
  // The bug this section exists to catch: a floating table consumed flow
  // height like an ordinary block, which drags every page break after it out
  // of position for the rest of the document. One misplaced box turned into
  // damage across the whole file — this is what stops that from happening
  // again silently.

  function floatingTable(
    floating: NonNullable<Table['tblPr']>['floating'],
    gridWidths: number[] = [3000],
  ): Table {
    return {
      kind: 'table',
      id: nextId('tbl'),
      tblPr: { floating },
      grid: gridWidths.map((w) => ({ value: w as Twip })),
      rows: [
        {
          kind: 'tableRow',
          id: nextId('tr'),
          cells: gridWidths.map(() => ({ kind: 'tableCell' as const, id: nextId('tc'), children: [] })),
        },
      ],
    };
  }

  it('contributes zero flow height, so surrounding content is unaffected', () => {
    const before = run([para(3), para(3)]);
    const after = run([para(3), floatingTable({ tblpX: { value: 100 as Twip } }), para(3)]);

    // The paragraph after the float must land at exactly the same y it would
    // have without the float in the way at all.
    const secondParaY = (r: ReturnType<typeof run>) =>
      r.pages[0]?.blocks.filter((b) => b.kind === 'paragraph').at(-1)?.y;
    expect(secondParaY(after)).toBe(secondParaY(before));
  });

  it('never forces a page break by itself', () => {
    const r = run([para(3), floatingTable({ tblpX: { value: 100 as Twip } }), para(3)]);
    expect(r.pages).toHaveLength(1);
  });

  it('is marked with a floating placement rather than a flow position', () => {
    const r = run([floatingTable({ tblpX: { value: 100 as Twip }, tblpY: { value: 200 as Twip } })]);
    const placed = r.pages[0]?.blocks.find((b) => b.kind === 'table');
    expect(placed?.floating).toBeDefined();
    expect(placed?.height).toBe(0);
  });

  it('uses an absolute tblpX/tblpY pair directly', () => {
    const r = run([para(2), floatingTable({ tblpX: { value: 500 as Twip }, tblpY: { value: 900 as Twip } })]);
    const placed = r.pages[0]?.blocks.find((b) => b.kind === 'table');
    expect(placed?.floating?.x).toBe(500);
    // vertAnchor is not "text" here, so tblpY is an absolute offset, not
    // relative to the flow cursor.
    expect(placed?.floating?.y).toBe(900);
  });

  it('anchors Y to the current flow position when vertAnchor is "text"', () => {
    // This is the common real-world case: every floating table found in the
    // corpus used vertAnchor="text".
    const r = run([
      para(5), // advances the flow cursor first
      floatingTable({ vertAnchor: 'text', tblpY: { value: 100 as Twip } }),
    ]);
    const placed = r.pages[0]?.blocks.find((b) => b.kind === 'table');
    expect(placed?.floating?.y).toBe(5 * M.lineHeight + 100);
  });

  it('resolves tblpXSpec="right" against the natural table width', () => {
    const r = run([floatingTable({ tblpXSpec: 'right' }, [3000])]);
    const placed = r.pages[0]?.blocks.find((b) => b.kind === 'table');
    // Content width is 9360 (Letter, 1in margins); a 3000-twip-wide table
    // flush right sits at contentWidth - tableWidth.
    expect(placed?.floating?.x).toBe(9360 - 3000);
  });

  it('resolves tblpXSpec="center"', () => {
    const r = run([floatingTable({ tblpXSpec: 'center' }, [2000])]);
    const placed = r.pages[0]?.blocks.find((b) => b.kind === 'table');
    expect(placed?.floating?.x).toBe((9360 - 2000) / 2);
  });

  it('resolves tblpXSpec="left" to the content box origin', () => {
    const r = run([floatingTable({ tblpXSpec: 'left' }, [2000])]);
    expect(r.pages[0]?.blocks.find((b) => b.kind === 'table')?.floating?.x).toBe(0);
  });

  it('lets several floating tables share a page without perturbing each other', () => {
    // The real document has 9 of these. None should push the others around.
    const r = run([
      floatingTable({ tblpX: { value: 100 as Twip } }),
      floatingTable({ tblpX: { value: 200 as Twip } }),
      floatingTable({ tblpX: { value: 300 as Twip } }),
    ]);
    expect(r.pages).toHaveLength(1);
    const xs = r.pages[0]?.blocks.map((b) => b.floating?.x);
    expect(xs).toEqual([100, 200, 300]);
  });

  it('reports its natural width for the renderer to size the overlay', () => {
    const r = run([floatingTable({ tblpX: { value: 0 as Twip } }, [1500, 2500])]);
    expect(r.pages[0]?.blocks.find((b) => b.kind === 'table')?.floating?.width).toBe(4000);
  });
});

describe('splitting a table row across pages', () => {
  // The failure this catches: a row taller than the page could not break, so
  // it was force-placed whole and the page before it was abandoned with most
  // of its height unused — pages scattered with content, each mostly empty.

  // The default fixture gives every row a flat height regardless of what is
  // in it, which is fine for composition tests but cannot express a row that
  // is tall *because of its content* — the only kind that ever needs
  // splitting. This one derives the row height from its cells, the way the
  // DOM measurer does.
  const cellMeasurer: Measurer = {
    measureParagraph: (p, ctx) => measurer.measureParagraph(p, ctx),
    measureRow: (row, _table, ctx) => {
      const cellHeights = row.cells.map((cell) =>
        cell.children.reduce(
          (n, b) => n + (b.kind === 'paragraph' ? measurer.measureParagraph(b, ctx).totalHeight : 0),
          0,
        ),
      );
      const explicit = row.trPr?.height?.value.value;
      const height = Math.max(explicit ?? 0, ...cellHeights) || 240;
      return { height: height as Twip, cellHeights: cellHeights as Twip[] };
    },
  };

  const run = (blocks: BlockNode[]) => paginate(blocks, LETTER, cellMeasurer);

  /** One row whose cells hold paragraphs of the given line counts. */
  function rowTable(cells: number[][], opts: { cantSplit?: boolean } = {}): Table {
    return {
      kind: 'table',
      id: nextId('tbl'),
      grid: cells.map(() => ({ value: 4000 as Twip })),
      rows: [
        {
          kind: 'tableRow',
          id: nextId('tr'),
          ...(opts.cantSplit === true ? { trPr: { cantSplit: { value: true } } } : {}),
          cells: cells.map((paras) => ({
            kind: 'tableCell' as const,
            id: nextId('tc'),
            children: paras.map((n) => para(n)),
          })),
        },
      ],
    };
  }

  const bandsOf = (r: ReturnType<typeof run>) =>
    r.pages.flatMap((p) => p.blocks).filter((b) => b.rowSplit !== undefined);

  it('breaks a row taller than the page instead of overflowing', () => {
    const r = run([rowTable([[LINES_PER_PAGE * 2]])]);
    expect(r.pages.length).toBeGreaterThan(1);
    expect(bandsOf(r).length).toBeGreaterThan(1);
    expect(r.oversized).toEqual([]);
    expect(r.pages.every((p) => p.overflows !== true)).toBe(true);
  });

  it('tiles each cell exactly once, with no gap and no repetition', () => {
    const r = run([rowTable([[LINES_PER_PAGE * 2]])]);
    const bands = bandsOf(r);
    let expected = 0;
    for (const band of bands) {
      const cell = band.rowSplit?.cells[0];
      expect(cell?.offset).toBe(expected);
      expected = (cell?.offset ?? 0) + (cell?.height ?? 0);
    }
    // The whole cell is accounted for: the last window ends at its full height.
    expect(expected).toBe(LINES_PER_PAGE * 2 * M.lineHeight);
  });

  it('fills the page it starts on rather than abandoning it', () => {
    // A paragraph first, then a row too tall for what is left. The row has to
    // use that remaining space, not skip to a fresh page.
    const r = run([para(10), rowTable([[LINES_PER_PAGE * 2]])]);
    const firstBand = bandsOf(r)[0];
    expect(firstBand?.y).toBe(10 * M.lineHeight);
    expect(firstBand?.height).toBeGreaterThan(0);
  });

  it('lets cells of different lengths stop at their own points', () => {
    // A short label column beside a long clause column: the short one runs out
    // early and must not be clipped or repeated on later pages.
    const r = run([rowTable([[2], [LINES_PER_PAGE * 2]])]);
    const bands = bandsOf(r);
    expect(bands.length).toBeGreaterThan(1);

    const short = bands.map((b) => b.rowSplit?.cells[0]);
    expect(short[0]?.height).toBe(2 * M.lineHeight);
    // Once exhausted it contributes nothing further, rather than repeating.
    for (const window of short.slice(1)) expect(window?.height).toBe(0);

    // The long column keeps going and is fully accounted for.
    const longTotal = bands.reduce((n, b) => n + (b.rowSplit?.cells[1]?.height ?? 0), 0);
    expect(longTotal).toBe(LINES_PER_PAGE * 2 * M.lineHeight);
  });

  it('breaks only between lines, never through one', () => {
    const r = run([rowTable([[LINES_PER_PAGE * 2]])]);
    for (const band of bandsOf(r)) {
      const cell = band.rowSplit?.cells[0];
      expect((cell?.offset ?? 0) % M.lineHeight).toBe(0);
      expect((cell?.height ?? 0) % M.lineHeight).toBe(0);
    }
  });

  it('honours w:cantSplit even when the row fits nowhere', () => {
    // Taller than any page, so it would certainly be broken but for the flag.
    // It is force-placed whole and reported, which is the documented
    // compromise — never silently cut against what the document asked for.
    const r = run([rowTable([[LINES_PER_PAGE * 2]], { cantSplit: true })]);
    expect(bandsOf(r)).toEqual([]);
    expect(r.oversized).toHaveLength(1);
    expect(r.oversized[0]).toMatchObject({ kind: 'table', reason: 'unsplittable-row' });
  });

  it('starts a row in the room left on the page rather than moving it whole', () => {
    // This replaces an earlier rule that only broke rows no page could hold.
    // Moving a row whole leaves the rest of the page empty, and on the corpus
    // that was the largest single source of waste — 31,258 twips on the 969 KB
    // contract, 97% of everything lost to blocks that did not fit. Word breaks
    // these by default; `w:cantSplit` is the opt-out, covered above.
    const r = run([para(LINES_PER_PAGE - 3), rowTable([[10]])]);
    const bands = bandsOf(r);
    expect(bands.length).toBeGreaterThan(1);
    // The first band uses the three lines left on page 1 rather than wasting them.
    expect(bands[0]?.y).toBe((LINES_PER_PAGE - 3) * M.lineHeight);
    expect(bands[0]?.height).toBe(3 * M.lineHeight);
  });

  it('moves a row whole when too little of the page is left to be worth it', () => {
    // The floor: breaking into whatever scrap remains strands a line at the
    // foot of a page and reads as a rendering fault. Under two default lines
    // the row travels intact, as it always did.
    const r = run([para(LINES_PER_PAGE - 1), rowTable([[10]])]);
    expect(bandsOf(r)).toEqual([]);
    expect(r.pages[1]?.blocks.some((b) => b.kind === 'table')).toBe(true);
  });

  it('terminates on a row far taller than any page', () => {
    const r = run([rowTable([[LINES_PER_PAGE * 12]])]);
    expect(r.pages.length).toBeGreaterThan(10);
    expect(r.overflow).toEqual([]);
  });

  it('reserves exactly the row height, however the tallest column changes', () => {
    // The regression this locks down. When each cell advanced to its own break
    // point and the band took the largest of them, the per-page maxima summed
    // to more than the row was tall — the paginator reserved height no content
    // occupied, and the document grew by pages. Here the column driving the
    // height changes partway down: the first cell is the tall one to start
    // with, the second outlives it.
    const r = run([rowTable([[LINES_PER_PAGE + 5], [LINES_PER_PAGE * 2]])]);
    const bands = bandsOf(r);
    expect(bands.length).toBeGreaterThan(1);

    const rowHeight = LINES_PER_PAGE * 2 * M.lineHeight;
    expect(bands.reduce((n, b) => n + b.height, 0)).toBe(rowHeight);

    // And every cell is still drawn exactly once end to end: the bands account
    // for the row's height, the cells account for their own content.
    for (const ci of [0, 1]) {
      let expected = 0;
      for (const band of bands) {
        const cell = band.rowSplit?.cells[ci];
        expect(cell?.offset).toBe(expected);
        expected = (cell?.offset ?? 0) + (cell?.height ?? 0);
      }
      expect(expected).toBe([LINES_PER_PAGE + 5, LINES_PER_PAGE * 2][ci]! * M.lineHeight);
    }
  });
});

describe('headers and footers claim room from the body', () => {
  // The failure this catches: the body text area was derived from w:pgMar
  // alone, so a header taller than the band between `@w:header` and the text
  // was drawn straight through the first lines of every page.

  // LETTER declares no header/footer distance, so both default to 720, which
  // leaves a 720-twip band inside the 1440 margin.
  const BAND = 720;

  it('leaves the margins alone when the header fits its band', () => {
    const g = geometryFor(LETTER, { headerHeight: BAND - 240 });
    expect(g.top).toBe(1440);
    expect(g.contentHeight).toBe(12960);
  });

  it('starts the text below a header that outgrows the band', () => {
    const g = geometryFor(LETTER, { headerHeight: 1200 });
    expect(g.top).toBe(720 + 1200);
    expect(g.contentHeight).toBe(15840 - 1920 - 1440);
  });

  it('lifts the text off a footer that outgrows its band', () => {
    const g = geometryFor(LETTER, { footerHeight: 1200 });
    expect(g.bottom).toBe(720 + 1200);
    expect(g.contentHeight).toBe(15840 - 1440 - 1920);
  });

  it('fits fewer lines on a page whose header is oversized', () => {
    const tall = [para(5)]; // 1200 twips, well past the 720 band
    const r = paginate([para(200)], LETTER, measurer, {
      headerFooterFor: () => ({ header: tall }),
    });
    const plain = run([para(200)]);
    // Assert the room directly rather than the page count, which only moves
    // once the lost lines happen to cross a page boundary.
    const linesOnFirstPage = (result: ReturnType<typeof run>) =>
      result.pages[0]?.blocks[0]?.lineRange?.end ?? 0;
    expect(linesOnFirstPage(r)).toBeLessThan(linesOnFirstPage(plain));
    expect(r.pages[0]?.margins.top).toBe(720 + 1200);
  });

  it('asks per page, so a taller title-page header only costs that page', () => {
    // Word switches header variants within a section (w:titlePg, even/odd) and
    // they routinely differ in height; charging every page for the tallest
    // would waste a band of every other page.
    const seen: number[] = [];
    const r = paginate([para(200)], LETTER, measurer, {
      headerFooterFor: (_section, pageIndexInSection) => {
        seen.push(pageIndexInSection);
        return { header: pageIndexInSection === 0 ? [para(5)] : [para(1)] };
      },
    });
    expect(seen.slice(0, 3)).toEqual([0, 1, 2]);
    expect(r.pages[0]?.margins.top).toBe(720 + 1200);
    // A one-line header fits the band, so later pages keep the plain margin.
    expect(r.pages[1]?.margins.top).toBe(1440);
  });

  it('is unchanged when no header content is supplied', () => {
    const withCallback = paginate([para(120)], LETTER, measurer, {
      headerFooterFor: () => ({}),
    });
    expect(withCallback.pages.length).toBe(run([para(120)]).pages.length);
  });
});

describe('anchored drawings (wp:anchor)', () => {
  // The failure this section exists to catch: a floating drawing rendered in
  // flow instead of at its anchor. A cover-page title is routinely a text box
  // whose anchor says "top of the content box" while its anchor paragraph is
  // empty and sits halfway down the page — drawn in flow it lands on top of
  // whatever else is up there.

  const EMU_PER_TWIP = 635;

  /** A paragraph of `lines` lines that also carries one anchored drawing. */
  function paraWithDrawing(
    lines: number,
    anchor: NonNullable<DrawingContent['anchor']>,
    size: { w: number; h: number } = { w: 3000, h: 2000 },
  ): Paragraph {
    const p = para(lines);
    const drawing: DrawingContent = {
      kind: 'drawing',
      id: nextId('drw'),
      anchored: true,
      anchor,
      extent: {
        cx: { value: (size.w * EMU_PER_TWIP) as never },
        cy: { value: (size.h * EMU_PER_TWIP) as never },
      },
      raw: { kind: 'raw', xml: '<w:drawing/>', name: 'w:drawing' },
    };
    return {
      ...p,
      children: [...p.children, { kind: 'run', id: nextId('r'), children: [drawing] }],
    };
  }

  const floatOf = (r: ReturnType<typeof run>, page = 0) =>
    r.pages[page]?.blocks.find((b) => b.kind === 'drawing')?.floating;

  it('resolves a margin-relative offset against the content box, not the flow', () => {
    // Five paragraphs of flow ahead of it must not move a margin-anchored
    // drawing: that independence is the entire point of the frame.
    const r = run([
      para(5),
      paraWithDrawing(1, { vertical: { relativeFrom: 'margin', offset: 500 as Twip } }),
    ]);
    expect(floatOf(r)?.y).toBe(500);
  });

  it('resolves a paragraph-relative offset against its anchor paragraph', () => {
    const r = run([
      para(5), // 5 * 240 = 1200 twips of flow first
      paraWithDrawing(1, { vertical: { relativeFrom: 'paragraph', offset: 100 as Twip } }),
    ]);
    expect(floatOf(r)?.y).toBe(5 * M.lineHeight + 100);
  });

  it('converts a page-relative offset into content-box coordinates', () => {
    // The paginator speaks content-box coordinates throughout, so an offset
    // measured from the paper edge has the margin taken out of it.
    const r = run([
      paraWithDrawing(1, {
        vertical: { relativeFrom: 'page', offset: 2000 as Twip },
        horizontal: { relativeFrom: 'page', offset: 2000 as Twip },
      }),
    ]);
    expect(floatOf(r)?.y).toBe(2000 - 1440);
    expect(floatOf(r)?.x).toBe(2000 - 1440);
  });

  it('honours named alignment against the frame and the object size', () => {
    const r = run([
      paraWithDrawing(
        1,
        {
          horizontal: { relativeFrom: 'margin', align: 'right' },
          vertical: { relativeFrom: 'margin', align: 'bottom' },
        },
        { w: 3000, h: 2000 },
      ),
    ]);
    expect(floatOf(r)?.x).toBe(9360 - 3000);
    expect(floatOf(r)?.y).toBe(12960 - 2000);
  });

  it('contributes no flow height, so following content is unaffected', () => {
    // A 2000-twip-tall drawing anchored to a one-line paragraph must not push
    // the next paragraph down by 2000 twips.
    const before = run([para(1), para(3)]);
    const after = run([
      paraWithDrawing(1, { vertical: { relativeFrom: 'margin', offset: 0 as Twip } }),
      para(3),
    ]);
    const lastParaY = (r: ReturnType<typeof run>) =>
      r.pages.flatMap((p) => p.blocks).filter((b) => b.kind === 'paragraph').at(-1)?.y;
    expect(lastParaY(after)).toBe(lastParaY(before));
    expect(after.pages).toHaveLength(1);
  });

  it('lands on the page its anchor paragraph landed on, not always the first', () => {
    const r = run([
      para(LINES_PER_PAGE), // fills page 1 exactly
      paraWithDrawing(1, { vertical: { relativeFrom: 'margin', offset: 300 as Twip } }),
    ]);
    expect(r.pages).toHaveLength(2);
    expect(floatOf(r, 0)).toBeUndefined();
    expect(floatOf(r, 1)?.y).toBe(300);
  });

  it('is placed exactly once even when its paragraph splits across pages', () => {
    const r = run([paraWithDrawing(LINES_PER_PAGE + 20, { vertical: { relativeFrom: 'margin', offset: 0 as Twip } })]);
    const floats = r.pages.flatMap((p) => p.blocks).filter((b) => b.kind === 'drawing');
    expect(floats).toHaveLength(1);
  });
});

/**
 * `resolveAnchorX`/`resolveAnchorY` direct tests.
 *
 * Exported so `apps/studio`'s `PageView.tsx` can place a header- or
 * footer-anchored drawing — `paginate()`'s own placement loop
 * (`placeAnchoredDrawings`, tested above through the public `paginate()`
 * surface) only ever walks the main document section's blocks, never header/
 * footer content, so a renderer needs this same math directly against its
 * own coordinate frame. Real-world repro that motivated this: Common Paper's
 * Mutual NDA template has a `relativeFrom="page"` image anchored in
 * `header1.xml` (a solid color bar) that Word renders and the engine, before
 * this, silently dropped.
 */
describe('resolveAnchorX / resolveAnchorY', () => {
  // A page-relative frame with zero margins, matching how `PageView.tsx`
  // renders a header/footer-owned drawing directly against `.page` rather
  // than `.content` (which is already offset by the body's own margins).
  const pageFrame: PageGeometry = {
    width: 12240 as Twip,
    height: 15840 as Twip,
    top: 0 as Twip,
    right: 0 as Twip,
    bottom: 0 as Twip,
    left: 0 as Twip,
    headerDistance: 0 as Twip,
    footerDistance: 0 as Twip,
    contentWidth: 12240 as Twip,
    contentHeight: 15840 as Twip,
  };

  // The ordinary content-box frame a body-level floating drawing resolves
  // against, so the pre-existing (already-covered-through-`paginate()`)
  // behaviour has direct coverage too.
  const contentFrame = geometryFor(undefined); // US Letter default, 1440-twip margins all round

  it('an explicit page-relative offset is taken at face value in the page frame (zero margins)', () => {
    // This is the Common Paper NDA's own case: `wp:posOffset` of 272 EMU,
    // already converted to twips before reaching this function.
    expect(resolveAnchorX({ relativeFrom: 'page', offset: 0 as Twip }, 7927 as Twip, pageFrame)).toBe(0);
    expect(resolveAnchorY({ relativeFrom: 'page', offset: 0 as Twip }, 137 as Twip, 0, pageFrame)).toBe(0);
  });

  it('a page-relative offset in the ordinary content frame has the left/top margin subtracted out', () => {
    expect(resolveAnchorX({ relativeFrom: 'page', offset: 1440 as Twip }, 100 as Twip, contentFrame)).toBe(0);
    expect(resolveAnchorY({ relativeFrom: 'page', offset: 1440 as Twip }, 100 as Twip, 0, contentFrame)).toBe(0);
  });

  it('right/bottom alignment in the page frame lands against the full page edge, not the content box', () => {
    const width = 2000 as Twip;
    expect(resolveAnchorX({ relativeFrom: 'page', align: 'right' }, width, pageFrame)).toBe(
      pageFrame.width - width,
    );
  });

  it('center alignment splits the remaining page width evenly', () => {
    const width = 2000 as Twip;
    expect(resolveAnchorX({ relativeFrom: 'page', align: 'center' }, width, pageFrame)).toBe(
      (pageFrame.width - width) / 2,
    );
  });

  it('a flow-relative axis (paragraph/line/text) ignores the frame and tracks the anchor position', () => {
    expect(resolveAnchorY({ relativeFrom: 'text', offset: 200 as Twip }, 100 as Twip, 900, pageFrame)).toBe(1100);
    expect(resolveAnchorY({ relativeFrom: 'paragraph' }, 100 as Twip, 900, pageFrame)).toBe(900);
  });

  it('an undefined axis falls back to the anchor paragraph position for Y and 0 for X', () => {
    expect(resolveAnchorX(undefined, 100 as Twip, pageFrame)).toBe(0);
    expect(resolveAnchorY(undefined, 100 as Twip, 900, pageFrame)).toBe(900);
  });
});
