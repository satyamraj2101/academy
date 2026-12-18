// Captions for a video that was made before captions were kept: worked out from the video's saved script and the chapter times it already has. No render, no model.
// Each scene's narration is cut into short lines and spread over the chapter that scene became, in proportion to how long each line is, so the words appear about when they are said.
import type { VideoCaption, VideoChapter } from '../../academy/_interactiveVideo';

export interface ScriptScene { id?: string; narration?: string; spoken?: string }
const MAX_LINE = 110, MIN_LEN = 1.1;

/** A narration cut into lines that read in one glance: at the end of a sentence, and a long sentence at a comma or a word break near the middle. */
export function splitLines(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) || [clean];
  const out: string[] = [];
  const cut = (s: string) => {
    s = s.trim();
    if (s.length <= MAX_LINE) { if (s) out.push(s); return; }
    const mid = s.length / 2;
    let at = -1, best = Infinity;
    for (let i = 20; i < s.length - 20; i++) if (/[,;:]/.test(s[i]) || s[i] === ' ') { const d = Math.abs(i - mid) + (/[,;:]/.test(s[i]) ? -15 : 0); if (d < best) { best = d; at = i; } }
    if (at < 0) { out.push(s.slice(0, MAX_LINE)); return; }
    cut(s.slice(0, at + 1)); cut(s.slice(at + 1));
  };
  for (const s of sentences) cut(s);
  return out;
}

export interface CaptionResult { captions: VideoCaption[]; matched: number; scenes: number; unmatched: string[] }

/** Timed captions from a script and the video's chapters. A scene is matched to its chapter by id, and by position when the ids differ. */
export function captionsFromScript(script: { scenes?: ScriptScene[] } | null, chapters: Pick<VideoChapter, 'id' | 'start' | 'end'>[], duration: number): CaptionResult {
  const scenes = Array.isArray(script?.scenes) ? script!.scenes! : [];
  const captions: VideoCaption[] = [];
  const unmatched: string[] = [];
  let matched = 0;
  scenes.forEach((sc, i) => {
    const ch = chapters.find(c => c.id === sc.id) || (chapters.length === scenes.length ? chapters[i] : undefined);
    const lines = splitLines(String(sc.narration || sc.spoken || ''));
    if (!lines.length) return;
    if (!ch) { unmatched.push(String(sc.id || `scene ${i + 1}`)); return; }
    matched++;
    const start = Math.max(0, ch.start), end = Math.min(duration, ch.end);
    const span = Math.max(MIN_LEN * lines.length, end - start);
    const total = lines.reduce((n, l) => n + l.length, 0) || 1;
    let t = start;
    lines.forEach((l, k) => {
      const len = k === lines.length - 1 ? Math.max(MIN_LEN, start + span - t) : Math.max(MIN_LEN, (l.length / total) * span);
      captions.push({ start: Math.round(t * 100) / 100, end: Math.round((t + len) * 100) / 100, text: l.slice(0, 220) });
      t += len;
    });
  });
  return { captions: captions.filter(c => c.start <= duration && c.end > c.start), matched, scenes: scenes.length, unmatched };
}
