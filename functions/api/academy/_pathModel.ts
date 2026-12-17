// The model call for the one-line path reasons: the free Gemini Flash Lite key only, never a paid model, and a small token limit.
// Anything that goes wrong returns an error and the caller falls back to the rules' own sentence.
import { GoogleGenAI } from '@google/genai';
import type { Env } from './auth/middleware';
import type { PathDeps, ReasonWriter } from './_pathService';

export const REASON_MODEL = 'gemini-2.5-flash-lite';

export function geminiReasonWriter(env: Env): ReasonWriter | undefined {
  if (!env.GEMINI_API_KEY) return undefined;
  const key = env.GEMINI_API_KEY;
  return async (prompt: string) => {
    const ai = new GoogleGenAI({ apiKey: key });
    const res = await ai.models.generateContent({ model: REASON_MODEL, contents: prompt, config: { temperature: 0.3, maxOutputTokens: 300 } });
    return res.text || '';
  };
}

/** Per student per day, kept in KV (when KV is not bound there is no counter and the database's saved reasons are the limit). */
export function reasonQuota(env: Env, userId: string): PathDeps['quota'] {
  if (!env.ENQUIRY_KV) return undefined;
  const kv = env.ENQUIRY_KV;
  const key = `academy:pathreason:${userId}:${new Date().toISOString().slice(0, 10)}`;
  return {
    used: async () => parseInt((await kv.get(key)) || '0', 10) || 0,
    bump: async () => { const n = parseInt((await kv.get(key)) || '0', 10) || 0; await kv.put(key, String(n + 1), { expirationTtl: 86400 }); },
  };
}
