// The steps of a language job, each a small command the cloud worker runs in order:
//   translate <job.json>                  -> translates the English narration scene by scene; the person reviews it before any voice is made
//   plan <job.json> <outDir>              -> writes what the GPU must speak (items.json) and the scene times (plan.json); prints a one-line summary
//   assemble <job.json> <outDir>          -> fits every scene's voice to its time, mixes one audio track and writes the captions; prints a summary
//   publish <job.json> <outDir>           -> uploads the audio and the captions and puts them on the video
//   fail <job.json> <message>             -> puts the language back in review with the reason
// A language is a voice (a recording that follows the English video's scenes) and captions. The picture is never made again.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { api } from '../api.mjs';
import { readWav, writeWav, trim } from '../stage/wav.mjs';
import { hasVoice, baseOf, speechChunks, layout, mixArgs, toVtt, cpsOf, budgetChars } from '../locale/fit.mjs';
import { translateScenes } from '../locale/translate.mjs';
import { deferIfExhausted, explain } from './video-edit.mjs';

export const VOICE_JOBS = ['lesson_script_translate', 'lesson_voice_render'];
const BASE = (process.env.ACADEMY_ADMIN_BASE_URL || '').replace(/\/$/, '');
const patchLocale = (body) => api('/academy/video-locales', { method: 'PATCH', body });
const detailOf = (id) => api(`/academy/video-locales?id=${encodeURIComponent(id)}`);

