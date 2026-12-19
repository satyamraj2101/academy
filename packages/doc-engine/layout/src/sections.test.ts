import { describe, expect, it } from 'vitest';
import type { BlockNode, Paragraph, SectionProperties, Twip } from '@agmx/ooxml-model';
import { createFixtureMeasurer } from './measure.js';
import { paginate } from './paginate.js';
import { resolveSectionBands, splitSections, startsNewPage } from './sections.js';

const measurer = createFixtureMeasurer();

let seq = 0;
const para = (pPr?: Paragraph['pPr']): Paragraph => ({
  kind: 'paragraph',
  id: `p${++seq}`,
  children: [],
  ...(pPr === undefined ? {} : { pPr }),
});

const sect = (
  width: number,
  height: number,
  extra: Partial<SectionProperties> = {},
): SectionProperties => ({
  pageSize: { width: { value: width as Twip }, height: { value: height as Twip } },
  pageMargins: {
    top: { value: 720 as Twip },
    right: { value: 720 as Twip },
    bottom: { value: 720 as Twip },
    left: { value: 720 as Twip },
  },
  ...extra,
});

const LETTER = sect(12240, 15840);
const A4_LANDSCAPE = sect(16838, 11906, { orientation: undefined });

describe('splitSections', () => {
  it('ends a section at the paragraph that carries the sectPr, not after it', () => {
    // Getting this backwards puts the boundary one paragraph late, which moves
    // a page break and changes which header applies to the paragraph.
    const a = para();
    const b = para({ sectPr: LETTER });
    const c = para();

    const sections = splitSections([a, b, c], A4_LANDSCAPE);
    expect(sections).toHaveLength(2);
    expect(sections[0]?.blocks.map((x) => x.id)).toEqual([a.id, b.id]);
    expect(sections[0]?.properties).toBe(LETTER);
    expect(sections[1]?.blocks.map((x) => x.id)).toEqual([c.id]);
    expect(sections[1]?.properties).toBe(A4_LANDSCAPE);
  });

  it('gives a single-section document one section with the trailing properties', () => {
    const sections = splitSections([para(), para()], LETTER);
    expect(sections).toHaveLength(1);
    expect(sections[0]?.properties).toBe(LETTER);
  });

  it('always returns at least one section, even for an empty body', () => {
    // So no caller has to special-case it.
    expect(splitSections([], LETTER)).toHaveLength(1);
  });

  it('numbers sections in document order', () => {
    const sections = splitSections(
      [para({ sectPr: LETTER }), para({ sectPr: LETTER }), para()],
      LETTER,
    );
    expect(sections.map((s) => s.index)).toEqual([0, 1, 2]);
  });

  it('ignores a sectPr on anything other than a paragraph', () => {
    const table: BlockNode = { kind: 'table', id: 'tbl1', grid: [], rows: [] };
    expect(splitSections([table, para()], LETTER)).toHaveLength(1);
  });
});

describe('startsNewPage', () => {
  it('treats continuous as staying on the same page', () => {
    // How a document changes column layout mid-page.
    expect(startsNewPage({ type: 'continuous' })).toBe(false);
  });

  it('treats every other break kind as starting a page', () => {
    for (const type of ['nextPage', 'evenPage', 'oddPage', undefined] as const) {
      expect(startsNewPage(type === undefined ? {} : { type })).toBe(true);
    }
  });
});

describe('section-aware pagination', () => {
  it('applies each section its own page geometry', () => {
    // The failure this prevents: one section's page size silently applied to
    // the whole document.
    const blocks = [para({ sectPr: LETTER }), para()];
    const r = paginate(blocks, A4_LANDSCAPE, measurer);

    expect(r.pages[0]?.widthTwips).toBe(12240);
    expect(r.pages.at(-1)?.widthTwips).toBe(16838);
  });

  it('tags every page with the section it belongs to', () => {
    // Headers are declared per section, so the renderer needs this to pick the
    // right one for each page.
    const blocks = [para({ sectPr: LETTER }), para({ sectPr: LETTER }), para()];
    const r = paginate(blocks, LETTER, measurer);
    expect(r.pages.map((p) => p.sectionIndex)).toEqual([0, 1, 2]);
  });

  it('numbers pages continuously across sections', () => {
    const blocks = [para({ sectPr: LETTER }), para({ sectPr: LETTER }), para()];
    const r = paginate(blocks, LETTER, measurer);
    expect(r.pages.map((p) => p.index)).toEqual([0, 1, 2]);
  });

  it('exposes the sections it split into', () => {
    const r = paginate([para({ sectPr: LETTER }), para()], LETTER, measurer);
    expect(r.sections).toHaveLength(2);
  });

  it('starts each new section on a fresh page', () => {
    const blocks = [para({ sectPr: LETTER }), para()];
    expect(paginate(blocks, LETTER, measurer).pages).toHaveLength(2);
  });
});

