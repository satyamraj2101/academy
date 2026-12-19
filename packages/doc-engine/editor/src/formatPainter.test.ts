import { describe, expect, it } from 'vitest';
import { EditorState, TextSelection, type Transaction } from 'prosemirror-state';
import { schema, pmToAst } from '@agmx/pm-schema';
import { emitBodyXml } from '@agmx/ooxml-serialize';
import { applyRunProps, stripRunProps, pickupFormatPainter } from './commands';
import { formatPainterKey } from './formatPainterKey';
import { formatPainterPlugin, dropFormatPainter } from './formatPainter';

describe('formatPainter', () => {
  it('stripRunProps removes revisions and unmodelled props', () => {
    const rPr = {
      bold: { value: true },
      styleId: 'Emphasis',
      lang: { value: 'en-US' },
      rPrChange: { revisionId: 'rev1', author: 'Test' },
      markInserted: { revisionId: 'rev2', author: 'Test' },
      markDeleted: { revisionId: 'rev3', author: 'Test' },
      rawProps: [{ kind: 'raw' as const, xml: '<unknown/>', name: 'unknown' }],
      xattrs: { foo: 'bar' },
    };
    const stripped = stripRunProps(rPr);
    expect(stripped.bold).toBeDefined();
    expect(stripped.styleId).toBeDefined();
    expect(stripped.lang).toBeDefined();
    expect(stripped.rPrChange).toBeUndefined();
    expect(stripped.markInserted).toBeUndefined();
    expect(stripped.markDeleted).toBeUndefined();
    expect(stripped.rawProps).toBeUndefined();
    expect(stripped.xattrs).toBeUndefined();
  });

  it('does not copy a tracked formatting revision onto the target', () => {
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [
        schema.text('source', [
          schema.mark('run', {
            ooxml: {
              rPr: {
                bold: { value: true },
                rPrChange: { revisionId: 'src_rev', author: 'Alice', date: '2023-01-01T00:00:00Z', bold: { value: false } },
              },
            },
          }),
        ]),
      ]),
      schema.node('paragraph', null, [
        schema.text('target', [
          schema.mark('run', { ooxml: { rPr: {} } }),
        ]),
      ]),
    ]);

    const state = EditorState.create({
      doc,
      selection: TextSelection.create(doc, 9, 15), // Select 'target'
    });

    const rPr = {
      bold: { value: true },
      rPrChange: { revisionId: 'src_rev', author: 'Alice', date: '2023-01-01T00:00:00Z', bold: { value: false } },
    };
    const stripped = stripRunProps(rPr);

    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => {
      trOut = tr;
    };
    applyRunProps(stripped, { author: 'Bob' })(state, dispatch);

    expect(trOut).not.toBeNull();
    const newDoc = trOut!.doc;

    const blocks = pmToAst(newDoc);
    const xml = emitBodyXml({ kind: 'body', id: 'b', children: blocks }, { preferSource: false });

    const srcRevMatches = xml.match(/src_rev/g) ?? [];
    expect(srcRevMatches).toHaveLength(1);
    expect(xml).toContain('Bob');
    expect(xml).not.toContain('NaN');
  });

  it('pickupFormatPainter stores properties in formatPainterKey', () => {
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [
        schema.text('source', [
          schema.mark('run', {
            ooxml: {
              rPr: { bold: { value: true } },
            },
          }),
        ]),
      ]),
    ]);

    const state = EditorState.create({
      doc,
      selection: TextSelection.create(doc, 2, 4),
      plugins: [formatPainterPlugin(() => undefined)],
    });

    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => {
      trOut = tr;
    };

    pickupFormatPainter()(state, dispatch);
    expect(trOut).not.toBeNull();
    
    // pickupFormatPainter dispatches `state.tr.setMeta(formatPainterKey, stripped)`
    const nextState = state.apply(trOut!);
    const armedProps = formatPainterKey.getState(nextState);
    
    expect(armedProps).toBeDefined();
    expect(armedProps?.bold?.value).toBe(true);
  });

  it('disarms after one use when mouseup event occurs', () => {
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [
        schema.text('target', [
          schema.mark('run', { ooxml: { rPr: {} } }),
        ]),
      ]),
    ]);

    const plugin = formatPainterPlugin(() => undefined);
    const state = EditorState.create({
      doc,
      selection: TextSelection.create(doc, 2, 4),
      plugins: [plugin],
    });

    // Manually arm it first
    const armedState = state.apply(state.tr.setMeta(formatPainterKey, { bold: { value: true } }));
    expect(formatPainterKey.getState(armedState)).not.toBeNull();

    let trOut: Transaction | null = null;
    const view = {
      state: armedState,
      dispatch: (tr: Transaction) => {
        trOut = tr;
      }
    } as any;

    const handleDOMEvents = plugin.props.handleDOMEvents as any;
    expect(handleDOMEvents?.mouseup).toBeDefined();
    
    const handled = handleDOMEvents.mouseup(view, {} as any);
    expect(handled).toBe(false);
    expect(trOut).not.toBeNull();
    
    // trOut should clear the armed state
    const nextState = armedState.apply(trOut!);
    expect(formatPainterKey.getState(nextState)).toBeNull();
  });

  it('Escape disarms without applying', () => {
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [
        schema.text('target', [
          schema.mark('run', { ooxml: { rPr: {} } }),
        ]),
      ]),
    ]);

    const plugin = formatPainterPlugin(() => undefined);
    const state = EditorState.create({
      doc,
      plugins: [plugin],
    });

    // Manually arm it
    const armedState = state.apply(state.tr.setMeta(formatPainterKey, { bold: { value: true } }));
    expect(formatPainterKey.getState(armedState)).not.toBeNull();

    let trOut: Transaction | null = null;
    const dispatch = (tr: Transaction) => {
      trOut = tr;
    };

    const handled = dropFormatPainter(armedState, dispatch);
    expect(handled).toBe(true);
    expect(trOut).not.toBeNull();

    const nextState = armedState.apply(trOut!);
    expect(formatPainterKey.getState(nextState)).toBeNull();

    // If not armed, it returns false
    const handledUnarmed = dropFormatPainter(nextState, dispatch);
    expect(handledUnarmed).toBe(false);
  });

  it('evaluates tracking state at apply time, not at plugin construction', () => {
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [
        schema.text('target', [
          schema.mark('run', { ooxml: { rPr: {} } }),
        ]),
      ]),
    ]);

    let tracking: any = undefined; // tracking OFF at construction
    const plugin = formatPainterPlugin(() => tracking);

    const state = EditorState.create({
      doc,
      selection: TextSelection.create(doc, 2, 4),
      plugins: [plugin],
    });

    // Manually arm it with bold formatting
    const armedState = state.apply(state.tr.setMeta(formatPainterKey, { bold: { value: true } }));
    
    // User enables tracking before applying
    tracking = { author: 'Later' };

    let currentState = armedState;
    const view = {
      get state() { return currentState; },
      dispatch: (tr: Transaction) => {
        currentState = currentState.apply(tr);
      }
    } as any;

    const handleDOMEvents = plugin.props.handleDOMEvents as any;
    handleDOMEvents.mouseup(view, {} as any);
    
    // Serialize to assert output
    const finalDoc = currentState.doc;
    const blocks = pmToAst(finalDoc);
    const xml = emitBodyXml({ kind: 'body', id: 'b', children: blocks }, { preferSource: false });

    // Ensure the tracked change by 'Later' is present
    expect(xml).toContain('Later');
    expect(xml).toContain('<w:rPrChange ');
  });
});
