/**
 * Splitting a body into sections.
 *
 * A section is the unit that owns page geometry *and* headers and footers, so
 * treating a document as one section is not a simplification that costs a little
 * accuracy — it silently applies one section's page size, orientation and header
 * set to the whole file. The Rainsoft agreement in the corpus has thirteen
 * sections; its final one declares no header at all and no default footer, so
 * collapsing them made every page after the first render bare.
 *
 * The rule is easy to state and easy to get backwards: a paragraph carrying
 * `w:pPr/w:sectPr` is the **last** paragraph of the section that `sectPr`
 * describes — not the first of the next one. The body's own trailing `w:sectPr`
 * describes the final section.
 */

import type { BlockNode, SectionProperties } from '@agmx/ooxml-model';

export interface DocumentSection {
  readonly blocks: readonly BlockNode[];
  readonly properties: SectionProperties | undefined;
  /** Position in the document, for reporting and header selection. */
  readonly index: number;
}

/**
 * Does this section start on a fresh page?
 *
 * `continuous` explicitly does not — it is how a document changes column layout
 * mid-page. Everything else does. `evenPage` and `oddPage` additionally skip a
 * page when needed to land on the right parity; that refinement is not modelled
 * yet and they are treated as plain page breaks.
 */
export function startsNewPage(properties: SectionProperties | undefined): boolean {
  return properties?.type !== 'continuous';
}

/**
 * Split body content into sections in document order.
 *
 * Always returns at least one section, so callers never special-case an empty
 * document.
 */
export function splitSections(
  blocks: readonly BlockNode[],
  finalSection: SectionProperties | undefined,
): DocumentSection[] {
  const sections: DocumentSection[] = [];
  let current: BlockNode[] = [];

  for (const block of blocks) {
    current.push(block);

    // Only a paragraph can end a section mid-document, and it does so by
    // carrying the properties inside its own w:pPr.
    if (block.kind === 'paragraph' && block.pPr?.sectPr !== undefined) {
      sections.push({
        blocks: current,
        properties: block.pPr.sectPr,
        index: sections.length,
      });
      current = [];
    }
  }

  // Whatever is left belongs to the final section, described by the body's
  // trailing sectPr. Emitted even when empty so a document that ends exactly on
  // a section break still carries its final geometry.
  if (current.length > 0 || sections.length === 0) {
    sections.push({ blocks: current, properties: finalSection, index: sections.length });
  }

  return sections;
}

/**
 * The section a page belongs to.
 *
 * Headers and footers are chosen per page, so the renderer needs to get from a
 * page back to the section whose refs apply to it.
 */
export function sectionForPage(
  sections: readonly DocumentSection[],
  sectionIndex: number,
): DocumentSection | undefined {
  return sections[sectionIndex];
}

// ---------------------------------------------------------------------------
// Header and footer inheritance
// ---------------------------------------------------------------------------

export interface HeaderFooterRef {
  readonly type: 'default' | 'first' | 'even';
  readonly relId: string;
}

/** The header and footer references that actually apply to a section. */
export interface SectionBands {
  readonly headerRefs: readonly HeaderFooterRef[];
  readonly footerRefs: readonly HeaderFooterRef[];
  readonly titlePage: boolean;
}

/**
 * Resolve each section's effective header and footer references.
 *
 * A section that declares no reference of a given type **inherits it from the
 * previous section** (ECMA-376 §17.10.5). This is not a corner case: the
 * Rainsoft agreement in the corpus declares its headers once, in section 0, and
 * then says nothing for the next eleven sections. Reading each section's own
 * refs in isolation leaves twenty-nine of thirty pages with no header at all,
 * which looks exactly like a rendering bug and is actually a missing rule.
 *
 * Inheritance is per *type*, not wholesale: a section can override just its
 * first-page footer and keep inheriting the default one.
 */
export function resolveSectionBands(sections: readonly DocumentSection[]): SectionBands[] {
  const out: SectionBands[] = [];

  let inheritedHeaders = new Map<string, string>();
  let inheritedFooters = new Map<string, string>();

  for (const section of sections) {
    const props = section.properties;

    const headers = new Map(inheritedHeaders);
    for (const ref of props?.headerRefs ?? []) headers.set(ref.type, ref.relId);

    const footers = new Map(inheritedFooters);
    for (const ref of props?.footerRefs ?? []) footers.set(ref.type, ref.relId);

    out.push({
      headerRefs: toRefs(headers),
      footerRefs: toRefs(footers),
      titlePage: props?.titlePage?.value === true,
    });

    inheritedHeaders = headers;
    inheritedFooters = footers;
  }

  return out;
}

function toRefs(map: ReadonlyMap<string, string>): HeaderFooterRef[] {
  const out: HeaderFooterRef[] = [];
  for (const [type, relId] of map) {
    if (type === 'default' || type === 'first' || type === 'even') out.push({ type, relId });
  }
  return out;
}
