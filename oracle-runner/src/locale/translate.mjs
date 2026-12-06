// Translating what Soomy says, scene by scene, into another language so the voice fits its scene. The model is told how many characters each scene
// can hold; lines that still come back too long are shortened in a second pass. Nothing here talks to the network: the caller gives the model call.
import { baseOf } from './fit.mjs';

export const LANG_NAMES = { ar: 'Arabic', da: 'Danish', de: 'German', el: 'Greek', es: 'Spanish', fi: 'Finnish', fr: 'French', he: 'Hebrew', hi: 'Hindi', it: 'Italian', ja: 'Japanese', ko: 'Korean', ms: 'Malay', nl: 'Dutch', no: 'Norwegian', pl: 'Polish', pt: 'Portuguese', ru: 'Russian', sv: 'Swedish', sw: 'Swahili', tr: 'Turkish', zh: 'Chinese' };
const KEEP = 'SpotCLM, Soomy, Indoo, Lily, CLM, API, PDF, NDA, SLA';
const BATCH = 6;

export const languageName = (code, label) => label || LANG_NAMES[baseOf(code)] || code;

export function translationPrompt({ items, language, title, shorten = false }) {
  const list = items.map(i => `{"id":${JSON.stringify(i.id)},"max":${i.max},"english":${JSON.stringify(i.text)}${shorten ? `,"too_long":${JSON.stringify(i.long)}` : ''}}`).join(',\n');
  return `You translate the spoken narration of a short teaching video into ${language}. Soomy, a friendly teacher, says it aloud to beginners${title ? `; the lesson is "${title}"` : ''}.

Rules:
- Say the same thing in natural, spoken ${language}: simple words, short sentences, as a good teacher would say it. Not a word-for-word copy.
- Keep the meaning and every fact. Add nothing, leave nothing out that matters. Keep numbers as digits.
- Keep these names and terms as they are: ${KEEP}. Other widely used English business terms may stay in English if people say them that way in ${language}.
- Write numbers, dates and money as people say them in ${language}.
- "max" is the most characters a scene can hold. Stay under it${shorten ? ". Each line below was too long: say it again, shorter, keeping the meaning" : ''}.
- Write only ${language} (and the kept names). No notes, no English explanation, no quotes around the text.

Scenes:
[${list}]

Answer with JSON only: {"scenes":[{"id":"<same id>","text":"<the ${language} narration>"}]}`;
}

const clean = (t) => String(t ?? '').replace(/\r\n?/g, '\n').replace(/\s*\n\s*/g, ' ').trim();

/**
 * items: [{ id, text, max }]. generate(prompt) returns the model's JSON ({ scenes: [{ id, text }] }). Returns { lines, over, missing, calls }.
 * `over` are scenes still longer than their `max` after the shortening pass; they are kept (a person can shorten them) and flagged.
 */
export async function translateScenes({ items, code, label, title, generate }) {
  const language = languageName(code, label);
  const lines = {}, want = new Map(items.map(i => [i.id, i]));
  let calls = 0;
  const ask = async (batch, shorten) => {
    calls++;
    const r = await generate(translationPrompt({ items: batch, language, title, shorten }));
    for (const s of Array.isArray(r?.scenes) ? r.scenes : []) if (want.has(String(s?.id)) && clean(s?.text)) lines[String(s.id)] = clean(s.text);
  };
  const todo = items.filter(i => i.text && String(i.text).trim());
  for (let i = 0; i < todo.length; i += BATCH) await ask(todo.slice(i, i + BATCH), false);
  // a scene the model skipped is asked for again, on its own
  const missing1 = todo.filter(i => !lines[i.id]);
  if (missing1.length) for (let i = 0; i < missing1.length; i += BATCH) await ask(missing1.slice(i, i + BATCH), false);
  // too long for the scene: ask for a shorter line, twice at most
  for (let round = 0; round < 2; round++) {
    const long = todo.filter(i => lines[i.id] && i.max > 0 && lines[i.id].length > i.max).map(i => ({ ...i, long: lines[i.id] }));
    if (!long.length) break;
    for (let i = 0; i < long.length; i += BATCH) {
      const before = Object.fromEntries(long.slice(i, i + BATCH).map(l => [l.id, lines[l.id]]));
      await ask(long.slice(i, i + BATCH), true);
      for (const [id, old] of Object.entries(before)) if (lines[id].length > old.length) lines[id] = old;      // never keep a "shorter" line that got longer
    }
  }
  return {
    lines,
    over: todo.filter(i => lines[i.id] && i.max > 0 && lines[i.id].length > i.max).map(i => ({ id: i.id, chars: lines[i.id].length, max: i.max })),
    missing: todo.filter(i => !lines[i.id]).map(i => i.id),
    calls,
  };
}
