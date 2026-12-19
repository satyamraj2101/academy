/**
 * @agmx/resolution
 *
 * Resolution (`PROJECT-PLAN.md` Phase B items 6-7): document + values in,
 * final document out. Depends on both `@agmx/ooxml-model` (the AST, field/
 * condition/variant classification) and `@agmx/expression` (deciding
 * conditions) — the integration point Phase B4's expression language and
 * B1-B3's tagged content controls were both built toward.
 */

export * from './types.js';
export * from './resolve.js';
export * from './references.js';
export * from './manifest.js';
export * from './validation.js';
export * from './harness.js';
