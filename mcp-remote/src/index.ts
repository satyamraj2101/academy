// The online connector for the Academy MCP server. Claude (Settings > Connectors > Add custom connector) is given https://<this worker>/mcp.
//   - OAuth 2.1 with dynamic client registration, handled by @cloudflare/workers-oauth-provider
//   - sign-in through Cloudflare Access (the login the admin panel uses); only admins with the academy permission get in
//   - every tool call acts as the person who signed in
import OAuthProvider from '@cloudflare/workers-oauth-provider';
import { handler } from './handler';
import { mcpHandler } from './mcp';
import type { Env } from './env';

// The provider needs this Worker's own address, which is only known once a request arrives (workers.dev name or a custom domain).
const providers = new Map<string, OAuthProvider<Env>>();
function providerFor(origin: string) {
  let p = providers.get(origin);
  if (!p) {
    p = new OAuthProvider<Env>({
      apiRoute: '/mcp',
      apiHandler: mcpHandler as any,
      defaultHandler: handler,
      authorizeEndpoint: '/authorize',
      tokenEndpoint: '/oauth/token',
      clientRegistrationEndpoint: '/oauth/register',
      scopesSupported: ['mcp'],
      requiredScopes: ['mcp'],
      resourceMetadata: { resource: `${origin}/mcp`, authorization_servers: [origin] },
    });
    providers.set(origin, p);
  }
  return p;
}

export default {
  fetch: (request: Request, env: Env, ctx: ExecutionContext) => providerFor(new URL(request.url).origin).fetch(request, env, ctx),
} satisfies ExportedHandler<Env>;
