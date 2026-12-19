import { describe, expect, it } from 'vitest';
import { EditorState, TextSelection } from 'prosemirror-state';
import { schema } from '@agmx/pm-schema';
import { trackTransaction } from './trackChanges.js';

// Academy addition: a run of typing or deleting by one person is one revision.

function typeTracked(state: EditorState, text: string, author: string): EditorState {
  let s = state;
  for (const ch of text) {
    const tr = s.tr.insertText(ch, s.selection.from, s.selection.to);
    s = s.apply(trackTransaction(s, tr, { author }) ?? tr);
  }
  return s;
}

function revisionIds(state: EditorState, kind: 'ins' | 'del'): Set<string> {
  const ids = new Set<string>();
  state.doc.descendants((node) => {
    for (const m of node.marks) if (m.type.name === kind) ids.add(String((m.attrs['ooxml'] as Record<string, unknown>)['revisionId']));
  });
  return ids;
}

const start = (): EditorState => {
  const doc = schema.node('doc', null, [schema.node('paragraph', null, [schema.text('two years. The end.')])]);
  const s = EditorState.create({ doc });
  return s.apply(s.tr.setSelection(TextSelection.create(s.doc, 10)));
};

describe('trackTransaction revision grouping', () => {
  it('records continuous typing as one insertion', () => {
    const s = typeTracked(start(), ' unless ended', 'You');
    expect(s.doc.textContent).toContain('two years unless ended.');
    expect(revisionIds(s, 'ins').size).toBe(1);
  });

  it('starts a new insertion for a different author', () => {
    const a = typeTracked(start(), ' one', 'You');
    const b = typeTracked(a, ' two', 'Reviewer');
    expect(revisionIds(b, 'ins').size).toBe(2);
  });

  it('records a held backspace as one deletion', () => {
    let s = start();
    for (let i = 0; i < 5; i++) {
      const at = s.selection.from;
      const tr = s.tr.delete(at - 1, at);
      s = s.apply(trackTransaction(s, tr, { author: 'You' }) ?? tr);
    }
    expect(s.doc.textContent).toBe('two years. The end.');
    expect(revisionIds(s, 'del').size).toBe(1);
  });
});

describe('trackTransaction on your own pending insertion', () => {
  it('removes your own inserted text instead of striking it out', () => {
    let s = typeTracked(start(), ' extra', 'You');
    for (let i = 0; i < 6; i++) {
      const at = s.selection.from;
      const tr = s.tr.delete(at - 1, at);
      s = s.apply(trackTransaction(s, tr, { author: 'You' }) ?? tr);
    }
    expect(s.doc.textContent).toBe('two years. The end.');
    expect(revisionIds(s, 'ins').size).toBe(0);
    expect(revisionIds(s, 'del').size).toBe(0);
  });

  it('swaps a typed non-breaking space for a normal one without a deletion', () => {
    let s = typeTracked(start(), ' a\u00a0', 'You');
    const at = s.selection.from;
    const tr = s.tr.insertText(' b', at - 1, at);
    s = s.apply(trackTransaction(s, tr, { author: 'You' }) ?? tr);
    expect(s.doc.textContent).toBe('two years a b. The end.');
    expect(revisionIds(s, 'del').size).toBe(0);
    expect(revisionIds(s, 'ins').size).toBe(1);
  });

  it('still strikes out text someone else inserted', () => {
    let s = typeTracked(start(), ' theirs', 'Reviewer');
    const at = s.selection.from;
    const tr = s.tr.delete(at - 1, at);
    s = s.apply(trackTransaction(s, tr, { author: 'You' }) ?? tr);
    expect(revisionIds(s, 'del').size).toBe(1);
  });
});
