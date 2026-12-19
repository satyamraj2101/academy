import { describe, expect, it } from 'vitest';
import { canonicalJson, fnv1a } from './hash.js';

describe('fnv1a', () => {
  it('is deterministic for the same input', () => {
    expect(fnv1a('hello')).toBe(fnv1a('hello'));
  });

  it('differs for different input', () => {
    expect(fnv1a('hello')).not.toBe(fnv1a('world'));
  });

  it('is an 8-character lowercase hex string', () => {
    expect(fnv1a('anything')).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe('canonicalJson', () => {
  it('is insensitive to object key order', () => {
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }));
  });

  it('is sensitive to a changed value', () => {
    expect(canonicalJson({ a: 1 })).not.toBe(canonicalJson({ a: 2 }));
  });

  it('sorts keys at every nesting level, not just the top', () => {
    const nested = canonicalJson({ z: { b: 1, a: 2 }, a: 1 });
    expect(nested).toBe(canonicalJson({ a: 1, z: { a: 2, b: 1 } }));
  });

  it('preserves array element order', () => {
    expect(canonicalJson([1, 2, 3])).not.toBe(canonicalJson([3, 2, 1]));
  });
});
