// Caption languages. A video has one default track (the `captions` drawn from its own script) and may list more in `captionTracks`, each a
// caption file added later: either JSON, a list of { start, end, text, who? }, or WebVTT. Pure helpers, unit-tested.
import type { IVCaption } from './interactiveVideo';

export interface CaptionTrack { lang: string; label: string; src: string }
export interface TrackChoice { lang: string | null; label: string; isDefault: boolean; src?: string }

const LANG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/** The languages a learner can pick: the video's own track first, then the others. Duplicates and unusable entries are dropped. */
export function trackChoices(defaultLabel: string, tracks: CaptionTrack[] | undefined): TrackChoice[] {
  const out: TrackChoice[] = [{ lang: null, label: defaultLabel, isDefault: true }];
  const seen = new Set<string>();
  for (const t of tracks || []) {
    if (!t || !LANG.test(t.lang || '') || !t.src || seen.has(t.lang.toLowerCase())) continue;
    seen.add(t.lang.toLowerCase());
    out.push({ lang: t.lang, label: t.label || t.lang, isDefault: false, src: t.src });
  }
  return out;
}

/** The choice to use: the learner's saved language when the video has it, otherwise the default track. */
export function pickTrack(choices: TrackChoice[], saved: string | null): TrackChoice {
  return choices.find(c => !c.isDefault && saved && c.lang!.toLowerCase() === saved.toLowerCase()) || choices[0];
}

const stamp = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;
const seconds = (m: RegExpExecArray) => Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4].padEnd(3, '0')) / 1000;

/** Reads a caption file. Returns the cues sorted by start time, or null when the file is not a caption file. */
export function parseCaptionFile(text: string): IVCaption[] | null {
  const body = String(text || '').replace(/^﻿/, '').trim();
  if (!body) return null;
  if (body.startsWith('[') || body.startsWith('{')) {
    try {
      const raw = JSON.parse(body);
      const list = Array.isArray(raw) ? raw : Array.isArray(raw?.captions) ? raw.captions : null;
      if (!list) return null;
      const cues = list.map((c: any) => ({ start: Number(c?.start), end: Number(c?.end), text: String(c?.text ?? '').trim().slice(0, 220), ...(c?.who === 'lily' ? { who: 'lily' as const } : {}) }))
        .filter((c: IVCaption) => Number.isFinite(c.start) && Number.isFinite(c.end) && c.end > c.start && c.start >= 0 && c.text);
      return cues.length ? cues.sort((a: IVCaption, b: IVCaption) => a.start - b.start) : null;
    } catch { return null; }
  }
  if (!/^WEBVTT/i.test(body)) return null;
  const cues: IVCaption[] = [];
  for (const block of body.replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const at = lines.findIndex(l => l.includes('-->'));
    if (at < 0) continue;
    const [a, b] = lines[at].split('-->');
    const sa = stamp.exec(a.trim()), sb = stamp.exec(b.trim());
    if (!sa || !sb) continue;
    let who: 'lily' | undefined;
    const textLines = lines.slice(at + 1).map(l => {
      const v = /^<v\s+([^>]+)>/i.exec(l);
      if (v && /lily/i.test(v[1])) who = 'lily';
      return l.replace(/<[^>]+>/g, '').trim();
    }).filter(Boolean);
    const t = textLines.join(' ').slice(0, 220);
    const start = seconds(sa), end = seconds(sb);
    if (t && end > start) cues.push({ start, end, text: t, ...(who ? { who } : {}) });
  }
  return cues.length ? cues.sort((x, y) => x.start - y.start) : null;
}

/** A readable name for a language code in the learner's own language, falling back to the code. */
export function languageName(code: string, locale = 'en'): string {
  try { return new Intl.DisplayNames([locale], { type: 'language' }).of(code) || code; } catch { return code; }
}
