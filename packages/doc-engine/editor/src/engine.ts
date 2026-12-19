/**
 * The engine pipeline. Most of it is DOM-free — `@agmx/ooxml-parse` really
 * is pure JS plus `fflate`/`saxes`, runs anywhere, no server needed — but
 * `loadDocx` itself was browser-only, because it unconditionally computed
 * layout (`DomMeasurer`, a real browser dependency, no Node fallback) and
 * media object URLs as part of loading, not because parsing needed a DOM.
 *
 * `parseDocx`/`serializeDocx` are the genuinely DOM-free surface — parse a
 * `.docx` into blocks, resolve, re-serialize to bytes, no browser required.
 * That's the whole shape a server-side `generateDocument` call needs.
 * `loadDocx`/`saveDocx` stay exactly what they were: the full, browser-only,
 * layout-and-media-included surface `apps/studio`'s editor and Pages view
 * actually render against.
 */

import type { CommentExtended } from '@agmx/ooxml-parse';
import {
  createContext,
  findDocumentPart,
  importBody,
  partText,
  readOpcPackage,
  relsPathFor,
  parseRelationships,
  scanXml,
  importStyles,
  importNumbering,
  importSettings,
  importComments,
  importCommentsExtended,
  importFootnotes,
  importEndnotes,
  resolveMedia,
  resolveHeadersFooters,
  resolveCharts,
  resolveDiagrams,
  writeOpcPackage,
  textToBytes,
  type OpcPackage,
  pickHeaderFooter,
  PART,
  type XmlElement,
} from '@agmx/ooxml-parse';
import {
  emitBodyXml,
  applyEdits,
  firstBodyText,
  replaceText,
  planCommentParts,
  planNumberingPart,
  ensureRelationship,
  REL_TYPE,
  type CommentExtendedLike,
} from '@agmx/ooxml-serialize';
import { importSectPr } from '@agmx/ooxml-parse';
import {
  computeListLabels,
  type BlockNode,
  type ChartModel,
  type Comment,
  type DiagramModel,
  type Endnote,
  type Footnote,
  type HeaderFooterPart,
  type Body,
  type ListLabel,
  type NumberingRegistry,
  type ResolveContext,
  type SectionProperties,
  type StyleRegistry,
} from '@agmx/ooxml-model';
import { paginate, resolveSectionBands, splitSections, type LayoutResult } from '@agmx/layout';
import { canonicalize, classifyAll, diffTrees, summarize } from '@agmx/fidelity';
import { DomMeasurer } from '@agmx/layout-dom';

export interface ImportReport {
  readonly fileName: string;
  readonly byteLength: number;
  readonly partCount: number;
  readonly documentPart: string;
  readonly nodeCount: number;
  /** Element name -> times preserved opaquely. The Tier C surface, made visible. */
  readonly preserved: ReadonlyArray<readonly [string, number]>;
  readonly preservedTotal: number;
  readonly relationshipCount: number;
  readonly styleCount: number;
  readonly mediaCount: number;
  readonly headerFooterCount: number;
  readonly listDefinitionCount: number;
  readonly numberedParagraphs: number;
  readonly warnings: readonly string[];
  readonly timings: {
    readonly unzipMs: number;
    readonly scanMs: number;
    readonly importMs: number;
    /** Styles, numbering, media blobs, header bodies. */
    readonly partsMs: number;
    readonly layoutMs: number;
  };
}

/**
 * Everything `serializeDocx` actually reads off a loaded document — parsing
 * only, no layout and no media. Exists as its own type (rather than callers
 * depending on the full `LoadedDocument` and getting away with it by
 * accident) because `parseDocx` below is the DOM-free half of `loadDocx`,
 * and the split is only real if what it returns is declared as not
 * including the two fields that made the whole thing DOM-dependent in the
 * first place.
 */
