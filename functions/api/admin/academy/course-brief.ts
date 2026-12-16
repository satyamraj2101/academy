import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { runAi, type AiEnv } from './_aiText';
import { batched, seed } from './_briefStore';
import { discoveryText, type DiscoveryDoc, type DResource } from './_discovery';
import { BRIEF_BUDGET, briefProgress, briefText, cleanAnswers, cleanSuggestions, type BriefRow } from './_videoWorkflow';

interface Env extends AiEnv { DB?: D1Database }

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;
async function lessonsOf(db: D1Database, courseId: string) {
  const { results } = await db.prepare(`
    SELECT l.id, l.title, m.title AS module_title,
      (SELECT COALESCE(SUM(CASE WHEN s.content LIKE '%Expand this lesson with the AI studio tab%' THEN 0 ELSE LENGTH(s.content) END), 0) FROM academy_lesson_sections s WHERE s.lesson_id = l.id AND s.section_type = 'markdown') AS chars,
      EXISTS(SELECT 1 FROM academy_lesson_sections s WHERE s.lesson_id = l.id AND s.section_type = 'interactive_video') AS has_video
    FROM academy_lessons l JOIN academy_modules m ON m.id = l.module_id
    WHERE m.course_id = ? ORDER BY m.sort_order, l.sort_order
  `).bind(courseId).all();
  return (results || []) as { id: string; title: string; module_title: string; chars: number; has_video: number }[];
}

async function discoveryFor(db: D1Database, courseId: string, lessonId: string): Promise<string> {
  try {
    const d = await db.prepare('SELECT id, doc FROM academy_discovery WHERE course_id = ? ORDER BY updated_at DESC LIMIT 1').bind(courseId).first() as any;
    if (!d) return '';
    const { results } = await db.prepare('SELECT id, kind, name, url, mime, size, text, note FROM academy_discovery_resources WHERE discovery_id = ?').bind(d.id).all();
    const resources = ((results || []) as any[]).map(r => ({ ...r, url: r.url || '', mime: r.mime || '', text: r.text || '', note: r.note || '' })) as DResource[];
    return discoveryText(JSON.parse(d.doc) as DiscoveryDoc, resources, lessonId).text;
  } catch { return ''; }                      // the discovery tables may not exist yet on an older database; the brief alone still works
}

const rowsOf = async (db: D1Database, courseId: string) =>
  ((await db.prepare('SELECT lesson_id, qkey, question, answer, skipped, required, source, updated_by, updated_at FROM academy_course_briefs WHERE course_id = ? ORDER BY lesson_id, required DESC, created_at, qkey').bind(courseId).all()).results || []) as unknown as (BriefRow & { updated_by?: string; updated_at?: string })[];

// GET  /course-brief?courseId=            the questions with their answers, how far the creator is, and the lessons
// GET  /course-brief?courseId=&lessonId=&text=1   the answers as text for the AI (used by the cloud worker)
// PUT  /course-brief { courseId, answers: [{ lessonId?, qkey, answer?, skipped?, question? }] }   save answers (a new qkey with a question adds the creator's own question)
// POST /course-brief { courseId, lessonId, action: 'suggest' }   the AI suggests up to 5 more questions for that lesson, from its text
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  if (!hasPermission(auth.context.admin, 'academy')) return errorResponse('Forbidden', 403);
  const { db } = auth.context;
  const p = new URL(request.url).searchParams, courseId = p.get('courseId') || '';
  if (!ID.test(courseId)) return errorResponse('courseId is required', 400);
  const course = await db.prepare('SELECT id, title FROM academy_courses WHERE id = ?').bind(courseId).first() as any;
  if (!course) return errorResponse('Course not found', 404);
  const lessons = await lessonsOf(db, courseId);
  await seed(db, courseId, lessons.map(l => l.id));
  const rows = await rowsOf(db, courseId);
  if (p.get('text') === '1') {
    const lessonId = p.get('lessonId') || '';
    const brief = briefText(rows, ID.test(lessonId) ? lessonId : '');
    // When the course was made from a discovery, the engine also gets the outline entry, the requirements and the creator's sources for this lesson.
    const disc = ID.test(lessonId) ? await discoveryFor(db, courseId, lessonId) : '';
    if (!disc) return corsResponse(brief);
    const text = [brief.text, disc].filter(Boolean).join('\n\n');
    return corsResponse({ text, chars: text.length, cut: brief.cut });
  }
  // how much of each lesson's brief the AI will see, so a creator can tell when they have pasted more than it uses
  const meter: Record<string, { chars: number; cut: boolean }> = {};
  for (const l of lessons) { const t = briefText(rows, l.id); meter[l.id] = { chars: t.chars, cut: t.cut }; }
  return corsResponse({ course: { id: course.id, title: course.title }, rows, progress: briefProgress(rows), budget: BRIEF_BUDGET, meter, lessons: lessons.map(l => ({ id: l.id, title: l.title, module: l.module_title, chars: l.chars, hasVideo: !!l.has_video })) });
};

