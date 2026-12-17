import { Env, CORS_HEADERS, corsOptionsResponse, verifyAcademyUser } from './auth/middleware';
import { conceptKey, masteryByConcept, nextLevelHint, LEVEL_LABEL } from './_mastery';
import { loadEvents } from './_practice';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

/**
 * GET /api/academy/mastery            the signed-in student's skills in every course they are enrolled in
 * GET /api/academy/mastery?courseId=  one course
 * One entry per concept: level, decayed score, how many answers it rests on and what would raise it. Read only; it is computed from the
 * student's own answers (see docs/mastery.md), so another student's skills are never reachable here.
 */
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;
  const { user, db } = authResult.context;
  const only = new URL(request.url).searchParams.get('courseId');

  const { results: courses } = await db.prepare(`
    SELECT c.id, c.title FROM academy_enrollments e JOIN academy_courses c ON c.id = e.course_id
    WHERE e.user_id = ? AND e.status = 'active'${only ? ' AND c.id = ?' : ''} ORDER BY c.title`).bind(...(only ? [user.id, only] : [user.id])).all();
  const out = [];
  for (const c of courses as any[]) {
    const mastery = masteryByConcept(await loadEvents(db, user.id, c.id));
    // concepts the course has but the student has not touched yet appear as "Not started"
    const { results: tagged } = await db.prepare(`SELECT DISTINCT q.concept FROM academy_quiz_questions q JOIN academy_quizzes z ON z.id = q.quiz_id
      WHERE z.course_id = ? AND q.concept IS NOT NULL AND TRIM(q.concept) <> '' AND COALESCE(q.approved, 1) = 1`).bind(c.id).all();
    const known = new Set(mastery.map(m => conceptKey(m.concept)));
    const skills = [
      ...mastery,
      ...(tagged as any[]).filter(t => !known.has(conceptKey(t.concept))).map(t => ({ concept: String(t.concept).trim(), attempts: 0, correct: 0, score: null, evidence: 0, level: 'not_started' as const })),
    ].map(m => ({ ...m, score: m.score === null ? null : Math.round(m.score * 100) / 100, evidence: Math.round(m.evidence * 10) / 10, label: LEVEL_LABEL[m.level], hint: nextLevelHint(m as any) }));
    if (skills.length) out.push({ courseId: c.id, courseTitle: c.title, skills });
  }
  return new Response(JSON.stringify({ success: true, courses: out }), { status: 200, headers: CORS_HEADERS });
};
