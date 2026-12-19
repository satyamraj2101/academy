/**
 * Open Packaging Conventions: reading and writing the ZIP container.
 *
 * A `.docx` is a ZIP holding XML parts plus media. This module keeps enough
 * archive metadata that export can rebuild an equivalent container rather than
 * an arbitrary one — entry order in particular, because a byte-level comparison
 * against the source is far more useful than one that reports every file as
 * "moved" the moment we rezip.
 */

import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { scanXml, attrValue, childElements, type XmlElement } from '../xml/scan.js';

/** Part paths that always mean the same thing. */
export const PART = {
  contentTypes: '[Content_Types].xml',
  rootRels: '_rels/.rels',
  document: 'word/document.xml',
  styles: 'word/styles.xml',
  numbering: 'word/numbering.xml',
  settings: 'word/settings.xml',
  comments: 'word/comments.xml',
  /** Resolved state and reply threading for the comments above. */
  commentsExtended: 'word/commentsExtended.xml',
  footnotes: 'word/footnotes.xml',
  endnotes: 'word/endnotes.xml',
  theme: 'word/theme/theme1.xml',
  documentRels: 'word/_rels/document.xml.rels',
} as const;

export const RELS_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
export const CT_NS = 'http://schemas.openxmlformats.org/package/2006/content-types';

export interface RawPart {
  readonly path: string;
  readonly bytes: Uint8Array;
  /** Position in the source archive, so export can preserve ordering. */
  readonly order: number;
}

export interface OpcPackage {
  /** Every entry, keyed by path. */
  readonly parts: ReadonlyMap<string, RawPart>;
  /** Paths in original archive order. */
  readonly order: readonly string[];
  /** The exact bytes we were given, backing the byte-identity fast path. */
  readonly sourceBytes: Uint8Array;
}

export class OpcError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OpcError';
  }
}

/** Guard rails from the plan: reject before we allocate, not after. */
export interface ReadLimits {
  readonly maxArchiveBytes?: number;
  readonly maxUncompressedBytes?: number;
}

const DEFAULT_LIMITS: Required<ReadLimits> = {
  maxArchiveBytes: 50 * 1024 * 1024,
  maxUncompressedBytes: 200 * 1024 * 1024,
};

export function readOpcPackage(bytes: Uint8Array, limits: ReadLimits = {}): OpcPackage {
  const max = { ...DEFAULT_LIMITS, ...limits };

  if (bytes.byteLength > max.maxArchiveBytes) {
    throw new OpcError(
      `archive is ${bytes.byteLength} bytes, over the ${max.maxArchiveBytes} byte limit`,
    );
  }
  if (bytes.byteLength < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new OpcError('not a ZIP archive: missing PK signature');
  }

  const entries = unzipSync(bytes);

  const parts = new Map<string, RawPart>();
  const order: string[] = [];
  let uncompressed = 0;
  let index = 0;

  for (const path of Object.keys(entries)) {
    const data = entries[path];
    if (data === undefined) continue;
    // Directory entries carry no content and are recreated implicitly on write.
    if (path.endsWith('/')) continue;

    uncompressed += data.byteLength;
    if (uncompressed > max.maxUncompressedBytes) {
      throw new OpcError(
        `uncompressed size exceeds the ${max.maxUncompressedBytes} byte limit; ` +
          'refusing to continue (possible zip bomb)',
      );
    }

    parts.set(path, { path, bytes: data, order: index });
    order.push(path);
    index++;
  }

  if (!parts.has(PART.contentTypes)) {
    throw new OpcError(`missing ${PART.contentTypes}: not a valid OPC package`);
  }

  return { parts, order, sourceBytes: bytes };
}

export function partText(pkg: OpcPackage, path: string): string | undefined {
  const part = pkg.parts.get(path);
  return part === undefined ? undefined : stripBom(strFromU8(part.bytes));
}

export function requirePartText(pkg: OpcPackage, path: string): string {
  const text = partText(pkg, path);
  if (text === undefined) throw new OpcError(`required part missing: ${path}`);
  return text;
}

/** A UTF-8 BOM is legal here and must not reach the XML scanner. */
const stripBom = (s: string): string => (s.charCodeAt(0) === 0xfeff ? s.slice(1) : s);

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

export interface WritePart {
  readonly path: string;
  readonly bytes: Uint8Array;
}

/**
 * Reassemble a package.
 *
 * Entries are emitted in `order` first, then anything new, so an exported file
 * lines up with its source. Media is stored rather than deflated because it is
 * already compressed and re-deflating costs time for no size gain.
 */
export function writeOpcPackage(
  partsToWrite: readonly WritePart[],
  order: readonly string[],
): Uint8Array {
  const byPath = new Map(partsToWrite.map((p) => [p.path, p] as const));
  const emitted = new Set<string>();
  const zipInput: Record<string, [Uint8Array, { level: 0 | 6 }]> = {};

  const add = (p: WritePart): void => {
    if (emitted.has(p.path)) return;
    emitted.add(p.path);
    zipInput[p.path] = [p.bytes, { level: isPrecompressed(p.path) ? 0 : 6 }];
  };

  for (const path of order) {
    const p = byPath.get(path);
    if (p !== undefined) add(p);
  }
  for (const p of partsToWrite) add(p);

  return zipSync(zipInput);
}

