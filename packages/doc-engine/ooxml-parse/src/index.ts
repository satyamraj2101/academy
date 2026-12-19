/**
 * @agmx/ooxml-parse
 *
 * Reads a `.docx` package into the document AST. Node-targeted: this is the
 * package the plan deliberately keeps out of Cloudflare Workers, because a large
 * document can hold the unzipped bytes, the parsed tree, and the AST at once and
 * blow straight through a 128 MB isolate.
 */

export * from './xml/scan.js';
export * from './package/opc.js';
export * from './import/body.js';
export * from './import/styles.js';
export { importComments, commentText, commentParagraphs } from './import/comments.js';
export { importCommentsExtended, type CommentExtended } from './import/comments-extended.js';
export { importFootnotes, importEndnotes } from './import/footnotes.js';
export { importChart, resolveCharts } from './import/charts.js';
export { importDiagram, resolveDiagrams } from './import/diagrams.js';
export * from './import/parts.js';
