/**
 * @agmx/redline
 *
 * Tracked changes as tree transforms, and the comparison engine that produces
 * them from two clean versions. Pure and isomorphic: no DOM, no editor, so the
 * whole thing is testable in Node and can run in a Worker.
 */

export {
  acceptRevisions,
  rejectRevisions,
  listRevisions,
  finalText,
  originalText,
  type RevisionKind,
  type RevisionSummary,
  type RevisionFilter,
} from './revisions.js';

export {
  compareVersions,
  diffTokens,
  similarity,
  tokenize,
  type CompareOptions,
  type Op,
} from './compare.js';
