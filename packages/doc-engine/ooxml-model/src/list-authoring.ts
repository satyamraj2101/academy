/**
 * Writing numbering definitions, rather than reading them.
 *
 * Like comment authoring, this treats the registry immutably — `NumberingRegistry`
 * is read by `computeListLabels` on every render, so a mutation would change
 * labels under a component mid-paint. These functions return a new registry
 * with the new definitions and their allocated ids.
 */

import type { AbstractNum, NumberingLevel, NumberingRegistry, NumInstance } from './ast.js';

/**
 * Allocate an `abstractNumId` above the highest existing id.
 */
export function nextAbstractNumId(abstractNums: Readonly<Record<string, unknown>>): string {
  let highest = -1;
  for (const id of Object.keys(abstractNums)) {
    const n = Number(id);
    if (Number.isInteger(n) && n > highest) highest = n;
  }
  return String(highest + 1);
}

/**
 * Allocate a `numId` above the highest existing id.
 * 
 * Enforces a minimum id of 1, as `w:numId="0"` is reserved and explicitly
 * means "no numbering". A document whose only `w:num` is id 0 must still
 * allocate 1 for the next list.
 */
export function nextNumId(nums: Readonly<Record<string, unknown>>): string {
  let highest = 0;
  for (const id of Object.keys(nums)) {
    const n = Number(id);
    if (Number.isInteger(n) && n > highest) highest = n;
  }
  return String(highest + 1);
}

export function addAbstractNum(
  registry: NumberingRegistry,
  def: Omit<AbstractNum, 'abstractNumId' | 'src'>
): { registry: NumberingRegistry; id: string } {
  const id = nextAbstractNumId(registry.abstractNums);
  
  const abstractNum: AbstractNum = {
    ...def,
    abstractNumId: id,
  };

  const newOrder = registry.abstractNumOrder 
    ? [...registry.abstractNumOrder, id] 
    : undefined;

  return {
    registry: {
      ...registry,
      abstractNums: {
        ...registry.abstractNums,
        [id]: abstractNum,
      },
      ...(newOrder ? { abstractNumOrder: newOrder } : {}),
    },
    id,
  };
}

export function addNum(
  registry: NumberingRegistry,
  abstractNumId: string,
  levelOverrides: Readonly<Record<number, NumberingLevel>> = {},
  startOverrides: Readonly<Record<number, number>> = {}
): { registry: NumberingRegistry; id: string } {
  const id = nextNumId(registry.nums);

  const num: NumInstance = {
    numId: id,
    abstractNumId,
    levelOverrides,
    startOverrides,
  };

  const newOrder = registry.numOrder 
    ? [...registry.numOrder, id] 
    : undefined;

  return {
    registry: {
      ...registry,
      nums: {
        ...registry.nums,
        [id]: num,
      },
      ...(newOrder ? { numOrder: newOrder } : {}),
    },
    id,
  };
}
