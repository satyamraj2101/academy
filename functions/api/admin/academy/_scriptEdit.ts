// Editing a video script by hand: which fields can change, how an edit is applied to a script (and to the scene copies the writer resumes from),
// and the checks that mirror the video maker's own rules (oracle-runner/src/stage/schema.mjs), so a wrong edit is refused here with the same
// plain words instead of failing later during the render. Pure functions only.

export const LIMITS = { narration: 900, indoo: 90, lily: 220, term: 40, meaning: 140, hint: 200, question: 200, option: 80, explanation: 260, cues: 14, title: 120 } as const;
export const MOODS = ['warm', 'excited', 'worried', 'calm', 'curious', 'delighted'] as const;
export const LILY_FACES = ['smile', 'smileBig', 'concerned', 'awe', 'explaining', 'calm', 'cute', 'driven', 'fear', 'serious', 'cheeky'] as const;

export interface Cue { item?: string; focus?: string; at: string }
export interface SceneEdit {
  title?: string; narration?: string; mood?: string; hint?: string;
  indoo?: { say: string; at?: string } | null;
  lily?: { say: string; before?: string; face?: string } | null;
  terms?: { term: string; meaning: string }[];
  cues?: Cue[];
  quiz?: { question: string; options: string[]; answer: number; explanation: string };
}
export interface ScriptEdit { title?: string; unit?: string; scenes: Record<string, SceneEdit> }
export interface EditResult { script: any; parts: any[] | null; problems: string[]; changed: string[] }

/** The ids a cue may reveal or highlight on each card: a copy of itemIds in oracle-runner/src/stage/cards.mjs (keep the two the same). An empty list
 * means the card is unknown here, and then no id is checked (the video maker checks it). */
export function cardItemIds(card: any): string[] {
  const d = card?.data || {};
  switch (card?.type) {
    case 'hook': return ['welcome', 'title', ...(Array.isArray(d.learn) ? d.learn : []).slice(0, 3).map((_: unknown, i: number) => 'l' + (i + 1)), 'paper', 'chip'];
    case 'define': return ['term', 'meaning', ...(d.example ? ['example'] : []), ...(d.why ? ['why'] : [])];
    case 'cast': return ['title', ...(Array.isArray(d.people) ? d.people : []).slice(0, 3).map((p: any) => p?.id)];
    case 'steps': return ['title', ...(Array.isArray(d.panels) ? d.panels : []).map((p: any) => p?.id)];
    case 'anatomy': return (Array.isArray(d.blocks) ? d.blocks : []).map((b: any) => b?.id);
    case 'timeline': return ['title', ...(Array.isArray(d.markers) ? d.markers : []).map((m: any) => m?.id), 'bracket', ...(Array.isArray(d.stats) ? d.stats : []).map((x: any) => x?.id)];
    case 'story': return ['bubble', ...(Array.isArray(d.paper?.rows) ? d.paper.rows : []).map((r: any) => r?.id)];
    default: return [];
  }
}

const has = (text: string, phrase: string) => String(text).toLowerCase().includes(String(phrase).toLowerCase());
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim().slice(0, max + 1) : '');   // one extra character, so a too-long text is still seen as too long

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

/** Which of the fields in an edit are allowed to be edited. Anything else (the picture cards, the camera, ids) is not changed here. */
function cleanEdit(raw: any): SceneEdit {
  const e: SceneEdit = {};
  if (typeof raw?.title === 'string') e.title = text(raw.title, LIMITS.title);
  if (typeof raw?.narration === 'string') e.narration = text(raw.narration, LIMITS.narration);
  if (typeof raw?.mood === 'string') e.mood = raw.mood;
  if (typeof raw?.hint === 'string') e.hint = text(raw.hint, LIMITS.hint);
  if (raw?.indoo === null) e.indoo = null;
  else if (raw?.indoo && typeof raw.indoo === 'object') e.indoo = { say: text(raw.indoo.say, LIMITS.indoo), ...(typeof raw.indoo.at === 'string' && raw.indoo.at.trim() ? { at: raw.indoo.at.trim() } : {}) };
  if (raw?.lily === null) e.lily = null;
  else if (raw?.lily && typeof raw.lily === 'object') e.lily = { say: text(raw.lily.say, LIMITS.lily), ...(typeof raw.lily.before === 'string' && raw.lily.before.trim() ? { before: raw.lily.before.trim() } : {}), ...(typeof raw.lily.face === 'string' ? { face: raw.lily.face } : {}) };
  if (Array.isArray(raw?.terms)) e.terms = raw.terms.slice(0, 4).map((t: any) => ({ term: text(t?.term, LIMITS.term), meaning: text(t?.meaning, LIMITS.meaning) })).filter((t: any) => t.term || t.meaning);
  if (Array.isArray(raw?.cues)) e.cues = raw.cues.slice(0, LIMITS.cues + 1).map((c: any) => ({ ...(typeof c?.item === 'string' ? { item: c.item } : {}), ...(typeof c?.focus === 'string' ? { focus: c.focus } : {}), at: text(c?.at, 200) }));
  if (raw?.quiz && typeof raw.quiz === 'object') e.quiz = { question: text(raw.quiz.question, LIMITS.question), options: (Array.isArray(raw.quiz.options) ? raw.quiz.options : []).slice(0, 4).map((o: unknown) => text(o, LIMITS.option)), answer: Number(raw.quiz.answer), explanation: text(raw.quiz.explanation, LIMITS.explanation) };
  return e;
}