async function uploadAsset(path, name, type) {
  const bytes = readFileSync(path);
  const form = new FormData();
  form.append('file', new Blob([bytes], { type }), name);
  const headers = { Authorization: `Bearer ${process.env.ACADEMY_SERVICE_API_KEY}` };
  if (process.env.CF_ACCESS_CLIENT_ID && process.env.CF_ACCESS_CLIENT_SECRET) { headers['CF-Access-Client-Id'] = process.env.CF_ACCESS_CLIENT_ID; headers['CF-Access-Client-Secret'] = process.env.CF_ACCESS_CLIENT_SECRET; }
  const res = await fetch(`${BASE}/academy/upload`, { method: 'POST', headers, body: form, signal: AbortSignal.timeout(180_000) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Upload failed (${res.status}): ${data.error || 'unknown error'}`);
  return data.url;
}

/** Step 1: the translation. */
export async function translateStep(job, generate) {
  const { localeId, locale, label } = job.payload || {};
  if (!localeId || !locale) throw new Error('The job is missing the language.');
  const d = await detailOf(localeId);
  const draft = await api(`/academy/video-drafts?id=${encodeURIComponent(d.draft_id)}`);
  const items = d.scenes.filter(s => s.source).map(s => ({ id: s.id, text: s.source, max: Math.max(60, s.budget) }));
  if (!items.length) throw new Error('The video has no narration to translate.');
  const out = await translateScenes({ items, code: locale, label: label || d.label, title: draft?.script?.title, generate });
  await patchLocale({ id: localeId, lines: { ...(d.lines || {}), ...out.lines }, review: { over: out.over, missing: out.missing, calls: out.calls }, status: 'review', error: null });
  return { localeId, locale, scenes: Object.keys(out.lines).length, over: out.over.length, missing: out.missing.length, calls: out.calls };
}

/** Step 2: what to speak. A language with no voice model gets captions only, so nothing is asked of the GPU. */
export async function planStep(job, outDir) {
  const { localeId, locale } = job.payload || {};
  const d = await detailOf(localeId);
  mkdirSync(join(outDir, 'raw'), { recursive: true });
  const scenes = d.scenes.map(s => ({ id: s.id, start: s.start, end: s.end, text: String(d.lines?.[s.id] || '').trim() })).filter(s => s.text);
  const voice = hasVoice(locale) && !job.payload.captionsOnly;
  const items = voice ? scenes.flatMap(s => speechChunks(s.text).map((t, k) => ({ id: `${s.id}__${k}`, text: t, cps: cpsOf(locale), exaggeration: 0.5, cfg: 0.5 }))) : [];
  writeFileSync(join(outDir, 'items.json'), JSON.stringify({ items, language_id: baseOf(locale) }));
  writeFileSync(join(outDir, 'plan.json'), JSON.stringify({ scenes, voice, duration: d.scenes.length ? d.scenes[d.scenes.length - 1].end : 0, label: d.label || locale }));
  return { scenes: scenes.length, lines: items.length, voice };
}

/** Step 3: fit every scene's voice to its time and write the audio track and the captions. A line that cannot fit stops here, with the reason. */
export async function assembleStep(job, outDir) {
  const plan = JSON.parse(readFileSync(join(outDir, 'plan.json'), 'utf8'));
  const measured = [];
  const files = {};
  for (const sc of plan.scenes) {
    if (!plan.voice) { measured.push({ ...sc }); continue; }
    const parts = [];
    let rate = 24000;
    for (let k = 0; existsSync(join(outDir, 'raw', `${sc.id}__${k}.wav`)); k++) {
      const w = readWav(join(outDir, 'raw', `${sc.id}__${k}.wav`));
      rate = w.rate; parts.push(trim(w.samples, w.rate), new Float32Array(Math.round(w.rate * 0.18)));
    }
    if (!parts.length) throw new Error(`The voice for scene ${sc.id} is missing.`);
    const total = parts.reduce((n, p) => n + p.length, 0) - parts[parts.length - 1].length;
    const all = new Float32Array(total);
    let o = 0;
    for (const p of parts.slice(0, -1)) { all.set(p, o); o += p.length; }
    files[sc.id] = join(outDir, `scene-${sc.id}.wav`);
    writeWav(files[sc.id], all, rate);
    measured.push({ ...sc, speech: total / rate });
  }
  const lay = layout(measured, { duration: plan.duration });
  if (lay.flagged.length) {
    const e = new Error(`These lines are too long for their scenes, even sped up as far as sounds natural: ${lay.flagged.map(f => f.id).join(', ')}. Shorten them and approve again.`);
    e.flagged = lay.flagged;
    throw e;
  }
  const vtt = join(outDir, 'captions.vtt');
  writeFileSync(vtt, toVtt(lay.cues));
  let audio = null;
  if (plan.voice && lay.placed.length) {
    audio = join(outDir, 'audio.mp3');
    execFileSync('ffmpeg', mixArgs(lay.placed, files, audio, plan.duration), { stdio: ['ignore', 'ignore', 'inherit'] });
  }
  return { cues: lay.cues.length, scenes: lay.placed.length, audio: !!audio, seconds: +plan.duration.toFixed(1), tempo: lay.placed.map(p => ({ id: p.id, tempo: p.tempo })) };
}

/** Step 4: upload both files and put them on the video. */
export async function publishStep(job, outDir) {
  const { localeId, locale } = job.payload || {};
  const name = `${job.payload.lessonId}.${locale}`;
  const captionsSrc = await uploadAsset(join(outDir, 'captions.vtt'), `${name}.vtt`, 'text/vtt');
  const audioSrc = existsSync(join(outDir, 'audio.mp3')) ? await uploadAsset(join(outDir, 'audio.mp3'), `${name}.mp3`, 'audio/mpeg') : '';
  await patchLocale({ id: localeId, publish: { captionsSrc, audioSrc }, error: null });
  return { captionsSrc, audioSrc: audioSrc || null };
}

async function failStep(job, message, flagged) {
  await patchLocale({ id: job.payload.localeId, status: 'failed', error: message, ...(flagged ? { review: { flagged } } : {}) });
}

if (process.argv[1]?.endsWith('locale.mjs')) {
  const [cmd, a, b] = process.argv.slice(2);
  const job = a && existsSync(a) ? JSON.parse(readFileSync(a, 'utf8')) : null;
  try {
    if (cmd === 'translate') {
      const { generateJson } = await import('../ai.mjs');
      try { console.log(JSON.stringify(await translateStep(job, (p) => generateJson(p, 'script')))); }
      catch (e) { if (await deferIfExhausted(job.id, e)) { console.log(JSON.stringify({ deferred: true })); } else throw e; }
    } else if (cmd === 'plan') console.log(JSON.stringify(await planStep(job, b)));
    else if (cmd === 'assemble') console.log(JSON.stringify(await assembleStep(job, b)));
    else if (cmd === 'publish') console.log(JSON.stringify(await publishStep(job, b)));
    else if (cmd === 'fail') await failStep(JSON.parse(readFileSync(a, 'utf8')), b || 'The language could not be made.');
    else { console.error('usage: locale.mjs translate|plan|assemble|publish <job.json> [outDir] | fail <job.json> <message>'); process.exit(2); }
  } catch (e) {
    if (job?.payload?.localeId && cmd !== 'fail') await failStep(job, explain(e), e.flagged).catch(() => {});
    console.error(explain(e));
    process.exit(1);
  }
}
