// The connector endpoint (/mcp). Every call arrives with the sign-in the person did (their email, kept encrypted by the OAuth library), and the tools run
// against the studio site acting as that person: their permissions apply, and the audit log names them.
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { AcademyClient } from '../../mcp-server/src/client';
import { buildServer } from '../../mcp-server/src/server';
import type { FileAccess } from '../../mcp-server/src/files';
import { randomToken } from './access';
import type { Env, Props } from './env';

const KV_MAX = 25 * 1024 * 1024; // what one KV value can hold

export function academyFor(env: Env, email: string) {
  return new AcademyClient({
    baseUrl: env.ACADEMY_ADMIN_BASE_URL,
    key: env.GATEWAY_SERVICE_KEY,
    accessId: env.CF_ACCESS_CLIENT_ID,
    accessSecret: env.CF_ACCESS_CLIENT_SECRET,
    extraHeaders: { 'X-Acting-As': email },
    timeoutMs: 25_000,
    retryDelayMs: 400,
  });
}

export const mcpHandler = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext & { props: Props }): Promise<Response> {
    const props = ctx.props;
    if (!props?.email) return new Response('Sign in again.', { status: 401 });
    const origin = new URL(request.url).origin;
    // There is no disk online. A file given out (a zip) is kept for an hour behind an address nobody can guess.
    const files: FileAccess = {
      share: async (bytes, name, type) => {
        if (bytes.length > KV_MAX) throw new Error(`That file is ${(bytes.length / 1048576).toFixed(0)} MB; the connector can hand out files up to 25 MB.`);
        const token = randomToken(24);
        await env.OAUTH_KV.put(`file:${token}`, bytes, { expirationTtl: 3600, metadata: { name, type } });
        return `${origin}/files/${token}`;
      },
    };
    const server = buildServer(academyFor(env, props.email), files);
    // Stateless: each call is answered on its own, with plain JSON, so nothing is kept between calls.
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    return transport.handleRequest(request);
  },
};