describe('continuous sections stay on the page', () => {
  // The failure this catches: every section break started a page, `continuous`
  // included — the one kind that exists to do the opposite. A contract that
  // changes column layout six times gained six near-empty pages, and it was
  // half the reason the engine paginated a 25-page agreement as 37.

  // A section's own `w:type` describes how *that* section begins, so the
  // continuous one is the section being joined — the one after the break.
  const CONTINUOUS = sect(12240, 15840, { type: 'continuous' });
  const LINES_PER_PAGE = (15840 - 720 - 720) / 240; // 60, at fixture metrics

  it('keeps a continuous section on the previous section page', () => {
    const blocks = [para({ sectPr: LETTER }), para()];
    const r = paginate(blocks, CONTINUOUS, measurer);
    expect(r.sections).toHaveLength(2);
    expect(r.pages).toHaveLength(1);
    expect(r.pages[0]?.blocks).toHaveLength(2);
  });

  it('reports a shared page under the section that opened it', () => {
    // The page is drawn at that section's size and carries its header, so
    // attributing it to the one that merely joined would pick the wrong one.
    const r = paginate([para({ sectPr: LETTER }), para()], CONTINUOUS, measurer);
    expect(r.pages[0]?.sectionIndex).toBe(0);
  });

  it('fills the carried page before opening a new one', () => {
    // The continuous section's content has to use the room actually left, not
    // start counting again from an empty page.
    const blocks: BlockNode[] = [para({ sectPr: LETTER })];
    for (let i = 0; i < LINES_PER_PAGE - 1; i++) blocks.push(para());

    const r = paginate(blocks, CONTINUOUS, measurer);
    expect(r.pages).toHaveLength(1);
    expect(r.pages[0]?.blocks).toHaveLength(LINES_PER_PAGE);
  });

  it('opens a new page once the carried one is full', () => {
    const blocks: BlockNode[] = [para({ sectPr: LETTER })];
    for (let i = 0; i < LINES_PER_PAGE; i++) blocks.push(para());

    const r = paginate(blocks, CONTINUOUS, measurer);
    expect(r.pages).toHaveLength(2);
    expect(r.pages[0]?.blocks).toHaveLength(LINES_PER_PAGE);
    expect(r.pages[1]?.blocks).toHaveLength(1);
    // The overflow page belongs to the section that actually spilled onto it.
    expect(r.pages[1]?.sectionIndex).toBe(1);
  });

  it('still breaks when the continuous section changes the paper size', () => {
    // One sheet cannot be two sizes. Word resolves this by starting a page
    // after all rather than drawing one section at the other's dimensions.
    const WIDE = sect(16838, 11906, { type: 'continuous' });
    const r = paginate([para({ sectPr: LETTER }), para()], WIDE, measurer);
    expect(r.pages).toHaveLength(2);
    expect(r.pages[0]?.widthTwips).toBe(12240);
    expect(r.pages[1]?.widthTwips).toBe(16838);
  });

  it('shares the page when only the margins change', () => {
    // Narrowing the text column partway down a page is ordinary, and costing a
    // page for it is not. The shared page keeps the margins it was opened with.
    const NARROW: SectionProperties = {
      pageSize: { width: { value: 12240 as Twip }, height: { value: 15840 as Twip } },
      pageMargins: {
        top: { value: 1152 as Twip },
        right: { value: 1152 as Twip },
        bottom: { value: 1710 as Twip },
        left: { value: 1152 as Twip },
      },
      type: 'continuous',
    };
    const r = paginate([para({ sectPr: LETTER }), para()], NARROW, measurer);
    expect(r.pages).toHaveLength(1);
    expect(r.pages[0]?.margins.top).toBe(720);
  });

  it('numbers pages continuously across a hand-over', () => {
    const blocks = [para({ sectPr: LETTER }), para({ sectPr: CONTINUOUS }), para()];
    const r = paginate(blocks, LETTER, measurer);
    expect(r.pages.map((p) => p.index)).toEqual([...r.pages.keys()]);
  });

  it('leaves a thirteen-section document with only its real page breaks', () => {
    // The Rainsoft shape: thirteen sections, six of them continuous, so seven
    // pages rather than thirteen.
    const blocks: BlockNode[] = [];
    for (let i = 0; i < 12; i++) {
      blocks.push(para({ sectPr: i % 2 === 1 ? CONTINUOUS : LETTER }));
    }
    blocks.push(para());

    const r = paginate(blocks, LETTER, measurer);
    expect(r.sections).toHaveLength(13);
    expect(r.sections.filter((s) => s.properties?.type === 'continuous')).toHaveLength(6);
    expect(r.pages).toHaveLength(7);
  });

  it('handles a thirteen-section document without losing pages', () => {
    // The shape of the Rainsoft agreement in the corpus.
    const blocks: BlockNode[] = [];
    for (let i = 0; i < 12; i++) blocks.push(para({ sectPr: LETTER }));
    blocks.push(para());

    const r = paginate(blocks, LETTER, measurer);
    expect(r.sections).toHaveLength(13);
    expect(r.pages).toHaveLength(13);
    expect(new Set(r.pages.map((p) => p.sectionIndex)).size).toBe(13);
    expect(r.overflow).toEqual([]);
  });
});

