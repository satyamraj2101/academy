// The one place that talks to the Academy. Every tool is a request builder over this client, so validation, permissions and audit logging stay in
// the REST endpoints themselves (functions/api/admin/academy/...). Nothing here knows about D1.
//
// The dev site sits behind Cloudflare Access, which answers a request that has no Access token with a redirect to a login page (a 302 with HTML).
// So the client sends the Access service token when it has one, and turns that redirect into a sentence that says what to set.

export class ApiError extends Error {
  status: number;
  detail: Record<string, any>;
  constructor(message: string, status: number, detail: Record<string, any> = {}) { super(message); this.name = 'ApiError'; this.status = status; this.detail = detail; }
}

export interface ClientConfig {
  baseUrl: string;
  key?: string;
  accessId?: string;
  accessSecret?: string;
  timeoutMs?: number;
  /** headers added to every request (the connector sends X-Acting-As: the admin who signed in) */
  extraHeaders?: Record<string, string>;
  fetchImpl?: typeof fetch;
  /** waits between tries of a read that failed with a busy server; tests set it to 0 */
  retryDelayMs?: number;
}

export function configFromEnv(env: Record<string, string | undefined> = (globalThis as any).process?.env ?? {}): ClientConfig {
  return {
    baseUrl: (env.ACADEMY_ADMIN_BASE_URL || 'https://spotclm-academy.pages.dev/api/admin').replace(/\/$/, ''),
    key: env.ACADEMY_SERVICE_API_KEY,
    accessId: env.CF_ACCESS_CLIENT_ID || env.ACADEMY_CF_ACCESS_CLIENT_ID,
    accessSecret: env.CF_ACCESS_CLIENT_SECRET || env.ACADEMY_CF_ACCESS_CLIENT_SECRET,
    timeoutMs: Number(env.ACADEMY_API_TIMEOUT_MS) || 60_000,
  };
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

export class AcademyClient {
  constructor(private cfg: ClientConfig) {}

  get baseUrl() { return this.cfg.baseUrl; }
  /** What is missing from the setup, in words; empty when the client can work. */
  setupProblems(): string[] {
    const out: string[] = [];
    if (!this.cfg.key) out.push('ACADEMY_SERVICE_API_KEY is not set (create a key on the Service Keys page of the admin).');
    if (!!this.cfg.accessId !== !!this.cfg.accessSecret) out.push('Set both CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET, or neither.');
    return out;
  }

  async request<T = any>(path: string, init: { method?: string; body?: unknown; form?: FormData; bytes?: boolean } = {}): Promise<T> {
    const method = init.method || 'GET';
    const headers: Record<string, string> = { Accept: init.bytes ? '*/*' : 'application/json' };
    if (!init.form) headers['Content-Type'] = 'application/json';   // a form sets its own, with the boundary
    if (this.cfg.key) headers.Authorization = `Bearer ${this.cfg.key}`;
    if (this.cfg.extraHeaders) Object.assign(headers, this.cfg.extraHeaders);
    if (this.cfg.accessId && this.cfg.accessSecret) { headers['CF-Access-Client-Id'] = this.cfg.accessId; headers['CF-Access-Client-Secret'] = this.cfg.accessSecret; }
    const f = this.cfg.fetchImpl || fetch;
    let attempt = 0;
    for (;;) {
      let res: Response;
      try {
        res = await f(`${this.cfg.baseUrl}${path}`, { method, headers, redirect: 'manual', body: init.form ?? (init.body === undefined ? undefined : JSON.stringify(init.body)), signal: AbortSignal.timeout(this.cfg.timeoutMs || 60_000) });
      } catch (e: any) {
        if (method === 'GET' && attempt < 2) { await sleep((this.cfg.retryDelayMs ?? 800) * (attempt + 1)); attempt++; continue; }
        throw new ApiError(e?.name === 'TimeoutError' ? `${method} ${path}: no answer within the time limit` : `${method} ${path}: ${e?.message || 'the request failed'}`, 0);
      }
      if (REDIRECTS.has(res.status) || res.status === 0) {
        throw new ApiError('The site asked for a login (Cloudflare Access). Set CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET to the service token that Access allows for this site.', 401, { access: true });
      }
      if ((res.status === 429 || res.status >= 500) && method === 'GET' && attempt < 2) { await sleep((this.cfg.retryDelayMs ?? 800) * (attempt + 1)); attempt++; continue; }
      if (init.bytes && res.ok) return { bytes: new Uint8Array(await res.arrayBuffer()), type: res.headers.get('content-type') || 'application/octet-stream' } as T;
      const text = await res.text();
      let body: any = {};
      try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text.slice(0, 300) }; }
      if (/text\/html/i.test(res.headers.get('content-type') || '') && !res.ok) throw new ApiError('The site answered with a web page, not data. The base URL may be wrong, or Cloudflare Access is blocking the request.', res.status, { access: true });
      if (!res.ok) {
        const why = body?.error || body?.raw || `request failed with status ${res.status}`;
        const hint = res.status === 401 ? ' (the service key is missing, wrong or revoked)' : res.status === 403 ? ' (the key may not have the "academy" permission, or this action needs a superadmin)' : '';
        throw new ApiError(`${why}${hint}`, res.status, body && typeof body === 'object' ? body : {});
      }
      return body as T;
    }
  }

  get = <T = any>(path: string) => this.request<T>(path);
  /** A file the server sends back (a zip, say). */
  download = (path: string) => this.request<{ bytes: Uint8Array; type: string }>(path, { bytes: true });
  /** A multipart upload: files and fields together. */
  postForm = <T = any>(path: string, form: FormData) => this.request<T>(path, { method: 'POST', form });
  post = <T = any>(path: string, body: unknown) => this.request<T>(path, { method: 'POST', body });
  put = <T = any>(path: string, body: unknown) => this.request<T>(path, { method: 'PUT', body });
  patch = <T = any>(path: string, body: unknown) => this.request<T>(path, { method: 'PATCH', body });
  del = <T = any>(path: string) => this.request<T>(path, { method: 'DELETE' });
}

const sleep = (ms: number) => (ms > 0 ? new Promise(r => setTimeout(r, ms)) : Promise.resolve());
export const q = (params: Record<string, string | number | boolean | undefined | null>) => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') u.set(k, String(v));
  const s = u.toString();
  return s ? `?${s}` : '';
};
