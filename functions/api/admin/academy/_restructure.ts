// Merging several lessons into one, and splitting one lesson into several. Pure functions, used both for the discovery outline (before a
// course exists) and for a real course, so the two always do the same thing.
import { LIMITS, newLesson, type DiscoveryDoc, type DLesson } from './_discovery';

export const MAX_PARTS = 5;                       // one lesson can become at most this many
export const MAX_MERGE = 10;

const unique = (xs: string[]) => { const seen = new Set<string>(); return xs.filter(x => { const k = x.trim().toLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; }); };
const joined = (xs: string[]) => unique(xs).join('\n').slice(0, LIMITS.text);

// ---------------------------------------------------------------- the discovery outline
/** The chosen lessons become the target lesson, which stays where it is. Nothing written in any of them is dropped. */
export function mergeDocLessons(doc: DiscoveryDoc, targetId: string, otherIds: string[], title?: string): DiscoveryDoc {
  const all = doc.modules.flatMap(m => m.lessons);
  const picked = new Set([targetId, ...otherIds]);
  const group = all.filter(l => picked.has(l.id));                       // in course order
  const target = group.find(l => l.id === targetId);
  if (!target || group.length < 2) return doc;
  const merged: DLesson = {
    ...target,
    title: title?.trim() || target.title,
    summary: joined(group.map(l => l.summary)),
    objectives: unique(group.flatMap(l => l.objectives)).slice(0, LIMITS.list),
    keyPoints: unique(group.flatMap(l => l.keyPoints)).slice(0, LIMITS.list),
    example: joined(group.map(l => l.example)), mistake: joined(group.map(l => l.mistake)),
    include: joined(group.map(l => l.include)), notes: joined(group.map(l => l.notes)),
    resourceIds: unique(group.flatMap(l => l.resourceIds)),
  };
  return { ...doc, modules: doc.modules.map(m => ({ ...m, lessons: m.lessons.filter(l => l.id === targetId || !picked.has(l.id)).map(l => (l.id === targetId ? merged : l)) })) };
}

/**
 * One lesson becomes 1 + `titles.length` lessons, side by side. `objectives[i]` and `keyPoints[i]` say where line i goes:
 * 0 stays in the lesson, n goes to the n-th new one. The example, mistake and notes stay with the first.
 */
export function splitDocLesson(doc: DiscoveryDoc, lessonId: string, titles: string[], objectives: number[], keyPoints: number[], ids?: string[]): DiscoveryDoc {
  const m = doc.modules.find(x => x.lessons.some(l => l.id === lessonId));
  const total = doc.modules.reduce((n, x) => n + x.lessons.length, 0);
  if (!m || !titles.length || titles.length >= MAX_PARTS) return doc;
  if (m.lessons.length + titles.length > LIMITS.lessonsPerModule || total + titles.length > LIMITS.lessons) return doc;
  const old = m.lessons.find(l => l.id === lessonId)!;
  const lines = (xs: string[], where: number[], n: number) => xs.filter((_, i) => (where[i] || 0) === n);
  const added: DLesson[] = titles.map((t, k) => ({
    ...newLesson(), ...(ids?.[k] ? { lessonId: ids[k] } : {}),
    title: t.trim() || `${old.title} (part ${k + 2})`,
    objectives: lines(old.objectives, objectives, k + 1), keyPoints: lines(old.keyPoints, keyPoints, k + 1),
    resourceIds: [...old.resourceIds], wantVideo: old.wantVideo,
  }));
  const kept = { ...old, objectives: lines(old.objectives, objectives, 0), keyPoints: lines(old.keyPoints, keyPoints, 0) };
  return { ...doc, modules: doc.modules.map(x => (x.id !== m.id ? x : { ...x, lessons: x.lessons.flatMap(l => (l.id === lessonId ? [kept, ...added] : [l])) })) };
}

// ---------------------------------------------------------------- a real lesson's blocks
export interface Block { section_type: string; content: string; is_mandatory?: number | boolean }
export interface Part { block: number; text: string; label: string; type: string }

/** Text cut before each "#" or "##" heading (not inside code fences). */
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

/** What a lesson is made of, as pieces that can go to different lessons: each block, and each headed part of a text block. */
export function partsOf(blocks: Block[]): Part[] {
  return blocks.flatMap((b, i) => (b.section_type === 'markdown' ? splitMarkdown(b.content) : [b.content])
    .map(text => ({ block: i, text, type: b.section_type, label: labelOf(b.section_type, text) })));
}

/** The blocks of each resulting lesson. `assign[p]` is the lesson (0 = the original) that part p goes to. Text from one block is joined again. */
export function distribute(blocks: Block[], assign: number[], lessons: number): Block[][] {
  const out: (Block & { from: number })[][] = Array.from({ length: lessons }, () => []);
  partsOf(blocks).forEach((p, i) => {
    const to = out[assign[i] || 0] || out[0];
    const last = to[to.length - 1];
    if (last && last.from === p.block && p.type === 'markdown') last.content += `\n\n${p.text}`;
    else to.push({ section_type: p.type, content: p.text, is_mandatory: blocks[p.block].is_mandatory, from: p.block });
  });
  return out.map(list => list.map(({ from: _f, ...b }) => b));
}
