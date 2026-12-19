/**
 * Carries an atom node's marks through a Y.Doc round trip (`PROJECT-PLAN.md`
 * Phase D, issue #23, promoted from the D1 spike's `atom-marks.ts`).
 *
 * y-prosemirror keeps marks on `Y.XmlText`. A ProseMirror leaf (atom) node
 * becomes a `Y.XmlElement`, which has no mark representation, so marks on an
 * atom are silently dropped crossing into and back out of a Y.Doc. Node
 * *attributes* survive intact — the D1 spike confirmed that, ids and all —
 * and found the drop corrupting 8 of 12 real corpus documents before any
 * editing took place. It is severe specifically in this schema because a
 * run's formatting (`w:rPr`) rides the `run` *mark*, not a node attribute
 * (`convert.ts`'s "bold is `w:rPr/w:b` on the run mark" convention): losing
 * marks from a `w:br` means the break is no longer inside a run, and
 * `<w:r><w:br/></w:r>` exports as an empty `<w:p/>`.
 *
 * The fix: before handing a document to Yjs, serialize each atom's marks
 * into the one attribute this schema gives every node (`ooxml`); after
 * reading the document back out, rebuild the marks from that and strip the
 * carrier. The Yjs representation never has to understand marks-on-leaves;
 * it only has to keep preserving an object it already preserves.
 *
 * The carrier lives *inside* `ooxml` rather than as a sibling attribute
 * because `schema.ts` declares exactly one attr per node (`ooxmlAttr`), and
 * ProseMirror discards attributes a node spec doesn't declare — a new
 * top-level attr would silently vanish, the same class of bug this fixes.
 * Its name, `__agmxAtomMarks`, is a deliberate choice (issue #23 asked for
 * one, not an accidental default carried over from the spike): it follows
 * this codebase's existing `__agmx` convention for "engine-internal marker,
 * not a real OOXML property" (`apps/studio/src/App.tsx`'s `window.__agmx`
 * debug hook is the same pattern) — implausible as a real OOXML property
 * name, so a leak into a saved document would be obvious rather than
 * something that quietly looks legitimate.
 *
 * **Known trade, carried forward rather than solved here:** marks travel as
 * one opaque blob per atom, so two clients concurrently reformatting the
 * *same* atom resolve last-write-wins over the whole mark set, not merged
 * per-mark. Unlikely to matter for a page break or a tab; worth stating as a
 * deliberate trade rather than leaving it an implicit surprise.
 */

import { Fragment, type Mark, type Node as PMNode, type Schema } from 'prosemirror-model';

const CARRIER = '__agmxAtomMarks';

interface SerialMark {
  readonly t: string;
  readonly a: Record<string, unknown>;
}

function mapTree(node: PMNode, fn: (n: PMNode) => PMNode): PMNode {
  if (node.isText || node.childCount === 0) return fn(node);
  const kids: PMNode[] = [];
  node.content.forEach((c) => kids.push(mapTree(c, fn)));
  return fn(node.copy(Fragment.fromArray(kids)));
}

/** Run immediately before handing a document to Yjs. */
export function stashAtomMarks(doc: PMNode): PMNode {
  return mapTree(doc, (n) => {
    // Text nodes are leaves too, but their marks ride on Y.XmlText and
    // survive unaided — stashing them would be pure overhead.
    if (n.isText || !n.isAtom || n.marks.length === 0) return n;

    const ooxml = (n.attrs['ooxml'] ?? {}) as Record<string, unknown>;
    const serial: SerialMark[] = n.marks.map((m) => ({ t: m.type.name, a: m.attrs }));
    return n.type.create({ ...n.attrs, ooxml: { ...ooxml, [CARRIER]: serial } }, n.content, n.marks);
  });
}

/**
 * Run immediately after reading a document back out of Yjs. Rebuilds a
 * node's marks entirely from the carrier, ignoring whatever marks (if any)
 * survived on the node itself — restoring must not depend on live marks
 * still being present, since the whole point is that Yjs may have dropped
 * them.
 */
export function restoreAtomMarks(doc: PMNode, schema: Schema): PMNode {
  return mapTree(doc, (n) => {
    const ooxml = n.attrs['ooxml'] as Record<string, unknown> | null | undefined;
    const serial = ooxml?.[CARRIER];
    if (!Array.isArray(serial)) return n;

    const rest: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(ooxml as Record<string, unknown>)) {
      if (k !== CARRIER) rest[k] = v;
    }

    const marks = (serial as SerialMark[]).map((s) => {
      const type = schema.marks[s.t];
      if (type === undefined) throw new Error(`unknown mark type restored from Yjs: ${s.t}`);
      return type.create(s.a);
    });

    return n.type.create({ ...n.attrs, ooxml: rest }, n.content, marks as Mark[]);
  });
}
