import { describe, expect, it } from 'vitest';
import type { NumberingRegistry } from './ast.js';
import { addAbstractNum, addNum, nextAbstractNumId, nextNumId } from './list-authoring.js';

describe('list-authoring', () => {
  describe('nextAbstractNumId', () => {
    it('returns "0" for an empty registry', () => {
      expect(nextAbstractNumId({})).toBe('0');
    });

    it('allocates above the highest existing id', () => {
      expect(nextAbstractNumId({ '2': {}, '7': {} })).toBe('8');
    });

    it('ignores non-numeric keys', () => {
      expect(nextAbstractNumId({ '2': {}, 'foo': {}, 'NaN': {} })).toBe('3');
    });
  });

  describe('nextNumId', () => {
    it('returns "1" for an empty registry', () => {
      expect(nextNumId({})).toBe('1');
    });

    it('returns "1" when only id "0" is present (reserved)', () => {
      expect(nextNumId({ '0': {} })).toBe('1');
    });

    it('allocates above the highest existing id', () => {
      expect(nextNumId({ '0': {}, '2': {}, '7': {} })).toBe('8');
    });
  });

  describe('addAbstractNum', () => {
    it('returns a new registry and leaves the original untouched', () => {
      const original: NumberingRegistry = { abstractNums: {}, nums: {} };
      const { registry, id } = addAbstractNum(original, { levels: {} });
      
      expect(id).toBe('0');
      expect(registry).not.toBe(original);
      expect(registry.abstractNums).not.toBe(original.abstractNums);
      expect(original.abstractNums).toEqual({});
      expect(registry.abstractNums['0']).toEqual({ abstractNumId: '0', levels: {} });
    });

    it('omits src so the emitter rebuilds it', () => {
      const original: NumberingRegistry = { abstractNums: {}, nums: {} };
      const { registry } = addAbstractNum(original, { levels: {} });
      expect(registry.abstractNums['0']!.src).toBeUndefined();
    });

    it('appends to abstractNumOrder if present', () => {
      const original: NumberingRegistry = { 
        abstractNums: { '2': { abstractNumId: '2', levels: {} } },
        abstractNumOrder: ['2'],
        nums: {} 
      };
      const { registry, id } = addAbstractNum(original, { levels: {} });
      
      expect(id).toBe('3');
      expect(registry.abstractNumOrder).toEqual(['2', '3']);
    });
  });

  describe('addNum', () => {
    it('returns a new registry and appends to numOrder', () => {
      const original: NumberingRegistry = { 
        abstractNums: {}, 
        nums: { '1': { numId: '1', abstractNumId: '0', levelOverrides: {}, startOverrides: {} } },
        numOrder: ['1']
      };
      
      const { registry, id } = addNum(original, '0', {}, {});
      
      expect(id).toBe('2');
      expect(registry).not.toBe(original);
      expect(original.nums).toEqual({ '1': expect.anything() });
      expect(registry.nums['2']).toEqual({
        numId: '2',
        abstractNumId: '0',
        levelOverrides: {},
        startOverrides: {},
      });
      expect(registry.nums['2']!.src).toBeUndefined();
      expect(registry.numOrder).toEqual(['1', '2']);
    });
  });
});
