/**
 * Direct unit tests for `stashAtomMarks`/`restoreAtomMarks` (issue #23) —
 * distinct from the D1 spike's coverage, which only exercised this end to
 * end through a real corpus file and a real `y-prosemirror` round trip.
 * These test the pure PM-tree transform itself, with no Yjs dependency at
 * all (this package doesn't have one), by simulating what a Yjs round trip
 * does to an atom: attributes survive, marks vanish.
 */

import { describe, expect, it } from 'vitest';
import { Fragment, type Node as PMNode } from 'prosemirror-model';
import { restoreAtomMarks, stashAtomMarks } from './atom-marks.js';
import { schema } from './schema.js';

const boldRun = schema.marks['run']!.create({ ooxml: { rPr: { bold: { value: true } } } });
const tracked = schema.marks['ins']!.create({ ooxml: { author: 'Reviewer', date: '2026-08-02' } });

/** What Yjs actually does to an atom: attrs (and thus the carrier) survive, live marks don't. */
function dropMarks(node: PMNode): PMNode {
  return node.type.create(node.attrs, node.content, []);
}

describe('stashAtomMarks', () => {
  it('leaves an atom with no marks completely untouched', () => {
    const tab = schema.node('tab');
    const doc = schema.node('doc', null, [schema.node('paragraph', null, [tab])]);
    const stashed = stashAtomMarks(doc);
    expect(stashed.toJSON()).toEqual(doc.toJSON());
  });

  it('leaves a text node untouched even though it carries marks — text marks ride Y.XmlText unaided', () => {
    const text = schema.text('Hello', [boldRun]);
    const doc = schema.node('doc', null, [schema.node('paragraph', null, [text])]);
    const stashed = stashAtomMarks(doc);
    expect(stashed.toJSON()).toEqual(doc.toJSON());
  });

  it('stashes an atom\'s marks into the ooxml carrier attribute', () => {
    const tab = schema.node('tab', null, [], [boldRun, tracked]);
    const doc = schema.node('doc', null, [schema.node('paragraph', null, [tab])]);
    const stashed = stashAtomMarks(doc);
    const stashedTab = stashed.child(0).child(0);
    const ooxml = stashedTab.attrs['ooxml'] as Record<string, unknown>;
    // ProseMirror stores marks in the schema's canonical rank order (MARK_ORDER:
    // 'ins' before 'run'), not creation/insertion order — asserted here, not assumed.
    expect(stashedTab.marks.map((m) => m.type.name)).toEqual(['ins', 'run']);
    expect(ooxml['__agmxAtomMarks']).toEqual([
      { t: 'ins', a: { ooxml: { author: 'Reviewer', date: '2026-08-02' } } },
      { t: 'run', a: { ooxml: { rPr: { bold: { value: true } } } } },
    ]);
  });

  it('reaches an atom nested inside a structural node (contentControlBlock > paragraph > atom)', () => {
    const tab = schema.node('tab', null, [], [boldRun]);
    const region = schema.node('contentControlBlock', { ooxml: { id: 'sdt1', children: [] } }, [
      schema.node('paragraph', null, [tab]),
    ]);
    const doc = schema.node('doc', null, [region]);
    const stashed = stashAtomMarks(doc);
    const nestedTab = stashed.child(0).child(0).child(0);
    const ooxml = nestedTab.attrs['ooxml'] as Record<string, unknown>;
    expect(ooxml['__agmxAtomMarks']).toEqual([{ t: 'run', a: { ooxml: { rPr: { bold: { value: true } } } } }]);
  });
});

describe('restoreAtomMarks', () => {
  it('rebuilds an atom\'s marks from the carrier after they are dropped, and removes the carrier', () => {
    const tab = schema.node('tab', null, [], [boldRun, tracked]);
    const doc = schema.node('doc', null, [schema.node('paragraph', null, [tab])]);

    const afterYjs = dropMarks(stashAtomMarks(doc).child(0).child(0));
    expect(afterYjs.marks).toHaveLength(0); // confirms the simulation actually dropped them

    const rebuilt = schema.node('doc', null, [schema.node('paragraph', null, [afterYjs])]);
    const restored = restoreAtomMarks(rebuilt, schema);
    const restoredTab = restored.child(0).child(0);

    expect(restoredTab.marks.map((m) => m.type.name)).toEqual(['ins', 'run']);
    expect(restoredTab.marks[0]!.attrs).toEqual({ ooxml: { author: 'Reviewer', date: '2026-08-02' } });
    expect(restoredTab.marks[1]!.attrs).toEqual({ ooxml: { rPr: { bold: { value: true } } } });
    expect((restoredTab.attrs['ooxml'] as Record<string, unknown>)['__agmxAtomMarks']).toBeUndefined();
  });

  it('is a no-op on a node with no carrier', () => {
    const tab = schema.node('tab');
    const doc = schema.node('doc', null, [schema.node('paragraph', null, [tab])]);
    expect(restoreAtomMarks(doc, schema).toJSON()).toEqual(doc.toJSON());
  });

  it('leaves a text node untouched — it never had a carrier to restore from', () => {
    const text = schema.text('Hello', [boldRun]);
    const doc = schema.node('doc', null, [schema.node('paragraph', null, [text])]);
    expect(restoreAtomMarks(doc, schema).toJSON()).toEqual(doc.toJSON());
  });

  it('throws on an unknown mark type restored from Yjs, rather than silently dropping it', () => {
    const tab = schema.node('tab', { ooxml: { __agmxAtomMarks: [{ t: 'not-a-real-mark', a: {} }] } });
    const doc = schema.node('doc', null, [schema.node('paragraph', null, [tab])]);
    expect(() => restoreAtomMarks(doc, schema)).toThrow(/unknown mark type/);
  });

  it('preserves marks and attrs exactly across a full stash -> drop -> restore round trip for multiple atoms', () => {
    const tab1 = schema.node('tab', null, [], [boldRun]);
    const tab2 = schema.node('tab', null, [], [tracked]);
    const doc = schema.node('doc', null, [schema.node('paragraph', null, [tab1, tab2])]);

    const stashed = stashAtomMarks(doc);
    const paraStashed = stashed.child(0);
    const droppedChildren: PMNode[] = [];
    paraStashed.content.forEach((c) => droppedChildren.push(dropMarks(c)));
    const paraAfterYjs = paraStashed.copy(Fragment.fromArray(droppedChildren));
    const docAfterYjs = doc.type.create(doc.attrs, [paraAfterYjs]);

    const restored = restoreAtomMarks(docAfterYjs, schema);
    expect(restored.child(0).child(0).marks.map((m) => m.type.name)).toEqual(['run']);
    expect(restored.child(0).child(1).marks.map((m) => m.type.name)).toEqual(['ins']);
  });
});
