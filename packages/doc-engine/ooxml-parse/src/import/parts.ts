/**
 * Resolving the parts a document points at: media and header/footer bodies.
 *
 * The body never names a file. It carries a relationship id, and the mapping
 * from that id to `word/media/image3.png` lives in a sibling `_rels` part. Every
 * image and every header in the document is reached through that indirection, so
 * getting it wrong does not degrade gracefully — it drops all of them at once.
 */

import {
  contentTypeFor,
  parseContentTypes,
  parseRelationships,
  partText,
  relsPathFor,
  requirePartText,
  resolveTarget,
  PART,
  type OpcPackage,
} from '../package/opc.js';

import { childElements, namespaceDeclarations, scanXml, type XmlElement } from '../xml/scan.js';
import { createContext, importBlock } from './body.js';

import type { BlockNode, HeaderFooterPart } from '@agmx/ooxml-model';

const REL_TYPE = {
  image: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image',
  header: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/header',
  footer: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer',
} as const;

/** A media file reachable from the document, with the bytes to display it. */
export interface ResolvedMedia {
  readonly relId: string;
  readonly path: string;
  readonly contentType: string;
  readonly bytes: Uint8Array;
}

/**
 * Every image the document part references, keyed by relationship id.
 *
 * External images (`TargetMode="External"`) are skipped: the bytes are not in
 * the package, and fetching an arbitrary URL out of a counterparty's document
 * is not something a contract viewer should do quietly.
 */
export function resolveMedia(pkg: OpcPackage, documentPart: string): Map<string, ResolvedMedia> {
  const out = new Map<string, ResolvedMedia>();
  const contentTypes = parseContentTypes(requirePartText(pkg, PART.contentTypes));

  /**
   * Relationship ids are scoped to the part that declares them, so a header's
   * `rId4` and the document's `rId4` are unrelated. Every part that can contain
   * a picture therefore needs its own rels read — a logo in a header lives in
   * `word/_rels/header1.xml.rels` and is invisible from the document's.
   *
   * Ids are namespaced by owning part to keep the two apart, with the document's
   * own ids left bare so the common case reads naturally.
   */
  const collect = (ownerPath: string, prefix: string): void => {
    const relsXml = partText(pkg, relsPathFor(ownerPath));
    if (relsXml === undefined) return;

    for (const rel of parseRelationships(relsXml)) {
      if (rel.type !== REL_TYPE.image) continue;
      // External images: the bytes are not in the package, and quietly fetching
      // a URL out of a counterparty's document is not a viewer's job.
      if (rel.targetMode === 'External') continue;

      const path = resolveTarget(ownerPath, rel.target);
      const part = pkg.parts.get(path);
      if (part === undefined) continue;

      out.set(`${prefix}${rel.id}`, {
        relId: rel.id,
        path,
        contentType: contentTypeFor(contentTypes, path) ?? 'application/octet-stream',
        bytes: part.bytes,
      });
    }
  };

  collect(documentPart, '');

  const documentRels = partText(pkg, relsPathFor(documentPart));
  if (documentRels !== undefined) {
    for (const rel of parseRelationships(documentRels)) {
      if (rel.type !== REL_TYPE.header && rel.type !== REL_TYPE.footer) continue;
      collect(resolveTarget(documentPart, rel.target), `${rel.id}/`);
    }
  }

  return out;
}

/**
 * Look up media for a relationship id used inside a header or footer.
 *
 * Falls back to the document's own media, because some producers reference a
 * shared image from the document part rather than re-declaring it per header.
 */
export function mediaKeyFor(ownerRelId: string | undefined, relId: string): string[] {
  return ownerRelId === undefined ? [relId] : [`${ownerRelId}/${relId}`, relId];
}

/**
 * Header and footer parts, keyed by relationship id.
 *
 * Their bodies are ordinary block content — a header is just paragraphs and
 * tables in a different box — so they reuse the body importer rather than
 * having a parallel implementation that would drift from it.
 */
