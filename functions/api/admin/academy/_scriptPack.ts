// Script packs: a video script as one plain JSON file per lesson, so a person or another AI can edit the words and the studio can take them back
// without touching anything it was not asked to change. Pure functions only (no network, no database), so they are unit-tested.
//
// The rules are the ones of a hand edit (_scriptEdit.ts, which mirrors oracle-runner/src/stage/schema.mjs): a pack can change the words of a scene
// (title, narration, mood, hint, Indoo, Lily, key terms, cues, quiz) and nothing else. Cards, camera, ids and the order of scenes are not in the
// editable part, so a pack cannot break them. Nothing here approves a script or starts a render.
import { applyScriptEdit, type SceneEdit } from './_scriptEdit';

export const PACK_SCHEMA = 1;
export const PACK_ROOT = 'clm-script-pack';

export interface PackScene {
  id: string;
  kind: 'teach' | 'quiz';
  title?: string; narration?: string; mood?: string; hint?: string;
  indoo?: { say: string; at?: string } | null;
  lily?: { say: string; before?: string; face?: string } | null;
  terms?: { term: string; meaning: string }[];
  cues?: { item?: string; focus?: string; at: string }[];
  quiz?: { question: string; options: string[]; answer: number; explanation: string };
}
/** Read only: what the AI needs to know about a scene to write for it, and which the import ignores. */
export interface PackSceneContext { id: string; card: string; cardData?: unknown }
export interface PackLesson {
  schema: number;
  lessonId: string; number: string; lessonTitle: string; module: string;
  draftId: string; version: number; status: string;
  /** A fingerprint of the editable words as exported. If the studio's script no longer matches it, the lesson is held back. */
  baselineHash: string;
  context: { sceneCards: PackSceneContext[]; openFlags: string[] };
  scenes: PackScene[];
  /** For a person: things the AI thinks need a structure change (a missing scene, a scene to drop). The import never acts on these. */
  changeRequests: string[];
}

