# The Academy connector (online MCP server)

This is the Academy MCP server as an online **connector**: a Cloudflare Worker that Claude reaches by web address (Claude > Settings > Connectors > Add custom connector). Each course creator signs in as **themselves** through the same Cloudflare Access login as the admin panel, and every tool then acts as them on the studio (dev) site: their permissions apply and the audit log names them.

Address: `https://spotclm-academy-mcp.aroy86606.workers.dev/mcp`  (the Worker is in the Cloudflare account that hosts the studio site)

## How it works

1. Claude opens `/authorize` on the Worker. The person sees what the app will be allowed to do and chooses Continue.
2. The Worker sends them to Cloudflare Access (an "Access for SaaS" OIDC application): the same single sign-on as the admin panel, with the same allowed people.
3. Back at `/callback` the Worker checks the identity token (signature, audience, issuer, nonce), then asks the studio site whether that email is an active admin with the **academy** permission. If not, the sign-in ends there.
4. Claude receives an OAuth token. Every `/mcp` call carries it; the Worker runs the tools against the studio's admin API using a dedicated **gateway service key** plus the header `X-Acting-As: <email>`.
5. The site honours that header only for a key that was given the `act_as` permission, and only for an active admin. It then applies that admin's own role and permissions, so a person who cannot do something in the admin panel cannot do it here either.

Files: zips are handed out as download links (kept an hour, up to 25 MB, behind an address nobody can guess) and zips are read from https addresses. There is no disk online, so `file_path` arguments are refused with a plain sentence; use the local server (`mcp-server`) when you want files on your computer.

## One-time setup

Done already: the Worker, its storage, the gateway key (`MCP connector gateway`, permissions `academy` and `act_as`) and the Access token it uses to reach the studio site.

**Still to do (needs the Cloudflare Zero Trust dashboard):**

1. Zero Trust (https://one.dash.cloudflare.com) > **Access > Applications > Add an application > SaaS**.
   - Application: `Academy MCP connector`; authentication protocol **OIDC**.
   - Redirect URL: `https://spotclm-academy-mcp.aroy86606.workers.dev/callback`
   - Scopes: `openid`, `email`, `profile`.
   - Policy: **allow the same people the admin panel allows**. Reuse that policy.
   - Save. The page shows a Client ID, a Client secret, and three addresses: Authorization endpoint, Token endpoint, Key endpoint (JWKS).
2. Put those five values into the Worker (each command asks you to paste the value; nothing is written to a file):
   ```
   cd mcp-remote
   npx wrangler secret put ACCESS_CLIENT_ID
   npx wrangler secret put ACCESS_CLIENT_SECRET
   npx wrangler secret put ACCESS_AUTHORIZATION_URL
   npx wrangler secret put ACCESS_TOKEN_URL
   npx wrangler secret put ACCESS_JWKS_URL
   ```
3. In Claude: **Settings > Connectors > Add custom connector**, name it `SpotCLM Academy`, address `https://spotclm-academy-mcp.aroy86606.workers.dev/mcp`. Connect, sign in, choose Continue. (On a Team or Enterprise plan an owner adds the connector once and each member then connects with their own login.)

## Who can connect

Both must be true: the Access policy lets them in, and they are an **active admin with the academy permission** (or a superadmin) in the admin panel. To add a course creator: add them in the admin panel with the academy permission, and make sure the Access policy includes them.

## Operating it

| Task | How |
|---|---|
| Deploy a change | `cd mcp-remote && npx wrangler deploy` (use your normal login; do not set `CLOUDFLARE_API_TOKEN` from the runner's `.env`, it has a narrower scope) |
| See errors live | `npx wrangler tail` |
| Stop everyone at once | revoke the gateway key on the admin's Service Keys page; the connector then fails on its next call |
| Sign one person out | they remove the connector in Claude; to cut them off, remove their academy permission in the admin panel (effective on their next call) |
| Rotate the gateway key | make a new service key with permissions `["academy","act_as"]`, `npx wrangler secret put GATEWAY_SERVICE_KEY`, revoke the old one |
| Local run | `npx wrangler dev` (needs a `.dev.vars` file with the same names as the secrets) |

## Safety notes

- The gateway key is as powerful as every admin together: anyone holding it can act as any active admin. It lives only as a Worker secret. Never put it in a chat, a file in the repository or a screenshot.
- The connector works on the studio only. It has no tools for keys, payments or refunds, and cannot publish to the live school site.
- The Worker never sees a password. Identity tokens are checked before anything is trusted.
- Tests: `src/test/mcpRemote.test.ts` (endpoint, access rule, token checks, download links) and `src/test/actAs.test.ts` (the rule the site applies to the header).
