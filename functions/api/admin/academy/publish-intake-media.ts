import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission } from '../middleware';
import { sha256Hex, type CoursePackage } from './_publishPackage';

interface Env { DB?: D1Database; ASSETS_BUCKET?: R2Bucket }
export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();
const ID = /^[\w-]{1,80}$/;
const MAX = 95 * 1024 * 1024;                      // one upload; the account's request limit

// PUT /publish-intake-media?key=&packageId=   one file of a waiting package. It is stored only when its hash matches the package, under the same key,
// so the /api/assets/<key> links inside the course stay valid (P10).
export const onRequestPut: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'intake')) return errorResponse('Forbidden', 403);
  const q = new URL(request.url).searchParams;
  const key = q.get('key') || '', packageId = q.get('packageId') || '';
  if (!ID.test(packageId) || !key || key.length > 300 || key.includes('..')) return errorResponse('key and packageId are required', 400);
  if (!env.ASSETS_BUCKET) return errorResponse('File storage is not configured', 503);
  const row = await db.prepare("SELECT package FROM academy_publish_packages WHERE id = ? AND direction = 'in' AND status = 'pending'").bind(packageId).first() as any;
  if (!row) return errorResponse('No waiting package with that id', 404);
  const want = (JSON.parse(row.package) as CoursePackage).media.find(m => m.key === key);
  if (!want) return errorResponse('That file is not part of the package', 422);
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > MAX) return errorResponse('The file is too large for one upload', 413);
  if (want.size != null && bytes.byteLength !== want.size) return errorResponse(`The file is ${bytes.byteLength} bytes, the package says ${want.size}.`, 422);
  const hash = await sha256Hex(bytes);
  if (want.sha256 && hash !== want.sha256) return errorResponse('The file does not match the hash in the package.', 422);
  await env.ASSETS_BUCKET.put(key, bytes, { httpMetadata: { contentType: request.headers.get('Content-Type') || 'application/octet-stream' }, customMetadata: { sha256: hash, packageId } });
  return corsResponse({ ok: true, key, bytes: bytes.byteLength });
};
