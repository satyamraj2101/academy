// Courses: find them, read the whole of one, create and change them, publish them.
import { z } from 'zod';
import { q } from '../client.js';
import { tool, type ToolDef } from '../tool.js';

const level = z.enum(['Beginner', 'Intermediate', 'Advanced', 'Expert']);

export const courseTools: ToolDef<any>[] = [
  tool({
    name: 'list_courses', title: 'List courses', readOnly: true,
    description: 'Lists courses, newest first, with status (draft or published), level, price and student count.',
    input: { page: z.number().int().min(1).optional(), page_size: z.number().int().min(1).max(100).optional() },
    run: ({ page, page_size }, { api }) => api.get(`/academy/courses${q({ page, pageSize: page_size })}`),
  }),
  tool({
    name: 'get_course', title: 'Read a course', readOnly: true,
    description: 'The course record: title, description, level, duration, category, price, status, certificate setting, picture, instructor.',
    input: { course_id: z.string() },
    run: ({ course_id }, { api }) => api.get(`/academy/courses${q({ id: course_id })}`),
  }),
  tool({
    name: 'get_course_overview', title: 'See the whole course at once', readOnly: true,
    description: 'Everything about one course in one read: the course, every module and lesson with its content blocks (text length, quiz, assignment, video), the quizzes, the publishing checklist, the review state of each lesson, the video scripts, and the plan comparison. Start here when you meet a course you have not seen.',
    input: { course_id: z.string(), include_text: z.boolean().optional().describe('Include each lesson\'s full text. Default: only its length and first lines.') },
    run: async ({ course_id, include_text }, { api }) => {
      const [structure, quizzes, checklist, reviews, drafts, plans] = await Promise.all([
        api.get(`/academy/courses/${course_id}/structure`),
        api.get(`/academy/quizzes${q({ courseId: course_id })}`).catch(() => ({ quizzes: [] })),
        api.get(`/academy/course-checklist${q({ courseId: course_id })}`).catch(() => null),
        api.get(`/academy/lesson-reviews${q({ courseId: course_id })}`).catch(() => null),
        api.get(`/academy/video-drafts${q({ courseId: course_id })}`).catch(() => []),
        api.get('/academy/discovery').catch(() => ({ sessions: [] })),
      ]);
      const plan = (plans.sessions || []).find((s: any) => s.course_id === course_id) || null;
      const compare = plan ? (await api.get(`/academy/discovery${q({ id: plan.id, compare: 1 })}`).catch(() => null))?.plan?.summary ?? null : null;
      const modules = (structure.structure || []).map((m: any) => ({
        id: m.id, title: m.title, description: m.description, order: m.sort_order,
        lessons: (m.lessons || []).map((l: any) => {
          const md = (l.sections || []).filter((s: any) => s.section_type === 'markdown').map((s: any) => s.content || '').join('\n\n');
          return {
            id: l.id, title: l.title, order: l.sort_order, published: !!l.is_published, preview: !!l.is_preview,
            blocks: (l.sections || []).map((s: any) => s.section_type), textChars: md.length, text: include_text ? md : md.slice(0, 200),
          };
        }),
      }));
      return { course: structure.course, modules, quizzes: quizzes.quizzes || [], checklist, reviews, videoScripts: drafts, plan: plan ? { id: plan.id, title: plan.title, summary: compare } : null };
    },
  }),
  tool({
    name: 'get_course_structure', title: 'Read the structure of a course', readOnly: true,
    description: 'The modules and lessons of a course with all their content blocks (the raw block JSON).',
    input: { course_id: z.string() },
    run: ({ course_id }, { api }) => api.get(`/academy/courses/${course_id}/structure`),
  }),
  tool({
    name: 'create_course', title: 'Create an empty course',
    description: 'Creates an empty draft course. Prefer create_plan, then create_course_from_plan: the plan keeps the work organised and tracked. Use this only for a quick shell.',
    input: { title: z.string(), description: z.string().optional(), long_description: z.string().optional(), level: level.optional(), duration: z.string().optional(), category: z.string().optional(), price_usd_cents: z.number().int().min(0).optional(), price_inr_cents: z.number().int().min(0).optional() },
    run: ({ title, description, long_description, level, duration, category, price_usd_cents, price_inr_cents }, { api }) =>
      api.post('/academy/courses', { title, description, long_description, level, duration, category, price_usd: price_usd_cents, price_inr: price_inr_cents, status: 'draft' }),
  }),
  tool({
    name: 'update_course', title: 'Change a course',
    description: 'Changes fields of a course (the rest stay as they are). Does not publish: use publish_course for that.',
    input: { course_id: z.string(), title: z.string().optional(), description: z.string().optional(), long_description: z.string().optional(), level: level.optional(), duration: z.string().optional(), category: z.string().optional(), price_usd_cents: z.number().int().min(0).optional(), price_inr_cents: z.number().int().min(0).optional(), has_certification: z.boolean().optional() },
    run: async ({ course_id, price_usd_cents, price_inr_cents, has_certification, ...rest }, { api }) => {
      // the courses endpoint replaces the whole record, so the current one is read first and only the given fields are changed
      const cur = await api.get(`/academy/courses${q({ id: course_id })}`);
      const next: any = { ...cur, id: course_id };
      for (const [k, v] of Object.entries(rest)) if (v !== undefined) next[k] = v;
      if (price_usd_cents !== undefined) next.price_usd = price_usd_cents;
      if (price_inr_cents !== undefined) next.price_inr = price_inr_cents;
      if (has_certification !== undefined) next.has_certification = has_certification ? 1 : 0;
      return api.put('/academy/courses', next);
    },
  }),
  tool({
    name: 'publish_course', title: 'Publish or unpublish a course',
    description: 'Makes a course live (published: true) or hides it (false). Publishing notifies every active student. Required checklist items (lesson text, reviews, title, lessons) must be met, otherwise it is refused and the open items are listed; override_reason publishes anyway and records that. Never publish without the user asking for it.',
    input: { course_id: z.string(), published: z.boolean(), override_reason: z.string().optional().describe('Why publishing is right although a required item is open. Recorded.') },
    run: async ({ course_id, published, override_reason }, { api }) => {
      if (published) {
        const cl = await api.get(`/academy/course-checklist${q({ courseId: course_id })}`);
        const open = cl.items.filter((i: any) => i.required && !i.ok);
        if (open.length && !override_reason) throw new Error(`The course is not ready to publish. Open required items: ${open.map((i: any) => `${i.label} (${i.detail})`).join('; ')}. Fix them, or pass override_reason.`);
        if (open.length) await api.post('/academy/course-checklist', { courseId: course_id, unmet: open.map((i: any) => `${i.id}: ${override_reason}`) });
      }
      const cur = await api.get(`/academy/courses${q({ id: course_id })}`);
      return api.put('/academy/courses', { ...cur, id: course_id, status: published ? 'published' : 'draft' });
    },
  }),
  tool({
    name: 'duplicate_course', title: 'Duplicate a course',
    description: 'Deep-copies a course (modules, lessons, quizzes, assignments) into a new draft. Video scripts, reviews and the plan are not copied.',
    input: { course_id: z.string() },
    run: ({ course_id }, { api }) => api.post(`/academy/courses/${course_id}/duplicate`, {}),
  }),
];
