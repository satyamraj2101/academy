/**
 * @agmx/layout-dom
 *
 * The browser side of the measurement seam. Swapping this for a Canvas/WASM
 * implementation is a package substitution, not a rewrite — which is the whole
 * reason the seam exists.
 */
export * from './dom-measurer.js';
export * from './font-metrics.js';
