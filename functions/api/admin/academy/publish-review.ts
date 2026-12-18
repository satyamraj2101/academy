import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { approvePackage, livePackage, rejectPackage, rollbackCourse } from './_publishFlow';
import { checkPackage, blocking, warnings } from './_publishCheck';
import { diffPackages, type CoursePackage } from './_publishPackage';

interface Env { DB?: D1Database; ASSETS_BUCKET?: R2Bucket }
export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();
const ID = /^[\w-]{1,80}$/;
const J = <T,>(s: unknown, d: T): T => { try { return s ? JSON.parse(String(s)) as T : d; } catch { return d; } };

// Prod's "Incoming courses" (P1): what is waiting, what changed against the live version (P3), the findings, and the decision.
// GET  /publish-review               every course with a version waiting, and the live versions
// GET  /publish-review?id=           one waiting version: the diff against the live one, the findings, which files are missing
// POST /publish-review { action: 'approve', id, acknowledged?: { findingId: reason }, goLiveAt? }   makes it live (P14) once the blocking findings are gone and every warning has a reason (P13)
//                      { action: 'reject', id, notes }       sends the notes back to dev (P8)
//                      { action: 'rollback', courseId }       puts the previous live version back (P4)
async function allowed(request: Request, env: Env) {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return { error: auth.error };
  const { admin, db } = auth.context;
  // N2: only a person decides; a service key (dev's intake key included) never approves, rejects or rolls back
  if (!hasPermission(admin, 'academy.publish') || admin.role === 'service' || request.headers.get('X-Acting-As')) return { error: errorResponse('Forbidden: publishing is approved by a person with the publish permission.', 403) };
  return { admin, db };
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const a = await allowed(request, env);
  if ('error' in a) return a.error;
  const { db } = a;
  const id = new URL(request.url).searchParams.get('id') || '';
  if (id) {
    if (!ID.test(id)) return errorResponse('Invalid id', 400);
    const row = await db.prepare("SELECT * FROM academy_publish_packages WHERE id = ? AND direction = 'in'").bind(id).first() as any;
    if (!row) return errorResponse('Package not found', 404);
    const pkg = J<CoursePackage>(row.package, null as any);
    const live = await livePackage(db, row.course_id);
    const findings = checkPackage(pkg);
    const missing: string[] = [];
    for (const m of pkg.media) { const h = env.ASSETS_BUCKET ? await env.ASSETS_BUCKET.head(m.key) : null; if (!h) missing.push(m.key); }
    return corsResponse({
      id, courseId: row.course_id, title: pkg.course.title, version: row.version, status: row.status, createdBy: row.created_by, createdAt: row.created_at, decidedBy: row.decided_by, decisionReason: row.decision_reason,
      findings, blocking: blocking(findings).length, warnings: warnings(findings).length, missingMedia: missing, liveVersion: live?.version ?? null,
      diff: diffPackages(live?.pkg || null, pkg), counts: pkg.manifest.counts, attest: pkg.attest,
    });
  }
  const rows = (((await db.prepare("SELECT id, course_id, version, status, created_by, created_at, decided_by, decided_at, decision_reason, go_live_at, live_at, json_extract(package, '$.course.title') AS title FROM academy_publish_packages WHERE direction = 'in' ORDER BY created_at DESC LIMIT 60").bind().all()).results) || []) as any[];
  return corsResponse({ incoming: rows.filter(r => r.status === 'pending'), recent: rows.filter(r => r.status !== 'pending').slice(0, 30) });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const a = await allowed(request, env);
  if ('error' in a) return a.error;
  const { admin, db } = a;
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const id = typeof body?.id === 'string' && ID.test(body.id) ? body.id : '';
  if (body.action === 'approve') {
    if (!id) return errorResponse('id is required', 400);
    const row = await db.prepare("SELECT package FROM academy_publish_packages WHERE id = ? AND direction = 'in'").bind(id).first() as any;
    if (row) {
      const missing: string[] = [];
      for (const m of J<CoursePackage>(row.package, null as any)?.media || []) { const h = env.ASSETS_BUCKET ? await env.ASSETS_BUCKET.head(m.key) : null; if (!h) missing.push(m.key); }
      if (missing.length) return corsResponse({ error: `${missing.length} file${missing.length === 1 ? ' has' : 's have'} not arrived yet. Send the course from dev again.`, missing }, 409);
    }
    const r = await approvePackage(db, id, { actor: admin.email, acknowledged: body.acknowledged && typeof body.acknowledged === 'object' ? body.acknowledged : {}, goLiveAt: typeof body.goLiveAt === 'string' && body.goLiveAt ? body.goLiveAt : undefined });
    if ('error' in r) return corsResponse({ error: r.error, missing: r.missing }, r.status);
    await logAdminAction(db, admin.email, 'academy.publish.approve', 'publish', id, { version: r.version, live: r.live }, request);
    return corsResponse(r);
  }
  if (body.action === 'reject') {
    if (!id) return errorResponse('id is required', 400);
    const r = await rejectPackage(db, id, admin.email, typeof body.notes === 'string' ? body.notes : '');
    if ('error' in r) return corsResponse({ error: r.error }, r.status);
    await logAdminAction(db, admin.email, 'academy.publish.reject', 'publish', id, {}, request);
    return corsResponse(r);
  }
  if (body.action === 'rollback') {
    const courseId = typeof body.courseId === 'string' && ID.test(body.courseId) ? body.courseId : '';
    if (!courseId) return errorResponse('courseId is required', 400);
    const r = await rollbackCourse(db, courseId, admin.email);
    if ('error' in r) return corsResponse({ error: r.error }, r.status);
    await logAdminAction(db, admin.email, 'academy.publish.rollback', 'course', courseId, { version: r.version }, request);
    return corsResponse(r);
  }
  return errorResponse('Unknown action', 400);
};
