import { describe, expect, it } from 'vitest';
import { EditorState, TextSelection } from 'prosemirror-state';
import { ReplaceStep } from 'prosemirror-transform';
import { schema } from '@agmx/pm-schema';
import type { ContentControlInline, FieldCatalog, SdtProperties } from '@agmx/ooxml-model';
import { readOnlyRanges, touchesReadOnlyField } from './fieldReadOnlyGuard.js';

const sdtProps = (overrides: Partial<SdtProperties> = {}): SdtProperties => ({ children: [], ...overrides });

const fieldOoxml = (tag: string): ContentControlInline => ({
  kind: 'contentControlInline',
  id: `sdt-${tag}`,
  children: [],
  sdtPr: sdtProps({ tag }),
});

const catalog: FieldCatalog = {
  fields: [
    { key: 'locked.field', label: 'Locked', type: 'string', source: 'clm', readOnly: true },
    { key: 'open.field', label: 'Open', type: 'string', source: 'clm' },
  ],
};

/** doc: "Before " + [locked field text] + " middle " + [open field text] + " after" */
function buildDoc() {
  const lockedMark = schema.marks['contentControl']!.create({ ooxml: fieldOoxml('locked.field') });
  const openMark = schema.marks['contentControl']!.create({ ooxml: fieldOoxml('open.field') });
  return schema.node('doc', null, [
    schema.node('paragraph', null, [
      schema.text('Before '),
      schema.text('LOCKED', [lockedMark]),
      schema.text(' middle '),
      schema.text('OPEN', [openMark]),
      schema.text(' after'),
    ]),
  ]);
}

describe('readOnlyRanges', () => {
  it('finds exactly the readOnly field\'s range, not the open one', () => {
    const doc = buildDoc();
    const ranges = readOnlyRanges(doc, catalog, undefined);
    expect(ranges).toHaveLength(1);
    // "Before " is 7 chars, doc position 1 is right after <paragraph>.
    const from = 1 + 'Before '.length;
    expect(ranges[0]).toEqual({ from, to: from + 'LOCKED'.length });
  });

  it('finds nothing when the catalog has no readOnly fields', () => {
    const doc = buildDoc();
    const openOnlyCatalog: FieldCatalog = { fields: [{ key: 'locked.field', label: 'L', type: 'string', source: 'clm' }] };
    expect(readOnlyRanges(doc, openOnlyCatalog, undefined)).toHaveLength(0);
  });
});

describe('touchesReadOnlyField', () => {
  it('blocks typing inside the locked field', () => {
    const doc = buildDoc();
    const state = EditorState.create({ doc });
    const from = 1 + 'Before '.length + 2; // inside "LOCKED"
    const tr = state.tr.insertText('X', from);
    expect(touchesReadOnlyField(doc, tr, catalog, undefined)).toBe(true);
  });

  it('blocks deleting the whole locked field', () => {
    const doc = buildDoc();
    const state = EditorState.create({ doc });
    const from = 1 + 'Before '.length;
    const to = from + 'LOCKED'.length;
    const tr = state.tr.delete(from, to);
    expect(touchesReadOnlyField(doc, tr, catalog, undefined)).toBe(true);
  });

  it('allows typing in the open field', () => {
    const doc = buildDoc();
    const state = EditorState.create({ doc });
    const from = 1 + 'Before LOCKED middle '.length + 1;
    const tr = state.tr.insertText('X', from);
    expect(touchesReadOnlyField(doc, tr, catalog, undefined)).toBe(false);
  });

  it('allows typing in the surrounding prose', () => {
    const doc = buildDoc();
    const state = EditorState.create({ doc });
    const tr = state.tr.insertText('X', 1); // start of "Before "
    expect(touchesReadOnlyField(doc, tr, catalog, undefined)).toBe(false);
  });

  it('allows typing exactly at the locked field\'s boundary (not inside it)', () => {
    const doc = buildDoc();
    const state = EditorState.create({ doc });
    const boundary = 1 + 'Before '.length; // right before "LOCKED" starts
    const tr = state.tr.insertText('X', boundary);
    expect(touchesReadOnlyField(doc, tr, catalog, undefined)).toBe(false);
  });

  it('blocks a replace that spans from outside into the locked field', () => {
    const doc = buildDoc();
    const state = EditorState.create({ doc });
    const start = 1; // "Before "'s start
    const mid = 1 + 'Before '.length + 2; // 2 chars into "LOCKED"
    const tr = state.tr.step(new ReplaceStep(start, mid, doc.slice(start, mid)));
    expect(touchesReadOnlyField(doc, tr, catalog, undefined)).toBe(true);
  });

  it('returns false for a transaction that does not change the document', () => {
    const doc = buildDoc();
    const state = EditorState.create({ doc });
    const from = 1 + 'Before '.length + 2;
    const tr = state.tr.setSelection(TextSelection.create(doc, from));
    expect(tr.docChanged).toBe(false);
    expect(touchesReadOnlyField(doc, tr, catalog, undefined)).toBe(false);
  });
});
