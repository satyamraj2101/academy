/**
 * @agmx/ooxml-model
 *
 * The document AST, the unit system, and the opaque-preservation model.
 * Zero runtime dependencies and isomorphic by design: this package runs in the
 * browser, in Node, and inside a 128 MB Worker isolate.
 */

export * from './units.js';
export * from './build.js';
export * from './toggle.js';
export * from './raw.js';
export * from './ast.js';
export * from './ids.js';
export * from './resolve.js';
export * from './list.js';
export * from './list-authoring.js';
export * from './notes.js';
export * from './fields.js';
export * from './comments.js';
export * from './comment-authoring.js';
export * from './template-fields.js';
export * from './conditional-regions.js';
export * from './variant-tables.js';
export * from './field-bindings.js';
export * from './signature-blocks.js';