/** The rules a scene must keep after an edit. Same words as the video maker uses. */
export function sceneProblems(sc: any, where: string): string[] {
  const out: string[] = [];
  const err = (m: string) => out.push(`${where}: ${m}`);
  const narration = String(sc.narration || '');
  if (sc.quiz) {
    const q = sc.quiz, o = Array.isArray(q.options) ? q.options : [];
    if (!q.question || q.question.length > LIMITS.question) err(`the question needs text of at most ${LIMITS.question} characters`);
    if (o.length !== 3 || o.some((x: string) => !x || x.length > LIMITS.option)) err(`a question needs exactly 3 options, each at most ${LIMITS.option} characters`);
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer > 2) err('the answer must be 0, 1 or 2 (the position of the right option)');
    if (!q.explanation || q.explanation.length > LIMITS.explanation) err(`the explanation needs text of at most ${LIMITS.explanation} characters`);
  } else {
    if (!narration.trim()) err('has no narration, so there is nothing for Soomy to say');
    if (narration.length > LIMITS.narration) err(`narration is longer than ${LIMITS.narration} characters; split it into two scenes`);
  }
  if (sc.mood && !(MOODS as readonly string[]).includes(sc.mood)) err(`mood must be one of ${MOODS.join(', ')}`);
  if (sc.hint && sc.hint.length > LIMITS.hint) err(`the hint is longer than ${LIMITS.hint} characters`);
  const valid = new Set(cardItemIds(sc.card).filter(Boolean));
  (Array.isArray(sc.cues) ? sc.cues : []).forEach((c: Cue, k: number) => {
    if (!c.at || !has(narration, c.at)) err(`cue ${k + 1}: the phrase "${c.at ?? ''}" is not in the narration, so it cannot trigger anything`);
    const target = c.item ?? c.focus;
    if (!target) err(`cue ${k + 1}: needs an item (something to reveal) or a focus (something to highlight)`);
    else if (valid.size && !valid.has(target)) err(`cue ${k + 1}: "${target}" is not part of this card (it has: ${[...valid].join(', ')})`);   // the same check as the video maker's, so the plan step does not fail later
  });
  if ((sc.cues || []).length > LIMITS.cues) err(`use at most ${LIMITS.cues} cues`);
  if (sc.indoo) {
    if (!sc.indoo.say || sc.indoo.say.length > LIMITS.indoo) err(`Indoo needs a line of at most ${LIMITS.indoo} characters`);
    if (sc.indoo.at && !has(narration, sc.indoo.at)) err(`Indoo's cue phrase "${sc.indoo.at}" is not in the narration`);
  }
  if (sc.lily?.say) {
    if (sc.card?.type !== 'story') err(`Lily can only speak in a "story" scene, where her face is on screen (this scene shows a ${sc.card?.type || 'quiz'} card)`);
    if (sc.lily.say.length > LIMITS.lily) err(`Lily's spoken line is too long (at most ${LIMITS.lily} characters)`);
    if (sc.lily.before && !has(narration, sc.lily.before)) err(`Lily's "before" phrase "${sc.lily.before}" is not in the narration`);
    if (sc.lily.face && !(LILY_FACES as readonly string[]).includes(sc.lily.face)) err(`Lily's face must be one of ${LILY_FACES.join(', ')}`);
  }
  for (const t of sc.terms || []) {
    if (!t.term || !t.meaning) err('every key term needs a word and a meaning');
    else if (t.term.length > LIMITS.term || t.meaning.length > LIMITS.meaning) err(`a key term is at most ${LIMITS.term} characters and its meaning at most ${LIMITS.meaning}`);
  }
  if ((sc.terms || []).length > 3) err('at most 3 key terms per scene');
  return out;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function applyToScene(sc: any, e: SceneEdit): boolean {
  let changed = false;
  const set = (key: string, value: unknown) => { if (!same(sc[key], value)) { sc[key] = value; changed = true; } };
  if (e.title !== undefined) set('title', e.title);
  if (e.narration !== undefined && !sc.quiz) set('narration', e.narration);
  if (e.mood !== undefined) set('mood', e.mood);
  if (e.hint !== undefined) set('hint', e.hint);
  if (e.indoo !== undefined) set('indoo', e.indoo);
  if (e.lily !== undefined) set('lily', e.lily === null ? null : { ...(sc.lily || {}), ...e.lily });
  if (e.terms !== undefined) set('terms', e.terms);
  if (e.cues !== undefined) set('cues', e.cues);
  if (e.quiz !== undefined && sc.quiz) set('quiz', { ...sc.quiz, ...e.quiz });
  return changed;
}

