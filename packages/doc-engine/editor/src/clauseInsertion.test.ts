import { describe, expect, it } from 'vitest';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import { schema } from '@agmx/pm-schema';
import type { ClauseLibraryEntry } from '@agmx/embed';
import { insertClauseAtCursor } from './clauseInsertion.js';

function docWithParagraph(text: string) {
  return schema.node('doc', null, [
    schema.node('paragraph', { ooxml: {} }, text === '' ? [] : [schema.text(text)]),
  ]);
}

function clause(overrides: Partial<ClauseLibraryEntry> = {}): ClauseLibraryEntry {
  return {
    id: 'clause-1',
    name: 'Limitation of Liability',
    content: 'Neither party shall be liable for indirect damages.',
    isApproved: true,
    ...overrides,
  };
}

describe('insertClauseAtCursor', () => {
  it('inserts a single-paragraph clause as a new paragraph after the current one', () => {
    const doc = docWithParagraph('Existing text.');
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 2) });

    let out: Transaction | null = null;
    const applied = insertClauseAtCursor(clause())(state, (tr) => {
      out = tr;
    });

    expect(applied).toBe(true);
    expect(out).not.toBeNull();
    expect(out!.doc.childCount).toBe(2);
    expect(out!.doc.child(0).textContent).toBe('Existing text.');
    expect(out!.doc.child(1).textContent).toBe('Neither party shall be liable for indirect damages.');
  });

  it('splits a multi-line clause into one paragraph per line, dropping blank lines', () => {
    const doc = docWithParagraph('Existing text.');
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 2) });
    const multiline = clause({ content: 'First sentence.\n\nSecond sentence.\n\n\nThird.' });

    let out: Transaction | null = null;
    insertClauseAtCursor(multiline)(state, (tr) => {
      out = tr;
    });

    expect(out!.doc.childCount).toBe(4);
    expect(out!.doc.child(1).textContent).toBe('First sentence.');
    expect(out!.doc.child(2).textContent).toBe('Second sentence.');
    expect(out!.doc.child(3).textContent).toBe('Third.');
  });

  it('is a no-op probe (returns true, mutates nothing) when dispatch is omitted', () => {
    const doc = docWithParagraph('Existing text.');
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 2) });
    expect(insertClauseAtCursor(clause())(state)).toBe(true);
  });
});
