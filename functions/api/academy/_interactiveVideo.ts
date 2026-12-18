// Pure rules for interactive lesson videos: what a published video looks like, how watched time and quiz answers are
// validated, and when a student has genuinely completed it. No I/O, so it is unit-tested directly and shared by the admin
// publish endpoint and the student progress endpoint.

export interface VideoCheckpoint {
  sceneId: string;
  question: string;
  options: string[];
  answer: number;
  explanation?: string | null;
  pauseAt: number;
  revealAt: number;
}
export interface VideoChapter {
  index: number;
  id: string;
  title: string;
  station?: string | null;
  hint?: string | null;
  keyPoint?: string | null;
  /** Key terms this scene teaches, each with a plain-words meaning. */
  terms?: { term: string; meaning: string }[];
  start: number;
  end: number;
}
export interface VideoCaption { start: number; end: number; text: string; who?: 'lily' }
/** Another caption language: a caption file (JSON cues or WebVTT) added after the video was made. The video's own `captions` stay the default. */
export interface VideoCaptionTrack { lang: string; label: string; src: string }
/** Another spoken language: an audio file as long as the video, played in step with it in place of the video's own sound. */
export type VideoAudioTrack = VideoCaptionTrack;
/** Where a timed button leads (B1, B7): an outside page (https only), a file the course itself holds, a part of the lesson, a quiz, or the course's enroll page. */
export type ButtonTarget =
  | { type: 'link'; url: string }
  | { type: 'download'; url: string }
  | { type: 'section'; anchor: string }
  | { type: 'quiz'; quizId: string }
  | { type: 'enroll' };
/** A button shown over the video from `at` for `seconds` (B2). It never pauses the video (B6). `late` marks one that now sits at or after the end of a replaced, shorter video (B8). */
export interface VideoButton { id: string; at: number; seconds: number; label: string; target: ButtonTarget; late?: boolean }
export const MAX_BUTTONS = 12;
export const BUTTON_SECONDS = { min: 3, max: 30, def: 8 } as const;
export interface VideoContent {
  v: 1;
  videoId: string;
  title: string;
  src: string;
  /** The same video without captions in the picture, for the captions button. */
  srcPlain?: string | null;
  captionsSrc?: string | null;
  /** What is said, in time, for the player to draw as captions (never offered as a file or a transcript). */
  captions?: VideoCaption[];
  /** More caption languages, each an uploaded caption file. The learner picks one in the player; the default `captions` are the fallback. */
  captionTracks?: VideoCaptionTrack[];
  /** More spoken languages (dubbed audio files). The video's own sound is the default and the fallback. */
  audioTracks?: VideoAudioTrack[];
  /** What language the video's own sound is in. */
  audioLang?: string;
  /** What language the default `captions` are in (a code like "en"), so the picker can name it. */
  captionsLang?: string;
  /** The script this video was rendered from (Soomy/Indoo scenes). Lets the AI edit the video scene by scene instead of starting over. */
  scriptSrc?: string | null;
  duration: number;
  stations: { id: string; name: string }[];
  chapters: VideoChapter[];
  checkpoints: VideoCheckpoint[];
  /** Timed buttons the creator placed (B1). Suggestions wait elsewhere until a person approves them (B4). */
  buttons?: VideoButton[];
  /** X10: the picture shown before the video plays, a frame taken from one of the script's scenes, and the second it was taken at. */
  poster?: string | null;
  posterAt?: number | null;
}
export type Range = [number, number];
export type GradedAnswers = Record<string, { choice: number; correct: boolean }>;

