import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { buildPackage, checksumOf, sha256Hex, type CoursePackage } from './_publishPackage';
import { checkPackage, blocking, warnings, type Finding } from './_publishCheck';
import { devFindings, type ReadyFacts } from './_publishReady';
import { sourceFindings } from './_lessonSources';
import { courseSourceFacts } from './_lessonSourcesDb';
import { goalCoverage } from './_goals';
import { collectGoalFacts } from './_goalsDb';
import { collectPlanFacts } from './_planDb';
import { parseDoc } from './_planChangeDb';
import { missingRequired, isStale } from './_assetPack';
import { packFacts } from './course-assets';
import { logPublish } from './_publishFlow';
import { fetchProdStatus, prodConnected, sendToProd, type SendEnv } from './_publishSend';

interface Env extends SendEnv { DB?: D1Database; CF_PAGES_COMMIT_SHA?: string }
export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();
const ID = /^[\w-]{1,80}$/;
const J = <T,>(s: unknown, d: T): T => { try { return s ? JSON.parse(String(s)) as T : d; } catch { return d; } };

/** What counts as "the same content": a package with the build time, version and builder left out. */
export const contentHash = (p: CoursePackage) => checksumOf({ ...p, manifest: { ...p.manifest, builtAt: '', version: 0, builtBy: '', devCommit: '' }, attest: {} } as CoursePackage);

async function approvedAssets(db: D1Database, courseId: string) {
  return (((await db.prepare("SELECT kind, ref, content, status FROM academy_course_assets WHERE course_id = ? AND status = 'approved'").bind(courseId).all()).results) || []).map((r: any) => ({ kind: r.kind, ref: r.ref, status: r.status, content: J<any>(r.content, {}) }));
}

async function readyFacts(db: D1Database, courseId: string): Promise<{ facts: ReadyFacts; planVersion: number | null } | null> {
  const pf = await collectPlanFacts(db, courseId);
  if (!pf) return null;
  const d = await db.prepare('SELECT id, doc, version FROM academy_discovery WHERE course_id = ? ORDER BY updated_at DESC LIMIT 1').bind(courseId).first() as any;
  const doc = d ? parseDoc(d.doc) : null;
  const wantVideo = new Map<string, boolean>(), wantQuiz = new Map<string, boolean>();
  for (const m of doc?.modules || []) { if (m.moduleId) wantQuiz.set(m.moduleId, m.wantQuiz !== false); for (const l of m.lessons) if (l.lessonId) wantVideo.set(l.lessonId, l.wantVideo !== false); }
  const stale = (((await db.prepare('SELECT lesson_id, kind FROM academy_stale WHERE course_id = ? AND cleared_at IS NULL').bind(courseId).all()).results) || []) as any[];
  const staleBy = (id: string) => ({ text: stale.some(s => s.lesson_id === id && s.kind === 'text'), script: stale.some(s => s.lesson_id === id && s.kind === 'script'), video: stale.some(s => s.lesson_id === id && s.kind === 'video') });
  const starters = new Set((((await db.prepare("SELECT s.lesson_id FROM academy_lesson_sections s JOIN academy_lessons l ON l.id = s.lesson_id JOIN academy_modules m ON m.id = l.module_id WHERE m.course_id = ? AND s.section_type = 'markdown' AND s.content LIKE '%Expand this lesson with the AI studio tab%'").bind(courseId).all()).results) || []).map((r: any) => r.lesson_id));
  const pending = d ? ((await db.prepare("SELECT COUNT(*) AS n FROM academy_plan_changes WHERE discovery_id = ? AND status = 'pending'").bind(d.id).first()) as any)?.n || 0 : 0;
  let extras = 0;
  if (d) { try { extras = ((await db.prepare("SELECT COUNT(*) AS n FROM academy_discovery_extras WHERE discovery_id = ? AND status = 'pending'").bind(d.id).first()) as any)?.n || 0; } catch { /* before migration 0054 */ } }
  const pf2 = await packFacts(db, courseId);
  const rows = (((await db.prepare('SELECT kind, ref, status, source_hash FROM academy_course_assets WHERE course_id = ?').bind(courseId).all()).results) || []) as any[];
  return {
    planVersion: d?.version ?? null,
    facts: {
      lessons: pf.modules.flatMap(m => m.lessons).map(l => ({ id: l.id, title: l.title, wantVideo: wantVideo.get(l.id) ?? true, textChars: l.textChars, review: l.review, hasVideo: l.hasVideo, draft: l.draft, starter: starters.has(l.id), stale: staleBy(l.id) })),
      modules: pf.modules.map(m => ({ id: m.id, title: m.title, wantQuiz: wantQuiz.get(m.id) ?? true, quizzes: m.quizzes })),
      assetsMissing: pf2 ? missingRequired(rows, pf2) : [], assetsStale: pf2 ? rows.filter(r => isStale(r, pf2)).map(r => r.kind) : [], pendingChanges: pending, pendingExtras: extras,
    },
  };
}

