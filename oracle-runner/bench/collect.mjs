// Builds the test set: real lessons from the studio, each with the plan and scenes the writer saved for it. Run it with the studio's credentials in the environment
// (node --env-file=<file with ACADEMY_ADMIN_BASE_URL, ACADEMY_SERVICE_API_KEY, CF_ACCESS_CLIENT_ID, CF_ACCESS_CLIENT_SECRET> bench/collect.mjs [count]).
// It only READS from the studio. The files go to bench/lessons/ and are what bench/run.mjs replays, so a change to the reviewer or the planner can be
// measured on the same lessons every time instead of being judged by one example.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { api, assertConfigured } from '../src/api.mjs';
import { fetchLesson, lessonSource } from '../src/video/lesson-to-script.mjs';

assertConfigured();
// Once a person has labelled these lessons, the set must not change: a label is "scene 4 of lesson 02", and a new collection picks other drafts.
const labelled = path.join(path.dirname(fileURLToPath(import.meta.url)), 'labels', 'labels.csv');
if (fs.existsSync(labelled) && !process.argv.includes('--force')) { console.error(`${labelled} exists: the lessons are labelled and must stay as they are. Use --force only to start a new set (and a new sheet).`); process.exit(2); }

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'lessons');
const want = Number(process.argv[2]) || 8;
const J = (v) => (typeof v === 'string' ? JSON.parse(v) : v);

const courses = (await api('/academy/courses')).courses || [];
const candidates = [];
for (const c of courses) {
  const rows = await api(`/academy/video-drafts?courseId=${encodeURIComponent(c.id)}`);
  for (const d of (Array.isArray(rows) ? rows : rows.drafts || [])) if (['review', 'published'].includes(d.status)) candidates.push({ course: c, row: d });
}
// the newest draft of each lesson
const latest = new Map();
for (const x of candidates) { const cur = latest.get(x.row.lesson_id); if (!cur || (x.row.version || 0) > (cur.row.version || 0)) latest.set(x.row.lesson_id, x); }

const kept = [];
for (const { course, row } of latest.values()) {
  const full = await api(`/academy/video-drafts?id=${encodeURIComponent(row.id)}`);
  const d = full.draft || full;
  let parts, plan;
  try { parts = J(d.parts); plan = J(d.plan); } catch { continue; }
  if (!Array.isArray(parts) || parts.length < 6 || !plan?.scenes?.length || plan.scenes.length !== parts.length) continue;
  let lesson;
  try { const f = await fetchLesson(course.id, d.lesson_id); lesson = f.lesson || f; } catch { continue; }
  const source = lessonSource(lesson);
  if (source.text.length < 300) continue;
  kept.push({ id: `${String(kept.length + 1).padStart(2, '0')}`, title: lesson.title, chars: source.text.length, scenes: parts.length, source: source.text, plan, parts, kinds: plan.scenes.map(s => s.kind) });
}
// a spread of lesson sizes, not the eight longest: short lessons are where the planner struggles most
kept.sort((a, b) => a.chars - b.chars);
const picked = [];
for (let i = 0; i < Math.min(want, kept.length); i++) picked.push(kept[Math.round(i * (kept.length - 1) / Math.max(1, Math.min(want, kept.length) - 1))]);
const unique = [...new Map(picked.map(p => [p.title, p])).values()];

fs.mkdirSync(dir, { recursive: true });
for (const f of fs.readdirSync(dir)) if (f.endsWith('.json')) fs.unlinkSync(path.join(dir, f));
unique.forEach((p, i) => { p.id = String(i + 1).padStart(2, '0'); fs.writeFileSync(path.join(dir, `${p.id}.json`), JSON.stringify(p, null, 1)); });
console.log(`${latest.size} lessons with a saved script, ${kept.length} usable, ${unique.length} written to bench/lessons:`);
for (const p of unique) console.log(`  ${p.id}  ${String(p.chars).padStart(5)} chars  ${String(p.scenes).padStart(2)} scenes  ${p.title}`);
