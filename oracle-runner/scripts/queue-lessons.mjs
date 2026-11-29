// Queues lesson videos together, so they share ONE start of the script model (the GPU is the dearest part: about $4.50 an hour, and starting it takes minutes).
//   node --env-file=.env scripts/queue-lessons.mjs --course <courseId> --from 3 --to 6            lessons 3 to 6 of the course (1-based)
//   node --env-file=.env scripts/queue-lessons.mjs --course <courseId> --lessons 3,5,9            these lessons
//   node --env-file=.env scripts/queue-lessons.mjs --course <courseId> --all                      every lesson
//   add --instruction "REWRITE: ..." to change the request (default: write each video from scratch from the lesson notes)
//   add --dry to only list what would be queued.
// Tip: queue what you want in ONE run. Jobs queued minutes apart each pay for a model start; jobs queued together pay once.
import { api } from '../src/api.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true); };
const course = opt('course');
if (!course) { console.error('usage: queue-lessons.mjs --course <id> (--from N --to M | --lessons 1,2,3 | --all) [--instruction "..."] [--dry]'); process.exit(2); }

const st = await api(`/academy/courses/${encodeURIComponent(course)}/structure`);
const all = (Array.isArray(st.structure) ? st.structure : st.structure.modules).flatMap(m => m.lessons || []);
let picks;
if (opt('all', false)) picks = all.map((_, i) => i + 1);
else if (opt('lessons')) picks = String(opt('lessons')).split(',').map(Number).filter(Boolean);
else if (opt('from')) { const a = Number(opt('from')), b = Number(opt('to', a)); picks = Array.from({ length: b - a + 1 }, (_, i) => a + i); }
else { console.error('say which lessons: --from/--to, --lessons or --all'); process.exit(2); }

const instruction = typeof opt('instruction') === 'string' ? opt('instruction') : 'REWRITE: write this lesson video from scratch from the lesson notes.';
let queued = 0;
for (const n of picks) {
  const l = all[n - 1];
  if (!l) { console.log(`lesson ${n}: not found`); continue; }
  const sec = (l.sections || []).find(s => s.section_type === 'interactive_video');
  const c = sec ? (typeof sec.content === 'string' ? JSON.parse(sec.content) : sec.content) : null;
  if (!c?.videoId) { console.log(`lesson ${n} "${l.title}": has no video yet (create it from the Course Builder first)`); continue; }
  if (opt('dry', false)) { console.log(`would queue lesson ${n}: ${l.title}`); continue; }
  const r = await api('/academy/ai-jobs', { method: 'POST', body: { type: 'lesson_video_edit', payload: { courseId: course, lessonId: l.id, videoId: c.videoId, instruction } } });
  console.log(`queued lesson ${n}: ${l.title} -> ${r.id}`);
  queued++;
}
console.log(`${queued} job${queued === 1 ? '' : 's'} queued together${queued > 1 ? ': they will share one start of the script model' : ''}.`);