export const onRequestPut: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const courseId = typeof body?.courseId === 'string' && ID.test(body.courseId) ? body.courseId : '';
  if (!courseId) return errorResponse('courseId is required', 400);
  const clean = cleanAnswers(body?.answers);
  if ('error' in clean) return errorResponse(clean.error, 400);
  const course = await db.prepare('SELECT id FROM academy_courses WHERE id = ?').bind(courseId).first();
  if (!course) return errorResponse('Course not found', 404);
  const now = new Date().toISOString(), stmts: D1PreparedStatement[] = [];
  for (const a of clean.answers) {
    if (a.question) {      // the creator's own question: added if it does not exist yet
      stmts.push(db.prepare('INSERT OR IGNORE INTO academy_course_briefs (id, course_id, lesson_id, qkey, question, required, source, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)').bind(crypto.randomUUID(), courseId, a.lessonId, a.qkey, a.question, 'creator', now));
    }
    // a required question can never be skipped: only an answer completes it
    stmts.push(db.prepare('UPDATE academy_course_briefs SET answer = ?, skipped = CASE WHEN required = 1 THEN 0 ELSE ? END, updated_by = ?, updated_at = ? WHERE course_id = ? AND lesson_id = ? AND qkey = ?')
      .bind(a.answer, a.skipped && !a.answer ? 1 : 0, admin.email, now, courseId, a.lessonId, a.qkey));
  }
  await batched(db, stmts);
  await logAdminAction(db, admin.email, 'academy.brief.save', 'course', courseId, { answers: clean.answers.length }, request);
  const rows = await rowsOf(db, courseId);
  return corsResponse({ saved: clean.answers.length, progress: briefProgress(rows) });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const courseId = typeof body?.courseId === 'string' && ID.test(body.courseId) ? body.courseId : '';
  const lessonId = typeof body?.lessonId === 'string' && ID.test(body.lessonId) ? body.lessonId : '';
  if (body?.action !== 'suggest' || !courseId || !lessonId) return errorResponse('Send { courseId, lessonId, action: "suggest" }', 400);
  const lesson = await db.prepare('SELECT l.id, l.title FROM academy_lessons l JOIN academy_modules m ON m.id = l.module_id WHERE l.id = ? AND m.course_id = ?').bind(lessonId, courseId).first() as any;
  if (!lesson) return errorResponse('Lesson not found in this course', 404);
  const { results: secs } = await db.prepare("SELECT content FROM academy_lesson_sections WHERE lesson_id = ? AND section_type = 'markdown' ORDER BY sort_order").bind(lessonId).all();
  const text = ((secs || []) as any[]).map(s => String(s.content || '')).join('\n\n').replace(/\s+\n/g, '\n').slice(0, 7000);
  if (text.trim().length < 80) return errorResponse('This lesson has too little text to ask good questions about. Write the lesson first.', 409);
  await seed(db, courseId, [lessonId]);
  const existing = (await rowsOf(db, courseId)).filter(r => r.lesson_id === lessonId).map(r => r.question);

  const messages = [
    { role: 'system', content: 'You help a course creator brief an AI that will write a short teaching video from a lesson. Ask what the lesson text does NOT already say but a good video needs: real examples, common mistakes, numbers or names the creator may confirm, what to stress, what to avoid. Reply with ONLY JSON: {"questions":["..."]} with 3 to 5 specific, answerable questions, each ending with a question mark, each about THIS lesson. Never repeat a question from the list given.' },
    { role: 'user', content: `LESSON: ${lesson.title}\nQUESTIONS ALREADY ASKED:\n${existing.map(q => `- ${q}`).join('\n')}\n\nLESSON TEXT:\n${text}` },
  ];
  const parse = (raw: string) => {
    try { const m = /\{[\s\S]*\}/.exec(raw); const qs = cleanSuggestions(JSON.parse(m ? m[0] : raw)?.questions, existing); return qs.length ? qs : null; } catch { return null; }
  };
  const out = await runAi(env, db, messages, parse, { kind: 'brief_suggest', workersDailyCap: 300, json: true });
  if ('unavailable' in out) return errorResponse(out.unavailable, 503);

  const now = new Date().toISOString(), tag = Date.now().toString(36);
  await batched(db, out.result.map((q, i) => db.prepare('INSERT OR IGNORE INTO academy_course_briefs (id, course_id, lesson_id, qkey, question, required, source, created_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)')
    .bind(crypto.randomUUID(), courseId, lessonId, `ai-${tag}-${i + 1}`, q, 'ai', now)));
  await logAdminAction(db, admin.email, 'academy.brief.suggest', 'lesson', lessonId, { added: out.result.length, model: out.model }, request);
  return corsResponse({ added: out.result.length, rows: (await rowsOf(db, courseId)).filter(r => r.lesson_id === lessonId), progress: briefProgress(await rowsOf(db, courseId)) });
};
