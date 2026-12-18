// A free preview lesson, readable by anyone, signed in or not (requirement A8).
//   - only a published lesson that its author switched to "free preview", on a published course, is ever returned;
//   - only its reading text and its video are returned (no quizzes, assignments, notes or other lessons), and the video's address is a signed link for this one visitor, good for an hour;
//   - opening previews is limited per visitor address, so the route cannot be used to walk the whole catalogue;
//   - the answer says what the course costs and where to enroll (A9).
import { getCorsHeaders } from '../../auth/middleware';
import { PREVIEW_TTL_SECONDS, signLesson } from '../../_media';

interface Env { DB?: D1Database; ACADEMY_JWT_SECRET?: string }

export const MAX_PREVIEW_OPENS_PER_HOUR = 30;

const json = (body: unknown, status: number, request: Request) => new Response(JSON.stringify(body), { status, headers: { ...getCorsHeaders(request), 'Cache-Control': 'no-store' } });
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');

/**
 * One more open for this visitor in this hour. Returns false when they are over the limit, and then writes nothing more, so spamming the route cannot be used to run the
 * database's daily write allowance down. Only a one-way hash of the address is kept.
 */
export async function countOpen(db: D1Database, secret: string, ip: string, now = new Date()): Promise<boolean> {
  const visitor = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`preview:${secret}:${ip}`))).slice(0, 32);
  const hour = now.toISOString().slice(0, 13);
  const row = await db.prepare('SELECT opens FROM academy_preview_hits WHERE visitor = ? AND hour = ?').bind(visitor, hour).first() as any;
  if ((row?.opens || 0) >= MAX_PREVIEW_OPENS_PER_HOUR) return false;
  await db.prepare('INSERT INTO academy_preview_hits (visitor, hour, opens) VALUES (?, ?, 1) ON CONFLICT(visitor, hour) DO UPDATE SET opens = opens + 1').bind(visitor, hour).run();
  if (Math.random() < 0.02) await db.prepare('DELETE FROM academy_preview_hits WHERE hour < ?').bind(new Date(now.getTime() - 48 * 3600_000).toISOString().slice(0, 13)).run().catch(() => {});
  return true;
}

export const onRequestOptions: PagesFunction = async ({ request }) => new Response(null, { status: 204, headers: getCorsHeaders(request) });

export const onRequestGet: PagesFunction<Env> = async ({ request, env, params }) => {
  if (!env.DB || !env.ACADEMY_JWT_SECRET) return json({ error: 'Previews are not available.' }, 503, request);
  const id = String(params.id || '');
  if (!/^[\w-]{1,80}$/.test(id)) return json({ error: 'Lesson not found' }, 404, request);

  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  if (!(await countOpen(env.DB, env.ACADEMY_JWT_SECRET, ip))) return json({ error: 'Too many previews opened from this connection. Try again in an hour, or sign up to see more.' }, 429, request);

  // one answer for "not a preview", "not published" and "no such lesson", so the route does not reveal which lessons exist
  const lesson = await env.DB.prepare(`
    SELECT l.id, l.title, l.video_url, l.module_id, m.course_id, c.title AS course_title, c.price_usd, c.price_inr
    FROM academy_lessons l
    JOIN academy_modules m ON m.id = l.module_id AND m.is_published = 1
    JOIN academy_courses c ON c.id = m.course_id AND c.status = 'published'
    WHERE l.id = ? AND l.is_preview = 1 AND l.is_published = 1
  `).bind(id).first() as any;
  if (!lesson) return json({ error: 'Lesson not found' }, 404, request);

  const { results } = await env.DB.prepare("SELECT id, section_type, sort_order, content FROM academy_lesson_sections WHERE lesson_id = ? AND section_type IN ('markdown', 'interactive_video', 'video') ORDER BY sort_order ASC").bind(id).all();
  const signed = await signLesson(env.ACADEMY_JWT_SECRET, { video_url: lesson.video_url }, (results || []) as any[], { kind: 'preview' }, PREVIEW_TTL_SECONDS);

  return json({
    success: true,
    lesson: { id: lesson.id, title: lesson.title, video_url: signed.lesson.video_url || null, sections: signed.sections },
    course: { id: lesson.course_id, title: lesson.course_title, price_usd: lesson.price_usd || 0, price_inr: lesson.price_inr || 0, enroll_url: `/courses/${lesson.course_id}` },
    expiresInSeconds: PREVIEW_TTL_SECONDS,
  }, 200, request);
};
