/**
 * @agmx/ooxml-serialize
 *
 * Writes documents back to `.docx`. The core technique is span splicing:
 * unchanged regions are copied verbatim from the source, so losslessness holds
 * by construction rather than by remembering to preserve each detail.
 */

export * from './splice.js';
export * from './ast.js';
export { emitCommentsXml, type CommentsOptions } from './comments.js';
export { emitNumberingXml, type NumberingEmitOptions } from './numbering.js';
export {
  emitCommentsExtendedXml,
  setResolved,
  type CommentExtendedLike,
  type CommentsExtendedOptions,
} from './comments-extended.js';
export {
  CONTENT_TYPE,
  REL_TYPE,
  ensureOverride,
  ensureRelationship,
  partShell,
  type EnsuredRelationship,
  planCommentParts,
  type PartShell,
  type CommentPartsInput,
  type CommentPartsPlan,
  type NumberingPartInput,
  type NumberingPartPlan,
  planNumberingPart,
} from './package.js';
