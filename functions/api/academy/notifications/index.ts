import { visibleNotifications } from '../_courseVisibility';
import { Env, CORS_HEADERS, corsResponse, corsOptionsResponse, errorResponse, verifyAcademyUser } from '../auth/middleware';

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const authResult = await verifyAcademyUser(request, env);
  if ('error' in authResult) return authResult.error;

  const { user, db } = authResult.context;

  try {
    const { results } = await db.prepare(`
      SELECT * FROM academy_notifications 
      WHERE user_id = ? 
      ORDER BY created_at DESC 
      LIMIT 50
    `).bind(user.id).all();

    // Only courses a student can actually open: a test or draft course never shows up here, and an announcement sent twice shows once.
    const { results: live } = await db.prepare(`SELECT id FROM academy_courses WHERE status = 'published'`).all();
    const notifications = visibleNotifications((results || []) as any[], new Set((live || []).map((c: any) => String(c.id))));
    const unreadCount = notifications.filter((n: any) => !n.is_read).length;

    return corsResponse({
      success: true,
      notifications,
      unreadCount
    });
  } catch (error: any) {
    console.error('Fetch notifications error:', error);
    return errorResponse('Internal server error', 500);
  }
};
