/**
 * @agmx/fidelity
 *
 * The canonical XML differ, extracted so there is exactly one definition of
 * "did we lose anything" in the codebase.
 *
 * It lived inside the corpus tool until the studio needed the same answer and
 * grew a crude whitespace-collapse lookalike instead. That lookalike reported
 * failures on files the real differ passed — a fidelity indicator that lies is
 * worse than none, because it gets believed. One implementation, shared.
 *
 * Isomorphic on purpose: the CI suite runs it in Node, the studio runs it in a
 * browser tab.
 */

export * from './canonicalize.js';
export * from './diff.js';
export * from './classify.js';
