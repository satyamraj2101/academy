// Pictures for the lesson cards, made with Cloudflare Workers AI (FLUX.1 schnell: free daily allowance, about 2 seconds a picture).
// The script gives a scene an `image: { prompt, alt }`; this makes the picture once, keeps it next to the video's files, and the card draws it.
// If a picture cannot be made (no token, a limit, a bad answer) the scene simply has no picture and its card lays itself out without one.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// One look for every picture in every course, so the lessons feel like one series.
export const STYLE = 'flat vector illustration, friendly and calm, soft navy and sky-blue palette with warm skin tones, clean simple shapes, light background, '
  + 'NO text, NO letters, NO numbers, NO logos, NO watermarks, any paper, screen or sign shows only blank grey lines';

const MODEL = '@cf/black-forest-labs/flux-1-schnell';

// the cards that draw a scene picture; a picture asked for by any other scene (a story, a steps card) would never be seen, so it is not made
export const PICTURE_CARDS = ['hook', 'define'];

export const imagesConfigured = (env = process.env) => !!(env.CF_ACCOUNT_ID && env.CF_API_TOKEN);

/** One picture as JPEG bytes, or null. The same prompt always gives the same file (cached by a hash of the prompt). */
export async function makeImage(prompt, env = process.env, dir = null) {
  if (!imagesConfigured(env) || !prompt) return null;
  const full = `${String(prompt).trim()}. ${STYLE}`;
  const key = createHash('sha1').update(full).digest('hex').slice(0, 14);
  const file = dir ? join(dir, `${key}.jpg`) : null;
  if (file && existsSync(file)) return readFileSync(file);
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`${env.CF_API_BASE || 'https://api.cloudflare.com/client/v4'}/accounts/${env.CF_ACCOUNT_ID}/ai/run/${MODEL}`, {
        method: 'POST', signal: AbortSignal.timeout(60_000),
        headers: { Authorization: `Bearer ${env.CF_API_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: full.slice(0, 2000), steps: 6 }),
      });
      if (res.status === 429) return null;             // out of free allowance for today: no picture
      const data = await res.json();
      const b64 = data?.result?.image;
      if (!res.ok || !b64) throw new Error(`no image (${res.status})`);
      const bytes = Buffer.from(b64, 'base64');
      if (bytes.length < 5000) throw new Error('picture too small');
      if (file) { mkdirSync(dir, { recursive: true }); writeFileSync(file, bytes); }
      return bytes;
    } catch { await new Promise(r => setTimeout(r, 1500 * attempt)); }
  }
  return null;
}

/** The scenes whose picture will be drawn: they ask for one and their card has a place for it. */
export const pictureScenes = (script) => (script?.scenes || []).filter(s => s.image?.prompt && PICTURE_CARDS.includes(s.card?.type));

/** Makes the picture of every scene that asks for one (and whose card draws it). Writes <outDir>/images/<sceneId>.jpg and returns { sceneId: file }. */
export async function makeSceneImages(script, outDir, env = process.env, log = () => {}) {
  const dir = join(outDir, 'images'), cache = join(outDir, 'images', 'cache'), made = {};
  mkdirSync(cache, { recursive: true });
  const todo = pictureScenes(script);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(3, todo.length) }, async () => {
    for (;;) {
      const sc = todo[next++]; if (!sc) return;
      const bytes = await makeImage(sc.image.prompt, env, cache);
      if (bytes) { const f = join(dir, `${sc.id}.jpg`); writeFileSync(f, bytes); made[sc.id] = f; } else log(`no picture for scene ${sc.id}`);
    }
  }));
  return made;
}

/** The picture of a scene as a data: address a card can draw, or null. */
export function imageUri(outDir, sceneId) {
  const f = join(outDir, 'images', `${sceneId}.jpg`);
  return existsSync(f) ? `data:image/jpeg;base64,${readFileSync(f).toString('base64')}` : null;
}
