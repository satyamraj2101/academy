import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse } from '../../middleware';
import { claimTypesFor, claimAccountFor } from '../_videoEdit';
import { isOn, PAUSE_ALL } from '../_engineSwitches';

interface Env { DB?: D1Database }

const LEASE_SECONDS = 300;
const MAX_ATTEMPTS = 3;

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

// POST /ai-jobs/claim — runner-only. Atomically takes the oldest queued job, or a running job whose
// lease expired (runner crashed). One statement, so two runners can never claim the same job.
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (admin.role !== 'service' && admin.role !== 'superadmin') return errorResponse('Forbidden — runner only', 403);

  // X7: one switch stops all writing, review and rendering. The jobs stay queued and nothing is lost.
  if (await isOn(db, PAUSE_ALL)) return corsResponse({ job: null, paused: true });

  const now = new Date();
  const nowIso = now.toISOString();
  const lease = new Date(now.getTime() + LEASE_SECONDS * 1000).toISOString();

  // Jobs that keep losing their runner stop retrying instead of looping forever.
  await db.prepare(`
    UPDATE academy_ai_jobs SET status = 'failed', error = 'Runner lost the job ' || attempts || ' times', finished_at = ?
    WHERE status = 'running' AND locked_until < ? AND attempts >= ?
  `).bind(nowIso, nowIso, MAX_ATTEMPTS).run();

  // A job whose runner died keeps a note of it (when and which try), so a slow job can be explained afterwards: the next try starts as if nothing happened otherwise.
  await db.prepare(`
    UPDATE academy_ai_jobs SET payload = json_set(payload, '$.lostRunner', COALESCE(json_extract(payload, '$.lostRunner'), '') || 'try ' || attempts || ' lost its runner (lease ended ' || locked_until || '); ')
    WHERE status = 'running' AND locked_until < ? AND attempts < ? AND json_valid(payload)
      AND COALESCE(json_extract(payload, '$.lostRunner'), '') NOT LIKE '%try ' || attempts || ' lost%'
  `).bind(nowIso, MAX_ATTEMPTS).run();

  // A worker may ask for only some kinds of job ({ types: [...] }) so the course writer and the video builder never take each
  // other's work. No list means any kind.
  let asked: unknown, said: unknown;
  try { const b = (await request.json()) as any; asked = b?.types; said = b?.account; } catch { /* empty body: any kind */ }
  // A job pinned to a Modal account is taken only by a worker that says it runs in that account; a worker that says nothing takes only unpinned jobs.
  // A Colab-only service key (the Colab notebook's) always claims Colab jobs of the kinds Colab can do.
  const account = claimAccountFor(admin.permissions || [], said);
  const types = claimTypesFor(admin.permissions || [], asked);
  const typeFilter = types.length ? ` AND type IN (${types.map(() => '?').join(',')})` : '';

  const job = await db.prepare(`
    UPDATE academy_ai_jobs
    SET status = 'running', attempts = attempts + 1, locked_until = ?, started_at = COALESCE(started_at, ?),
        payload = CASE WHEN ? <> '' THEN json_set(payload, '$.ranOn', ?) ELSE payload END   -- remember which workspace took it, for the workspaces table
    WHERE id = (
      SELECT id FROM academy_ai_jobs
      WHERE ((status = 'queued' AND (run_after IS NULL OR run_after <= ?)) OR (status = 'running' AND locked_until < ? AND attempts < ?))${typeFilter}
        AND COALESCE(json_extract(payload, '$.account'), '') IN ('', ?)
        AND NOT EXISTS (SELECT 1 FROM academy_engine_switches sw WHERE sw.value = '1' AND sw.key = 'pause:course:' || COALESCE(json_extract(payload, '$.courseId'), ''))
      ORDER BY priority DESC, created_at LIMIT 1
    )
    RETURNING *
  `).bind(lease, nowIso, account, account, nowIso, nowIso, MAX_ATTEMPTS, ...types, account).first() as any;

  if (!job) return corsResponse({ job: null });
  const j = (s: string | null) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
  return corsResponse({ job: { ...job, payload: j(job.payload), progress: j(job.progress) } });
};
