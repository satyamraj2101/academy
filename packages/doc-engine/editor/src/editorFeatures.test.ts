import { describe, expect, it } from 'vitest';
import { EditorState, Selection, TextSelection } from 'prosemirror-state';
import { schema } from '@agmx/pm-schema';
import type { EditorCapabilities } from '@agmx/embed';
import { allowedModes, findPrecedingNumId, featuresFor, GROUPS, ribbonTabFor } from './editorFeatures.js';
import { trackTransaction } from './trackChanges.js';

describe('allowedModes', () => {
  it('allows every mode when no host has supplied capabilities', () => {
    expect(allowedModes(undefined)).toEqual(['edit', 'review', 'tag']);
  });

  it('author allows edit and tag, but not review', () => {
    const caps: EditorCapabilities = { mode: 'author' };
    expect(allowedModes(caps)).toEqual(['edit', 'tag']);
  });

  it('review allows only review', () => {
    const caps: EditorCapabilities = { mode: 'review' };
    expect(allowedModes(caps)).toEqual(['review']);
  });

  it('readOnly allows no editing mode at all', () => {
    const caps: EditorCapabilities = { mode: 'readOnly' };
    expect(allowedModes(caps)).toEqual([]);
  });
});

describe('ribbonTabFor', () => {
  it('never assigns a group to home — the Home tab renders the existing Toolbar, not a group filter', () => {
    // 'home' isn't even a valid RibbonTabId (TypeScript already prevents
    // ribbonTabFor from returning it) — this just asserts the same fact
    // holds for every currently-declared group, as a belt-and-braces check.
    for (const group of GROUPS) {
      expect(ribbonTabFor(group.id)).not.toBe('home');
    }
  });

  it('gives every review-mode and tag-mode group a ribbon tab, so an author-capability session can reach it', () => {
    // The bug this guards against: `author` capability only ever reaches
    // local modes 'edit'/'tag' (see the `allowedModes` tests above), so a
    // 'review'-mode group with no ribbon tab would be permanently
    // unreachable to an author session — visible in neither the local mode
    // switcher (author never offers 'review') nor the ribbon.
    const reachableOnlyViaLocalModeSwitch = GROUPS.filter(
      (g) => g.mode === 'review' || g.mode === 'tag',
    );
    for (const group of reachableOnlyViaLocalModeSwitch) {
      expect(ribbonTabFor(group.id), `group "${group.id}" (mode: ${group.mode})`).toBeDefined();
    }
  });

  it('assigns every mapped group to one of the five non-home ribbon tabs', () => {
    const validTabs = new Set(['insert', 'layout', 'review', 'view', 'governance']);
    for (const group of GROUPS) {
      const tab = ribbonTabFor(group.id);
      if (tab !== undefined) expect(validTabs.has(tab)).toBe(true);
    }
  });
});

describe('findPrecedingNumId', () => {
  it('returns undefined at root (depth 0)', () => {
    // An empty document with a single empty paragraph
    const doc = schema.node('doc', null, [schema.node('paragraph')]);
    const state = EditorState.create({ doc });
    
    // Caret at the start of the first paragraph
    expect(findPrecedingNumId(state)).toBeUndefined();
  });

  it('finds the nearest preceding numbered paragraph', () => {
    const p1 = schema.node('paragraph', {
      ooxml: { pPr: { numbering: { numId: '7' } } }
    }, [schema.text('First item')]);
    
    const p2 = schema.node('paragraph', null, [schema.text('Middle plain text')]);
    
    const p3 = schema.node('paragraph', null, [schema.text('Where the caret is')]);

    const doc = schema.node('doc', null, [p1, p2, p3]);
    
    // Caret inside p3
    // Document layout:
    // 0: <doc>
    // 1: <p1> (size: 12) "First item"
    // 13: </p1>
    // 14: <p2> (size: 19) "Middle plain text"
    // 33: </p2>
    // 34: <p3> (size: 20) "Where the caret is"
    // 54: </p3>
    // 55: </doc>
    
    // Let's just resolve to pos 35 (inside p3)
    const state = EditorState.create({ doc });
    // Simulate setting selection to inside p3
    const stateWithSelection = state.apply(state.tr.setSelection(
      Selection.near(doc.resolve(35))
    ));
    
    expect(findPrecedingNumId(stateWithSelection)).toBe('7');
  });

  it('handles nested structures by walking backward correctly', () => {
    // Nested inside a table to ensure block skipping handles depth safely
    const td = schema.node('tableCell', null, [
      schema.node('paragraph', {
        ooxml: { pPr: { numbering: { numId: '9' } } }
      }, [schema.text('Inside table')])
    ]);
    const tr = schema.node('tableRow', null, [td]);
    const tbl = schema.node('table', null, [tr]);
    
    const p2 = schema.node('paragraph', null, [schema.text('Outside table')]);
    
    const doc = schema.node('doc', null, [tbl, p2]);
    
    const state = EditorState.create({ doc });
    const posInsideP2 = doc.resolve(doc.nodeSize - 4); // Inside p2
    const stateWithSelection = state.apply(state.tr.setSelection(
      Selection.near(posInsideP2)
    ));
    
    expect(findPrecedingNumId(stateWithSelection)).toBe('9');
  });
});

