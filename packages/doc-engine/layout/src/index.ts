/**
 * @agmx/layout
 *
 * Page composition. Pure and isomorphic: the browser measures text, this
 * package decides where pages break. Keeping those two jobs apart is what makes
 * pagination testable in Node and keeps a Canvas/WASM measurer a drop-in
 * replacement rather than a rewrite.
 */

export * from './measure.js';
export * from './table.js';
export * from './sections.js';
export * from './paginate.js';
