// Lesson packs: the lessons of a course (title and content blocks) as one plain JSON file per lesson, so a person or another AI can rewrite, add or
// rearrange the reading content in bulk and the admin can take it back. Pure functions only (no network, no database), so they are unit-tested.
//
// Like script packs (_scriptPack.ts) an import first shows every change and saves nothing. What a pack may do:
// - change a lesson's title and its blocks (add, remove, reorder and edit markdown, quiz, exercise and other blocks);
// - add new lessons (to a module of the course, or to a new module named in the file); they are created hidden from students.
// What it may not do: delete lessons or modules, publish anything, or change a lesson video. A video block is only a reference in the file
// ({ "type": "interactive_video", "ref": "video-1" }); the import puts the stored video back in its place, so a video cannot be broken from a pack.
import { validateExercise } from '../../academy/_exercises';

export const LESSON_PACK_SCHEMA = 1;
export const LESSON_PACK_ROOT = 'clm-lesson-pack';
export const LESSON_PACK_KIND = 'clm-lesson-pack-lesson';

export const BLOCK_TYPES = ['markdown', 'video', 'image', 'ppt', 'quiz', 'assignment', 'interactive_video', 'exercise', 'summary'] as const;
export type BlockType = typeof BLOCK_TYPES[number];
export const MAX_BLOCKS = 60;
export const MAX_BLOCK_CHARS = 900_000;
export const MAX_TITLE = 200;

/** A stored block, as academy_lesson_sections holds it. */
export interface StoredSection { section_type: string; content: string; is_mandatory?: number | boolean | null }

/** A block in the pack's shape. Exactly one of markdown, data, text or ref is set. */
export interface PackBlock {
  type: string;
  mandatory?: boolean;
  /** markdown blocks: the text itself. */
  markdown?: string;
  /** blocks whose stored content is JSON (quiz, exercise, video, image, assignment, summary). */
  data?: unknown;
  /** blocks whose stored content is plain text and not markdown (rare). */
  text?: string;
  /** interactive_video only: which of the lesson's videos this is ("video-1"). Read only. */
  ref?: string;
  /** interactive_video only, for reading: the video's title. Ignored on import. */
  title?: string;
}

export interface PackLessonFile {
  schema: number;
  kind: typeof LESSON_PACK_KIND;
  courseId: string;
  /** Empty for a new lesson. */
  lessonId: string;
  number: string;
  moduleId: string;
  module: string;
  title: string;
  /** For reading: whether students can see it. A pack never changes this. */
  published: boolean;
  /** A fingerprint of title and blocks as exported. If the lesson changed since, the file is held back. Empty for a new lesson. */
  baselineHash: string;
  blocks: PackBlock[];
  /** For a person: anything the AI thinks needs a human (a lesson to delete, a video to remake). The import never acts on these. */
  changeRequests: string[];
}

/** A small stable fingerprint (FNV-1a, 32 bit). It only has to tell "the same" from "different". */
export function fingerprint(value: unknown): string {
  const s = JSON.stringify(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const parseJson = (s: string): { ok: true; v: unknown } | { ok: false } => { try { return { ok: true, v: JSON.parse(s) }; } catch { return { ok: false }; } };
const sortKeys = (v: unknown): unknown => Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v as object).sort().map(k => [k, sortKeys((v as any)[k])])) : v;
const same = (a: unknown, b: unknown) => JSON.stringify(sortKeys(a ?? null)) === JSON.stringify(sortKeys(b ?? null));

/** The stored blocks of a lesson in the pack's shape. Videos become references. */
export function packBlocksOf(sections: StoredSection[]): PackBlock[] {
  let videos = 0;
  return sections.map(s => {
    const type = String(s.section_type || '');
    const mandatory = !!s.is_mandatory;
    const base: PackBlock = { type, ...(mandatory ? { mandatory } : {}) };
    const content = String(s.content ?? '');
    if (type === 'interactive_video') {
      videos += 1;
      const p = parseJson(content);
      const title = p.ok && p.v && typeof p.v === 'object' ? String((p.v as any).title || '') : '';
      return { ...base, ref: `video-${videos}`, ...(title ? { title } : {}) };
    }
    if (type === 'markdown') return { ...base, markdown: content };
    const p = parseJson(content);
    if (p.ok && p.v !== null && typeof p.v === 'object') return { ...base, data: p.v };
    return { ...base, text: content };
  });
}

