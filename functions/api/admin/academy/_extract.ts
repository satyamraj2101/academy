// Turns a file a creator attached to a discovery into the text the AI reads. Plain text, subtitles, HTML, Word and PowerPoint files are read here;
// a PDF goes to Cloudflare's document converter when it is available. Anything else is stored as a file without text.
import JSZip from 'jszip';
import { LIMITS } from './_discovery';

export type Extracted = { text: string; status: 'ok' | 'none' | 'failed' };

export const TEXT_EXT = ['txt', 'md', 'markdown', 'csv', 'json', 'srt', 'vtt', 'html', 'htm', 'log'];
export const ACCEPT = [...TEXT_EXT, 'docx', 'pptx', 'pdf'];
export const extOf = (name: string) => (/\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1] || '').toLowerCase();

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export const decodeEntities = (s: string) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);

const tidy = (s: string) => s.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

export const clipText = (s: string) => (s.length > LIMITS.resourceText ? `${s.slice(0, LIMITS.resourceText)}\n\n[The text was cut here to fit the limit of ${LIMITS.resourceText.toLocaleString('en-US')} characters.]` : s);

/** Subtitle files: the spoken words only, without numbers, times or the WEBVTT header. */
export function cleanSubtitles(s: string): string {
  const out: string[] = [];
  for (const raw of s.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line || /^WEBVTT/.test(line) || /^\d+$/.test(line) || /-->/.test(line) || /^(NOTE|STYLE|Kind:|Language:)/.test(line)) continue;
    out.push(line.replace(/<[^>]+>/g, ''));
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

export function htmlToText(s: string): string {
  const text = decodeEntities(s
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|h[1-6]|li|tr|br)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' '));
  return tidy(text.replace(/[ \t]*\n[ \t]*/g, '\n').replace(/[ \t]{2,}/g, ' '));
}

/** The text of the paragraphs of an OOXML part: each </w:p> or </a:p> ends a line. */
export function ooxmlText(xml: string, para: 'w:p' | 'a:p', run: 'w:t' | 'a:t'): string {
  const lines: string[] = [];
  const paraRe = new RegExp(`<${para}[ >][\\s\\S]*?</${para}>`, 'g');
  const runRe = new RegExp(`<${run}(?: [^>]*)?>([\\s\\S]*?)</${run}>`, 'g');
  for (const p of xml.match(paraRe) || []) {
    const parts: string[] = [];
    for (const m of p.matchAll(runRe)) parts.push(decodeEntities(m[1]));
    const line = parts.join('').trim();
    if (line) lines.push(line);
  }
  return lines.join('\n');
}

/** Word's heading styles become "#" marks, so the outline can follow the document's own modules and lessons. */
export const markHeadings = (xml: string) => xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, p => {
  const level = /<w:pStyle w:val="Heading([1-4])"/.exec(p)?.[1];
  return level && /<w:t[ >]/.test(p) ? p.replace(/(<w:t(?: [^>]*)?>)/, `$1${'#'.repeat(Number(level))} `) : p;
});

export async function docxText(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  const f = zip.file('word/document.xml');
  if (!f) throw new Error('not a Word file');
  return ooxmlText(markHeadings(await f.async('string')), 'w:p', 'w:t');
}

export async function pptxText(bytes: ArrayBuffer | Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(bytes);
  const n = (p: string) => Number(/(\d+)\.xml$/.exec(p)?.[1] || 0);
  const slides = Object.keys(zip.files).filter(p => /^ppt\/slides\/slide\d+\.xml$/.test(p)).sort((a, b) => n(a) - n(b));
  if (!slides.length) throw new Error('not a PowerPoint file');
  const out: string[] = [];
  for (const p of slides) {
    const body = ooxmlText(await zip.files[p].async('string'), 'a:p', 'a:t');
    const notes = zip.file(`ppt/notesSlides/notesSlide${n(p)}.xml`);
    const speaker = notes ? ooxmlText(await notes.async('string'), 'a:p', 'a:t').split('\n').filter(l => !/^\d+$/.test(l)).join('\n') : '';
    out.push(`Slide ${n(p)}\n${body}${speaker ? `\nSpeaker notes: ${speaker}` : ''}`);
  }
  return out.join('\n\n');
}

interface AiBinding { toMarkdown?: (files: { name: string; blob: Blob }[]) => Promise<{ name: string; format: string; data?: string; error?: string }[]> }

export async function extractText(name: string, mime: string, bytes: ArrayBuffer, ai?: AiBinding): Promise<Extracted> {
  const ext = extOf(name);
  try {
    if (TEXT_EXT.includes(ext) || mime.startsWith('text/')) {
      const raw = new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '');
      const text = ext === 'srt' || ext === 'vtt' ? cleanSubtitles(raw) : ext === 'html' || ext === 'htm' ? htmlToText(raw) : tidy(raw);
      return text ? { text: clipText(text), status: 'ok' } : { text: '', status: 'none' };
    }
    if (ext === 'docx') { const t = tidy(await docxText(bytes)); return t ? { text: clipText(t), status: 'ok' } : { text: '', status: 'none' }; }
    if (ext === 'pptx') { const t = tidy(await pptxText(bytes)); return t ? { text: clipText(t), status: 'ok' } : { text: '', status: 'none' }; }
    if (ext === 'pdf') {
      if (!ai?.toMarkdown) return { text: '', status: 'failed' };
      const res = await ai.toMarkdown([{ name, blob: new Blob([bytes], { type: 'application/pdf' }) }]);
      const t = tidy(res?.[0]?.format === 'markdown' ? String(res[0].data || '') : '');
      return t ? { text: clipText(t), status: 'ok' } : { text: '', status: 'failed' };
    }
    return { text: '', status: 'none' };
  } catch { return { text: '', status: 'failed' }; }
}
