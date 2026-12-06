// The body of a course: modules, lessons and what is in a lesson.
import { z } from 'zod';
import { q } from '../client.js';
import { tool, type ToolDef } from '../tool.js';
import { lessonWithSections, saveBlocks, toBlock, type BlockIn } from '../helpers.js';
import { renderLesson, sectionJson } from '../analyze.js';

const blockType = z.enum(['markdown', 'image', 'video', 'ppt', 'quiz', 'assignment', 'exercise', 'interactive_video']);
const blockSchema = z.object({
  type: blockType,
  content: z.union([z.string(), z.record(z.any())]).describe('markdown: the text. quiz: {"quizId": "..."}. assignment: {"assignmentId": "..."}. image/video/ppt: the file address. Other blocks: their JSON.'),
  mandatory: z.boolean().optional().describe('Learners must complete it. Default true.'),
});
const toIn = (b: z.infer<typeof blockSchema>): BlockIn => ({ section_type: b.type, content: typeof b.content === 'string' ? b.content : JSON.stringify(b.content), is_mandatory: b.mandatory !== false });

export const structureTools: ToolDef<any>[] = [
  tool({
    name: 'create_module', title: 'Add a module',
    description: 'Adds a module at the end of a course.',
    input: { course_id: z.string(), title: z.string(), description: z.string().optional() },
    run: ({ course_id, title, description }, { api }) => api.post('/academy/modules', { course_id, title, description: description || '' }),
  }),
  tool({
    name: 'update_module', title: 'Change a module',
    description: 'Changes a module\'s title, description, publish state or drip settings. Fields you leave out stay.',
    input: { course_id: z.string(), module_id: z.string(), title: z.string().optional(), description: z.string().optional(), is_published: z.boolean().optional(), drip_days: z.number().int().min(0).nullable().optional(), unlock_date: z.string().nullable().optional() },
    run: async ({ course_id, module_id, is_published, ...rest }, { api }) => {
      const cur = ((await api.get(`/academy/modules${q({ courseId: course_id })}`)).modules || []).find((m: any) => m.id === module_id);
      if (!cur) throw new Error(`Module ${module_id} is not in course ${course_id}.`);
      const next: any = { ...cur };
      for (const [k, v] of Object.entries(rest)) if (v !== undefined) next[k] = v;
      if (is_published !== undefined) next.is_published = is_published ? 1 : 0;
      return api.put('/academy/modules', next);
    },
  }),
  tool({
    name: 'delete_module', title: 'Delete a module', destructive: true,
    description: 'Deletes a module with all its lessons and their content. Quizzes of the module stay in the course.',
    input: { module_id: z.string() },
    run: ({ module_id }, { api }) => api.del(`/academy/modules${q({ id: module_id })}`),
  }),
  tool({
    name: 'reorder_modules', title: 'Put the modules in order',
    description: 'Sets the order of all modules of a course. Give every module id once, in the new order.',
    input: { course_id: z.string(), module_ids: z.array(z.string()).min(1) },
    run: async ({ course_id, module_ids }, { api }) => {
      const mods = (await api.get(`/academy/modules${q({ courseId: course_id })}`)).modules || [];
      const have = new Set(mods.map((m: any) => m.id));
      if (module_ids.length !== have.size || module_ids.some((i: string) => !have.has(i)) || new Set(module_ids).size !== module_ids.length) throw new Error(`Give every one of the course's ${have.size} module ids exactly once.`);
      for (const [i, id] of module_ids.entries()) { const m = mods.find((x: any) => x.id === id); if (m.sort_order !== i + 1) await api.put('/academy/modules', { ...m, sort_order: i + 1 }); }
      return { ok: true, order: module_ids };
    },
  }),
  tool({
    name: 'create_lesson', title: 'Add a lesson',
    description: 'Adds a lesson at the end of a module, with its text as one markdown block. Write real lesson text (at least 120 characters; a lesson with less cannot be published). Videos are made separately from the text.',
    input: { module_id: z.string(), title: z.string(), markdown: z.string().optional(), is_preview: z.boolean().optional().describe('Anyone can open it without enrolling.') },
    run: async ({ module_id, title, markdown, is_preview }, { api }) => {
      const l = await api.post('/academy/lessons', { module_id, title, content_type: 'blocks', is_preview: is_preview ? 1 : 0 });
      if (markdown?.trim()) await saveBlocks(api, l.id, [{ section_type: 'markdown', content: markdown, is_mandatory: true }]);
      return l;
    },
  }),
  tool({
    name: 'get_lesson', title: 'Read a lesson', readOnly: true,
    description: 'A lesson with all its content blocks (text, videos, quizzes, assignments), each parsed. Needs the course id.',
    input: { course_id: z.string(), lesson_id: z.string() },
    run: async ({ course_id, lesson_id }, { api }) => {
      const { lesson, module, sections } = await lessonWithSections(api, course_id, lesson_id);
      const { sections: _s, ...rest } = lesson;
      return { lesson: rest, module: { id: module.id, title: module.title }, blocks: sections.map((s: any) => ({ id: s.id, type: s.section_type, order: s.sort_order, mandatory: !!s.is_mandatory, content: s.section_type === 'markdown' ? s.content : sectionJson(s) ?? s.content })) };
    },
  }),
  tool({
    name: 'preview_lesson', title: 'Read a lesson as a learner sees it', readOnly: true,
    description: 'The lesson as plain text, the way a learner meets it: the text, then a line for each video, the quiz questions, the assignment. Use it to judge a lesson without opening the site.',
    input: { course_id: z.string(), lesson_id: z.string() },
    run: async ({ course_id, lesson_id }, { api }) => {
      const { lesson, sections } = await lessonWithSections(api, course_id, lesson_id);
      const quizzes = new Map<string, any>();
      for (const s of sections) if (s.section_type === 'quiz') { const id = sectionJson(s)?.quizId; if (id) { const r = await api.get(`/academy/quizzes${q({ id })}`).catch(() => null); if (r?.quiz) quizzes.set(id, { id, title: r.quiz.title, questions: r.questions }); } }
      return renderLesson({ title: lesson.title, sections }, quizzes);
    },
  }),
  tool({
    name: 'update_lesson', title: 'Change a lesson\'s settings',
    description: 'Changes a lesson\'s title, preview and publish flags, or its drip schedule (days after enrolment, or a fixed date). Fields you leave out stay. Its content is changed with set_lesson_text or set_lesson_content.',
    input: { lesson_id: z.string(), title: z.string().optional(), is_preview: z.boolean().optional(), is_published: z.boolean().optional(), drip_days: z.number().int().min(0).nullable().optional(), unlock_date: z.string().nullable().optional() },
    run: async ({ lesson_id, is_preview, is_published, ...rest }, { api }) => {
      const { lesson: cur } = await api.get(`/academy/lessons${q({ id: lesson_id })}`);
      const next: any = { ...cur, id: lesson_id };
      for (const [k, v] of Object.entries(rest)) if (v !== undefined) next[k] = v;
      if (is_preview !== undefined) next.is_preview = is_preview ? 1 : 0;
      if (is_published !== undefined) next.is_published = is_published ? 1 : 0;
      return api.put('/academy/lessons', next);
    },
  }),
  tool({
    name: 'move_lesson', title: 'Move a lesson to another module',
    description: 'Moves a lesson to the end of another module of the same course.',
    input: { lesson_id: z.string(), module_id: z.string() },
    run: async ({ lesson_id, module_id }, { api }) => { const { lesson: cur } = await api.get(`/academy/lessons${q({ id: lesson_id })}`); return api.put('/academy/lessons', { ...cur, id: lesson_id, module_id, sort_order: 9999 }); },
  }),
  tool({
    name: 'reorder_lessons', title: 'Put the lessons of a module in order',
    description: 'Sets the order of all lessons of one module. Give every lesson id of the module once, in the new order.',
    input: { module_id: z.string(), lesson_ids: z.array(z.string()).min(1) },
    run: async ({ module_id, lesson_ids }, { api }) => {
      const ls = (await api.get(`/academy/lessons${q({ moduleId: module_id })}`)).lessons || [];
      const have = new Set(ls.map((l: any) => l.id));
      if (lesson_ids.length !== have.size || lesson_ids.some((i: string) => !have.has(i)) || new Set(lesson_ids).size !== lesson_ids.length) throw new Error(`Give every one of the module's ${have.size} lesson ids exactly once.`);
      for (const [i, id] of lesson_ids.entries()) { const l = ls.find((x: any) => x.id === id); if (l.sort_order !== i + 1) await api.put('/academy/lessons', { ...l, sort_order: i + 1 }); }
      return { ok: true, order: lesson_ids };
    },
  }),
  tool({
    name: 'delete_lesson', title: 'Delete a lesson', destructive: true,
    description: 'Deletes a lesson with its content blocks and assignments. A video made for it is not kept.',
    input: { lesson_id: z.string() },
    run: ({ lesson_id }, { api }) => api.del(`/academy/lessons${q({ id: lesson_id })}`),
  }),
  tool({
    name: 'set_lesson_text', title: 'Write the text of a lesson',
    description: 'Sets the lesson\'s text (markdown). It replaces the lesson\'s markdown block(s) with one, in the place of the first, and keeps every other block (videos, quizzes, assignments). The previous text is kept in the lesson\'s version history. Lesson text drives the video scripts, so write it as the teaching itself: no placeholders.',
    input: { course_id: z.string(), lesson_id: z.string(), markdown: z.string().min(1) },
    run: async ({ course_id, lesson_id, markdown }, { api }) => {
      const { sections } = await lessonWithSections(api, course_id, lesson_id);
      const blocks = sections.map(toBlock), first = blocks.findIndex(b => b.section_type === 'markdown');
      const next = blocks.filter(b => b.section_type !== 'markdown');
      next.splice(first < 0 ? 0 : first, 0, { section_type: 'markdown', content: markdown, is_mandatory: true });
      await saveBlocks(api, lesson_id, next);
      return { ok: true, characters: markdown.length, blocks: next.map(b => b.section_type) };
    },
  }),
  tool({
    name: 'set_lesson_content', title: 'Replace all the blocks of a lesson',
    description: 'Replaces every content block of a lesson with the list you give, in that order. The previous blocks are kept in the lesson\'s version history. A video block the lesson has that is not in your list is kept at the end, so a video is never lost by accident.',
    input: { course_id: z.string(), lesson_id: z.string(), blocks: z.array(blockSchema).min(1) },
    run: async ({ course_id, lesson_id, blocks }, { api }) => {
      const { sections } = await lessonWithSections(api, course_id, lesson_id);
      const next = (blocks as z.infer<typeof blockSchema>[]).map(toIn);
      const given = new Set(next.filter(b => b.section_type === 'interactive_video').map(b => sectionJson(b)?.videoId));
      const kept = sections.filter((s: any) => s.section_type === 'interactive_video' && !given.has(sectionJson(s)?.videoId)).map(toBlock);
      await saveBlocks(api, lesson_id, [...next, ...kept]);
      return { ok: true, blocks: [...next, ...kept].map(b => b.section_type), keptVideos: kept.length };
    },
  }),
  tool({
    name: 'mark_lesson_reviewed', title: 'Mark a lesson reviewed',
    description: 'Records that the lesson was read and approved (a course cannot be published until every lesson is reviewed). A review stands only until the lesson text is saved again. Only do this when a person has actually reviewed the lesson, or the user told you to.',
    input: { lesson_id: z.string(), reviewed: z.boolean(), note: z.string().optional() },
    run: ({ lesson_id, reviewed, note }, { api }) => api.post('/academy/lesson-reviews', { lessonId: lesson_id, reviewed, ...(note ? { note } : {}) }),
  }),
];