export interface DocxCore {
  readonly body: Body;
  /**
   * The document part's original text. Kept so an edit can be exported down the
   * production path — source-slicing needs the bytes it is slicing from.
   */
  readonly xml: string;
  /** The package as it arrived, so a save can rewrite one part and copy the rest. */
  readonly pkg: OpcPackage;
  /** Where `w:body` sits inside `document.xml`, for splicing a new one in. */
  readonly bodySpan: readonly [number, number];
  readonly documentPart: string;
  /** Every comment in `word/comments.xml`, in document order. */
  readonly comments: readonly Comment[];
  /** `commentsExtended.xml`: resolved state and reply threading. */
  readonly commentsExtended: readonly CommentExtended[];
  /** Every footnote in `word/footnotes.xml`, in document order — includes Word's own separator entries. */
  readonly footnotes: readonly Footnote[];
  /** Every endnote in `word/endnotes.xml`, in document order — includes Word's own separator entries. */
  readonly endnotes: readonly Endnote[];
  readonly section: SectionProperties | undefined;
  readonly resolve: ResolveContext;
  readonly listLabels: ReadonlyMap<string, ListLabel>;
  /** Relationship id -> imported header or footer body. */
  readonly headersFooters: ReadonlyMap<string, HeaderFooterPart>;
  /** `w:evenAndOddHeaders`, which is a document-level switch. */
  readonly evenAndOddHeaders: boolean;
  /** Relationship id (`DrawingContent.chartRelId`) -> parsed chart. */
  readonly charts: ReadonlyMap<string, ChartModel>;
  /** Relationship id (`DrawingContent.diagramDataRelId`) -> parsed SmartArt fallback. */
  readonly diagrams: ReadonlyMap<string, DiagramModel>;
}

export interface LoadedDocument extends DocxCore {
  /** Relationship id -> object URL for an image in the package. Browser-only — see `parseDocx`. */
  readonly media: ReadonlyMap<string, string>;
  /** Browser-only — see `parseDocx`. */
  readonly layout: LayoutResult;
  readonly report: ImportReport;
  /** Round-trip check run in the tab: does the body re-emit byte-identically? */
  readonly sliceExact: boolean;
  /**
   * Regressions when the body is rebuilt from the model alone with no source.
   * Zero means the AST genuinely holds the document. -1 means the check threw.
   */
  readonly strictGaps: number;
}

const now = (): number => performance.now();

/**
 * Write the document back out as a `.docx`.
 *
 * Everything this engine guarantees is about the saved file, and until now
 * nothing could produce one — you could open a contract, redline it, accept and
 * reject changes, and then not get it back. This is the other end of the pipe.
 *
 * One part is rewritten and the rest of the archive is copied byte for byte,
 * including the parts this engine does not model at all. Inside `document.xml`
 * only `w:body` is replaced, so the prolog, the root element and its dozen
 * namespace declarations survive untouched — the same discipline `comments.xml`
 * needed, for the same reason.
 *
 * The body's own source span is dropped **only when there are edits**. It covers
 * the whole body, so leaving it in place would slice the original straight back
 * over the changes — the failure `invalidateSrc` exists to prevent, one level
 * up. Dropping it unconditionally is the opposite mistake and just as wrong:
 * it forces a full rebuild, and saving an untouched document then returns
 * something equivalent but not identical. Both directions were tried; a file
 * that changes by 55 bytes for doing nothing is a file whose diffs cannot be
 * trusted to mean anything.
 */
export interface SaveOptions {
  /** Comments to write. Defaults to the ones the document arrived with. */
  readonly comments?: readonly Comment[];
  /** Resolved state and threading. Defaults to what arrived. */
  readonly commentsExtended?: readonly CommentExtendedLike[];
  /**
   * A numbering registry that has been authored into — a new list definition,
   * a restart override.
   *
   * **Omit it to leave `numbering.xml` alone**, and that default is deliberate.
   * The part round-trips byte-identically through `emitNumberingXml`, so
   * rewriting it unconditionally would be safe in principle; but "safe in
   * principle" is not the promise. The promise is that a part nobody touched is
   * copied through as the bytes that arrived, and the only way to keep that
   * exactly is not to go near it. Passing this says the registry changed.
   */
  readonly numbering?: NumberingRegistry;
}

