// Ask Soomy in the browser: the streamed reply from /api/academy/ai/tutor, read as events, plus history and the private thumbs up or down.
export interface SoomySource { lessonId: string; lessonTitle: string; sectionIndex: number; heading: string; kind: 'text' | 'script' }
export type SoomyEvent =
  | { type: 'meta'; sources: SoomySource[]; level: 'hint' | 'answer' | 'declined' | 'not_covered'; cached: boolean }
  | { type: 'delta'; t: string }
  | { type: 'replace'; t: string }
  | { type: 'error'; message: string }
  | { type: 'done'; messageId: string | null };

/** The events in a server-sent-event body, in order. Tolerates chunks that cut a frame in two and ignores frames that are not valid JSON. */
export async function* readSoomyStream(body: ReadableStream<Uint8Array>): AsyncGenerator<SoomyEvent> {
  const reader = body.getReader(), dec = new TextDecoder(); let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    buf += dec.decode(value || new Uint8Array(), { stream: !done });
    let i: number;
    while ((i = buf.search(/\r?\n\r?\n/)) >= 0) {
      const block = buf.slice(0, i); buf = buf.slice(i).replace(/^\r?\n\r?\n/, '');
      const data = block.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).replace(/^ /, '')).join('\n');
      if (!data) continue;
      try { const e = JSON.parse(data); if (e && typeof e.type === 'string') yield e as SoomyEvent; } catch { /* a broken frame is skipped */ }
    }
    if (done) return;
  }
}

export class SoomyError extends Error { constructor(message: string, public code: string, public status: number) { super(message); } }

/** Asks a question. `onEvent` is called for every event; throws SoomyError (code cap, busy, offline, ...) with a message that is safe to show. */
export async function askSoomy(input: { lessonId: string; question: string; selection?: string }, onEvent: (e: SoomyEvent) => void, signal?: AbortSignal): Promise<void> {
  const res = await fetch('/api/academy/ai/tutor', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' }, body: JSON.stringify(input), signal });
  if (!res.ok || !res.body) {
    let d: any = {}; try { d = await res.json(); } catch { /* no body */ }
    throw new SoomyError(d.error || 'Soomy could not answer just now. Try again in a moment.', d.code || (res.status === 429 ? 'cap' : 'error'), res.status);
  }
  for await (const e of readSoomyStream(res.body)) onEvent(e);
}

export interface SoomyHistory { messages: { id: string; role: 'user' | 'assistant'; content: string; level: string | null; rating: number; sources: SoomySource[] }[]; cap: number; used: number; remaining: number; historyDays: number }
export async function soomyHistory(lessonId: string): Promise<SoomyHistory | null> {
  try { const r = await fetch(`/api/academy/ai/tutor?lessonId=${encodeURIComponent(lessonId)}`); return r.ok ? await r.json() : null; } catch { return null; }
}
export async function rateSoomy(messageId: string, rating: 1 | -1 | 0): Promise<boolean> {
  try { return (await fetch('/api/academy/ai/tutor-feedback', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messageId, rating }) })).ok; } catch { return false; }
}

/** Where a citation opens: the lesson it came from, at the section. */
export const sourceHref = (courseId: string, s: SoomySource) => `/course-player/${courseId}/lesson/${s.lessonId}${s.sectionIndex >= 0 ? `#section-${s.sectionIndex + 1}` : ''}`;
export const sourceLabel = (s: SoomySource) => s.kind === 'script' ? `Video in ${s.lessonTitle}${s.heading && s.heading !== 'Video' ? `: ${s.heading}` : ''}` : (s.heading && s.heading !== s.lessonTitle ? `${s.lessonTitle}: ${s.heading}` : s.lessonTitle);