/** A small stable fingerprint (FNV-1a, 32 bit). It only has to tell "the same words" from "different words". */
export function fingerprint(value: unknown): string {
  const s = JSON.stringify(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const norm = (v: unknown) => (v === undefined ? null : v);
const eq = (a: unknown, b: unknown) => JSON.stringify(norm(a)) === JSON.stringify(norm(b));

/** The editable words of one scene, in the pack's shape. */
export function editableOf(sc: any): PackScene {
  const out: PackScene = { id: String(sc.id), kind: sc.quiz ? 'quiz' : 'teach' };
  if (sc.title) out.title = sc.title;
  if (!sc.quiz) out.narration = sc.narration ?? '';
  if (sc.mood) out.mood = sc.mood;
  if (sc.hint) out.hint = sc.hint;
  out.indoo = sc.indoo?.say ? { say: sc.indoo.say, ...(sc.indoo.at ? { at: sc.indoo.at } : {}) } : null;
  if (sc.lily?.say) out.lily = { say: sc.lily.say, ...(sc.lily.before ? { before: sc.lily.before } : {}), ...(sc.lily.face ? { face: sc.lily.face } : {}) };
  out.terms = (sc.terms || []).map((t: any) => ({ term: t.term, meaning: t.meaning }));
  out.cues = (sc.cues || []).map((c: any) => ({ ...(c.item !== undefined ? { item: c.item } : {}), ...(c.focus !== undefined ? { focus: c.focus } : {}), at: c.at }));
  if (sc.quiz) out.quiz = { question: sc.quiz.question, options: [...(sc.quiz.options || [])], answer: sc.quiz.answer, explanation: sc.quiz.explanation };
  return out;
}

export const baselineOf = (script: any) => fingerprint((script?.scenes || []).map(editableOf));

/** One lesson's file, from the draft that is in review. */
export function buildLessonFile(a: { lessonId: string; number: string; lessonTitle: string; module: string; draftId: string; version: number; status: string; script: any; review?: any }): PackLesson {
  const dismissed = new Set<string>(Array.isArray(a.review?.dismissed) ? a.review.dismissed : []);
  const flags: string[] = (Array.isArray(a.review?.flags) ? a.review.flags : []).filter((f: any) => f?.text && !dismissed.has(f.text)).map((f: any) => `${f.level || 'warn'}: ${f.text}`);
  return {
    schema: PACK_SCHEMA,
    lessonId: a.lessonId, number: a.number, lessonTitle: a.lessonTitle, module: a.module,
    draftId: a.draftId, version: a.version, status: a.status,
    baselineHash: baselineOf(a.script),
    context: { sceneCards: (a.script?.scenes || []).map((sc: any) => ({ id: sc.id, card: sc.card?.type || 'none', ...(sc.card?.data && Object.keys(sc.card.data).length ? { cardData: sc.card.data } : {}) })), openFlags: flags },
    scenes: (a.script?.scenes || []).map(editableOf),
    changeRequests: [],
  };
}

const has = (t: string, p: string) => String(t || '').toLowerCase().includes(String(p || '').toLowerCase());

/**
 * A cue phrase that no longer appears in new narration is pointed at the matching phrase of the new text: the same words if it still has them, else the
 * best overlap, else the start of the sentence that sits at the same place. Returns the new phrases in the order given. The result is always shown to
 * the person in the preview, so a wrong guess is seen before anything is saved.
 */
export function repointPhrases(oldText: string, newText: string, phrases: (string | undefined)[]): (string | undefined)[] {
  const words: { w: string; s: number; e: number }[] = [];
  let m: RegExpExecArray | null;
  const wre = /[A-Za-z0-9'’]+/g;
  while ((m = wre.exec(newText))) words.push({ w: m[0].toLowerCase(), s: m.index, e: m.index + m[0].length });
  const starts = [0]; const sre = /[.?!:]\s+(?=\S)/g;
  while ((m = sre.exec(newText))) starts.push(m.index + m[0].length);
  const stop = new Set(['the', 'a', 'an', 'and', 'of', 'to', 'we', 'you', 'is', 'in', 'on', 'that', 'this', 'it', 'for', 'will', 'be', 'how', 'with', 'our', 'your', 'i', 'at', 'as', 'by', 'or']);
  const out: (string | undefined)[] = []; const cache = new Map<string, string>(); let last = 0;
  for (const p of phrases) {
    if (!p) { out.push(p); continue; }
    const hit = cache.get(p); if (hit !== undefined) { out.push(hit); continue; }
    let res: string | null = null;
    const idx = newText.toLowerCase().indexOf(p.toLowerCase());
    if (idx >= 0) { res = p; last = Math.max(last, idx); }
    if (!res) {
      const pw = p.toLowerCase().match(/[a-z0-9'’]+/g) || [], content = pw.filter(w => !stop.has(w));
      let best: { sc: number; i: number; len: number } | null = null;
      for (let len = Math.max(2, pw.length - 1); len <= pw.length + 2; len++) for (let i = 0; i + len <= words.length; i++) {
        const win = words.slice(i, i + len).map(x => x.w), used = new Set<number>(); let sc = 0;
        for (const w of pw) { const j = win.findIndex((x, k) => x === w && !used.has(k)); if (j >= 0) { used.add(j); sc += stop.has(w) ? 0.3 : 1; } }
        if (win[0] === pw[0]) sc += 0.5;
        if (words[i].s < last - 5) sc -= 0.8;
        if (!best || sc > best.sc || (sc === best.sc && len < best.len)) best = { sc, i, len };
      }
      if (best && best.sc >= Math.max(1.5, content.length * 0.6)) { const a = words[best.i].s; res = newText.slice(a, words[best.i + best.len - 1].e); last = a; }
    }
    if (!res) {
      const oi = oldText.toLowerCase().indexOf(p.toLowerCase());
      const target = (oi >= 0 ? oi / Math.max(1, oldText.length) : last / Math.max(1, newText.length)) * newText.length;
      let bs: number | null = null;
      for (const s of starts) { if (s < last) continue; if (bs === null || Math.abs(s - target) < Math.abs(bs - target)) bs = s; }
      if (bs === null) bs = starts[starts.length - 1];
      res = (newText.slice(bs).match(/^\S+(\s+\S+){0,3}/)?.[0] || newText.slice(bs, bs + 20)).replace(/[.,;:?!"]+$/, '');
      last = bs;
    }
    cache.set(p, res); out.push(res);
  }
  return out;
}

export interface SceneChange { id: string; fields: string[]; before: Record<string, unknown>; after: Record<string, unknown> }
export interface ImportPlan {
  /** ok: will be saved. none: nothing differs. held: left alone on purpose, with the reason. invalid: breaks a rule, with the problems. */
  state: 'ok' | 'none' | 'held' | 'invalid';
  reason?: string;
  problems: string[];
  repairs: string[];
  changes: SceneChange[];
  edits: Record<string, SceneEdit>;
  changeRequests: string[];
  /** Only when state is ok: the script and scene copies to save. */
  script?: any; parts?: any[] | null; changed?: string[];
  /** True when the lesson has a video: saving makes a new version in review and leaves the live video alone. */
  newVersion?: boolean;
}

const FIELDS = ['title', 'narration', 'mood', 'hint', 'indoo', 'lily', 'terms', 'cues', 'quiz'] as const;

/** What saving this lesson file would do to the draft as it is now. Changes nothing. */
export function planImport(file: any, cur: { draftId: string; version: number; status: string; script: any; parts?: any[] | null }): ImportPlan {
  const blank = (state: ImportPlan['state'], reason?: string, problems: string[] = []): ImportPlan => ({ state, reason, problems, repairs: [], changes: [], edits: {}, changeRequests: [] });
  if (!file || file.schema !== PACK_SCHEMA || !Array.isArray(file.scenes) || typeof file.draftId !== 'string') return blank('invalid', 'This is not a script pack lesson file (schema or scenes are missing).');
  if (file.draftId !== cur.draftId) return blank('held', 'The script in the studio is not the one this file was made from. Someone wrote or replaced it since the export.');
  // A script in review is changed in place. A published one (its video exists) becomes a new version in review, like "Read or edit script" does;
  // the live video is untouched until that version is approved and made again. Only a file that was exported as published may do this.
  const viaPublished = cur.status === 'published' && file.status === 'published';
  if (cur.status !== 'review' && !viaPublished) return blank('held', `The script is "${cur.status}", and only a script in review, or a published one exported with its video, can be edited from a pack.`);
  if (file.version !== cur.version) return blank('held', `The studio's script is version ${cur.version}; this file was made from version ${file.version}.`);
  if (file.baselineHash !== baselineOf(cur.script)) return blank('held', 'The words in the studio were edited after this file was exported. Export again so nothing newer is overwritten.');

  const scenes: any[] = cur.script.scenes, byId = new Map<string, any>(scenes.map(s => [s.id, s]));
  const problems: string[] = [], repairs: string[] = [], edits: Record<string, SceneEdit> = {}, changes: SceneChange[] = [];
  const seen = new Set<string>();
  for (const f of file.scenes as PackScene[]) {
    const sc = byId.get(f?.id);
    if (!sc) { problems.push(`There is no scene "${f?.id}" in this script. A pack cannot add scenes.`); continue; }
    if (seen.has(sc.id)) { problems.push(`The scene "${sc.id}" appears twice in the file.`); continue; }
    seen.add(sc.id);
    const was = editableOf(sc) as Record<string, any>, now = f as Record<string, any>;
    const e: Record<string, any> = {}; const fields: string[] = [];
    for (const k of FIELDS) {
      if (k === 'narration' && sc.quiz) { if (now.narration !== undefined && now.narration !== was.narration && now.narration !== '') problems.push(`scene ${sc.id}: a question scene has no narration to edit; edit the question.`); continue; }
      if (k === 'quiz' && !sc.quiz) { if (now.quiz) problems.push(`scene ${sc.id}: this scene has no question.`); continue; }
      if (now[k] === undefined) continue;                               // a field left out of the file is left as it is
      if (eq(was[k], now[k])) continue;
      if (k === 'title' || k === 'narration' || k === 'mood' || k === 'hint') e[k] = String(now[k] ?? '');
      else e[k] = clone(now[k]);
      fields.push(k);
    }
    if (!fields.length) continue;
    const narrationNow: string = e.narration ?? sc.narration ?? '';
    // Indoo may not end in "!" (the studio's rule for the show); the same full stop a person would type.
    if (e.indoo?.say && /!+\s*$/.test(e.indoo.say)) { e.indoo = { ...e.indoo, say: e.indoo.say.replace(/!+\s*$/, '.') }; repairs.push(`scene ${sc.id}: "!" at the end of Indoo's line became a full stop`); }
    // New narration that no longer holds a phrase a cue waits for: point the cue at the matching phrase of the new text (shown in the preview).
    if (e.narration !== undefined) {
      const cues: any[] = e.cues ?? sc.cues ?? [];
      const indoo = e.indoo ?? sc.indoo, lily = e.lily ?? sc.lily;
      const wanted = [...cues.map(c => c.at), indoo?.at, lily?.before];
      if (wanted.some(p => p && !has(narrationNow, p))) {
        const np = repointPhrases(sc.narration || '', narrationNow, wanted);
        if (e.cues === undefined) { const nc = cues.map((c, i) => ({ ...c, at: np[i] as string })); if (!eq(nc, cues)) { e.cues = nc; if (!fields.includes('cues')) fields.push('cues'); } }
        else e.cues = e.cues.map((c: any) => (c.at && has(narrationNow, c.at) ? c : { ...c, at: np[e.cues.indexOf(c)] as string }));
        const ia = np[cues.length]; if (indoo?.at && ia !== indoo.at) { e.indoo = { say: indoo.say, at: ia }; if (!fields.includes('indoo')) fields.push('indoo'); }
        const lb = np[cues.length + 1]; if (lily?.before && lb !== lily.before) { e.lily = { ...lily, before: lb }; if (!fields.includes('lily')) fields.push('lily'); }
        repairs.push(`scene ${sc.id}: cue phrases that were no longer in the new narration were moved to the nearest matching words`);
      }
    }
    edits[sc.id] = e as SceneEdit;
    changes.push({ id: sc.id, fields, before: Object.fromEntries(fields.map(k => [k, was[k] ?? null])), after: Object.fromEntries(fields.map(k => [k, (e as any)[k] ?? null])) });
  }
  const changeRequests = Array.isArray(file.changeRequests) ? file.changeRequests.map((x: unknown) => String(x).slice(0, 400)).slice(0, 20) : [];
  if (problems.length) return { state: 'invalid', reason: 'The file does not fit this script.', problems: [...new Set(problems)], repairs, changes, edits, changeRequests };
  if (!Object.keys(edits).length) return { state: 'none', problems: [], repairs: [], changes: [], edits: {}, changeRequests };
  const r = applyScriptEdit(cur.script, cur.parts ?? null, { scenes: edits });
  if (r.problems.length) return { state: 'invalid', reason: 'The edit breaks a rule of the video.', problems: r.problems, repairs, changes, edits, changeRequests };
  return { state: 'ok', problems: [], repairs, changes, edits, changeRequests, script: r.script, parts: r.parts, changed: r.changed, newVersion: viaPublished };
}

/** The text AI-INSTRUCTIONS.md holds. Short on purpose: the rules that keep the import working, and the ones the video maker enforces. */
export const AI_INSTRUCTIONS = `# Instructions for the AI that improves these video scripts

You were given a folder exported from the SpotCLM Academy video studio. Each file in lessons/ is the script of one lesson video. Improve the words. The folder will be imported back and a person sees every change before anything is saved.

## Rules that keep the import working

1. Keep every file name. Keep every "id", "lessonId", "draftId", "version", "baselineHash" and "schema" value exactly as it is.
2. Edit only the "scenes" list. Do not edit "context": it is only there to help you.
3. Keep every scene and its "id". Do not add, remove or reorder scenes. If a scene is missing or should go, write one plain sentence in "changeRequests" for a person.
4. Change only the fields that need it. A scene you do not change should stay exactly as it is.
5. Do not touch cards or the camera. They are not in the file on purpose.
6. For a question scene ("kind": "quiz") edit only the "quiz" part. It needs exactly 3 options, "answer" is 0, 1 or 2, and there is no narration.

## Limits the video maker enforces (the import refuses a lesson that breaks them)

- narration: at most 900 characters. title: 120. hint: 200.
- Indoo "say": at most 90 characters, never ending with "!". Its "at" phrase must appear word for word in the narration.
- Lily "say": at most 220 characters, only in scenes whose card is "story". Her "before" phrase must appear in the narration.
- cues: at most 14 per scene. Every cue "at" phrase must appear word for word in the narration of the same scene. If you change the narration, check each phrase still appears, or change the phrase.
- Every cue "item" or "focus" must name a part of that scene's card (see "context.sceneCards"): hook: welcome, title, l1 to l3, paper, chip; define: term, meaning, example, why; steps: title and the panel ids; anatomy: the block ids; timeline: title, the marker ids, bracket and the stat ids; story: bubble and the row ids; cast: title and the people ids.
- terms: at most 3 per scene; term up to 40 characters, meaning up to 140.
- quiz: question up to 200, each option up to 80, explanation up to 260.
- mood: warm, excited, worried, calm, curious or delighted.

## How the words fit the screen

- Explain the screen, do not read it. The card already shows the short version (the term, a few key words, an example line). Soomy names what is on the screen and then explains it in his own, fuller words. Never read a card's meaning, example line, why line, tip or clause text word for word.
- Say every label. Each panel name and block title on the card is spoken in the narration with the same words when Soomy reaches it.
- Point only to what is there. A "define" card is a page with the term and meaning in the middle, the example on a yellow note on the lower part of the page and the why line in the right margin under "Why it matters". There is no box and no coloured card. Steps panels run from left to right; an anatomy card is a contract page on the left with a card for each clause on the right.

## Rules of the course

Read course-rules.md. Do not invent facts, numbers, laws, prices, product names or companies. Use only the made-up companies and people it lists. Write plain sentences with no exclamation marks. Define terms before you use them. Soomy explains; Lily only asks.

## Your task

Improve the weakest scenes first, keeping the lesson's teaching order. Return the whole folder as a zip with the same layout.
`;

export const PACK_README = `# Script pack

Exported from the SpotCLM Academy video studio.

| Path | What it holds | Edit it |
| --- | --- | --- |
| lessons/*.json | One lesson video script each. Only "scenes" and "changeRequests" are read back. | yes |
| lessons/*.notes.md | The open review flags of the lesson, for reading. | no |
| course-rules.md | The rules of the course, for the AI. | no |
| manifest.json | What was exported, and what was left out and why. | no |
| AI-INSTRUCTIONS.md | Rules for the AI that edits the files. | no |

To improve the scripts with your own AI, give it the whole folder and AI-INSTRUCTIONS.md, then upload the result in the Video studio under Script packs. You see every change before anything is saved, and nothing is approved or rendered by an import.
`;
