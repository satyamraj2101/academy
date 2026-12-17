// The search index behind Ctrl+K: the live courses, and the lessons this student could open right now (never a locked or unpublished one).
// A visitor who is not signed in gets the courses and the free previews. The browser matches the words itself, so a keystroke costs no request.
import { Env, corsResponse, corsOptionsResponse, errorResponse, getCookie, verifyAcademyUser } from './auth/middleware';
import { searchScope } from './_courseSearch';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  if (!env.DB) return errorResponse('Search is not available right now.', 503, request);
  let userId: string | null = null;
  if (getCookie(request, 'academy_token') || request.headers.get('Authorization')?.startsWith('Bearer ')) {
    const auth = await verifyAcademyUser(request, env);
    if ('error' in auth) { if (auth.error.status === 429) return auth.error; } else userId = auth.context.user.id;
  }
  const { courses, lessons } = await searchScope(env.DB, userId);
  const res = corsResponse({ signedIn: !!userId, courses, lessons: lessons.map(l => ({ id: l.lessonId, title: l.title, moduleTitle: l.moduleTitle, courseId: l.courseId, courseTitle: l.courseTitle, preview: l.isPreview })) }, 200, request);
  res.headers.set('Cache-Control', 'private, no-store');
  return res;
};