export function resolveHeadersFooters(
  pkg: OpcPackage,
  documentPart: string,
): Map<string, HeaderFooterPart> {
  const out = new Map<string, HeaderFooterPart>();

  const relsXml = partText(pkg, relsPathFor(documentPart));
  if (relsXml === undefined) return out;

  for (const rel of parseRelationships(relsXml)) {
    const which =
      rel.type === REL_TYPE.header ? 'header' : rel.type === REL_TYPE.footer ? 'footer' : null;
    if (which === null) continue;

    const path = resolveTarget(documentPart, rel.target);
    const xml = partText(pkg, path);
    if (xml === undefined) continue;

    try {
      const doc = scanXml(xml);
      const ctx = createContext(doc);
      const children: BlockNode[] = [];
      for (const el of childElements(doc.root)) {
        // `w:sectPr` never appears here, and everything else is block content.
        children.push(importBlock(ctx, el));
      }

      out.set(rel.id, {
        kind: 'headerFooter',
        id: `hf-${rel.id}`,
        which,
        relId: rel.id,
        path,
        namespaces: { bindings: namespaceDeclarations(doc.root) },
        children,
      });
    } catch {
      // A header we cannot parse is not worth failing the whole document over.
      // It simply does not render; the part is still preserved for export.
    }
  }

  return out;
}

/**
 * Which header or footer applies to a given page.
 *
 * Three variants exist and the rules interact:
 *   - `first` applies to page 1 only, and only when the section sets
 *     `w:titlePg`. A document that defines a first-page header but never
 *     enables it must not show it.
 *   - `even` applies to even-numbered pages, and only when the *document*
 *     settings enable `w:evenAndOddHeaders`. It is a document-level switch, not
 *     a section-level one, which is easy to get wrong.
 *   - `default` covers everything else.
 *
 * Falls back to `default` whenever the specific variant is not defined.
 */
export function pickHeaderFooter<T>(
  refs: ReadonlyArray<{ type: 'default' | 'first' | 'even'; relId: string }> | undefined,
  lookup: (relId: string) => T | undefined,
  options: {
    /** Zero-based. */
    readonly pageIndex: number;
    readonly titlePage: boolean;
    readonly evenAndOddHeaders: boolean;
  },
): T | undefined {
  if (refs === undefined || refs.length === 0) return undefined;

  const byType = (type: 'default' | 'first' | 'even'): T | undefined => {
    const ref = refs.find((r) => r.type === type);
    return ref === undefined ? undefined : lookup(ref.relId);
  };

  if (options.pageIndex === 0 && options.titlePage) {
    const first = byType('first');
    if (first !== undefined) return first;
  }

  // Page numbers are 1-based for this rule: page 2 is the first "even" page.
  if (options.evenAndOddHeaders && (options.pageIndex + 1) % 2 === 0) {
    const even = byType('even');
    if (even !== undefined) return even;
  }

  return byType('default');
}

/**
 * Does this element sit inside a header or footer that should be hidden on
 * page 1 because a title page is in effect but no `first` variant is defined?
 */
export function suppressOnTitlePage(
  refs: ReadonlyArray<{ type: 'default' | 'first' | 'even' }> | undefined,
  pageIndex: number,
  titlePage: boolean,
): boolean {
  if (!titlePage || pageIndex !== 0) return false;
  return refs?.some((r) => r.type === 'first') !== true;
}

/** Build a data URL for media, for environments without `URL.createObjectURL`. */
export function mediaDataUrl(media: ResolvedMedia): string {
  let binary = '';
  const bytes = media.bytes;
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return `data:${media.contentType};base64,${btoa(binary)}`;
}

/** Elements from a header/footer body, for callers that only want the blocks. */
export const headerFooterBlocks = (part: HeaderFooterPart | undefined): readonly BlockNode[] =>
  part?.children ?? [];

export type { XmlElement };
