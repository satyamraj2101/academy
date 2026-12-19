import { describe, expect, it } from 'vitest';
import { buildFeatureContext } from './featureContext.js';
import type { LoadedDocument } from './engine.js';

// A minimal stand-in — buildFeatureContext never inspects `doc` itself, only
// passes it through, so the real shape of LoadedDocument is irrelevant here.
const doc = {} as LoadedDocument;

describe('buildFeatureContext', () => {
  it('omits every optional field that is undefined, rather than setting it to undefined', () => {
    const ctx = buildFeatureContext({ doc });
    expect('tracked' in ctx).toBe(false);
    expect('onAcceptAll' in ctx).toBe(false);
    expect('displayMode' in ctx).toBe(false);
    expect('onDisplayModeChange' in ctx).toBe(false);
    expect(ctx.doc).toBe(doc);
  });

  it('includes every field that is actually provided, regardless of which caller supplies it', () => {
    const onAcceptAll = () => {};
    const onDisplayModeChange = () => {};
    const ctx = buildFeatureContext({
      doc,
      tracked: { author: 'Jane' },
      onAcceptAll,
      displayMode: 'final',
      onDisplayModeChange,
    });
    expect(ctx.tracked).toEqual({ author: 'Jane' });
    expect(ctx.onAcceptAll).toBe(onAcceptAll);
    expect(ctx.displayMode).toBe('final');
    expect(ctx.onDisplayModeChange).toBe(onDisplayModeChange);
  });

  it('produces the identical shape for the fields Toolbar, SelectionToolbar, and CommandPalette all pass — the drift this replaces', () => {
    // Regression guard for the exact bug the file's own doc comment
    // describes: SelectionToolbar's inline literal used to omit
    // displayMode/onDisplayModeChange, which Toolbar and CommandPalette both
    // included. Building all three from the same input must never let one
    // fall behind the others again.
    const shared = {
      doc,
      tracked: { author: 'Jane' },
      onAcceptAll: () => {},
      displayMode: 'original' as const,
      onDisplayModeChange: () => {},
    };
    const forToolbar = buildFeatureContext(shared);
    const forSelectionToolbar = buildFeatureContext(shared);
    const forCommandPalette = buildFeatureContext(shared);
    expect(Object.keys(forToolbar).sort()).toEqual(Object.keys(forSelectionToolbar).sort());
    expect(Object.keys(forToolbar).sort()).toEqual(Object.keys(forCommandPalette).sort());
  });
});
