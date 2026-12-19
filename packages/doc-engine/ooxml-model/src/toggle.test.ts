import { describe, expect, it } from 'vitest';
import { emitToggle, isOn, parseToggle } from './toggle.js';

describe('parseToggle', () => {
  it('treats an absent attribute as on', () => {
    // <w:b/> is how Word writes bold, and by far the most common form.
    expect(parseToggle(undefined)).toEqual({ value: true });
    expect(parseToggle(null)).toEqual({ value: true });
  });

  it('recognises every off spelling the spec permits', () => {
    for (const off of ['0', 'false', 'off', 'FALSE', 'Off']) {
      expect(parseToggle(off).value).toBe(false);
    }
  });

  it('recognises every on spelling', () => {
    for (const on of ['1', 'true', 'on', 'TRUE', 'On']) {
      expect(parseToggle(on).value).toBe(true);
    }
  });

  it('keeps the canonical off form free of redundant source text', () => {
    expect(parseToggle('0')).toEqual({ value: false });
  });

  it('retains a non-canonical spelling', () => {
    expect(parseToggle('false')).toEqual({ value: false, raw: 'false' });
    expect(parseToggle('1')).toEqual({ value: true, raw: '1' });
    expect(parseToggle('on')).toEqual({ value: true, raw: 'on' });
  });
});

describe('round-trip through emitToggle', () => {
  // The property that closes the gap: whatever spelling arrived comes back out.

  it('re-emits each spelling unchanged', () => {
    for (const spelling of ['0', '1', 'true', 'false', 'on', 'off']) {
      expect(emitToggle(parseToggle(spelling))).toBe(spelling);
    }
  });

  it('emits no attribute for a bare on toggle', () => {
    // <w:b/> must not become <w:b w:val="1"/>.
    expect(emitToggle(parseToggle(undefined))).toBeNull();
  });

  it('emits the canonical 0 for a synthesised off toggle', () => {
    expect(emitToggle({ value: false })).toBe('0');
  });

  it('emits nothing for a synthesised on toggle', () => {
    expect(emitToggle({ value: true })).toBeNull();
  });

  it('returns null for an absent toggle', () => {
    expect(emitToggle(undefined)).toBeNull();
  });
});

describe('isOn', () => {
  it('reads the state regardless of spelling', () => {
    expect(isOn(parseToggle('true'))).toBe(true);
    expect(isOn(parseToggle('off'))).toBe(false);
    expect(isOn(undefined)).toBe(false);
  });
});
