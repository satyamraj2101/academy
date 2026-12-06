// How tools are declared. A tool is a name, a plain description, an input shape and a function; this file registers it on the server, turns its
// answer into text, and turns a failure into an answer the model can act on (what went wrong and what the server said), never a crash.
import { z, type ZodRawShape } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { AcademyClient, ApiError } from './client.js';

export interface Ctx { api: AcademyClient }

export interface ToolDef<S extends ZodRawShape = ZodRawShape> {
  name: string;
  title: string;
  description: string;
  input: S;
  /** reads only: safe to call any number of times */
  readOnly?: boolean;
  /** removes or overwrites something that cannot be brought back: the input must include confirm: true */
  destructive?: boolean;
  run: (args: z.infer<z.ZodObject<S>>, ctx: Ctx) => Promise<unknown>;
}

export const CONFIRM = z.literal(true).describe('Must be true. This cannot be undone, so say so on purpose.');

/** A tool as it is written: with the helper that adds `confirm` to destructive tools. */
export function tool<S extends ZodRawShape>(def: ToolDef<S>): ToolDef<S> { return def; }

export const text = (data: unknown) => ({ content: [{ type: 'text' as const, text: typeof data === 'string' ? data : JSON.stringify(data, null, 2) }] });

export function failure(e: unknown) {
  const err = e as any;
  let msg = err?.message || 'Something went wrong.';
  if (e instanceof ApiError && e.detail && Object.keys(e.detail).length) {
    const { error, ...rest } = e.detail;
    const extra = Object.keys(rest).length ? `\nThe server also said: ${JSON.stringify(rest).slice(0, 1500)}` : '';
    msg = `${msg}${extra}`;
  }
  return { isError: true as const, content: [{ type: 'text' as const, text: msg }] };
}

export function registerTools(server: McpServer, ctx: Ctx, defs: ToolDef<any>[]) {
  for (const d of defs) {
    const inputSchema: ZodRawShape = d.destructive ? { ...d.input, confirm: CONFIRM } : d.input;
    server.registerTool(d.name, {
      title: d.title,
      description: d.destructive ? `${d.description} DESTRUCTIVE: it cannot be undone, so it needs confirm: true.` : d.description,
      inputSchema,
      annotations: { readOnlyHint: !!d.readOnly, destructiveHint: !!d.destructive, idempotentHint: !!d.readOnly, openWorldHint: false },
    }, async (args: any) => {
      try {
        const problems = ctx.api.setupProblems();
        if (problems.length) return failure(new Error(`The Academy connection is not set up: ${problems.join(' ')}`));
        const { confirm: _c, ...rest } = args || {};
        return text(await d.run(rest, ctx));
      } catch (e) { return failure(e); }
    });
  }
}