const PRECOMPRESSED = /\.(png|jpe?g|gif|zip|docx|xlsx|pptx|mp4|webp)$/i;
const isPrecompressed = (path: string): boolean => PRECOMPRESSED.test(path);

export const textToBytes = (s: string): Uint8Array => strToU8(s);

// ---------------------------------------------------------------------------
// Content types
// ---------------------------------------------------------------------------

export interface ContentTypeMap {
  /** extension (lowercased, no dot) -> content type */
  readonly defaults: Record<string, string>;
  /** absolute part name (leading slash) -> content type */
  readonly overrides: Record<string, string>;
}

export function parseContentTypes(xml: string): ContentTypeMap {
  const doc = scanXml(xml);
  const defaults: Record<string, string> = {};
  const overrides: Record<string, string> = {};

  for (const el of childElements(doc.root)) {
    if (el.local === 'Default') {
      const ext = attrValue(el, 'Extension');
      const type = attrValue(el, 'ContentType');
      if (ext !== undefined && type !== undefined) defaults[ext.toLowerCase()] = type;
    } else if (el.local === 'Override') {
      const name = attrValue(el, 'PartName');
      const type = attrValue(el, 'ContentType');
      if (name !== undefined && type !== undefined) overrides[name] = type;
    }
  }

  return { defaults, overrides };
}

/** Resolve a part's content type, override first then extension default. */
export function contentTypeFor(map: ContentTypeMap, path: string): string | undefined {
  const absolute = path.startsWith('/') ? path : `/${path}`;
  const override = map.overrides[absolute];
  if (override !== undefined) return override;
  const dot = path.lastIndexOf('.');
  if (dot === -1) return undefined;
  return map.defaults[path.slice(dot + 1).toLowerCase()];
}

// ---------------------------------------------------------------------------
// Relationships
// ---------------------------------------------------------------------------

export interface ParsedRelationship {
  readonly id: string;
  readonly type: string;
  readonly target: string;
  readonly targetMode: 'External' | 'Internal';
}

export function parseRelationships(xml: string): ParsedRelationship[] {
  const doc = scanXml(xml);
  const out: ParsedRelationship[] = [];

  for (const el of childElements(doc.root)) {
    if (el.local !== 'Relationship') continue;
    const id = attrValue(el, 'Id');
    const type = attrValue(el, 'Type');
    const target = attrValue(el, 'Target');
    if (id === undefined || type === undefined || target === undefined) continue;
    out.push({
      id,
      type,
      target,
      targetMode: attrValue(el, 'TargetMode') === 'External' ? 'External' : 'Internal',
    });
  }

  return out;
}

/** Path of the `_rels` part describing `partPath`. */
export function relsPathFor(partPath: string): string {
  const slash = partPath.lastIndexOf('/');
  const dir = slash === -1 ? '' : partPath.slice(0, slash + 1);
  const file = slash === -1 ? partPath : partPath.slice(slash + 1);
  return `${dir}_rels/${file}.rels`;
}

/** Invert `relsPathFor`: `word/_rels/document.xml.rels` -> `word/document.xml`. */
export function relsOwnerPath(relsPath: string): string {
  const marker = '_rels/';
  const i = relsPath.lastIndexOf(marker);
  if (i === -1 || !relsPath.endsWith('.rels')) return relsPath;
  const dir = relsPath.slice(0, i);
  const file = relsPath.slice(i + marker.length, -'.rels'.length);
  return `${dir}${file}`;
}

/**
 * Resolve a relationship target against the part that *owns* the relationship.
 *
 * `ownerPath` is the owning part, not the `.rels` file. Targets are relative to
 * the owning part's directory, so `media/image1.png` declared in
 * `word/_rels/document.xml.rels` — owned by `word/document.xml` — resolves to
 * `word/media/image1.png`. Passing the `.rels` path instead yields
 * `word/_rels/media/image1.png`, and every relationship in the package dangles.
 *
 * For the package-level `_rels/.rels`, the owner is the package root, so pass
 * the empty string.
 */
export function resolveTarget(ownerPath: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);

  const slash = ownerPath.lastIndexOf('/');
  const dir = slash === -1 ? '' : ownerPath.slice(0, slash + 1);

  const segments = `${dir}${target}`.split('/');
  const stack: string[] = [];
  for (const seg of segments) {
    if (seg === '.' || seg === '') continue;
    if (seg === '..') stack.pop();
    else stack.push(seg);
  }
  return stack.join('/');
}

/** The document part path, discovered via the package relationships. */
export function findDocumentPart(pkg: OpcPackage): string {
  const relsXml = partText(pkg, PART.rootRels);
  if (relsXml !== undefined) {
    const officeDoc =
      'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument';
    for (const rel of parseRelationships(relsXml)) {
      // The package root owns `_rels/.rels`, so targets resolve against '' —
      // not against the `_rels/` directory the file happens to live in.
      if (rel.type === officeDoc) return resolveTarget('', rel.target);
    }
  }
  if (pkg.parts.has(PART.document)) return PART.document;
  throw new OpcError('could not locate the main document part');
}

/** Root element of a part, scanned. Returns undefined when the part is absent. */
export function partRoot(pkg: OpcPackage, path: string): XmlElement | undefined {
  const text = partText(pkg, path);
  return text === undefined ? undefined : scanXml(text).root;
}