async function mediaInfoFrom(env: Env) {
  return async (key: string) => {
    const head = env.ASSETS_BUCKET ? await env.ASSETS_BUCKET.head(key) : null;
    if (!head) return null;
    // hashing a large video in the request would be slow, so the hash of a file is kept with it when it is uploaded (customMetadata.sha256) and computed once otherwise
    const meta = (head as any).customMetadata?.sha256 as string | undefined;
    if (meta) return { size: head.size, sha256: meta };
    if (head.size > 40 * 1024 * 1024) return { size: head.size, sha256: '' } as any;
    const obj = await env.ASSETS_BUCKET!.get(key);
    return obj ? { size: head.size, sha256: await sha256Hex(await obj.arrayBuffer()) } : null;
  };
}

async function currentCheck(db: D1Database, env: Env, courseId: string, by: string, version: number) {
  const rf = await readyFacts(db, courseId);
  if (!rf) return null;
  const pkg = await buildPackage(db, courseId, { version, by, devCommit: env.CF_PAGES_COMMIT_SHA || '', mediaInfo: await mediaInfoFrom(env), assets: await approvedAssets(db, courseId), attest: { planVersion: rf.planVersion, builtFromDevCommit: env.CF_PAGES_COMMIT_SHA || '' } });
  if (!pkg) return null;
  // Q13, X5: learning goals, the quizzes that test them and the prerequisites (warnings only)
  let goals: Finding[] = [];
  try { const gf = await collectGoalFacts(db, courseId); if (gf) goals = goalCoverage(gf).findings; } catch { /* the goal check never stops the ready check */ }
  // Q15, Q16, X6: sources, permissions, checked screenshots and logos, screen versions
  let sources: Finding[] = [];
  try { const sf = await courseSourceFacts(db, courseId); sources = sourceFindings(sf.lessons, sf.records, sf.vendors, new Date().toISOString().slice(0, 10)); } catch { /* before migration 0058 */ }
  const findings: Finding[] = [...devFindings(rf.facts), ...goals, ...sources, ...checkPackage(pkg)];
  return { pkg, findings };
}