describe('prevChange / nextChange', () => {
  it('finds text formatting changes tracked with rPrChange', () => {
    const runMark = schema.mark('run', { ooxml: { rPr: { rPrChange: {} } } });
    
    const p1 = schema.node('paragraph', null, [
      schema.text('Pristine start')
    ]);
    const p2 = schema.node('paragraph', null, [
      schema.text('Plain text '),
      schema.text('formatted', [runMark]),
      schema.text(' trailing text')
    ]);
    const doc = schema.node('doc', null, [p1, p2]);
    const state = EditorState.create({ doc });

    const nextChangeFeature = featuresFor('review').find(f => f.id === 'nextChange') as any;
    const prevChangeFeature = featuresFor('review').find(f => f.id === 'prevChange') as any;
    
    const stateAtStart = state.apply(state.tr.setSelection(Selection.near(doc.resolve(0))));
    
    let trFwd = stateAtStart.tr;
    const nextCommand = nextChangeFeature.command?.({});
    expect(nextCommand?.(stateAtStart, (tr: any) => { trFwd = tr; })).toBe(true);
    expect(trFwd.selection.from).toBe(28);

    const stateAtEnd = state.apply(state.tr.setSelection(Selection.near(doc.resolve(doc.content.size))));
    let trBwd = stateAtEnd.tr;
    const prevCommand = prevChangeFeature.command?.({});
    expect(prevCommand?.(stateAtEnd, (tr: any) => { trBwd = tr; })).toBe(true);
    expect(trBwd.selection.from).toBe(28);
  });
});

describe('changeCase', () => {
  it('replaces differently-marked runs in a single tracked transaction step', () => {
    const mark1 = schema.mark('run', { ooxml: { rPr: { bold: { value: true } } } });
    const mark2 = schema.mark('run', { ooxml: { rPr: { italic: { value: true } } } });
    
    const p = schema.node('paragraph', null, [
      schema.text('abc', [mark1]),
      schema.text('def', [mark2]),
    ]);
    const doc = schema.node('doc', null, [p]);
    const state = EditorState.create({ doc });
    
    const stateWithSelection = state.apply(state.tr.setSelection(
      TextSelection.create(doc, 2, 6)
    ));
    
    const changeCaseFeature = featuresFor('edit').find(f => f.id === 'changeCase') as any;
    let trOut: any;
    const command = changeCaseFeature.command({});
    command(stateWithSelection, (tr: any) => { trOut = tr; });
    
    expect(trOut.steps.length).toBe(1);
    
    const tracked = trackTransaction(stateWithSelection, trOut, { author: 'test' });
    expect(tracked).not.toBeNull();
  });

  it('declines to run on a cross-paragraph selection to avoid structural corruption', () => {
    const p1 = schema.node('paragraph', null, [schema.text('first para')]);
    const p2 = schema.node('paragraph', null, [schema.text('second para')]);
    
    const doc = schema.node('doc', null, [p1, p2]);
    const state = EditorState.create({ doc });
    
    const stateWithSelection = state.apply(state.tr.setSelection(
      TextSelection.create(doc, 2, 15)
    ));
    
    const changeCaseFeature = featuresFor('edit').find(f => f.id === 'changeCase') as any;
    
    expect(typeof changeCaseFeature.requires(stateWithSelection)).toBe('string');
    
    const command = changeCaseFeature.command({});
    let dispatched = false;
    const result = command(stateWithSelection, () => { dispatched = true; });
    
    expect(result).toBe(false);
    expect(dispatched).toBe(false);
  });
});
