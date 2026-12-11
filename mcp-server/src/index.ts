#!/usr/bin/env node
// The local server: runs on your computer over stdio, so an MCP client can start it and it can read and write files here.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { buildServer as build } from './server.js';
import { AcademyClient, configFromEnv } from './client.js';
import { nodeFiles } from './nodeFiles.js';

export { ALL_TOOLS, SERVER_VERSION } from './server.js';
/** The server with access to this computer's files. */
export const buildServer = (api = new AcademyClient(configFromEnv())) => build(api, nodeFiles);

if (process.argv[1] && /index\.(js|ts)$/.test(process.argv[1])) {
  buildServer().connect(new StdioServerTransport()).then(() => console.error('SpotCLM Academy MCP server running on stdio')).catch(err => { console.error('Fatal error starting MCP server:', err); process.exit(1); });
}
