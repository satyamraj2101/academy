import { Env, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from './auth/middleware';
import { goalProgress, goalMessage } from './_dailyGoal';
import { streakView, weekStrip } from './_streakRules';
import { loadPrefs } from './_prefs';
import { reviewOverview, todayUtc } from './_reviewStore';
import { addDays } from './_reviewRules';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

// GET /api/academy/habit: what the dashboard's second row needs in one call: today's goal, the streak with its week strip, and the review card.
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;
  const { db, user } = authResult.context;
  try {
    const today = todayUtc();
    const since = `${addDays(today, -6)}T00:00:00`;
    const [prefs, streakRow, lessonDays, quizDays, reviewDays, review] = await Promise.all([
      loadPrefs(db, user.id),
      db.prepare('SELECT current_streak, longest_streak, last_active_date FROM academy_streaks WHERE user_id = ?').bind(user.id).first() as Promise<any>,
      db.prepare("SELECT substr(completed_at, 1, 10) AS day, COUNT(*) AS n FROM academy_lesson_progress WHERE user_id = ? AND completed = 1 AND completed_at >= ? GROUP BY day").bind(user.id, since).all(),
      db.prepare('SELECT substr(attempted_at, 1, 10) AS day, COUNT(*) AS n FROM academy_quiz_attempts WHERE user_id = ? AND attempted_at >= ? GROUP BY day').bind(user.id, since).all(),
      db.prepare('SELECT day, answered AS n FROM academy_review_log WHERE user_id = ? AND day >= ?').bind(user.id, since.slice(0, 10)).all(),
      reviewOverview(db, user.id, today, undefined, false),
    ]);
    const count = (r: any, day: string) => Number(((r.results || []) as any[]).find(x => x.day === day)?.n) || 0;
    const progress = goalProgress({ lessons: count(lessonDays, today), quizzes: count(quizDays, today), reviewAnswers: count(reviewDays, today) }, prefs.dailyGoal);
    const activeDays = [lessonDays, quizDays, reviewDays].flatMap(r => ((r.results || []) as any[]).filter(x => Number(x.n) > 0).map(x => x.day as string));
    const streak = streakView(streakRow ? { current: streakRow.current_streak, longest: streakRow.longest_streak, lastActive: streakRow.last_active_date } : null, today);
    const { questions: _q, ...reviewSummary } = review;
    return corsResponse({ success: true, today, goal: { ...progress, message: goalMessage(progress) }, streak, week: weekStrip(activeDays, today), review: reviewSummary }, 200, request);
  } catch (e) {
    console.error('habit failed', e);
    return errorResponse('Could not load your daily summary.', 500);
  }
};
