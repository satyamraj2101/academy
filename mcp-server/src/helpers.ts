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

// ---------------------------------------------------------------- the pieces of a lesson, for splitting
// The same cut the server makes (functions/api/admin/academy/_restructure.ts): each block is a piece, and a text block is cut before each
// "#" or "##" heading (not inside code). A test keeps this copy and the server's in step, because split_lesson sends one number per piece.
export interface Piece { index: number; block: number; type: string; label: string; preview: string }

export function splitMarkdown(text: string): string[] {
  const out: string[][] = [[]];
  let fenced = false;
  for (const line of String(text || '').split('\n')) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    if (!fenced && /^#{1,2}\s/.test(line) && out[out.length - 1].join('').trim()) out.push([]);
    out[out.length - 1].push(line);
  }
  return out.map(x => x.join('\n').trim()).filter(Boolean);
}

const NAMES: Record<string, string> = { interactive_video: 'Video', quiz: 'Quiz', assignment: 'Assignment', exercise: 'Exercise' };
const labelOf = (type: string, content: string) => {
  if (type === 'markdown') return content.split('\n')[0].replace(/^#+\s*/, '').slice(0, 90) || 'Text';
  let title = ''; try { const j = JSON.parse(content); title = String(j?.title || j?.question || '').slice(0, 70); } catch { /* not JSON */ }
  return `${NAMES[type] || type}${title ? `: ${title}` : ''}`;
};

export function piecesOf(blocks: { section_type: string; content: string }[]): Piece[] {
  const out: Piece[] = [];
  blocks.forEach((b, i) => {
    for (const text of (b.section_type === 'markdown' ? splitMarkdown(b.content) : [b.content])) {
      out.push({ index: out.length, block: i, type: b.section_type, label: labelOf(b.section_type, text), preview: text.replace(/\s+/g, ' ').slice(0, 140) });
    }
  });
  return out;
}