/**
 * The byte-producing core of `saveDocx`, split out so a caller that does not
 * want a browser `Blob` — `@agmx/embed`'s `generateDocument`, which takes a
 * `serialize: (blocks) => Uint8Array` — can get the same bytes directly.
 * `writeOpcPackage` already returns `Uint8Array`; `saveDocx` below wraps
 * this in a `Blob` and is otherwise unchanged — same logic, same behavior,
 * one fewer allocation for a caller that doesn't need the wrapper.
 *
 * Takes `DocxCore`, not `LoadedDocument` — this function only ever reads
 * parsing output, never `layout` or `media`, and typing it against the
 * narrower shape is what makes it actually callable from `parseDocx`'s
 * output server-side, not just from `loadDocx`'s in a browser. A full
 * `LoadedDocument` still satisfies `DocxCore` structurally, so every
 * existing caller is unaffected.
 */
export function serializeDocx(
  doc: DocxCore,
  blocks?: readonly BlockNode[],
  options: SaveOptions = {},
): Uint8Array {
  const relsPath = relsPathFor(doc.documentPart);
  const dir = doc.documentPart.slice(0, doc.documentPart.lastIndexOf('/') + 1);

  const plan = planCommentParts({
    comments: options.comments ?? doc.comments,
    commentsExtended: options.commentsExtended ?? doc.commentsExtended,
    ...(partText(doc.pkg, PART.comments) === undefined
      ? {}
      : { commentsSource: partText(doc.pkg, PART.comments) as string }),
    ...(partText(doc.pkg, PART.commentsExtended) === undefined
      ? {}
      : { commentsExtendedSource: partText(doc.pkg, PART.commentsExtended) as string }),
    ...(partText(doc.pkg, PART.contentTypes) === undefined
      ? {}
      : { contentTypesXml: partText(doc.pkg, PART.contentTypes) as string }),
    ...(partText(doc.pkg, relsPath) === undefined
      ? {}
      : { relsXml: partText(doc.pkg, relsPath) as string }),
    commentsPath: PART.comments,
    commentsExtendedPath: PART.commentsExtended,
    relativeTo: (path) => (path.startsWith(dir) ? path.slice(dir.length) : `/${path}`),
  });

  let nextBlocks = blocks;
  // Track the rels XML separately so we can mutate it across hyperlinks;
  // plan.relsXml is read-only.
  let currentRelsXml: string | undefined = plan.relsXml;
  if (nextBlocks !== undefined) {
    let rewrittenBlocks = false;
    const finalBlocks = nextBlocks.map((block) => {
      let blockRewritten = false;
      const walk = (node: any): any => {
        if (!node.content) return node;
        let newContent = false;
        const out = node.content.map((child: any) => {
          if (child.type?.name === 'text') {
            const hl = child.marks?.find((m: any) => m.type.name === 'hyperlink');
            if (hl && hl.attrs?.ooxml?.hyperlink?.id && !hl.attrs.ooxml.hyperlink.id.startsWith('rId')) {
              if (currentRelsXml !== undefined) {
                const url = hl.attrs.ooxml.hyperlink.id;
                // EnsuredRelationship returns { xml, relId, added }
                const ensured = ensureRelationship(currentRelsXml, url, REL_TYPE.hyperlink, { external: true });
                currentRelsXml = ensured.xml;

                const newMarks = child.marks.map((m: any) => {
                  if (m === hl) {
                    return m.type.create({ ooxml: { hyperlink: { id: ensured.relId } } });
                  }
                  return m;
                });
                newContent = true;
                return child.type.schema.text(child.text, newMarks);
              }
            }
          }
          const wChild = walk(child);
          if (wChild !== child) newContent = true;
          return wChild;
        });
        if (newContent) {
          blockRewritten = true;

          return node.type.create(node.attrs, out, node.marks);
        }
        return node;
      };
      const res = walk(block);
      if (blockRewritten) rewrittenBlocks = true;
      return res;
    });
    if (rewrittenBlocks) nextBlocks = finalBlocks;
  }

  const { src: bodySrc, ...bodyShell } = doc.body as typeof doc.body & {
    src?: readonly [number, number];
  };
  const body = emitBodyXml(
    (nextBlocks === undefined
      ? { ...bodyShell, ...(bodySrc === undefined ? {} : { src: bodySrc }) }
      : { ...bodyShell, children: nextBlocks }) as typeof doc.body,
    { source: doc.xml, preferSource: true },
  );

  const documentXml =
    doc.xml.slice(0, doc.bodySpan[0]) + body + doc.xml.slice(doc.bodySpan[1]);


  /*
   * Numbering, only when a list was actually authored.
   *
   * Chained after the comment plan rather than run beside it, because both add
   * relationships and both need to see what the other added — two planners each
   * starting from the *original* rels would allocate the same `rId` and the
   * second would silently overwrite the first. The same reasoning as threading
   * `currentRelsXml` through the hyperlink pass above.
   */
  const numberingPlan =
    options.numbering === undefined
      ? undefined
      : planNumberingPart({
          registry: options.numbering,
          ...(partText(doc.pkg, PART.numbering) === undefined
            ? {}
            : { numberingSource: partText(doc.pkg, PART.numbering) as string }),
          ...(plan.contentTypesXml ?? partText(doc.pkg, PART.contentTypes)) === undefined
            ? {}
            : {
                contentTypesXml: (plan.contentTypesXml ??
                  partText(doc.pkg, PART.contentTypes)) as string,
              },
          ...(currentRelsXml === undefined ? {} : { relsXml: currentRelsXml }),
          numberingPath: PART.numbering,
          relativeTo: (path) => (path.startsWith(dir) ? path.slice(dir.length) : `/${path}`),
        });

  if (numberingPlan?.relsXml !== undefined) currentRelsXml = numberingPlan.relsXml;

  // Parts this save rewrites or creates, by path. Everything else is copied
  // through byte-for-byte, which is what keeps an untouched document identical.
  const rewritten = new Map<string, string>([
    [doc.documentPart, documentXml],
    ...plan.parts,
    ...(numberingPlan?.parts ?? []),
  ]);
  const contentTypesXml = numberingPlan?.contentTypesXml ?? plan.contentTypesXml;
  if (contentTypesXml !== undefined) rewritten.set(PART.contentTypes, contentTypesXml);
  if (currentRelsXml !== undefined) rewritten.set(relsPath, currentRelsXml);

  // Original order first, then anything newly created, which is where
  // `writeOpcPackage` puts parts it was not given an order for anyway.
  const paths = [
    ...doc.pkg.order,
    ...[...rewritten.keys()].filter((p) => !doc.pkg.order.includes(p)),
  ];
  const parts = paths.map((path) => {
    const text = rewritten.get(path);
    if (text !== undefined) return { path, bytes: textToBytes(text) };
    return { path, bytes: doc.pkg.parts.get(path)?.bytes ?? new Uint8Array(0) };
  });

  return writeOpcPackage(parts, paths);
}

