import { Env, corsResponse, corsOptionsResponse, verifyAcademyUser } from '../auth/middleware';
import { publicName } from '../_displayName';
import { POINT_VALUES } from '../_courseCompletion';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

// GET /api/academy/gamification/leaderboard?period=all|week
// Opt-in only: a learner appears on the board only after turning it on (preferences.leaderboardOptIn, off by default). Everyone can still see their
// own points and, privately, where they would rank. Other learners are shown as first name + last initial only, with no id, email or avatar. "week" counts points earned in the
// last 7 days from finished lessons and first quiz passes (the two events that are dated).
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;
  const { db, user } = authResult.context;

  const period = new URL(request.url).searchParams.get('period') === 'week' ? 'week' : 'all';
  const since = new Date(Date.now() - 7 * 86400000).toISOString();

  let rows: { id: string; full_name: string; points: number }[];
  if (period === 'week') {
    const { results } = await db.prepare(`
      SELECT u.id, u.full_name, (COALESCE(l.n, 0) * ? + COALESCE(q.n, 0) * ?) AS points
      FROM academy_users u
      JOIN academy_user_prefs pr ON pr.user_id = u.id AND pr.leaderboard_opt_in = 1
      LEFT JOIN (SELECT user_id, COUNT(*) AS n FROM academy_lesson_progress WHERE completed = 1 AND completed_at >= ? GROUP BY user_id) l ON l.user_id = u.id
      LEFT JOIN (SELECT user_id, COUNT(DISTINCT quiz_id) AS n FROM academy_quiz_attempts WHERE passed = 1 AND attempted_at >= ? GROUP BY user_id) q ON q.user_id = u.id
      WHERE COALESCE(l.n, 0) + COALESCE(q.n, 0) > 0
      ORDER BY points DESC
      LIMIT 20
    `).bind(POINT_VALUES.LESSON_COMPLETE, POINT_VALUES.QUIZ_PASS, since, since).all();
    rows = (results || []) as any[];
  } else {
    const { results } = await db.prepare('SELECT u.id, u.full_name, u.points FROM academy_users u JOIN academy_user_prefs pr ON pr.user_id = u.id AND pr.leaderboard_opt_in = 1 WHERE u.points > 0 ORDER BY u.points DESC LIMIT 20').all();
    rows = (results || []) as any[];
  }

  const leaderboard = rows.map((r, i) => ({ rank: i + 1, name: publicName(r.full_name), points: Number(r.points) || 0, isMe: r.id === user.id }));

  let myPoints = 0;
  let myRank = 0;
  const mine = rows.findIndex(r => r.id === user.id);
  if (period === 'all') {
    const me = await db.prepare('SELECT points FROM academy_users WHERE id = ?').bind(user.id).first() as any;
    myPoints = me?.points || 0;
    const rankRow = await db.prepare('SELECT COUNT(*) as rank FROM academy_users u JOIN academy_user_prefs pr ON pr.user_id = u.id AND pr.leaderboard_opt_in = 1 WHERE u.points > ?').bind(myPoints).first() as any;
    myRank = myPoints > 0 ? (rankRow?.rank || 0) + 1 : 0;
  } else if (mine >= 0) {
    myPoints = Number(rows[mine].points) || 0;
    myRank = mine + 1;
  }

  const optedIn = !!(await db.prepare('SELECT 1 AS ok FROM academy_user_prefs WHERE user_id = ? AND leaderboard_opt_in = 1').bind(user.id).first());

  return corsResponse({ success: true, period, optedIn, leaderboard, myPoints, myRank, pointRules: [
    { label: 'Finish a lesson', points: POINT_VALUES.LESSON_COMPLETE },
    { label: 'Pass a quiz (first pass)', points: POINT_VALUES.QUIZ_PASS },
    { label: 'Finish a whole course', points: POINT_VALUES.COURSE_COMPLETE },
  ] }, 200, request);
};