// GET  /publish?courseId=   the ready check, the versions built and sent, the live version on prod, and how many changes are not published yet (P7)
// POST /publish { action: 'publish', courseId }   check, build a locked numbered snapshot, and send it to prod when prod is connected
//                { action: 'refresh', courseId }   ask prod what happened to the versions sent (approved, rejected with notes)
export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  if (!hasPermission(auth.context.admin, 'academy')) return errorResponse('Forbidden', 403);
  const { db, admin } = auth.context;
  const courseId = new URL(request.url).searchParams.get('courseId') || '';
  if (!ID.test(courseId)) return errorResponse('courseId is required', 400);
  const last = await db.prepare("SELECT MAX(version) AS v FROM academy_publish_packages WHERE course_id = ? AND direction = 'out'").bind(courseId).first() as any;
  const cc = await currentCheck(db, env, courseId, admin.email, (last?.v || 0) + 1);
  if (!cc) return errorResponse('Course not found', 404);
  const versions = (((await db.prepare("SELECT id, version, status, checksum, created_by, created_at, sent_at, decision_reason, package FROM academy_publish_packages WHERE course_id = ? AND direction = 'out' ORDER BY version DESC LIMIT 20").bind(courseId).all()).results) || []) as any[];
  const newest = versions[0] ? J<CoursePackage>(versions[0].package, null as any) : null;
  const changed = !newest || (await contentHash(newest)) !== (await contentHash(cc.pkg));
  const live = versions.find(v => v.status === 'live');
  return corsResponse({
    connected: prodConnected(env), nextVersion: (last?.v || 0) + 1, canPublish: blocking(cc.findings).length === 0 && changed, changedSinceLast: changed,
    findings: cc.findings, blocking: blocking(cc.findings).length, warnings: warnings(cc.findings).length, counts: cc.pkg.manifest.counts,
    liveVersion: live?.version ?? null,
    versions: versions.map(({ package: _p, ...v }) => v),
  });
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const courseId = typeof body?.courseId === 'string' && ID.test(body.courseId) ? body.courseId : '';
  if (!courseId) return errorResponse('courseId is required', 400);

  if (body.action === 'refresh') {
    const st = await fetchProdStatus(env, courseId);
    if (!st) return corsResponse({ connected: prodConnected(env), refreshed: 0 });
    let n = 0;
    for (const v of st.versions) {
      const live = st.live === v.version;
      const r = await db.prepare("UPDATE academy_publish_packages SET status = ?, decision_reason = COALESCE(?, decision_reason) WHERE course_id = ? AND direction = 'out' AND version = ? AND status != ?").bind(live ? 'live' : v.status, v.notes, courseId, v.version, live ? 'live' : v.status).run();
      n += r.meta?.changes || 0;
    }
    return corsResponse({ connected: true, refreshed: n, live: st.live });
  }

  if (body.action !== 'publish') return errorResponse('Unknown action', 400);
  // N1, N2, N10: a person publishes; the AI engine never does
  if (admin.role === 'service' || request.headers.get('X-Acting-As')) return errorResponse('A course is published by a person in the admin panel.', 403);
  const last = await db.prepare("SELECT MAX(version) AS v FROM academy_publish_packages WHERE course_id = ? AND direction = 'out'").bind(courseId).first() as any;
  const version = (last?.v || 0) + 1;
  const cc = await currentCheck(db, env, courseId, admin.email, version);
  if (!cc) return errorResponse('Course not found', 404);
  const block = blocking(cc.findings);
  if (block.length) return corsResponse({ error: 'The course is not ready to publish.', findings: block }, 409);
  const prev = version > 1 ? await db.prepare("SELECT package FROM academy_publish_packages WHERE course_id = ? AND direction = 'out' AND version = ?").bind(courseId, version - 1).first() as any : null;
  if (prev && (await contentHash(J<CoursePackage>(prev.package, null as any))) === (await contentHash(cc.pkg))) return corsResponse({ error: `Nothing has changed since version ${version - 1}.` }, 409);

  const id = crypto.randomUUID(), now = new Date().toISOString();
  await db.prepare("INSERT INTO academy_publish_packages (id, course_id, version, direction, status, checksum, package, findings, created_by, created_at) VALUES (?, ?, ?, 'out', 'built', ?, ?, ?, ?, ?)")
    .bind(id, courseId, version, cc.pkg.checksum, JSON.stringify(cc.pkg), JSON.stringify(cc.findings), admin.email, now).run();
  await logPublish(db, { courseId, version, actor: admin.email, action: 'built', detail: { counts: cc.pkg.manifest.counts, warnings: warnings(cc.findings).length } });
  await logAdminAction(db, admin.email, 'academy.publish.build', 'course', courseId, { version }, request);

  const sent = await sendToProd(env, cc.pkg);
  if (sent.ok) {
    await db.prepare("UPDATE academy_publish_packages SET status = 'sent', sent_at = ? WHERE id = ?").bind(new Date().toISOString(), id).run();
    await logPublish(db, { courseId, version, actor: admin.email, action: 'sent', detail: { uploaded: sent.uploaded } });
    return corsResponse({ version, status: 'sent', uploaded: sent.uploaded, warnings: warnings(cc.findings) }, 201);
  }
  const connected = prodConnected(env);
  if (connected) await db.prepare("UPDATE academy_publish_packages SET status = 'send_failed' WHERE id = ?").bind(id).run();
  await logPublish(db, { courseId, version, actor: admin.email, action: connected ? 'failed' : 'built', detail: { why: 'error' in sent ? sent.error : '' } });
  return corsResponse({ version, status: connected ? 'send_failed' : 'built', message: 'error' in sent ? sent.error : '', warnings: warnings(cc.findings) }, 201);
};
