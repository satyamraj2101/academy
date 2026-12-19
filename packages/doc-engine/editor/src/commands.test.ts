import { describe, expect, it } from 'vitest';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import { schema } from '@agmx/pm-schema';
import { toggleRunProp, setParagraphProp } from './commands';

/**
 * `trackFormatting` (#89) — Word's "track formatting changes" preference.
 * Formatting-only writes (`rPrChange`/`pPrChange`) are recorded whenever
 * `tracked` is set, *unless* `tracked.trackFormatting` is explicitly
 * `false`. Omitted/`true` must keep today's always-on behavior — these
 * two cases are the regression guard for that, not just the new one.
 */
describe('trackFormatting', () => {
  function dispatchAndGetTr(run: (dispatch: (tr: Transaction) => void) => void): Transaction {
    let trOut: Transaction | null = null;
    run((tr) => {
      trOut = tr;
    });
    expect(trOut).not.toBeNull();
    return trOut as unknown as Transaction;
  }

  it('records rPrChange when tracked.trackFormatting is omitted (regression: today\'s default)', () => {
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [
        schema.text('hello', [schema.mark('run', { ooxml: { rPr: {} } })]),
      ]),
    ]);
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 1, 6) });
    const tr = dispatchAndGetTr((dispatch) => toggleRunProp('bold', { author: 'Bob' })(state, dispatch));
    const runMark = tr.doc.nodeAt(1)?.marks.find((m) => m.type.name === 'run');
    const rPr = (runMark?.attrs['ooxml'] as { rPr?: Record<string, unknown> })?.rPr;
    expect(rPr?.['rPrChange']).toBeDefined();
  });

  it('records rPrChange when tracked.trackFormatting is explicitly true', () => {
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [
        schema.text('hello', [schema.mark('run', { ooxml: { rPr: {} } })]),
      ]),
    ]);
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 1, 6) });
    const tr = dispatchAndGetTr((dispatch) =>
      toggleRunProp('bold', { author: 'Bob', trackFormatting: true })(state, dispatch),
    );
    const runMark = tr.doc.nodeAt(1)?.marks.find((m) => m.type.name === 'run');
    const rPr = (runMark?.attrs['ooxml'] as { rPr?: Record<string, unknown> })?.rPr;
    expect(rPr?.['rPrChange']).toBeDefined();
  });

  it('does NOT record rPrChange when tracked.trackFormatting is false, even though tracked is set', () => {
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [
        schema.text('hello', [schema.mark('run', { ooxml: { rPr: {} } })]),
      ]),
    ]);
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 1, 6) });
    const tr = dispatchAndGetTr((dispatch) =>
      toggleRunProp('bold', { author: 'Bob', trackFormatting: false })(state, dispatch),
    );
    const runMark = tr.doc.nodeAt(1)?.marks.find((m) => m.type.name === 'run');
    const rPr = (runMark?.attrs['ooxml'] as { rPr?: Record<string, unknown> })?.rPr;
    // The property change itself must still apply — only the revision record is suppressed.
    expect(rPr?.['bold']).toEqual({ value: true });
    expect(rPr?.['rPrChange']).toBeUndefined();
  });

  it('does NOT record pPrChange when tracked.trackFormatting is false', () => {
    const doc = schema.node('doc', null, [
      schema.node('paragraph', { ooxml: { pPr: {} } }, [schema.text('hello')]),
    ]);
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 1, 1) });
    const tr = dispatchAndGetTr((dispatch) =>
      setParagraphProp('keepNext', { value: true }, { author: 'Bob', trackFormatting: false })(state, dispatch),
    );
    const para = tr.doc.nodeAt(0);
    const pPr = (para?.attrs['ooxml'] as { pPr?: Record<string, unknown> })?.pPr;
    expect(pPr?.['keepNext']).toEqual({ value: true });
    expect(pPr?.['pPrChange']).toBeUndefined();
  });

  it('records pPrChange when tracked is set without trackFormatting (regression: today\'s default)', () => {
    const doc = schema.node('doc', null, [
      schema.node('paragraph', { ooxml: { pPr: {} } }, [schema.text('hello')]),
    ]);
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, 1, 1) });
    const tr = dispatchAndGetTr((dispatch) =>
      setParagraphProp('keepNext', { value: true }, { author: 'Bob' })(state, dispatch),
    );
    const para = tr.doc.nodeAt(0);
    const pPr = (para?.attrs['ooxml'] as { pPr?: Record<string, unknown> })?.pPr;
    expect(pPr?.['pPrChange']).toBeDefined();
  });
});
