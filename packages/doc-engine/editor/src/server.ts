/**
 * `@agmx/editor/server` — the genuinely DOM-free half of this package.
 *
 * A separate entry point, not just more names exported from `./index.ts`,
 * because the main barrel re-exports `AgmxEditor`, which pulls in React,
 * ProseMirror, and y-prosemirror. A NestJS process importing `parseDocx`
 * has no reason to load any of that — it's dead weight at best, and
 * untested-in-Node risk at worst (nothing here has actually verified those
 * packages import cleanly outside a browser, and there's no reason to bet
 * on it when a clean second entry point avoids the question entirely).
 *
 * `parseDocx`/`serializeDocx` are what they are on the browser side too —
 * this isn't a fork, just a narrower door into the same `engine.js`.
 */

export { parseDocx, serializeDocx, type DocxCore, type SaveOptions } from './engine.js';

// Same DOM-free reasoning as the exports above: a NestJS process reconciling
// a just-attached document's content controls (agreemetrix-platform#70)
// needs to walk `DocxCore.body.children` the same way `generateFromEngineDocument`
// already does, without pulling in `@agmx/ooxml-model` as a whole separate
// workspace dependency of apps/api.
export { collectFieldBindings, type ObservedBinding } from '@agmx/ooxml-model';
