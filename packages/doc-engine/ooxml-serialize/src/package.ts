/**
 * Adding a part to a package that never had one.
 *
 * Writing new bytes into `word/comments.xml` is not enough to give a document
 * comments. A part only exists as far as Word is concerned if three things
 * agree: the archive entry, an `<Override>` in `[Content_Types].xml` naming its
 * content type, and a `<Relationship>` from the part that refers to it. Miss
 * either of the latter two and Word offers to repair the file — which is the
 * one failure this project treats as fatal.
 *
 * Nine of the twelve corpus documents have no comments part at all, so "the
 * document already had comments" is the *uncommon* case. This is what makes
 * commenting on a fresh contract possible rather than only on one somebody had
 * already commented on.
 *
 * Everything here is string surgery on the original XML rather than a parse and
 * re-emit. That is the same rule the rest of the serialiser follows: these two
 * parts carry namespace declarations, ordering, and producer quirks that are
 * nobody's business to normalise, and an edit that rewrites them wholesale
 * turns a two-line diff into a whole-file one. Every function is idempotent, so
 * saving twice does not accumulate duplicates.
 */

import type { Comment } from '@agmx/ooxml-model';
import { emitCommentsXml } from './comments.js';
import { emitCommentsExtendedXml, type CommentExtendedLike } from './comments-extended.js';
import { emitNumberingXml } from './numbering.js';
import type { NumberingRegistry } from '@agmx/ooxml-model';

/** Content types for the parts this module knows how to add. */
export const CONTENT_TYPE = {
  comments:
    'application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml',
  commentsExtended:
    'application/vnd.openxmlformats-officedocument.wordprocessingml.commentsExtended+xml',
  numbering:
    'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml',
} as const;

/** Relationship types, as the OPC and Microsoft extension namespaces spell them. */
export const REL_TYPE = {
  comments: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments',
  commentsExtended: 'http://schemas.microsoft.com/office/2011/relationships/commentsExtended',
  hyperlink: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
  numbering: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering',
} as const;

const escapeAttr = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * A minimal `[Content_Types].xml`, for a package that somehow has none.
 *
 * Should never be needed — `readOpcPackage` rejects an archive without one —
 * but returning a valid document beats returning something malformed if the
 * guarantee ever changes.
 */
const EMPTY_CONTENT_TYPES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '</Types>';

const EMPTY_RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '</Relationships>';

/**
 * Declare a part's content type, if it is not declared already.
 *
 * `partName` is the absolute path within the package, leading slash and all —
 * `/word/comments.xml`. That is how `[Content_Types].xml` spells it, and
 * passing the archive-relative form instead produces an override Word ignores.
 */
export function ensureOverride(
  contentTypesXml: string | undefined,
  partName: string,
  contentType: string,
): string {
  const xml = contentTypesXml ?? EMPTY_CONTENT_TYPES;

  // Already declared: leave the file exactly as it was, whatever content type
  // it happens to name. Correcting someone else's declaration is not this
  // function's job and would be an unasked-for change to their document.
  if (new RegExp(`PartName\\s*=\\s*"${partName.replace(/[/.]/g, '\\$&')}"`).test(xml)) {
    return xml;
  }

  const override =
    `<Override PartName="${escapeAttr(partName)}" ContentType="${escapeAttr(contentType)}"/>`;

  const close = xml.lastIndexOf('</Types>');
  if (close === -1) return xml; // Not a content-types document; do no harm.
  return xml.slice(0, close) + override + xml.slice(close);
}

export interface EnsuredRelationship {
  readonly xml: string;
  readonly relId: string;
  /** False when the relationship was already there. */
  readonly added: boolean;
}

export interface EnsureRelationshipOptions {
  /**
   * `TargetMode="External"` — the target is a URL, not another part in this
   * package. A hyperlink to `https://…` needs this; a part reference like
   * `comments.xml` must not have it. Getting this wrong is not cosmetic: an
   * external target written *without* it makes Word resolve the URL as a
   * zip-relative part path, which does not exist, and the link silently fails
   * to open — the file looks fine everywhere except in the one place it
   * matters. There is no way to detect that mistake by reading the model back
   * in this project's own tools, only by opening the saved file in Word,
   * which is exactly the class of bug this project has been burned by before.
   */
  readonly external?: boolean;
}