/**
 * Applies the edits to a copy of the script (and of the scene copies the writer resumes from, matched by scene id, so a later AI rewrite of one
 * scene does not bring the old text of the others back). Nothing is returned as changed unless a value really differs. Problems are listed for
 * the scenes that were edited only, so a script that already had a quirk is not blocked from small fixes elsewhere.
 */
export function applyScriptEdit(script: any, parts: any[] | null, edit: ScriptEdit): EditResult {
  const out = clone(script), outParts = parts ? clone(parts) : null;
  const problems: string[] = [], changed: string[] = [];
  const scenes: any[] = Array.isArray(out?.scenes) ? out.scenes : [];
  if (edit.title !== undefined) { const t = text(edit.title, LIMITS.title); if (!t) problems.push('The video needs a title.'); else if (t !== out.title) { out.title = t; changed.push('title'); } }
  if (edit.unit !== undefined && typeof edit.unit === 'string' && edit.unit.trim().slice(0, 120) !== (out.unit || '')) { out.unit = edit.unit.trim().slice(0, 120); changed.push('unit'); }

  for (const [id, raw] of Object.entries(edit.scenes || {})) {
    const i = scenes.findIndex(s => s.id === id);
    if (i < 0) { problems.push(`There is no scene "${id}" in this script.`); continue; }
    const e = cleanEdit(raw), sc = scenes[i], where = `scene ${i + 1} (${id})`;
    if (sc.quiz && e.narration !== undefined) problems.push(`${where}: a question scene says "Quiz time" and then holds still, edit the question instead.`);
    if (e.quiz && !sc.quiz) problems.push(`${where}: this scene has no question to edit.`);
    if (e.mood !== undefined && !(MOODS as readonly string[]).includes(e.mood)) problems.push(`${where}: mood must be one of ${MOODS.join(', ')}`);
    if (applyToScene(sc, e)) {
      changed.push(id);
      const copy = outParts?.find(p => p?.id === id);
      if (copy) applyToScene(copy, e);
      problems.push(...sceneProblems(sc, where));
    }
  }
  return { script: out, parts: outParts, problems: [...new Set(problems)], changed };
}

/** Every plain sentence of the script, in order: what a person reads when reviewing or translating it. */
export function scriptLines(script: any): { sceneId: string; kind: 'narration' | 'question' | 'option' | 'explanation' | 'indoo' | 'lily' | 'term' | 'hint'; text: string }[] {
  const out: { sceneId: string; kind: any; text: string }[] = [];
  for (const sc of Array.isArray(script?.scenes) ? script.scenes : []) {
    if (sc.quiz) {
      out.push({ sceneId: sc.id, kind: 'question', text: sc.quiz.question });
      (sc.quiz.options || []).forEach((o: string) => out.push({ sceneId: sc.id, kind: 'option', text: o }));
      out.push({ sceneId: sc.id, kind: 'explanation', text: sc.quiz.explanation });
    } else if (sc.narration) out.push({ sceneId: sc.id, kind: 'narration', text: sc.narration });
    if (sc.indoo?.say) out.push({ sceneId: sc.id, kind: 'indoo', text: sc.indoo.say });
    if (sc.lily?.say) out.push({ sceneId: sc.id, kind: 'lily', text: sc.lily.say });
    for (const t of sc.terms || []) out.push({ sceneId: sc.id, kind: 'term', text: `${t.term}: ${t.meaning}` });
    if (sc.hint) out.push({ sceneId: sc.id, kind: 'hint', text: sc.hint });
  }
  return out;
}

/** A script is the English-made stage script (narration, card) and not the older slide-and-spoken one. */
export const isStageScript = (s: any) => !!s && Array.isArray(s.scenes) && s.scenes.length > 0 && s.scenes.every((x: any) => typeof x?.narration === 'string' || x?.quiz);
