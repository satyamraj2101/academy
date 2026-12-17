// Ask Soomy, step 2: stream a reply from the free model chain: Gemini Flash Lite, then Groq, then Cloudflare Workers AI.
// A provider that is busy, out of quota or refused hands over to the next one, but only before the first word is out: once text
// has gone to the student the reply is theirs. Paid models are never called unless AI_ALLOW_PAID is "1"; the chain has none today.
export interface TutorEnv {
  GEMINI_API_KEY?: string; GEMINI_API_KEY_2?: string; GEMINI_API_KEY_3?: string;
  GROQ_API_KEY?: string; GROQ_API_KEY_2?: string;
  AI?: { run: (model: string, input: Record<string, unknown>) => Promise<any> };
  AI_ALLOW_PAID?: string;
}
export type Msg = { role: 'system' | 'user' | 'assistant'; content: string };
export class TutorUnavailable extends Error { constructor(public reason: 'limit' | 'none') { super(reason); } }

/** `data:` payloads of a server-sent-event stream, one string each, in order. Handles chunks that split a line. */
export async function* sseData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader(); const dec = new TextDecoder(); let buf = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      buf += dec.decode(value || new Uint8Array(), { stream: !done });
      let i: number;
      while ((i = buf.search(/\r?\n\r?\n/)) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i).replace(/^\r?\n\r?\n/, '');
        const data = block.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).replace(/^ /, '')).join('\n');
        if (data) yield data;
      }
      if (done) { const tail = buf.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('\n'); if (tail) yield tail; return; }
    }
  } finally { reader.releaseLock(); }
}

export const geminiText = (d: any): string => (d?.candidates?.[0]?.content?.parts || []).map((p: any) => p.text || '').join('');
export const groqText = (d: any): string => d?.choices?.[0]?.delta?.content || '';
export const workersText = (d: any): string => typeof d?.response === 'string' ? d.response : '';

export interface Provider { name: string; free: boolean; open: () => Promise<AsyncGenerator<string>> }

const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const GROQ_MODEL = 'llama-3.3-70b-versatile';
const WORKERS_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

async function* parsed(body: ReadableStream<Uint8Array>, pick: (d: any) => string): AsyncGenerator<string> {
  for await (const raw of sseData(body)) {
    if (raw === '[DONE]') return;
    let d: any; try { d = JSON.parse(raw); } catch { continue; }
    const t = pick(d); if (t) yield t;
  }
}
const failed = (status: number) => { throw new TutorUnavailable(status === 429 || status === 503 ? 'limit' : 'none'); };

export function providers(env: TutorEnv, messages: Msg[]): Provider[] {
  const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  const chat = messages.filter(m => m.role !== 'system');
  const list: Provider[] = [];
  for (const key of [env.GEMINI_API_KEY, env.GEMINI_API_KEY_2, env.GEMINI_API_KEY_3].filter((k): k is string => !!k)) {
    list.push({ name: GEMINI_MODEL, free: true, open: async () => {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:streamGenerateContent?alt=sse`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: chat.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })), generationConfig: { temperature: 0.3, maxOutputTokens: 700 } }),
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok || !res.body) return failed(res.status);
      return parsed(res.body, geminiText);
    } });
  }
  for (const key of [env.GROQ_API_KEY, env.GROQ_API_KEY_2].filter((k): k is string => !!k)) {
    list.push({ name: GROQ_MODEL, free: true, open: async () => {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model: GROQ_MODEL, stream: true, temperature: 0.3, max_tokens: 700, messages }),
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok || !res.body) return failed(res.status);
      return parsed(res.body, groqText);
    } });
  }
  if (env.AI) {
    const ai = env.AI;
    list.push({ name: WORKERS_MODEL, free: true, open: async () => {
      const out = await ai.run(WORKERS_MODEL, { messages, stream: true, max_tokens: 700, temperature: 0.3 });
      if (!out || typeof (out as any).getReader !== 'function') throw new TutorUnavailable('none');
      return parsed(out as ReadableStream<Uint8Array>, workersText);
    } });
  }
  return list.filter(p => p.free || env.AI_ALLOW_PAID === '1');
}

/** Streams the reply's text. Throws TutorUnavailable('limit') when providers refused for quota or busyness, ('none') when none is connected or all failed. */
export async function* streamTutor(env: TutorEnv, messages: Msg[]): AsyncGenerator<{ text: string; model: string }> {
  const chain = providers(env, messages);
  if (!chain.length) throw new TutorUnavailable('none');
  let limited = false;
  for (const p of chain) {
    let started = false;
    try {
      const gen = await p.open();
      for await (const text of gen) { started = true; yield { text, model: p.name }; }
      if (started) return;
    } catch (e) {
      if (started) throw e;
      if (e instanceof TutorUnavailable && e.reason === 'limit') limited = true;
      else if (!(e instanceof TutorUnavailable)) console.error('tutor provider failed:', p.name, String((e as any)?.message || e).slice(0, 80));
    }
  }
  throw new TutorUnavailable(limited ? 'limit' : 'none');
}