describe('header and footer inheritance', () => {
  // ECMA-376 17.10.5: a section that declares no reference of a given type
  // inherits it from the previous section. Not a corner case — the Rainsoft
  // agreement declares its headers once in section 0 and then says nothing for
  // eleven more sections. Reading each section in isolation leaves 29 of 30
  // pages bare, which looks exactly like a rendering bug.

  const withRefs = (
    headers: Array<['default' | 'first' | 'even', string]>,
    footers: Array<['default' | 'first' | 'even', string]> = [],
  ): SectionProperties => ({
    headerRefs: headers.map(([type, relId]) => ({ type, relId })),
    footerRefs: footers.map(([type, relId]) => ({ type, relId })),
  });

  const bandsOf = (props: Array<SectionProperties | undefined>) =>
    resolveSectionBands(props.map((p, index) => ({ blocks: [], properties: p, index })));

  it('carries a header forward into sections that declare none', () => {
    const bands = bandsOf([withRefs([['default', 'H1']]), undefined, undefined]);
    expect(bands.map((b) => b.headerRefs[0]?.relId)).toEqual(['H1', 'H1', 'H1']);
  });

  it('lets a later section override the inherited header', () => {
    const bands = bandsOf([withRefs([['default', 'H1']]), withRefs([['default', 'H2']]), undefined]);
    expect(bands.map((b) => b.headerRefs[0]?.relId)).toEqual(['H1', 'H2', 'H2']);
  });

  it('inherits per type rather than wholesale', () => {
    // Overriding just the first-page footer must not discard the default one.
    const bands = bandsOf([
      withRefs([], [['default', 'F1'], ['first', 'F2']]),
      withRefs([], [['first', 'F3']]),
    ]);
    const second = new Map(bands[1]?.footerRefs.map((r) => [r.type, r.relId]));
    expect(second.get('default')).toBe('F1');
    expect(second.get('first')).toBe('F3');
  });

  it('keeps headers and footers independent', () => {
    const bands = bandsOf([withRefs([['default', 'H1']], [['default', 'F1']]), undefined]);
    expect(bands[1]?.headerRefs[0]?.relId).toBe('H1');
    expect(bands[1]?.footerRefs[0]?.relId).toBe('F1');
  });

  it('reports titlePage per section rather than inheriting it', () => {
    // titlePg is a property of the section, not a reference, and does not carry.
    const bands = bandsOf([{ titlePage: { value: true } }, {}]);
    expect(bands[0]?.titlePage).toBe(true);
    expect(bands[1]?.titlePage).toBe(false);
  });

  it('yields empty bands when nothing is ever declared', () => {
    const bands = bandsOf([undefined, undefined]);
    expect(bands[1]?.headerRefs).toEqual([]);
  });
});
