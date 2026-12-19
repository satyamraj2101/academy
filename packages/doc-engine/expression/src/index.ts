/**
 * @agmx/expression
 *
 * The expression layer (`DESIGN.md` §7): parser, type checker, evaluator.
 * Pure and total, no host dependency — everything here can be built and
 * proven correct against a `FieldCatalog` alone, before any Studio wiring.
 */

export * from './ast.js';
export * from './parser.js';
export * from './types.js';
export * from './typecheck.js';
export * from './evaluate.js';
export * from './paths.js';
export * from './print.js';
export * from './rule.js';
