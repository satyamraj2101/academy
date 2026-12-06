// The key vault: provider API keys entered on the AI Engine page are kept encrypted in the database and handed only to the workers.
// A key is encrypted with AES-256-GCM under a master key that lives in the website's own secrets (KEYVAULT_MASTER_KEY), never in the database.
// Each record is bound to its provider and slot, so a stored value cannot be moved to another account. No function here logs a value.
// Pure and self-contained (Web Crypto only), so the rules are unit-tested.
import { PROVIDER_INFO, type Provider } from './_aiEngine';

export interface KeyField { env: string; label: string; hint: string; /** Letters at the start of a real value (any one of them), to catch a wrong paste. */ starts?: string | string[]; min: number; secret: boolean }

const sfx = (n: number) => (n === 1 ? '' : `_${n}`);

/** The values one account needs, named as the worker reads them. The first secret field is the one whose last four characters are shown. */
export function fieldsFor(provider: Provider, slot: number): KeyField[] {
  const s = sfx(slot);
  switch (provider) {
    case 'gemini': return [{ env: `GEMINI_API_KEY${s}`, label: 'API key', hint: 'Starts with AIza or AQ. (Google issues both)', starts: ['AIza', 'AQ.'], min: 30, secret: true }];
    case 'groq': return [{ env: `GROQ_API_KEY${s}`, label: 'API key', hint: 'Starts with gsk_', starts: 'gsk_', min: 24, secret: true }];
    case 'cloudflare': return [
      { env: `CF_ACCOUNT_ID${s}`, label: 'Account id', hint: '32 letters and digits, on the account home page', min: 32, secret: false },
      { env: `CF_API_TOKEN${s}`, label: 'API token', hint: 'A token with the Workers AI permission', min: 20, secret: true },
    ];
    case 'meta': return [{ env: `META_API_KEY${s}`, label: 'API key', hint: 'From api.meta.ai', min: 16, secret: true }];
    case 'deepinfra': return [{ env: `DEEPINFRA_API_KEY${s}`, label: 'API key', hint: 'From the DeepInfra dashboard', min: 16, secret: true }];
    case 'mistral': return [{ env: `MISTRAL_API_KEY${s}`, label: 'API key', hint: 'From console.mistral.ai', min: 16, secret: true }];
    case 'nvidia': return [{ env: `NVIDIA_API_KEY${s}`, label: 'API key', hint: 'Starts with nvapi-', starts: 'nvapi-', min: 16, secret: true }];
    case 'modal': return [
      { env: `MODAL_LLM_URL${s}`, label: 'Web address', hint: 'https://... .modal.run', starts: 'https://', min: 12, secret: false },
      { env: `MODAL_LLM_KEY${s}`, label: 'Key', hint: 'The key your model server checks', min: 8, secret: true },
    ];
  }
}

/** What a person pastes is cleaned: spaces and line breaks around it, quotes, a leading "Bearer ", and invisible characters. */
export function normalizeValue(v: unknown): string {
  let s = typeof v === 'string' ? v : '';
  s = s.replace(/[​-‍﻿]/g, '').trim().replace(/^["'`]+|["'`]+$/g, '').trim();
  s = s.replace(/^bearer\s+/i, '').trim();
  return s;
}

export type ValuesResult = { ok: true; values: Record<string, string> } | { ok: false; error: string };

/** Checks a pasted set of values against what the provider's keys look like. The error says what to fix and never repeats the value. */
export function validateKeyValues(provider: Provider, slot: number, raw: Record<string, unknown>): ValuesResult {
  const info = PROVIDER_INFO[provider];
  if (!info) return { ok: false, error: 'Choose a provider from the list.' };
  if (!Number.isInteger(slot) || slot < 1 || slot > 9) return { ok: false, error: 'The slot is a number from 1 to 9.' };
  if (info.oneAccountOnly && slot > 1) return { ok: false, error: `${info.name}'s terms forbid using several accounts to get past its limits, so only one ${info.name} key may be stored.` };
  const values: Record<string, string> = {};
  for (const f of fieldsFor(provider, slot)) {
    const v = normalizeValue(raw?.[f.env]);
    if (!v) return { ok: false, error: `${f.label} is empty.` };
    if (/\s/.test(v)) return { ok: false, error: `The ${f.label.toLowerCase()} has a space or a line break inside it. Paste only the key.` };
    if (v.length < f.min) return { ok: false, error: `The ${f.label.toLowerCase()} is too short to be real. ${f.hint}.` };
    if (v.length > 600) return { ok: false, error: `The ${f.label.toLowerCase()} is too long to be a key.` };
    if (f.starts && ![f.starts].flat().some(p => v.startsWith(p))) return { ok: false, error: `The ${f.label.toLowerCase()} does not look right. ${f.hint}.` };
    if (provider === 'cloudflare' && f.env.startsWith('CF_ACCOUNT_ID') && !/^[a-f0-9]{32}$/i.test(v)) return { ok: false, error: 'A Cloudflare account id is 32 letters and digits (a to f and 0 to 9).' };
    if (provider === 'modal' && f.env.startsWith('MODAL_LLM_URL') && !/^https:\/\/[^\s]+$/.test(v)) return { ok: false, error: 'The web address must start with https://' };
    values[f.env] = v;
  }
  return { ok: true, values };
}

/** The last four characters of the main secret, for showing which key is stored. Never more. */
export function last4(provider: Provider, slot: number, values: Record<string, string>): string {
  const main = fieldsFor(provider, slot).filter(f => f.secret).slice(-1)[0];
  const v = main ? values[main.env] || '' : '';
  return v.length >= 8 ? v.slice(-4) : '';
}

// ---------------------------------------------------------------- encryption
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (u: Uint8Array) => { let s = ''; for (const b of u) s += String.fromCharCode(b); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

/** What is wrong with the master key setting, or an empty string when it is usable (32 random bytes, base64). */
export function masterKeyProblem(master: unknown): string {
  if (typeof master !== 'string' || !master.trim()) return 'The key vault is not set up: the website has no KEYVAULT_MASTER_KEY secret.';
  try { if (unb64(master.trim()).length !== 32) return 'KEYVAULT_MASTER_KEY must be 32 random bytes written in base64.'; } catch { return 'KEYVAULT_MASTER_KEY is not valid base64.'; }
  return '';
}

const importKey = (master: string) => crypto.subtle.importKey('raw', unb64(master.trim()), 'AES-GCM', false, ['encrypt', 'decrypt']);
const aad = (provider: string, slot: number) => enc.encode(`academy-ai-key:${provider}#${slot}`);

export interface Sealed { ciphertext: string; iv: string }

export async function sealValues(master: string, provider: string, slot: number, values: Record<string, string>): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await importKey(master);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad(provider, slot) }, key, enc.encode(JSON.stringify(values)));
  return { ciphertext: b64(new Uint8Array(ct)), iv: b64(iv) };
}

export async function openValues(master: string, provider: string, slot: number, sealed: Sealed): Promise<Record<string, string> | null> {
  try {
    const key = await importKey(master);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(sealed.iv), additionalData: aad(provider, slot) }, key, unb64(sealed.ciphertext));
    const v = JSON.parse(dec.decode(pt));
    return v && typeof v === 'object' ? v : null;
  } catch { return null; }                         // a wrong master key, a moved record or damage: nothing is returned
}
