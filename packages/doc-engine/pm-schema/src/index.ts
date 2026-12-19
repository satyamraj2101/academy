/**
 * @agmx/pm-schema
 *
 * The ProseMirror schema derived from the OOXML model, and the mapping in both
 * directions. Isomorphic and free of editor-view concerns, so the AST↔PM
 * round-trip can be tested in Node without a browser or an editor.
 */

export { schema, MARK_ORDER, WRAPPER_MARKS, ATOM_NODES, type OoxmlAttr } from './schema.js';
export { astToPm, pmToAst } from './convert.js';
export { invalidateSrc } from './invalidate.js';
export { stashAtomMarks, restoreAtomMarks } from './atom-marks.js';