/**
 * Point a part's `.rels` at a target, if it does not already.
 *
 * `target` is relative to the referring part's own folder, which is why a
 * document at `word/document.xml` refers to `comments.xml` and not to
 * `word/comments.xml`. Getting that wrong yields a relationship that resolves
 * to `word/word/comments.xml` and a part Word cannot find. For an external
 * target, `target` is the URL itself and this rule does not apply — pass it
 * through unchanged.
 *
 * A new id is allocated above the highest `rId` already present rather than
 * from a count, because ids in real files are sparse: deleting a hyperlink
 * leaves a gap, and `rId{count+1}` walks straight into a live id.
 */
export function ensureRelationship(
  relsXml: string | undefined,
  target: string,
  type: string,
  options: EnsureRelationshipOptions = {},
): EnsuredRelationship {
  const xml = relsXml ?? EMPTY_RELS;
  const external = options.external === true;

  // Matched on type, target *and* target mode: a document can legitimately
  // hold several relationships of one type — every header is the same type —
  // so type alone would find the wrong one, and target alone the wrong kind
  // of reference. Target mode is checked too so an internal part that happens
  // to share a target string with an external URL (vanishingly unlikely, but
  // free to rule out) cannot be mistaken for it.
  const existing = new RegExp(
    `<Relationship\\b[^>]*\\bId="([^"]+)"[^>]*/>`,
    'g',
  );
  for (const match of xml.matchAll(existing)) {
    const tag = match[0];
    const tagIsExternal = tag.includes('TargetMode="External"');
    if (
      tag.includes(`Type="${type}"`) &&
      new RegExp(`Target="\\.?/?${target}"`).test(tag) &&
      tagIsExternal === external
    ) {
      return { xml, relId: match[1] as string, added: false };
    }
  }

  let highest = 0;
  for (const match of xml.matchAll(/\bId="rId(\d+)"/g)) {
    highest = Math.max(highest, Number(match[1]));
  }
  const relId = `rId${highest + 1}`;

  const relationship =
    `<Relationship Id="${relId}" Type="${escapeAttr(type)}" Target="${escapeAttr(target)}"` +
    (external ? ' TargetMode="External"' : '') +
    '/>';

  const close = xml.lastIndexOf('</Relationships>');
  if (close === -1) return { xml, relId, added: false };
  return { xml: xml.slice(0, close) + relationship + xml.slice(close), relId, added: true };
}

export interface PartShell {
  readonly prolog?: string;
  readonly rootOpenTag?: string;
}

/**
 * The prolog and root open tag of an existing part.
 *
 * Both writers take these so a rewritten part keeps the declaration and
 * namespace list it arrived with. Producers differ in line ending, in whether
 * they write `standalone`, and in which of a dozen namespaces they declare —
 * regenerating an equivalent rewrites the first few hundred bytes of every
 * file for no reason, and drops declarations that preserved extension elements
 * still refer to.
 *
 * Returns nothing for a part that does not exist yet, which leaves the writers
 * on their own defaults — the right behaviour when creating one from scratch.
 */
export function partShell(xml: string | undefined): PartShell {
  if (xml === undefined) return {};
  // First element that is not a declaration, PI, comment, or doctype.
  const match = /<(?![?!])[^>]*>/.exec(xml);
  if (match === null) return {};
  return { prolog: xml.slice(0, match.index), rootOpenTag: match[0] };
}

// ---------------------------------------------------------------------------
// Planning the comment parts of a save
// ---------------------------------------------------------------------------

export interface CommentPartsInput {
  readonly comments: readonly Comment[];
  readonly commentsExtended: readonly CommentExtendedLike[];
  /** Text of the parts as they arrived, for byte-faithful re-emission. */
  readonly commentsSource?: string;
  readonly commentsExtendedSource?: string;
  readonly contentTypesXml?: string;
  readonly relsXml?: string;
  /** Archive paths, so a document part outside `word/` still works. */
  readonly commentsPath: string;
  readonly commentsExtendedPath: string;
  /** Path relative to the referring part's folder, for the relationship target. */
  readonly relativeTo: (path: string) => string;
}

export interface CommentPartsPlan {
  /** Path -> text, for every part this save should write. */
  readonly parts: ReadonlyMap<string, string>;
  /** Set only when packaging changed and these need rewriting too. */
  readonly contentTypesXml?: string;
  readonly relsXml?: string;
}

/**
 * Decide what a save owes the comment parts.
 *
 * Split out of the save itself so it can be exercised in Node against real
 * documents: the thing most likely to produce a file Word repairs is a missing
 * override or relationship, and that is impossible to test through a browser
 * download. Both the studio and the corpus harness call this, so the harness
 * tests the code that actually ships rather than a reimplementation of it.
 *
 * A document with no comments and no comment part is left alone entirely — it
 * should not gain two empty parts and two relationships for passing through.
 */
