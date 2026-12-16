import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission } from '../middleware';
import { lessonTimeline } from './_memoryDb';

interface Env { DB?: D1Database }
export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();
const ID = /^[\w-]{1,80}$/;

// GET /lesson-timeline?courseId=&lessonId=   everything that happened to one lesson, newest first: plan changes, text saves and reviews, scripts, rejections with their reasons, videos, learner feedback
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  if (!hasPermission(auth.context.admin, 'academy')) return errorResponse('Forbidden', 403);
  const q = new URL(request.url).searchParams;
  const courseId = q.get('courseId') || '', lessonId = q.get('lessonId') || '';
  if (!ID.test(courseId) || !ID.test(lessonId)) return errorResponse('courseId and lessonId are required', 400);
  return corsResponse({ events: await lessonTimeline(auth.context.db, courseId, lessonId) });
};
