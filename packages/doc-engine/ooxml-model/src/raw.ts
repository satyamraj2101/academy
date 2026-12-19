/**
 * Opaque preservation — the mechanism that makes lossless round-trip achievable
 * without implementing the whole of OOXML.
 *
 * The requirement is that anything we cannot fully model still survives export
 * unchanged. Loss hides at four independent levels, and a design that only
 * handles one of them leaks at the other three:
 *
 *   L0  Package    Whole ZIP parts we do not model (customXml, vbaProject,
 *                  embeddings). Retained as bytes with their original entry
 *                  order and compression method.
 *   L1  Element    Unmodelled elements sitting among modelled siblings. Held as
 *                  `RawNode` *in document order*, because position is meaning.
 *   L2  Attribute  Unmodelled attributes on elements we do model. Held in an
 *                  `xattrs` bag and re-emitted after the known attributes.
 *   L3  Property   Unmodelled children of property containers (`w:pPr`,
 *                  `w:rPr`, `w:tblPr`, `w:sectPr`). Held as `rawProps`, order
 *                  preserved within the container.
 *
 * The distinction between L1 and L3 matters more than it looks. Property
 * containers have their own required child ordering in the schema, so their
 * unmodelled children cannot simply be appended to the parent's child list —
 * they have to come back inside the same container, in the same relative slot.
 */

/** A fragment of XML we did not model, re-emitted verbatim at its original position. */
export interface RawNode {
  readonly kind: 'raw';
  /**
   * Verbatim source text of the element, including its own start and end tags
   * and every descendant. Never re-serialised from a parsed form — that is the
   * point. What went in comes out.
   */
  readonly xml: string;
  /**
   * Qualified element name (`w:proofErr`, `mc:AlternateContent`). Diagnostics
   * and the import report only; export uses `xml` alone.
   */
  readonly name: string;
}

export const isRawNode = (n: { readonly kind: string }): n is RawNode => n.kind === 'raw';

export function rawNode(name: string, xml: string): RawNode {
  return { kind: 'raw', name, xml };
}

/**
 * Unmodelled attributes on a modelled element (L2), keyed by qualified name.
 *
 * Values are the raw attribute text with entity references already decoded;
 * the serialiser re-encodes on the way out.
 */
export type XAttrs = Readonly<Record<string, string>>;

/**
 * Namespace prefix bindings captured from the part's root element.
 *
 * Word tolerates being handed different prefixes for the same URIs, so this is
 * not strictly needed for the file to open. It is needed for the canonical
 * differ to be usable: without it, remapping `w:` to `ns0:` reports every single
 * element in the document as changed, the signal drowns, and the round-trip
 * suite stops being read — which is how these test suites die.
 */
export interface NamespaceMap {
  /** prefix -> URI. The default namespace, if any, is keyed by the empty string. */
  readonly bindings: Readonly<Record<string, string>>;
  /** `mc:Ignorable` attribute text, preserved verbatim. */
  readonly ignorable?: string;
}

/** Common fields carried by every modelled AST node. */
export interface NodeBase {
  /**
   * Stable identity. Survives import→export→re-import for an unchanged document
   * so collaborative edits and field bindings have something to anchor to, and
   * so the round-trip diff is not noise.
   */
  readonly id: string;
  /** L2 preservation. */
  readonly xattrs?: XAttrs;
  /**
   * Where this node came from in the source part, as `[start, end)`.
   *
   * This is what lets export stay lossless while still being editable. A node
   * whose subtree nobody touched is re-emitted by slicing these bytes out of the
   * original source — no attribute reordering, no entity respelling, no
   * self-closing-form decisions, because nothing is rebuilt. Only subtrees that
   * were actually edited get serialised from the model, so normalisation is
   * confined to exactly the region the user changed.
   *
   * Absent on nodes created by the editor, which have no source to slice.
   */
  readonly src?: readonly [number, number];
}

/** A property container that can hold unmodelled children (L3). */
export interface PropsBase {
  /** L3 preservation, order-preserved within the container. */
  readonly rawProps?: readonly RawNode[];
  /** L2 preservation for the container element itself. */
  readonly xattrs?: XAttrs;
}
