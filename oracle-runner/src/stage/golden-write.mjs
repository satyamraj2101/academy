#!/usr/bin/env node
// The prompt check (Q8), step 2: writes a script for every lesson of the fixed test set with the prompts as they are in this checkout, on the free models.
// It reads the set (src/test/golden/golden-set.json at the site root) on stdin and prints one JSON object { lessons: { <id>: { scenes, minutes } | { error } } }.
// The scores are given by src/test/goldenRun.test.ts, with the same scorer as the set's own test. It needs the Academy settings (ACADEMY_ADMIN_BASE_URL,
// ACADEMY_SERVICE_API_KEY and the Access pair), because the AI keys come from the AI Engine page; .github/workflows/prompt-check.yml runs it that way.
// Only free providers are used (paid ones are skipped unless AI_ALLOW_PAID is set, which this never sets). Lessons are written one at a time, with no
// review pass and no shared-quota bookkeeping, so it stays within free quota and adds no load to the site's database beyond reading the keys.
import { readFileSync } from 'node:fs';
import { writeChunkedScript } from './write-chunked.mjs';
import { estimateMinutes } from '../batch.mjs';

const set = JSON.parse(readFileSync(0, 'utf8'));
// Paid providers stay off even if the AI Engine page's keys include a setting that would allow them: the check must never spend money.
const env = new Proxy({ ...process.env, AI_NO_REVIEW: '1', AI_SHARED_QUOTA: 'off', AI_ALLOW_PAID: '0' }, {
  set: (t, k, v) => { if (k !== 'AI_ALLOW_PAID') t[k] = v; return true; },
});
const out = { lessons: {} };
for (const l of set.lessons || []) {
  const lesson = { id: l.id, title: l.title, content_type: 'blocks', sections: [{ section_type: 'markdown', content: l.ground }] };
  try {
    const r = await writeChunkedScript({ course: { title: 'Fixed test set' }, module: { title: 'Unit 1' }, lesson, position: { n: 2, total: 10, first: false } }, { env });
    out.lessons[l.id] = { scenes: r.script.scenes.map(s => ({ kind: s.quiz ? 'quiz' : s.card?.type || 'none', narration: s.narration, ...(s.quiz ? { quiz: s.quiz } : {}) })), minutes: estimateMinutes(r.script), notes: [...(r.blocking || []), ...(r.length?.message ? [r.length.message] : [])].slice(0, 10) };
    console.error(`${l.id}: ${r.script.scenes.length} scenes`);
  } catch (e) {
    out.lessons[l.id] = { error: String(e?.message || e).slice(0, 300) };
    console.error(`${l.id}: failed (${out.lessons[l.id].error})`);
    if (e?.code === 'AI_EXHAUSTED') break;          // the free quota is used up: the rest would fail the same way
  }
}
process.stdout.write(JSON.stringify(out));
