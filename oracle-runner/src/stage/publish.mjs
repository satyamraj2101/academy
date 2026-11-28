// Puts a finished stage video into its lesson as a mandatory interactive video: uploads the video and the script it was made from (so the AI can
// change single scenes later), then attaches it with its chapters, key terms, questions and captions.
//   node src/stage/publish.mjs <buildDir> <lessonId> [replaceVideoId]
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { api } from '../api.mjs';

const MAX_UPLOAD = 95 * 1024 * 1024; // Pages Functions accept request bodies up to 100 MB
const BASE = (process.env.ACADEMY_ADMIN_BASE_URL || '').replace(/\/$/, '');

export async function uploadAsset(path, name, type) {
  const bytes = readFileSync(path);
  if (bytes.length > MAX_UPLOAD) throw new Error(`${name} is ${(bytes.length / 1048576).toFixed(0)} MB; the upload limit is 95 MB`);
  const form = new FormData();
  form.append('file', new Blob([bytes], { type }), name);
  const headers = { Authorization: `Bearer ${process.env.ACADEMY_SERVICE_API_KEY}` };
  if (process.env.CF_ACCESS_CLIENT_ID && process.env.CF_ACCESS_CLIENT_SECRET) { headers['CF-Access-Client-Id'] = process.env.CF_ACCESS_CLIENT_ID; headers['CF-Access-Client-Secret'] = process.env.CF_ACCESS_CLIENT_SECRET; }
  const res = await fetch(`${BASE}/academy/upload`, { method: 'POST', headers, body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Upload failed (${res.status}): ${data.error || 'unknown error'}`);
  return data.url;
}

export async function publishStageVideo(dir, lessonId, { replaceVideoId, scriptPath } = {}) {
  const tl = JSON.parse(readFileSync(join(dir, 'timeline.json'), 'utf8'));
  const name = `lesson-${lessonId.slice(0, 8)}`;
  const src = await uploadAsset(join(dir, 'video.mp4'), `${name}.mp4`, 'video/mp4');
  const script = scriptPath && existsSync(scriptPath) ? await uploadAsset(scriptPath, `${name}.script.json`, 'application/json') : null;
  const chapters = tl.chapters.map((c, i) => ({ index: i, id: c.id, title: c.title, layout: 'bullets', station: null, hint: c.hint || null, keyPoint: null, ...(c.terms?.length ? { terms: c.terms } : {}), start: c.start, end: Math.min(c.end, tl.duration) }));
  const video = { src, scriptSrc: script, title: tl.title, duration: +tl.duration.toFixed(2), stations: [], chapters, checkpoints: tl.checkpoints || [], captions: tl.captions };
  const result = await api('/academy/lesson-videos', { method: 'POST', body: { lessonId, replaceVideoId: replaceVideoId || undefined, video } });
  return { ...result, src };
}

if (process.argv[1]?.endsWith('publish.mjs')) {
  const [dir, lessonId, replaceVideoId] = process.argv.slice(2);
  if (!dir || !lessonId) { console.error('usage: publish.mjs <buildDir> <lessonId> [replaceVideoId]'); process.exit(2); }
  try { console.log(JSON.stringify(await publishStageVideo(dir, lessonId, { replaceVideoId, scriptPath: join(dir, 'script.json') }))); }
  catch (e) { console.error(e.message); process.exit(1); }
}
