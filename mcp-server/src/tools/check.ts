// Testing a course: look at it the way a careful reviewer and a learner would, and say what is wrong and how to fix it. These tools only read.
import { z } from 'zod';
import { q, type AcademyClient } from '../client.js';
import { tool, type ToolDef } from '../tool.js';
import { analyzeCourse, renderLesson, sectionJson, type CourseFacts, type Finding } from '../analyze.js';

/** Everything a check needs, fetched in parallel. A part that cannot be read is left out and said so, never a reason to stop. */
export async function gather(api: AcademyClient, courseId: string, deep: boolean) {
  const missing: string[] = [];
  const soft = <T,>(name: string, p: Promise<T>) => p.catch((e: any) => { missing.push(`${name}: ${e?.message || 'unavailable'}`); return null as T | null; });
  const [structure, quizzes, checklist, reviews, drafts, plans] = await Promise.all([
    api.get(`/academy/courses/${courseId}/structure`),
    soft('quizzes', api.get(`/academy/quizzes${q({ courseId })}`)),
    soft('checklist', api.get(`/academy/course-checklist${q({ courseId })}`)),
    soft('reviews', api.get(`/academy/lesson-reviews${q({ courseId })}`)),
    soft('video scripts', api.get(`/academy/video-drafts${q({ courseId })}`)),
    soft('plans', api.get('/academy/discovery')),
  ]);
  const plan = (plans?.sessions || []).find((s: any) => s.course_id === courseId) || null;
  const compare = plan ? await soft('plan comparison', api.get(`/academy/discovery${q({ id: plan.id, compare: 1 })}`)) : null;
  let quizList = (quizzes?.quizzes || []) as any[];
  const assignmentIds: string[] = [];
  if (deep) {
    quizList = await Promise.all(quizList.map(async x => { const r = await api.get(`/academy/quizzes${q({ id: x.id })}`).catch(() => null); return r ? { ...x, questions: r.questions } : x; }));
    for (const m of structure.structure || []) for (const l of m.lessons || []) {
      const hasAssignment = (l.sections || []).some((s: any) => s.section_type === 'assignment');
      if (hasAssignment) for (const a of (await api.get(`/academy/assignments${q({ lessonId: l.id })}`).catch(() => ({ assignments: [] }))).assignments || []) assignmentIds.push(a.id);
    }
  }
  const facts: CourseFacts = {
    course: structure.course, structure: structure.structure || [], quizzes: quizList, checklist, reviews: Array.isArray(reviews) ? reviews : undefined,
    drafts: Array.isArray(drafts) ? drafts : undefined, assignmentIds: deep ? assignmentIds : undefined,
    plan: plan ? (compare?.plan ? { summary: compare.plan.summary } : undefined) : null,
  };
  return { facts, missing, plan };
}

const report = (a: ReturnType<typeof analyzeCourse>, missing: string[]) => ({
  verdict: a.ok ? (a.counts.warning ? 'Ready to publish, with things worth fixing' : 'Ready to publish') : 'Not ready: blockers found',
  counts: a.counts, summary: a.summary, findings: a.findings, ...(missing.length ? { couldNotRead: missing } : {}),
});

export const checkTools: ToolDef<any>[] = [
  tool({
    name: 'check_course', title: 'Check a course', readOnly: true,
    description: 'Looks over a whole course and lists what is wrong, worst first. Blockers: missing or too-short lesson text, quiz blocks pointing to nothing, quizzes with no questions or a correct answer that is not an option, modules with no lessons, publishing checklist items that are open. Warnings: starter text left in, lessons not reviewed, failed video scripts, differences from the plan. Info: no video, no quiz, no plan. Each finding says where it is and which tool fixes it. deep also reads every quiz question and assignment.',
    input: { course_id: z.string(), deep: z.boolean().optional() },
    run: async ({ course_id, deep }, { api }) => { const { facts, missing } = await gather(api, course_id, !!deep); return report(analyzeCourse(facts), missing); },
  }),
  tool({
    name: 'check_lesson', title: 'Check one lesson', readOnly: true,
    description: 'Checks a single lesson: its text, its quizzes (every question), its video and script, and its review state.',
    input: { course_id: z.string(), lesson_id: z.string() },
    run: async ({ course_id, lesson_id }, { api }) => {
      const { facts, missing } = await gather(api, course_id, true);
      const mod = facts.structure.find(m => (m.lessons || []).some(l => l.id === lesson_id));
      if (!mod) throw new Error(`Lesson ${lesson_id} is not in course ${course_id}.`);
      const one = { ...facts, structure: [{ ...mod, lessons: mod.lessons!.filter(l => l.id === lesson_id) }], plan: undefined };
      const a = analyzeCourse(one);
      const findings = a.findings.filter((f: Finding) => !['course', 'publishing', 'plan'].includes(f.where) && !/^module /.test(f.where));
      return { lesson: mod.lessons!.find(l => l.id === lesson_id)!.title, ok: !findings.some(f => f.severity === 'blocker'), findings, ...(missing.length ? { couldNotRead: missing } : {}) };
    },
  }),
  tool({
    name: 'test_course', title: 'Test a whole course end to end', readOnly: true,
    description: 'The full test: everything check_course finds with deep reading, plus every lesson read as a learner would meet it (text, video, quiz questions, assignment) so a lesson that cannot be read is caught, and a pass/fail line per lesson. Use it before publishing and after big changes.',
    input: { course_id: z.string() },
    run: async ({ course_id }, { api }) => {
      const { facts, missing } = await gather(api, course_id, true);
      const a = analyzeCourse(facts);
      const quizzes = new Map((facts.quizzes || []).map(x => [x.id, x]));
      const lessons: { module: string; lesson: string; pass: boolean; characters: number; blocks: string[]; why?: string }[] = [];
      for (const m of facts.structure) for (const l of m.lessons || []) {
        const sections = l.sections || [];
        let text = '', why: string | undefined;
        try { text = renderLesson({ title: l.title, sections }, quizzes); } catch (e: any) { why = `could not be read: ${e?.message}`; }
        const bad = a.findings.filter(f => f.severity === 'blocker' && f.where.includes(`lesson "${l.title}"`));
        if (!why && bad.length) why = bad[0].text;
        lessons.push({ module: m.title, lesson: l.title, pass: !why, characters: text.length, blocks: sections.map((s: any) => s.section_type), ...(why ? { why } : {}) });
      }
      return { ...report(a, missing), lessonsTested: lessons.length, lessonsPassed: lessons.filter(l => l.pass).length, lessons };
    },
  }),
  tool({
    name: 'find_blocks', title: 'Find content blocks of a kind', readOnly: true,
    description: 'Lists every block of one kind across a course (for example all quiz blocks or all videos) with the lesson they are in. Handy for a tidy-up.',
    input: { course_id: z.string(), type: z.enum(['markdown', 'quiz', 'assignment', 'interactive_video', 'image', 'video', 'ppt', 'exercise']) },
    run: async ({ course_id, type }, { api }) => {
      const s = await api.get(`/academy/courses/${course_id}/structure`);
      const out: any[] = [];
      for (const m of s.structure || []) for (const l of m.lessons || []) for (const b of l.sections || []) if (b.section_type === type) out.push({ module: m.title, lesson: l.title, lessonId: l.id, blockId: b.id, content: type === 'markdown' ? String(b.content || '').slice(0, 160) : sectionJson(b) ?? b.content });
      return out;
    },
  }),
];
