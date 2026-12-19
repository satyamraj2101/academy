import { describe, expect, it } from 'vitest';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import { schema } from '@agmx/pm-schema';
import { classifyVariantTable, type ContentControlBlock } from '@agmx/ooxml-model';
import { addVariantCase, insertVariantTable } from './variantTables.js';

function docWithParagraph(text: string) {
  return schema.node('doc', null, [
    schema.node('paragraph', { ooxml: {} }, text === '' ? [] : [schema.text(text)]),
  ]);
}

describe('insertVariantTable', () => {
  it('wraps the selected paragraph as a variant table with a case.default fallback', () => {
    const doc = docWithParagraph('Non-compete term text.');
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 2) });

    let out: Transaction | null = null;
    const applied = insertVariantTable('Non-compete term')(state, (tr) => {
      out = tr;
    });

    expect(applied).toBe(true);
    expect(out).not.toBeNull();

    const table = out!.doc.firstChild!;
    expect(table.type.name).toBe('contentControlBlock');
    const ooxml = table.attrs['ooxml'] as ContentControlBlock;
    expect(classifyVariantTable(ooxml)?.fieldKey).toBe('non-compete-term');

    const fallback = table.firstChild!;
    expect(fallback.type.name).toBe('contentControlBlock');
    const fallbackOoxml = fallback.attrs['ooxml'] as ContentControlBlock;
    expect(fallbackOoxml.sdtPr?.tag).toBe('case.default');

    expect(fallback.firstChild!.textContent).toBe('Non-compete term text.');
  });
});

describe('addVariantCase', () => {
  it('appends a new case to the enclosing table', () => {
    const doc = docWithParagraph('Non-compete term text.');
    const state0 = EditorState.create({ doc, selection: TextSelection.create(doc, 2) });
    let afterInsert: Transaction | null = null;
    insertVariantTable('Non-compete term')(state0, (tr) => {
      afterInsert = tr;
    });
    const state1 = state0.apply(afterInsert!);

    // Put the caret inside the fallback case's paragraph.
    const table = state1.doc.firstChild!;
    const insidePos = 3; // doc(0) -> table(1) -> case(2) -> paragraph text starts ~3
    const state2 = state1.apply(
      state1.tr.setSelection(TextSelection.create(state1.doc, insidePos)),
    );

    let out: Transaction | null = null;
    const applied = addVariantCase('EU')(state2, (tr) => {
      out = tr;
    });

    expect(applied).toBe(true);
    const newTable = out!.doc.firstChild!;
    expect(newTable.childCount).toBe(2);
    const euCase = newTable.child(1);
    const euOoxml = euCase.attrs['ooxml'] as ContentControlBlock;
    expect(euOoxml.sdtPr?.tag).toBe('case.eu');
    void table;
  });
});