export function planCommentParts(input: CommentPartsInput): CommentPartsPlan {
  const parts = new Map<string, string>();
  let contentTypes = input.contentTypesXml;
  let rels = input.relsXml;
  let changed = false;

  const write = (
    path: string,
    contentType: string,
    relType: string,
    xml: string,
    wanted: boolean,
    existed: boolean,
  ): void => {
    if (!wanted && !existed) return;
    parts.set(path, xml);

    const next = ensureOverride(contentTypes, `/${path}`, contentType);
    if (next !== contentTypes) changed = true;
    contentTypes = next;

    const relationship = ensureRelationship(rels, input.relativeTo(path), relType);
    if (relationship.added) changed = true;
    rels = relationship.xml;
  };

  write(
    input.commentsPath,
    CONTENT_TYPE.comments,
    REL_TYPE.comments,
    emitCommentsXml(input.comments, {
      ...partShell(input.commentsSource),
      ...(input.commentsSource === undefined ? {} : { source: input.commentsSource }),
      preferSource: true,
    }),
    input.comments.length > 0,
    input.commentsSource !== undefined,
  );

  // Word reads resolved state and reply threading from here. Written whenever
  // there are comments at all: one with no entry is one Word cannot resolve.
  write(
    input.commentsExtendedPath,
    CONTENT_TYPE.commentsExtended,
    REL_TYPE.commentsExtended,
    emitCommentsExtendedXml(input.commentsExtended, partShell(input.commentsExtendedSource)),
    input.comments.length > 0 && input.commentsExtended.length > 0,
    input.commentsExtendedSource !== undefined,
  );

  return {
    parts,
    ...(changed && contentTypes !== undefined ? { contentTypesXml: contentTypes } : {}),
    ...(changed && rels !== undefined ? { relsXml: rels } : {}),
  };
}

// ---------------------------------------------------------------------------
// Planning the numbering part of a save
// ---------------------------------------------------------------------------

export interface NumberingPartInput {
  readonly registry?: NumberingRegistry;
  /** Text of the numbering part as it arrived, for byte-faithful re-emission. */
  readonly numberingSource?: string;
  readonly contentTypesXml?: string;
  readonly relsXml?: string;
  /** Archive path, usually `word/numbering.xml`. */
  readonly numberingPath: string;
  /** Path relative to the referring part's folder, for the relationship target. */
  readonly relativeTo: (path: string) => string;
}

export interface NumberingPartPlan {
  /** Path -> text, for the numbering part if it needs writing. */
  readonly parts: ReadonlyMap<string, string>;
  /** Set only when packaging changed and these need rewriting too. */
  readonly contentTypesXml?: string;
  readonly relsXml?: string;
}

/**
 * Decide what a save owes the numbering part.
 *
 * A document with no numbering definitions and no existing numbering part is
 * left alone — it should not gain an empty part and relationship.
 * If definitions exist or the part was already there, it gets emitted.
 */
export function planNumberingPart(input: NumberingPartInput): NumberingPartPlan {
  const parts = new Map<string, string>();
  let contentTypes = input.contentTypesXml;
  let rels = input.relsXml;
  let changed = false;

  const hasDefinitions = input.registry !== undefined &&
    (Object.keys(input.registry.abstractNums).length > 0 || Object.keys(input.registry.nums).length > 0);

  if (hasDefinitions || input.numberingSource !== undefined) {
    const xml = input.registry 
      ? emitNumberingXml(input.registry, {
          ...partShell(input.numberingSource),
          ...(input.numberingSource === undefined ? {} : { source: input.numberingSource }),
          preferSource: true,
        })
      : input.numberingSource!;
      
    parts.set(input.numberingPath, xml);

    const nextCt = ensureOverride(contentTypes, `/${input.numberingPath}`, CONTENT_TYPE.numbering);
    if (nextCt !== contentTypes) changed = true;
    contentTypes = nextCt;

    const relationship = ensureRelationship(rels, input.relativeTo(input.numberingPath), REL_TYPE.numbering);
    if (relationship.added) changed = true;
    rels = relationship.xml;
  }

  return {
    parts,
    ...(changed && contentTypes !== undefined ? { contentTypesXml: contentTypes } : {}),
    ...(changed && rels !== undefined ? { relsXml: rels } : {}),
  };
}
