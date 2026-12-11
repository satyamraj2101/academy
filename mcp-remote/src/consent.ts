import type { ConsentDescription } from '@cloudflare/workers-oauth-provider';

export const escapeHtml = (v: string) => v.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

const STYLE = 'body{font:16px/1.5 system-ui,sans-serif;max-width:30rem;margin:12vh auto;padding:0 1.25rem;color:#0f172a}h1{font-size:1.4rem;font-weight:600}button{font:inherit;min-height:44px;padding:0 1.25rem;border-radius:10px;border:1px solid #0a255c;cursor:pointer}button.go{background:#0a255c;color:#fff}ul{padding-left:1.1rem}.muted{color:#475569;font-size:.9rem}';

/** The page that asks whether this app may build and manage courses for the person. Everything that came from the app is escaped. */
export function consentPage(d: ConsentDescription, handle: string): string {
  const name = escapeHtml(d.clientName);
  const origin = d.clientDomain ? `Published by <strong>${escapeHtml(d.clientDomain)}</strong>.` : 'This app registered itself, so its name is not verified.';
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect ${name} to SpotCLM Academy</title><style>${STYLE}</style>
<h1>Let ${name} work on SpotCLM Academy as you?</h1>
<p>${origin} Access will be sent to <strong>${escapeHtml(d.redirectHost)}</strong>.</p>
${d.redirectIsLoopback ? '<p><strong>This sends access to an app on your computer.</strong> Continue only if you just started this from it.</p>' : ''}
<p>It will be able to build and change courses, lessons, quizzes, videos and plans on the studio site, with the same permissions you have in the admin panel. Your name appears in the audit log for what it does.</p>
<p class="muted">It cannot see or change keys, payments or refunds, and it cannot publish to the live school site.</p>
<form method="post"><input type="hidden" name="handle" value="${escapeHtml(handle)}">
<p><button class="go" name="decision" value="approve">Continue and sign in</button> <button name="decision" value="deny">Cancel</button></p></form>`;
}

export const messagePage = (title: string, body: string, status = 400) =>
  new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>${STYLE}</style><h1>${escapeHtml(title)}</h1><p>${escapeHtml(body)}</p>`, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
