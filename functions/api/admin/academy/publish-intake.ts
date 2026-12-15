import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { receivePackage } from './_publishFlow';
import { blocking, warnings } from './_publishCheck';
import type { CoursePackage } from './_publishPackage';

interface Env { DB?: D1Database; ASSETS_BUCKET?: R2Bucket }
export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();
const ID = /^[\w-]{1,80}$/;

// Prod's front door for a course sent from dev. It takes a package and waits for a person; it never changes what learners see.
// The key dev holds has only the "intake" permission: it can send a package and read its state, it cannot approve, publish or read students.
//   POST /publish-intake                 a package (JSON); answers with its id, what the check found, and which files prod still lacks
//   GET  /publish-intake?courseId=       the live version and the state of each version dev sent, with rejection notes (P7, P8)
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'intake')) return errorResponse('Forbidden: this key may not send courses.', 403);
  let pkg: any; try { pkg = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const r = await receivePackage(db, pkg, admin.email);
  if ('error' in r) return corsResponse({ error: r.error, problems: r.problems }, r.status);
  // which files are not in prod's bucket yet (a file already there with the same size is skipped, P10)
  const missingMedia: string[] = [];
  for (const m of (pkg as CoursePackage).media) {
    const head = env.ASSETS_BUCKET ? await env.ASSETS_BUCKET.head(m.key) : null;
    if (!head || (m.size != null && head.size !== m.size)) missingMedia.push(m.key);
  }
  await logAdminAction(db, admin.email, 'academy.publish.intake', 'course', (pkg as CoursePackage).manifest.courseId, { version: r.version, missing: missingMedia.length }, request);
  return corsResponse({ id: r.id, version: r.version, blocking: blocking(r.findings).length, warnings: warnings(r.findings).length, missingMedia }, 201);
};

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'intake')) return errorResponse('Forbidden', 403);
  const courseId = new URL(request.url).searchParams.get('courseId') || '';
  if (!ID.test(courseId)) return errorResponse('courseId is required', 400);
  const rows = (((await db.prepare("SELECT version, status, decision_reason FROM academy_publish_packages WHERE course_id = ? AND direction = 'in' ORDER BY version DESC LIMIT 30").bind(courseId).all()).results) || []) as any[];
  return corsResponse({ live: rows.find(r => r.status === 'live')?.version ?? null, versions: rows.map(r => ({ version: r.version, status: r.status, notes: r.decision_reason })) });
};