/** Same document, wrapped as a `Blob` for the browser download path — see `serializeDocx`. */
export function saveDocx(
  doc: LoadedDocument,
  blocks?: readonly BlockNode[],
  options: SaveOptions = {},
): Blob {
  return new Blob([serializeDocx(doc, blocks, options) as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

/**
 * Lay the document out again over edited content.
 *
 * Editing and previewing were two views of two different documents: the editor
 * changed its own copy while the preview kept rendering the blocks that came
 * off disk, so typing something and switching back showed no change at all.
 * This is what closes that gap.
 *
 * Everything derived from the body has to be derived again, not reused. List
 * labels renumber when a numbered paragraph is added or removed, and section
 * bands move when a section break does — carrying either over from the load
 * would show the new text under the old numbering.
 *
 * `measurer` is optional and defaults to a fresh, disposed-after-one-use
 * `DomMeasurer` — the original behavior, unchanged for any caller that
 * doesn't pass one. A caller that holds one document open across many calls
 * (the editor, across a typing session) should pass its own, held across
 * those calls: `DomMeasurer`'s per-paragraph measurement cache is scoped to
 * the instance, not the call, and it only pays off across calls that share
 * one. Measured (`tools/pagination-bench`, `FIDELITY-ROADMAP.md` §6): on the
 * 969 KB reference contract this issue's `HANDOFF.md` §7.43 named "not
 * viable" per keystroke, a fresh measurer costs ~4000ms; a persisted one
 * across repeated edits costs ~27ms median — the whole-document,
 * synchronous cost this doc comment used to describe as disqualifying was
 * real, but was mostly the discarded cache, not the packing algorithm
 * itself. §7.43's actual concern — dirty-range tracking bolted onto the
 * fragile layout algorithm — is untouched here: this changes nothing about
 * how `paginate()` computes breaks, only how long a measurement is kept.
 */
export function repaginate(
  doc: LoadedDocument,
  blocks: readonly BlockNode[],
  measurer?: DomMeasurer,
): LayoutResult {
  const ownsMeasurer = measurer === undefined;
  const activeMeasurer = measurer ?? new DomMeasurer();
  try {
    const bands = resolveSectionBands(splitSections(blocks, doc.section));
    return paginate(blocks, doc.section, activeMeasurer, {
      resolve: doc.resolve,
      listLabels: computeListLabels(
        blocks,
        doc.resolve.numbering ?? { abstractNums: {}, nums: {} },
        doc.resolve.styles,
      ),
      headerFooterFor: (documentSection, pageIndexInSection) => {
        const band = bands[documentSection.index];
        const opts = {
          pageIndex: pageIndexInSection,
          titlePage: band?.titlePage === true,
          evenAndOddHeaders: doc.evenAndOddHeaders,
        };
        const lookup = (relId: string): HeaderFooterPart | undefined => doc.headersFooters.get(relId);
        const header = pickHeaderFooter(band?.headerRefs, lookup, opts);
        const footer = pickHeaderFooter(band?.footerRefs, lookup, opts);
        return {
          ...(header === undefined ? {} : { header: header.children }),
          ...(footer === undefined ? {} : { footer: footer.children }),
        };
      },
    });
  } finally {
    // The measurer owns an offscreen host in the document; leaving one
    // behind per re-layout would leak a node on every trip to the preview.
    // Only true for a measurer this call constructed itself — an
    // externally-supplied one is the caller's to keep reusing, and
    // disposing it here would tear down its cache and host after one use,
    // defeating the entire point of passing it in.
    if (ownsMeasurer) activeMeasurer.dispose();
  }
}

/** List labels for edited content, recomputed against the same numbering. */
export function relabel(doc: LoadedDocument, blocks: readonly BlockNode[]): ReadonlyMap<string, ListLabel> {
  return computeListLabels(
    blocks,
    doc.resolve.numbering ?? { abstractNums: {}, nums: {} },
    doc.resolve.styles,
  );
}

/**
 * Everything `parseDocx`/`loadDocx` share, plus the raw parsing internals
 * (`ctx`, `scanned`, `bodyEl`) only `loadDocx` needs afterward, to build its
 * `ImportReport` and run the fidelity checks — neither of which a server
 * caller wants. Not part of the public surface; `parseDocxCore` exists so
 * the two exported functions do this work exactly once between them,
 * rather than `loadDocx` re-parsing what `parseDocx` already parsed.
 */
function parseDocxCore(bytes: Uint8Array): DocxCore & {
  readonly ctx: ReturnType<typeof createContext>;
  readonly scanned: ReturnType<typeof scanXml>;
  readonly bodyEl: XmlElement;
  readonly styles: StyleRegistry;
  readonly numbering: NumberingRegistry;
  /** Only `loadDocx`'s `ImportReport.timings` reads these — see there. */
  readonly unzipMs: number;
  readonly scanMs: number;
  readonly importMs: number;
  readonly partsMs: number;
} {
  const t0 = now();
  const pkg = readOpcPackage(bytes);
  const documentPart = findDocumentPart(pkg);
  const xml = partText(pkg, documentPart);
  if (xml === undefined) throw new Error(`document part ${documentPart} is unreadable`);
  const t1 = now();

  const scanned = scanXml(xml);
  const bodyEl = scanned.root.children.find(
    (c): c is XmlElement => c.type === 'element' && c.local === 'body',
  );
  if (bodyEl === undefined) throw new Error('document has no w:body');
  const t2 = now();

  const ctx = createContext(scanned);
  const body = importBody(ctx, bodyEl);
  const t3 = now();

  // The trailing sectPr carries page geometry. Without it every document would
  // paginate at the US Letter default and the preview would be quietly wrong
  // for every A4 contract, which is most of them outside the US.
  const sectPrEl = bodyEl.children.find(
    (c): c is XmlElement => c.type === 'element' && c.local === 'sectPr',
  );
  const section =
    body.sectPr ?? (sectPrEl === undefined ? undefined : importSectPr(ctx, sectPrEl));

  // styles.xml and numbering.xml carry most of what the document looks like.
  // The body only says "this is a Heading2 in list 7 at depth 1"; without these
  // a well-authored contract renders as undifferentiated prose, because its
  // formatting is all in styles and almost none of it is direct.
  const stylesXml = partText(pkg, PART.styles);
  const numberingXml = partText(pkg, PART.numbering);

  const styles: StyleRegistry =
    stylesXml === undefined ? { docDefaults: {}, styles: {} } : importStyles(stylesXml);
  const numbering: NumberingRegistry =
    numberingXml === undefined
      ? { abstractNums: {}, nums: {} }
      : importNumbering(numberingXml);

  const settingsXml = partText(pkg, PART.settings);
  const settings = settingsXml === undefined ? {} : importSettings(settingsXml);

  const resolve: ResolveContext = { styles, numbering };
  const listLabels = computeListLabels(body.children, numbering, styles);
  const headersFooters = resolveHeadersFooters(pkg, documentPart);
  const charts = resolveCharts(pkg, documentPart);
  const diagrams = resolveDiagrams(pkg, documentPart);

  const commentsXml = partText(pkg, PART.comments);
  const comments = commentsXml === undefined ? [] : importComments(commentsXml);
  const commentsExXml = partText(pkg, PART.commentsExtended);
  const commentsExtended = commentsExXml === undefined ? [] : importCommentsExtended(commentsExXml);
  const footnotesXml = partText(pkg, PART.footnotes);
  const footnotes = footnotesXml === undefined ? [] : importFootnotes(footnotesXml);
  const endnotesXml = partText(pkg, PART.endnotes);
  const endnotes = endnotesXml === undefined ? [] : importEndnotes(endnotesXml);
  const t4 = now();

  return {
    body,
    xml,
    pkg,
    bodySpan: [bodyEl.span[0], bodyEl.span[1]] as const,
    documentPart,
    comments,
    commentsExtended,
    footnotes,
    endnotes,
    section,
    resolve,
    listLabels,
    headersFooters,
    charts,
    diagrams,
    evenAndOddHeaders: settings.evenAndOddHeaders === true,
    ctx,
    scanned,
    bodyEl,
    styles,
    numbering,
    unzipMs: t1 - t0,
    scanMs: t2 - t1,
    importMs: t3 - t2,
    // Styles/numbering/settings/headers-footers/comments parsing. `loadDocx`
    // adds its own media-resolution time on top of this for the report's
    // `partsMs` — this bucket's meaning is "everything parts-related that
    // doesn't need a DOM", not the literal full original span.
    partsMs: t4 - t3,
  } as const;
}

/**
 * Parse a `.docx` into everything `serializeDocx`/`generateDocument` need —
 * no layout, no media, no DOM. This is the half of `loadDocx` a NestJS
 * process can actually call: `@agmx/ooxml-parse`'s own parsing is pure JS
 * plus `fflate`/`saxes`, but `loadDocx` itself was never callable
 * server-side, because it unconditionally ran `DomMeasurer`-based
 * pagination and `URL.createObjectURL` media resolution as part of loading
 * — both real, unavoidable browser APIs with no Node equivalent. Neither
 * is needed to generate a document: pagination is Word's job when the file
 * is opened, and media resolution exists to hand the *browser* renderer
 * something to point an `<img>` at, which a byte-in/byte-out generation
 * call never renders anywhere.
 *
 * `apps/studio`'s `loadDocx` still returns the full `LoadedDocument` (media
 * and layout included) and is unchanged — this is a genuinely new, smaller
 * function alongside it, not a replacement.
 */
export function parseDocx(bytes: Uint8Array): DocxCore {
  const {
    ctx: _ctx,
    scanned: _scanned,
    bodyEl: _bodyEl,
    styles: _styles,
    numbering: _numbering,
    unzipMs: _unzipMs,
    scanMs: _scanMs,
    importMs: _importMs,
    partsMs: _partsMs,
    ...core
  } = parseDocxCore(bytes);
  return core;
}

export function loadDocx(fileName: string, bytes: Uint8Array): LoadedDocument {
  const core = parseDocxCore(bytes);
  const { ctx, scanned, bodyEl, styles, numbering } = core;
  const {
    body,
    xml,
    pkg,
    documentPart,
    section,
    resolve,
    listLabels,
    headersFooters,
    comments,
    commentsExtended,
    footnotes,
    endnotes,
    charts,
    diagrams,
    evenAndOddHeaders,
  } = core;

  // Images and header/footer bodies are reached through relationship ids, never
  // by filename. Object URLs are revoked when the next document loads.
  const tParts0 = now();
  const mediaParts = resolveMedia(pkg, documentPart);
  const media = new Map<string, string>();
  for (const [relId, m] of mediaParts) {
    media.set(
      relId,
      URL.createObjectURL(new Blob([m.bytes as BlobPart], { type: m.contentType })),
    );
  }
  const t4 = now();

  const measurer = new DomMeasurer();

  // The header and footer in force decide where the body text can start: a
  // header taller than the band `w:pgMar/@w:header` leaves it pushes the text
  // down rather than overlapping it. Resolved here, with the same section
  // inheritance and title/even-odd rules the renderer uses, so the paginator
  // and the paint agree on where the text area begins.
  const sectionsForBands = splitSections(body.children, section);
  const bands = resolveSectionBands(sectionsForBands);

  const layout = paginate(body.children, section, measurer, {
    resolve,
    listLabels,
    headerFooterFor: (documentSection, pageIndexInSection) => {
      const band = bands[documentSection.index];
      const opts = {
        pageIndex: pageIndexInSection,
        titlePage: band?.titlePage === true,
        evenAndOddHeaders,
      };
      const lookup = (relId: string) => headersFooters.get(relId);
      const header = pickHeaderFooter(band?.headerRefs, lookup, opts);
      const footer = pickHeaderFooter(band?.footerRefs, lookup, opts);
      return {
        ...(header === undefined ? {} : { header: header.children }),
        ...(footer === undefined ? {} : { footer: footer.children }),
      };
    },
  });
  const t5 = now();

  // Fidelity checks, run live so the preview cannot claim more than it earns.
  const sourceBody = xml.slice(bodyEl.span[0], bodyEl.span[1]);
  const sliceExact = emitBodyXml(body, { source: xml, preferSource: true }) === sourceBody;

  // Uses the same canonical differ as CI, not a lookalike. An earlier version
  // of this check collapsed whitespace by hand and reported failures on files
  // the real differ passed clean — a fidelity light that lies gets believed.
  let strictGaps = -1;
  try {
    const rebuilt = emitBodyXml(body, { preferSource: false });
    const ns = scanned.root.attrs
      .filter((a) => a.prefix === 'xmlns' || a.name === 'xmlns')
      .map((a) => `${a.name}="${a.rawValue}"`)
      .join(' ');
    const wrap = (inner: string): string => `<w:document ${ns}>${inner}</w:document>`;
    strictGaps = summarize(
      classifyAll(diffTrees(canonicalize(wrap(sourceBody)), canonicalize(wrap(rebuilt)))),
    ).regressions;
  } catch {
    strictGaps = -1;
  }

  const relsXml = partText(pkg, relsPathFor(documentPart));
  const relationshipCount = relsXml === undefined ? 0 : parseRelationships(relsXml).length;

  return {
    body,
    xml,
    pkg,
    bodySpan: [bodyEl.span[0], bodyEl.span[1]] as const,
    documentPart,
    comments,
    commentsExtended,
    footnotes,
    endnotes,
    section,
    resolve,
    listLabels,
    media,
    headersFooters,
    charts,
    diagrams,
    evenAndOddHeaders,
    layout,
    sliceExact,
    strictGaps,
    report: {
      fileName,
      byteLength: bytes.byteLength,
      partCount: pkg.order.length,
      documentPart,
      nodeCount: ctx.ids.issued,
      preserved: [...ctx.preserved.entries()].sort((a, b) => b[1] - a[1]),
      preservedTotal: [...ctx.preserved.values()].reduce((a, b) => a + b, 0),
      relationshipCount,
      styleCount: Object.keys(styles.styles).length,
      mediaCount: media.size,
      headerFooterCount: headersFooters.size,
      listDefinitionCount: Object.keys(numbering.nums).length,
      numberedParagraphs: listLabels.size,
      warnings: ctx.warnings.map((w) => `${w.code}: ${w.message}`),
      timings: {
        unzipMs: core.unzipMs,
        scanMs: core.scanMs,
        importMs: core.importMs,
        // parseDocxCore's own parts-parsing plus this function's media
        // resolution — see parseDocxCore's `partsMs` doc comment.
        partsMs: core.partsMs + (t4 - tParts0),
        layoutMs: t5 - t4,
      },
    },
  };
}

/** Round-trip a single-character edit and hand back the exported bytes. */
export function exportWithSentinelEdit(bytes: Uint8Array): { blob: Blob; changed: string } | null {
  const pkg = readOpcPackage(bytes);
  const documentPart = findDocumentPart(pkg);
  const xml = partText(pkg, documentPart);
  if (xml === undefined) return null;

  const scanned = scanXml(xml);
  const target = firstBodyText(scanned.root);
  if (target === null) return null;

  const edited = applyEdits(scanned, [
    replaceText(target.text, `${target.text.text} [EDITED IN STUDIO]`),
  ]);

  return {
    blob: new Blob([edited], { type: 'text/xml' }),
    changed: `${target.text.text} [EDITED IN STUDIO]`,
  };
}

/**
 * Release object URLs for a document we are replacing.
 *
 * Without this every file opened in a session leaks its images for as long as
 * the tab lives, which on the corpus is tens of megabytes after a few switches.
 */
export function releaseDocument(doc: LoadedDocument | null): void {
  if (doc === null) return;
  for (const url of doc.media.values()) URL.revokeObjectURL(url);
}