export const MIN_WATCHED = 0.9; // fraction of the video that must actually have been played
export const MAX_RANGES = 200;
const MAX_DURATION = 4 * 3600;

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const str = (x: unknown, max: number) => (typeof x === 'string' ? x.slice(0, max) : '');
const safeSrc = (s: string) => !s.includes('..') && (/^\/api\/assets\/[\w./-]+$/.test(s) || /^https:\/\/[^\s"'<>]+$/.test(s));


/** An https address of an outside page: no sign-in details, no internal or numeric host (B7). */
export function safeLink(url: string): boolean {
  if (url.length > 500 || /\s/.test(url)) return false;
  let u: URL; try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  const h = u.hostname.toLowerCase();
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(h) && !/^\d+(\.\d+)*$/.test(h) && !/(^|\.)(localhost|local|internal|lan|home|corp)$/.test(h);
}

/** A button from whatever was sent, or the reason it cannot be used. Times are checked against the video's length; one past the end is kept and marked late (B8). */
export function cleanButton(raw: any, duration: number, i: number): { button?: VideoButton; error?: string } {
  const label = str(raw?.label, 60).trim();
  if (!label || label.length > 40) return { error: `button ${i + 1} needs a label of 1 to 40 characters` };
  const at = Number(raw?.at);
  if (!isNum(at) || at < 0 || at > 4 * 3600) return { error: `button ${i + 1} needs a start time in seconds` };
  const seconds = raw?.seconds === undefined || raw?.seconds === null ? BUTTON_SECONDS.def : Number(raw.seconds);
  if (!isNum(seconds) || seconds < BUTTON_SECONDS.min || seconds > BUTTON_SECONDS.max) return { error: `button ${i + 1} must stay on screen for ${BUTTON_SECONDS.min} to ${BUTTON_SECONDS.max} seconds` };
  const t = raw?.target;
  let target: ButtonTarget;
  switch (t?.type) {
    case 'link': { const url = str(t.url, 500).trim(); if (!safeLink(url)) return { error: `button ${i + 1}: a link must be an https address of a public website` }; target = { type: 'link', url }; break; }
    case 'download': { const url = str(t.url, 500).trim(); if (!/^\/api\/assets\/[\w./-]+$/.test(url) || url.includes('..')) return { error: `button ${i + 1}: a download must be a file of this course (an /api/assets/ path)` }; target = { type: 'download', url }; break; }
    case 'section': { const anchor = str(t.anchor, 60).trim(); if (!/^[\w-]{1,60}$/.test(anchor)) return { error: `button ${i + 1}: choose a part of the lesson` }; target = { type: 'section', anchor }; break; }
    case 'quiz': { const quizId = str(t.quizId, 80).trim(); if (!/^[\w-]{1,80}$/.test(quizId)) return { error: `button ${i + 1}: choose a quiz` }; target = { type: 'quiz', quizId }; break; }
    case 'enroll': target = { type: 'enroll' }; break;
    default: return { error: `button ${i + 1} needs a target: link, download, section, quiz or enroll` };
  }
  const late = at >= duration - 0.5;
  return { button: { id: str(raw?.id, 40).replace(/[^\w-]/g, '') || `b${i + 1}`, at: Math.round(at * 10) / 10, seconds: Math.round(seconds * 10) / 10, label, target, ...(late ? { late: true } : {}) } };
}

/** The buttons of a video, checked and in time order. Sent buttons replace the old ones; none sent keeps what is there (so a replaced video keeps its buttons, B8). */
export function cleanButtons(raw: unknown, duration: number): { buttons?: VideoButton[]; error?: string } {
  if (raw === undefined || raw === null) return { buttons: [] };
  if (!Array.isArray(raw)) return { error: 'buttons must be a list' };
  if (raw.length > MAX_BUTTONS) return { error: `a video can have at most ${MAX_BUTTONS} buttons` };
  const out: VideoButton[] = [];
  for (const [i, b] of raw.entries()) { const r = cleanButton(b, duration, i); if (!r.button) return { error: r.error }; out.push(r.button); }
  if (new Set(out.map(b => b.id)).size !== out.length) out.forEach((b, i) => { b.id = `${b.id}-${i + 1}`; });
  return { buttons: out.sort((a, b) => a.at - b.at) };
}

/** The buttons a learner sees at a moment: those whose time has come and not gone, and the enroll button only for someone who is not enrolled (B6). */
export const buttonsAt = (buttons: VideoButton[] | undefined, now: number, enrolled: boolean) => (buttons || []).filter(b => now >= b.at && now < b.at + b.seconds && !(b.target.type === 'enroll' && enrolled));

export interface ButtonProblem { id: string; level: 'block' | 'warn'; text: string }
/**
 * What the Publish ready check looks at for each button without opening any address (B5, B7, B8): the video's length, files that travel with the course, quizzes and lesson parts
 * that exist, and the enroll button only on a lesson that can be previewed.
 */
export function checkButtons(video: Pick<VideoContent, 'duration' | 'buttons' | 'title'>, ctx: { mediaKeys: Set<string>; quizIds: Set<string>; anchors: Set<string>; isPreview: boolean }): ButtonProblem[] {
  const out: ButtonProblem[] = [];
  for (const b of video.buttons || []) {
    const who = `"${b.label}" in the video "${video.title}"`;
    if (b.late || b.at >= video.duration - 0.5) out.push({ id: 'late', level: 'block', text: `The button ${who} comes after the end of the video (${Math.round(b.at)} s of ${Math.round(video.duration)} s). Move it, or remove it.` });
    const t = b.target;
    if (t.type === 'link' && !safeLink(t.url)) out.push({ id: 'link', level: 'block', text: `The button ${who} has a link that is not a public https address.` });
    if (t.type === 'download') { const key = decodeURIComponent(t.url.replace(/^\/api\/assets\//, '').split('?')[0]); if (!ctx.mediaKeys.has(key)) out.push({ id: 'download', level: 'block', text: `The download of ${who} is not one of the course's own files.` }); }
    if (t.type === 'quiz' && !ctx.quizIds.has(t.quizId)) out.push({ id: 'quiz', level: 'block', text: `The button ${who} points at a quiz that is not in this course.` });
    if (t.type === 'section' && !ctx.anchors.has(t.anchor)) out.push({ id: 'section', level: 'block', text: `The button ${who} points at a part of the lesson that is not there.` });
    if (t.type === 'enroll' && !ctx.isPreview) out.push({ id: 'enroll', level: 'warn', text: `The enroll button ${who} is on a lesson that is not a free preview, so no learner will ever see it.` });
  }
  return out;
}

// Turns whatever the Studio (or anyone with a service key) sends into a clean, bounded VideoContent, or explains why not.
export function buildVideoContent(input: any, videoId: string): { content?: VideoContent; error?: string } {
  if (!input || typeof input !== 'object') return { error: 'video payload is required' };
  const src = str(input.src, 500);
  if (!safeSrc(src)) return { error: 'src must be an /api/assets/ path or an https URL' };
  const srcPlain = input.srcPlain ? str(input.srcPlain, 500) : null;
  if (srcPlain && !safeSrc(srcPlain)) return { error: 'srcPlain must be an /api/assets/ path or an https URL' };
  const captionsSrc = input.captionsSrc ? str(input.captionsSrc, 500) : null;
  if (captionsSrc && !safeSrc(captionsSrc)) return { error: 'captionsSrc must be an /api/assets/ path or an https URL' };
  const scriptSrc = input.scriptSrc ? str(input.scriptSrc, 500) : null;
  if (scriptSrc && !safeSrc(scriptSrc)) return { error: 'scriptSrc must be an /api/assets/ path or an https URL' };
  const duration = Number(input.duration);
  if (!isNum(duration) || duration < 1 || duration > MAX_DURATION) return { error: 'duration must be between 1 second and 4 hours' };
  if (!Array.isArray(input.chapters) || input.chapters.length < 1 || input.chapters.length > 80) return { error: 'chapters must have 1 to 80 entries' };

  const chapters: VideoChapter[] = [];
  for (const [i, c] of input.chapters.entries()) {
    const start = Number(c?.start), end = Number(c?.end);
    if (!isNum(start) || !isNum(end) || start < 0 || end <= start || end > duration + 1) return { error: `chapter ${i + 1} has invalid times` };
    const terms = (Array.isArray(c?.terms) ? c.terms : []).slice(0, 3).map((t: any) => ({ term: str(t?.term, 40).trim(), meaning: str(t?.meaning, 140).trim() })).filter((t: { term: string; meaning: string }) => t.term && t.meaning);
    chapters.push({ index: i, id: str(c.id, 60) || `c${i + 1}`, title: str(c.title, 120) || `Part ${i + 1}`, station: c.station ? str(c.station, 40) : null, hint: c.hint ? str(c.hint, 200) : null, keyPoint: c.keyPoint ? str(c.keyPoint, 200) : null, ...(terms.length ? { terms } : {}), start, end });
  }
  const checkpoints: VideoCheckpoint[] = [];
  for (const [i, q] of (Array.isArray(input.checkpoints) ? input.checkpoints : []).entries()) {
    const options = Array.isArray(q?.options) ? q.options.map((o: unknown) => str(o, 160)) : [];
    if (options.length < 2 || options.length > 6 || options.some((o: string) => !o)) return { error: `checkpoint ${i + 1} needs 2 to 6 options` };
    if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= options.length) return { error: `checkpoint ${i + 1} has an invalid answer index` };
    const pauseAt = Number(q.pauseAt), revealAt = Number(q.revealAt);
    if (!isNum(pauseAt) || !isNum(revealAt) || pauseAt < 0 || pauseAt > duration) return { error: `checkpoint ${i + 1} has invalid times` };
    checkpoints.push({ sceneId: str(q.sceneId, 60) || `q${i + 1}`, question: str(q.question, 300), options, answer: q.answer, explanation: q.explanation ? str(q.explanation, 300) : null, pauseAt, revealAt });
  }
  if (new Set(checkpoints.map(c => c.sceneId)).size !== checkpoints.length) return { error: 'checkpoint sceneIds must be unique' };
  const captions: VideoCaption[] = (Array.isArray(input.captions) ? input.captions : []).slice(0, 2500)
    .map((c: any) => ({ start: Number(c?.start), end: Number(c?.end), text: str(c?.text, 220).trim(), ...(c?.who === 'lily' ? { who: 'lily' as const } : {}) }))
    .filter((c: VideoCaption) => isNum(c.start) && isNum(c.end) && c.end > c.start && c.start >= 0 && c.start <= duration && c.text);
  const seenLang = new Set<string>();
  const captionTracks: VideoCaptionTrack[] = [];
  for (const [i, t] of (Array.isArray(input.captionTracks) ? input.captionTracks : []).slice(0, 20).entries()) {
    const lang = str(t?.lang, 20).trim(), src = str(t?.src, 500);
    if (!/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(lang)) return { error: `caption track ${i + 1} needs a language code like "en" or "hi"` };
    if (!safeSrc(src)) return { error: `caption track ${i + 1} src must be an /api/assets/ path or an https URL` };
    if (seenLang.has(lang.toLowerCase())) return { error: `caption track ${i + 1} repeats the language ${lang}` };
    seenLang.add(lang.toLowerCase());
    captionTracks.push({ lang, label: str(t?.label, 40).trim() || lang, src });
  }
  const seenAudio = new Set<string>();
  const audioTracks: VideoAudioTrack[] = [];
  for (const [i, t] of (Array.isArray(input.audioTracks) ? input.audioTracks : []).slice(0, 20).entries()) {
    const lang = str(t?.lang, 20).trim(), src = str(t?.src, 500);
    if (!/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(lang)) return { error: `audio track ${i + 1} needs a language code like "en" or "hi"` };
    if (!safeSrc(src)) return { error: `audio track ${i + 1} src must be an /api/assets/ path or an https URL` };
    if (seenAudio.has(lang.toLowerCase())) return { error: `audio track ${i + 1} repeats the language ${lang}` };
    seenAudio.add(lang.toLowerCase());
    audioTracks.push({ lang, label: str(t?.label, 40).trim() || lang, src });
  }
  const audioLang = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(str(input.audioLang, 20)) ? str(input.audioLang, 20) : undefined;
  const captionsLang = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(str(input.captionsLang, 20)) ? str(input.captionsLang, 20) : undefined;
  const cleanedButtons = cleanButtons(input.buttons, duration);
  if (!cleanedButtons.buttons) return { error: cleanedButtons.error };
  const buttons = cleanedButtons.buttons;
  const stations = (Array.isArray(input.stations) ? input.stations : []).slice(0, 20).map((s: any) => ({ id: str(s?.id, 40), name: str(s?.name, 60) })).filter((s: any) => s.id && s.name);
  const poster = input.poster ? str(input.poster, 500) : null;
  if (poster && !safeSrc(poster)) return { error: 'poster must be an /api/assets/ path or an https URL' };
  const posterAt = poster && isNum(Number(input.posterAt)) && Number(input.posterAt) >= 0 && Number(input.posterAt) <= duration ? Number(input.posterAt) : null;
  return { content: { v: 1, videoId, title: str(input.title, 160) || 'Lesson video', src, ...(srcPlain ? { srcPlain } : {}), captionsSrc, ...(captions.length ? { captions } : {}), ...(captionTracks.length ? { captionTracks } : {}), ...(audioTracks.length ? { audioTracks } : {}), ...(audioLang ? { audioLang } : {}), ...(captionsLang ? { captionsLang } : {}), ...(scriptSrc ? { scriptSrc } : {}), duration, stations, chapters, checkpoints, ...(buttons.length ? { buttons } : {}), ...(poster ? { poster, ...(posterAt !== null ? { posterAt } : {}) } : {}) } };
}

export function parseVideoContent(json: string): VideoContent | null {
  try {
    const c = JSON.parse(json);
    if (c && c.v === 1 && typeof c.videoId === 'string' && typeof c.src === 'string' && isNum(c.duration) && Array.isArray(c.chapters) && Array.isArray(c.checkpoints)) return c as VideoContent;
  } catch { /* fall through */ }
  return null;
}

// Clamp, sort and merge claimed [start,end] ranges (touching or overlapping ranges become one).
export function normaliseRanges(raw: unknown, duration: number): Range[] {
  if (!Array.isArray(raw)) return [];
  const rs: Range[] = [];
  for (const r of raw.slice(0, MAX_RANGES * 2)) {
    if (!Array.isArray(r) || r.length !== 2 || !isNum(r[0]) || !isNum(r[1])) continue;
    const a = Math.max(0, Math.min(duration, r[0])), b = Math.max(0, Math.min(duration, r[1]));
    if (b - a > 0.05) rs.push([a, b]);
  }
  rs.sort((x, y) => x[0] - y[0]);
  const out: Range[] = [];
  for (const r of rs) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1] + 0.5) last[1] = Math.max(last[1], r[1]); else out.push([r[0], r[1]]);
  }
  return out.slice(0, MAX_RANGES);
}
export const mergeRanges = (a: Range[], b: Range[], duration: number) => normaliseRanges([...a, ...b], duration);
export const watchedSeconds = (rs: Range[]) => rs.reduce((n, [a, b]) => n + (b - a), 0);

// A student cannot have watched more than real time allows (a little slack for 2x speed and clock drift).
export function plausibleWatched(claimedSeconds: number, sinceFirstSaveMs: number): boolean {
  return claimedSeconds <= (Math.max(0, sinceFirstSaveMs) / 1000) * 2.5 + 20;
}

// Grade on the server from the published content: the client only says which option was picked.
export function gradeAnswers(content: VideoContent, raw: unknown, prior: GradedAnswers = {}): GradedAnswers {
  const out: GradedAnswers = { ...prior };
  if (!raw || typeof raw !== 'object') return out;
  for (const cp of content.checkpoints) {
    if (out[cp.sceneId]) continue; // the first answer stands
    const choice = (raw as Record<string, unknown>)[cp.sceneId];
    if (Number.isInteger(choice) && (choice as number) >= 0 && (choice as number) < cp.options.length) out[cp.sceneId] = { choice: choice as number, correct: choice === cp.answer };
  }
  return out;
}

export function evaluate(content: VideoContent, ranges: Range[], answers: GradedAnswers) {
  const seconds = watchedSeconds(ranges), fraction = content.duration ? Math.min(1, seconds / content.duration) : 0;
  const answeredAll = content.checkpoints.every(cp => !!answers[cp.sceneId]);
  return { watchedSeconds: seconds, watchedFraction: fraction, answeredAll, completed: fraction >= MIN_WATCHED && answeredAll };
}

/**
 * X10: the scene a poster frame is best taken from. The first scene is often a title or an introduction, so the first scene
 * after it that carries a key point wins, then the second scene, then the first. The frame sits a little into the scene, past any fade.
 */
export function suggestPosterAt(video: Pick<VideoContent, 'chapters' | 'duration'>): { chapterId: string | null; at: number } {
  const cs = video.chapters;
  if (!cs.length) return { chapterId: null, at: Math.min(2, video.duration / 2) };
  const c = cs.slice(1).find(x => x.keyPoint) || cs[1] || cs[0];
  return { chapterId: c.id, at: posterTimeIn(c) };
}
/** A second a little into a scene: a third of the way, at most three seconds in. */
export const posterTimeIn = (c: { start: number; end: number }) => Math.round((c.start + Math.min(3, (c.end - c.start) / 3)) * 10) / 10;