/** The part of a lesson that a pack compares: its title and blocks (a video counts by its stored content, so a changed video also holds a file back). */
export const baselineOfLesson = (title: string, sections: StoredSection[]) =>
  fingerprint({ title: String(title || ''), blocks: sections.map(s => ({ t: String(s.section_type || ''), c: String(s.content ?? ''), m: !!s.is_mandatory })) });

export function buildLessonPackFile(a: { courseId: string; lessonId: string; number: string; moduleId: string; module: string; title: string; published: boolean; sections: StoredSection[] }): PackLessonFile {
  return {
    schema: LESSON_PACK_SCHEMA, kind: LESSON_PACK_KIND,
    courseId: a.courseId, lessonId: a.lessonId, number: a.number, moduleId: a.moduleId, module: a.module,
    title: a.title, published: a.published,
    baselineHash: baselineOfLesson(a.title, a.sections),
    blocks: packBlocksOf(a.sections),
    changeRequests: [],
  };
}

/** A one-line description of a block, for the preview. */
export function describeBlock(b: PackBlock | StoredSection): string {
  const type = 'section_type' in b ? b.section_type : b.type;
  if (type === 'markdown') {
    const text = 'section_type' in b ? String(b.content ?? '') : String(b.markdown ?? '');
    const first = text.replace(/[#>*_`]/g, '').split('\n').map(x => x.trim()).find(Boolean) || '';
    return `text, ${text.length.toLocaleString('en-US')} characters${first ? `: "${first.slice(0, 70)}${first.length > 70 ? '…' : ''}"` : ''}`;
  }
  if (type === 'interactive_video') return 'lesson video';
  return type || 'block';
}

export interface BlockProblem { message: string }
export interface LessonPlan {
  /** ok: will be saved. none: nothing differs. held: left alone on purpose, with the reason. invalid: breaks a rule, with the problems. */
  state: 'ok' | 'none' | 'held' | 'invalid';
  reason?: string;
  problems: string[];
  /** Plain lines for the preview: what will change. */
  changes: string[];
  changeRequests: string[];
  /** Only when state is ok. */
  create?: boolean;
  title?: string;
  titleChanged?: boolean;
  /** The sections to save, or undefined when the blocks do not change. */
  sections?: { section_type: string; content: string; is_mandatory: number }[];
}

export interface CurrentLesson { lessonId: string; title: string; sections: StoredSection[] }

/**
 * What saving this lesson file would do. `cur` is the lesson as it is now, or null for a new lesson (a file with no lessonId).
 * `quizIds`, when given, is the set of quizzes of the course; a quiz block must point at one of them.
 */
export function planLessonImport(file: any, cur: CurrentLesson | null, opts: { quizIds?: Set<string> } = {}): LessonPlan {
  const out = (state: LessonPlan['state'], reason?: string, problems: string[] = []): LessonPlan => ({ state, reason, problems, changes: [], changeRequests: [] });
  if (!file || file.schema !== LESSON_PACK_SCHEMA || file.kind !== LESSON_PACK_KIND || !Array.isArray(file.blocks)) return out('invalid', 'This is not a lesson pack file (schema, kind or blocks are missing).');
  const changeRequests = Array.isArray(file.changeRequests) ? file.changeRequests.map((x: unknown) => String(x).slice(0, 400)).slice(0, 20) : [];
  const isNew = !cur;
  if (cur && file.baselineHash !== baselineOfLesson(cur.title, cur.sections)) return { ...out('held', 'This lesson was edited in the admin after the file was exported. Export again so nothing newer is overwritten.'), changeRequests };

  const problems: string[] = [];
  const title = typeof file.title === 'string' ? file.title.trim() : '';
  if (!title) problems.push('The lesson needs a title.');
  if (title.length > MAX_TITLE) problems.push(`The title is ${title.length} characters; the limit is ${MAX_TITLE}.`);
  if (file.blocks.length > MAX_BLOCKS) problems.push(`A lesson can have at most ${MAX_BLOCKS} blocks; this one has ${file.blocks.length}.`);

  // The stored videos of the lesson, by reference. Each must appear exactly once; none may be added.
  const videos = new Map<string, StoredSection>();
  let vi = 0;
  for (const s of cur?.sections || []) if (s.section_type === 'interactive_video') videos.set(`video-${++vi}`, s);
  const usedVideos = new Set<string>();

  const sections: { section_type: string; content: string; is_mandatory: number }[] = [];
  (file.blocks as any[]).forEach((b, i) => {
    const at = `block ${i + 1}`;
    if (!b || typeof b !== 'object') { problems.push(`${at}: is not a block.`); return; }
    const type = String(b.type || '');
    if (!(BLOCK_TYPES as readonly string[]).includes(type)) { problems.push(`${at}: "${type}" is not a block type. Use one of: ${BLOCK_TYPES.join(', ')}.`); return; }
    const is_mandatory = b.mandatory ? 1 : 0;
    if (type === 'interactive_video') {
      const ref = String(b.ref || '');
      const v = videos.get(ref);
      if (!v) { problems.push(isNew ? `${at}: a new lesson cannot have a lesson video. Make it in the Video studio after the import.` : `${at}: there is no lesson video "${ref}" in this lesson. A pack cannot add videos.`); return; }
      if (usedVideos.has(ref)) { problems.push(`${at}: the video "${ref}" appears twice.`); return; }
      usedVideos.add(ref);
      sections.push({ section_type: type, content: String(v.content ?? ''), is_mandatory });
      return;
    }
    let content: string;
    if (type === 'markdown') {
      if (typeof b.markdown !== 'string') { problems.push(`${at}: a markdown block needs its text in "markdown".`); return; }
      content = b.markdown;
    } else if (b.data !== undefined) {
      if (b.data === null || typeof b.data !== 'object') { problems.push(`${at}: "data" must be an object.`); return; }
      let data: unknown = b.data;
      if (type === 'exercise') {
        const v = validateExercise(data);
        if (!v.ok) { problems.push(`${at}: the exercise needs fixing: ${v.errors[0]}`); return; }
        data = v.exercise;
      }
      if (type === 'quiz' && opts.quizIds) {
        const qid = String((data as any).quizId || '');
        if (qid && !opts.quizIds.has(qid)) { problems.push(`${at}: the quiz "${qid}" is not a quiz of this course.`); return; }
      }
      content = JSON.stringify(data);
    } else if (typeof b.text === 'string') {
      if (type === 'exercise' || type === 'quiz') { problems.push(`${at}: a ${type} block needs "data".`); return; }
      content = b.text;
    } else { problems.push(`${at}: the block has no content ("markdown", "data" or "text").`); return; }
    if (content.length > MAX_BLOCK_CHARS) { problems.push(`${at}: is ${content.length.toLocaleString('en-US')} characters; the limit is ${MAX_BLOCK_CHARS.toLocaleString('en-US')}. Split it into two blocks.`); return; }
    sections.push({ section_type: type, content, is_mandatory });
  });
  for (const ref of videos.keys()) if (!usedVideos.has(ref)) problems.push(`The lesson video "${ref}" is missing from the file. A pack cannot remove a video; keep its block (you may move it).`);
  if (problems.length) return { ...out('invalid', 'The file does not fit this lesson.', [...new Set(problems)]), changeRequests };

  // A block that means the same as the stored one keeps its stored text exactly, so key order or spacing in JSON is never a change.
  const pool = (cur?.sections || []).map(s => ({ s, used: false }));
  const keyOf = (type: string, content: string) => { if (type === 'markdown') return content; const p = parseJson(content); return p.ok ? JSON.stringify(sortKeys(p.v)) : content; };
  for (const n of sections) {
    const k = keyOf(n.section_type, n.content);
    const hit = pool.find(p => !p.used && p.s.section_type === n.section_type && keyOf(p.s.section_type, String(p.s.content ?? '')) === k);
    if (hit) { hit.used = true; n.content = String(hit.s.content ?? ''); }
  }

  if (isNew) {
    if (!sections.length) problems.push('A new lesson needs at least one block.');
    if (problems.length) return { ...out('invalid', 'The file does not fit a new lesson.', problems), changeRequests };
    return { state: 'ok', problems: [], changeRequests, create: true, title, titleChanged: true, sections, changes: [`New lesson with ${sections.length} block${sections.length === 1 ? '' : 's'} (hidden from students until you publish it)`, ...sections.map((s, i) => `Block ${i + 1}: ${describeBlock(s)}`)] };
  }

  const titleChanged = title !== cur!.title;
  const before = cur!.sections.map(s => ({ t: s.section_type, c: keyOf(s.section_type, String(s.content ?? '')), m: !!s.is_mandatory }));
  const after = sections.map(s => ({ t: s.section_type, c: keyOf(s.section_type, s.content), m: !!s.is_mandatory }));
  const blocksChanged = !same(before, after);
  if (!titleChanged && !blocksChanged) return { ...out('none'), changeRequests };

  const changes: string[] = [];
  if (titleChanged) changes.push(`Title: "${cur!.title}" → "${title}"`);
  if (blocksChanged) changes.push(...diffBlocks(cur!.sections, sections));
  return { state: 'ok', problems: [], changeRequests, title, titleChanged, sections: blocksChanged ? sections : undefined, changes };
}

/** The first place two texts differ, as a short excerpt of each (for the preview). */
export function textChange(a: string, b: string, room = 90): [string, string] {
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  let ea = a.length, eb = b.length; while (ea > i && eb > i && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const start = Math.max(0, a.lastIndexOf(' ', Math.max(0, i - 25)) + 1);
  const cut = (s: string, end: number) => { const t = s.slice(start, Math.max(end, i) + 1).replace(/\s+/g, ' ').trim(); return (start > 0 ? '…' : '') + (t.length > room ? `${t.slice(0, room)}…` : t); };
  return [cut(a, ea), cut(b, eb)];
}

/** Plain lines for what changed between two lists of blocks: kept blocks are matched in order, the rest are added, removed or edited. */
export function diffBlocks(before: StoredSection[], after: StoredSection[]): string[] {
  const out: string[] = [];
  const key = (s: StoredSection) => `${s.section_type}\u0000${String(s.content ?? '')}\u0000${s.is_mandatory ? 1 : 0}`;
  const bk = before.map(key), ak = after.map(key);
  // longest common subsequence: blocks that stayed the same
  const n = bk.length, m = ak.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = bk[i] === ak[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  let i = 0, j = 0;
  const removed: number[] = [], added: number[] = [];
  while (i < n || j < m) {
    if (i < n && j < m && bk[i] === ak[j]) { i++; j++; continue; }
    if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) { added.push(j++); continue; }
    removed.push(i++);
  }
  // a block removed and one of the same type added at about the same place reads as an edit
  const edited: [number, number][] = [];
  for (const a of [...added]) {
    const r = removed.find(x => before[x].section_type === after[a].section_type);
    if (r !== undefined) { edited.push([r, a]); removed.splice(removed.indexOf(r), 1); added.splice(added.indexOf(a), 1); }
  }
  for (const [r, a] of edited) {
    const b = before[r], n = after[a];
    if (b.section_type === 'markdown') { const [was, now] = textChange(String(b.content ?? ''), String(n.content ?? '')); out.push(`Block ${a + 1} text edited (${String(b.content ?? '').length.toLocaleString('en-US')} → ${String(n.content ?? '').length.toLocaleString('en-US')} characters): "${was}" → "${now}"`); }
    else out.push(`Block ${a + 1} edited: ${describeBlock(b)}${b.is_mandatory !== n.is_mandatory && !!b.is_mandatory !== !!n.is_mandatory ? (n.is_mandatory ? ', now required' : ', no longer required') : ''}`);
  }
  for (const a of added) out.push(`Block ${a + 1} added: ${describeBlock(after[a])}`);
  for (const r of removed) out.push(`Block ${r + 1} removed: ${describeBlock(before[r])}`);
  if (!out.length) out.push('Blocks reordered');
  return out;
}

export const LESSON_PACK_INSTRUCTIONS = `# Instructions for the AI that improves these lessons

You were given a folder exported from the SpotCLM Academy admin. Each file in lessons/ is one lesson of the course: its title and its content blocks, in the order a student sees them. Improve, rewrite or extend the lessons as you were asked. The folder will be imported back and a person sees every change before anything is saved.

## Rules that keep the import working

1. Keep every file name. Keep "schema", "kind", "courseId", "lessonId", "moduleId" and "baselineHash" exactly as they are.
2. Edit "title", "blocks" and "changeRequests" only. "number", "module" and "published" are for reading.
3. You may edit, add, remove and reorder blocks. Each block is one of:
   - { "type": "markdown", "markdown": "## Heading\\n\\nText in Markdown." }  (most lessons are mostly this)
   - { "type": "quiz", "data": { "quizId": "..." } }  (keep the quizId as it is; quizzes are edited in the admin)
   - { "type": "exercise", "data": { ... } }  (an interactive exercise; keep its shape)
   - { "type": "summary", "data": { ... } }, { "type": "image", "data": { ... } }, { "type": "video", "data": { ... } }, { "type": "assignment", "data": { ... } }
   - { "type": "interactive_video", "ref": "video-1" }  (the lesson's video)
   Add "mandatory": true to a block the student must complete.
4. Never change, add or remove an "interactive_video" block. You may move it. Its content is not in the file on purpose.
5. Do not delete lessons or files. If a lesson should go, or a video should be remade, write one plain sentence in "changeRequests" for a person.

## Adding a lesson

Add a new file in lessons/ (any name ending in .json, for example 05-04-new-lesson.json) with an empty "lessonId" and "baselineHash":

\`\`\`json
{
  "schema": 1,
  "kind": "${LESSON_PACK_KIND}",
  "courseId": "<the same courseId as the other files>",
  "lessonId": "",
  "number": "",
  "moduleId": "<the moduleId of an existing module, or empty>",
  "module": "<the module's title; with an empty moduleId a module of this title is used or created>",
  "title": "The new lesson's title",
  "published": false,
  "baselineHash": "",
  "blocks": [{ "type": "markdown", "markdown": "..." }],
  "changeRequests": []
}
\`\`\`

New lessons are added at the end of their module and stay hidden from students until a person publishes them.

## Limits (the import refuses a lesson that breaks them)

- title: at most ${MAX_TITLE} characters.
- at most ${MAX_BLOCKS} blocks per lesson; one block at most ${MAX_BLOCK_CHARS.toLocaleString('en-US')} characters.

## Writing

Read course-rules.md if it is in the folder. Do not invent facts, numbers, laws, prices, product names or companies. Write plain, professional sentences. Define a term before you use it. Use Markdown headings (##, ###), short paragraphs, lists and tables where they help a learner.

Return the whole folder as a zip with the same layout.
`;

export const LESSON_PACK_README = `# Lesson pack

Exported from the SpotCLM Academy admin (Course > Curriculum > Lesson packs).

| Path | What it holds | Edit it |
| --- | --- | --- |
| lessons/*.json | One lesson each: title and content blocks. Add a file to add a lesson. | yes |
| course-rules.md | The rules of the course, for the AI (when the course has a plan). | no |
| manifest.json | The modules and lessons that were exported. | no |
| AI-INSTRUCTIONS.md | Rules for the AI that edits the files. | no |

Upload the edited folder (as a zip) or a single lesson file under Course > Curriculum > Lesson packs. You see every change first, you pick which lessons to save, and an import can be undone. Lesson videos are never changed by a pack, nothing is deleted, and new lessons stay hidden until you publish them.
`;
