import type { AcademyClient } from './client.js';
import { sectionJson } from './analyze.js';

/** One lesson with its content blocks, found in the course structure (the only place all of a lesson's blocks are read together). */
export async function lessonWithSections(api: AcademyClient, courseId: string, lessonId: string) {
  const s = await api.get(`/academy/courses/${courseId}/structure`);
  for (const m of s.structure || []) for (const l of m.lessons || []) if (l.id === lessonId) return { course: s.course, module: m, lesson: l, sections: (l.sections || []) as any[] };
  throw new Error(`Lesson ${lessonId} was not found in course ${courseId}.`);
}

export interface BlockIn { section_type: string; content: string; is_mandatory: boolean }
export const toBlock = (s: any): BlockIn => ({ section_type: s.section_type, content: typeof s.content === 'string' ? s.content : JSON.stringify(s.content ?? ''), is_mandatory: !!s.is_mandatory });

/** The blocks of a lesson as they are saved: a replace of the whole list. */
export const saveBlocks = (api: AcademyClient, lessonId: string, blocks: BlockIn[]) => api.put(`/academy/lessons/${lessonId}/sections`, { sections: blocks });

/** Adds a quiz or assignment block to a lesson (once), at the end or at a position, keeping every other block. */
export async function attachBlock(api: AcademyClient, courseId: string, lessonId: string, type: 'quiz' | 'assignment', refId: string, position?: number) {
  const { sections } = await lessonWithSections(api, courseId, lessonId);
  const key = type === 'quiz' ? 'quizId' : 'assignmentId';
  const blocks = sections.map(toBlock);
  if (sections.some(s => s.section_type === type && sectionJson(s)?.[key] === refId)) return { attached: false, note: `The lesson already shows this ${type}.` };
  const block = { section_type: type, content: JSON.stringify({ [key]: refId }), is_mandatory: true };
  blocks.splice(position === undefined ? blocks.length : Math.max(0, Math.min(blocks.length, position)), 0, block);
  await saveBlocks(api, lessonId, blocks);
  return { attached: true };
}
