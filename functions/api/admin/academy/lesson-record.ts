import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission } from '../middleware';
import { parseDoc } from './_planChangeDb';
import { memoryForLesson } from './_memoryDb';

interface Env { DB?: D1Database }
export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;

/** The parts of the plan the video engine turns into the course's own rules (oracle-runner/src/stage/course-rules.mjs): the brief, the requirements, the glossary and, per lesson, its title and notes ("New terms: ..."). */
export function planForRules(doc: ReturnType<typeof parseDoc>) {
  let n = 0;
  return {
    brief: doc.brief, requirements: doc.requirements, ...(doc.world ? { world: doc.world } : {}),
    glossary: doc.glossary.slice(0, 160).map(g => ({ term: g.term, definition: g.definition.slice(0, 200) })),
    lessons: doc.modules.flatMap((m, mi) => m.lessons.map((l, li) => ({ id: l.lessonId || '', title: l.title, moduleNo: mi + 1, no: li + 1, n: ++n, notes: String(l.notes || '').slice(0, 400), ...(l.longer ? { longer: { minutes: l.longer.minutes, reason: l.longer.reason, approved: !!l.longer.approvedBy } } : {}) }))),
  };
}

// GET /lesson-record?courseId=&lessonId=   the lesson's record in the course plan (summary, goals, key points ...) and the lessons around it.
// The script writer reads it when a lesson has no text yet (ST-G); the lesson board and the plan view read the same record.
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  if (!hasPermission(auth.context.admin, 'academy')) return errorResponse('Forbidden', 403);
  const { db } = auth.context;
  const q = new URL(request.url).searchParams;
  const courseId = q.get('courseId') || '', lessonId = q.get('lessonId') || '';
  if (!ID.test(courseId) || !ID.test(lessonId)) return errorResponse('courseId and lessonId are required', 400);
  const row = await db.prepare('SELECT id, doc, version FROM academy_discovery WHERE course_id = ? ORDER BY updated_at DESC LIMIT 1').bind(courseId).first() as any;
  // course memory is told to the writer even when the course has no plan: the rules and what was rejected before (M2, M3, N6)
  if (!row) return corsResponse({ record: null, memory: await memoryForLesson(db, courseId, lessonId) });
  const plan = planForRules(parseDoc(row.doc));
  const doc = parseDoc(row.doc);
  const all = doc.modules.flatMap(m => m.lessons.map(l => ({ m, l })));
  const at = all.findIndex(x => x.l.lessonId === lessonId);
  if (at < 0) return corsResponse({ record: null, plan, memory: await memoryForLesson(db, courseId, lessonId) });
  const { m, l } = all[at];
  return corsResponse({
    discoveryId: row.id, version: row.version, plan,
    record: { title: l.title, module: m.title, summary: l.summary, objectives: l.objectives, keyPoints: l.keyPoints, mistake: l.mistake, example: l.example, include: l.include, notes: l.notes },
    before: all[at - 1]?.l.title || '', after: all[at + 1]?.l.title || '',
    memory: await memoryForLesson(db, courseId, lessonId, { module: m.title, before: all[at - 1]?.l.title || '', after: all[at + 1]?.l.title || '' }),
  });
};
