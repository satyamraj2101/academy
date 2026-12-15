import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { loadRules, loadRejections } from './_memoryDb';
import { REASONS, suggestRules, reasonLabel } from './_memory';

interface Env { DB?: D1Database }
export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();
const ID = /^[\w-]{1,80}$/;

// GET  /course-memory?courseId=   the rules, the rules the AI suggests (never added by itself), and the lessons-learned list (what was rejected, and why)
// POST /course-memory { action: 'add', courseId, text, tag? } | { action: 'edit', id, text } | { action: 'retire' | 'restore', id }
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  if (!hasPermission(auth.context.admin, 'academy')) return errorResponse('Forbidden', 403);
  const { db } = auth.context;
  const courseId = new URL(request.url).searchParams.get('courseId') || '';
  if (!ID.test(courseId)) return errorResponse('courseId is required', 400);
  const [rules, rejections] = await Promise.all([loadRules(db, courseId), loadRejections(db, courseId)]);
  const byTag = new Map<string, { lessons: Set<string>; times: number }>();
  for (const r of rejections) for (const t of r.tags) { const e = byTag.get(t) || { lessons: new Set<string>(), times: 0 }; e.lessons.add(r.lessonTitle || r.lessonId); e.times++; byTag.set(t, e); }
  // M7: what learners said is wrong or unclear is part of what the course remembers, and each unhandled report is a rework item on its lesson
  const fb = (((await db.prepare("SELECT f.category, f.message, f.status, f.created_at, f.lesson_id, l.title AS lesson_title FROM academy_content_feedback f LEFT JOIN academy_lessons l ON l.id = f.lesson_id WHERE f.course_id = ? AND f.category IN ('wrong', 'unclear', 'typo', 'audio_video') ORDER BY f.created_at DESC LIMIT 40").bind(courseId).all()).results) || []) as any[];
  const fromLearners = { open: fb.filter(x => x.status === 'new').length, items: fb.slice(0, 12).map(x => ({ category: x.category, lesson: x.lesson_title || '', message: String(x.message || '').slice(0, 200), status: x.status, at: x.created_at })) };
  return corsResponse({
    fromLearners,
    rules, reasons: REASONS.map(r => ({ key: r.key, label: r.label, rule: r.rule })),
    suggestions: suggestRules(rejections, rules),
    learned: [...byTag.entries()].map(([tag, e]) => ({ tag, label: reasonLabel(tag), times: e.times, lessons: [...e.lessons].slice(0, 8) })).sort((a, b) => b.times - a.times),
    rejections: rejections.slice(0, 40),
  });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  // M5: the AI may suggest a rule but never adds one by itself, so a service key or an AI acting as a person cannot change the rules
  if (admin.role === 'service' || request.headers.get('X-Acting-As')) return errorResponse('Course rules are set by a person in the admin panel.', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const now = new Date().toISOString();
  const text = typeof body?.text === 'string' ? body.text.replace(/\s+/g, ' ').trim().slice(0, 300) : '';

  if (body?.action === 'add') {
    const courseId = typeof body.courseId === 'string' && ID.test(body.courseId) ? body.courseId : '';
    if (!courseId) return errorResponse('courseId is required', 400);
    if (text.length < 8) return errorResponse('Write the rule as a sentence.', 400);
    const tag = REASONS.some(r => r.key === body.tag) ? body.tag : '';
    const n = await db.prepare("SELECT COUNT(*) AS n FROM academy_course_rules WHERE course_id = ? AND status = 'active'").bind(courseId).first() as any;
    if ((n?.n || 0) >= 25) return errorResponse('A course keeps at most 25 rules. Retire one first.', 409);
    const id = crypto.randomUUID();
    await db.prepare('INSERT INTO academy_course_rules (id, course_id, text, tag, source, status, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, courseId, text, tag, body.fromSuggestion === true ? 'suggestion' : 'creator', 'active', admin.email, now).run();
    await logAdminAction(db, admin.email, 'academy.course_rule.add', 'course', courseId, { id, tag }, request);
    return corsResponse({ id }, 201);
  }
  const id = typeof body?.id === 'string' && ID.test(body.id) ? body.id : '';
  if (!id) return errorResponse('id is required', 400);
  const row = await db.prepare('SELECT course_id, status FROM academy_course_rules WHERE id = ?').bind(id).first() as any;
  if (!row) return errorResponse('Rule not found', 404);
  if (body.action === 'edit') {
    if (text.length < 8) return errorResponse('Write the rule as a sentence.', 400);
    await db.prepare('UPDATE academy_course_rules SET text = ?, updated_by = ?, updated_at = ? WHERE id = ?').bind(text, admin.email, now, id).run();
  } else if (body.action === 'retire' || body.action === 'restore') {
    await db.prepare('UPDATE academy_course_rules SET status = ?, retired_at = ?, updated_by = ?, updated_at = ? WHERE id = ?').bind(body.action === 'retire' ? 'retired' : 'active', body.action === 'retire' ? now : null, admin.email, now, id).run();
  } else return errorResponse('Unknown action', 400);
  await logAdminAction(db, admin.email, `academy.course_rule.${body.action}`, 'course', row.course_id, { id }, request);
  return corsResponse({ ok: true });
};
