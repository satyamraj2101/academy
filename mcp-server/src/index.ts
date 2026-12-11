#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { AcademyClient, configFromEnv } from './client.js';
import { registerTools, text, type ToolDef } from './tool.js';
import { GUIDE } from './guide.js';
import { planTools } from './tools/plan.js';
import { courseTools } from './tools/courses.js';
import { structureTools } from './tools/structure.js';
import { assessmentTools } from './tools/assessments.js';
import { videoTools } from './tools/video.js';
import { checkTools } from './tools/check.js';
import { engineTools } from './tools/engine.js';
import { contentTools } from './tools/content.js';
import { libraryTools } from './tools/library.js';
import { manageTools } from './tools/manage.js';

export const ALL_TOOLS: ToolDef<any>[] = [
  { name: 'get_academy_guide', title: 'How courses are built here', readOnly: true, description: 'Read this first. How plans, courses, lessons, quizzes, videos and languages fit together, the order to build a course in, and the rules.', input: {}, run: async () => GUIDE } as ToolDef<any>,
  ...planTools, ...courseTools, ...structureTools, ...contentTools, ...assessmentTools, ...libraryTools, ...videoTools, ...manageTools, ...checkTools, ...engineTools,
];

export function buildServer(api = new AcademyClient(configFromEnv())) {
  const server = new McpServer({ name: 'spotclm-academy', version: '3.0.0' }, { instructions: GUIDE });
  registerTools(server, { api }, ALL_TOOLS);
  server.registerResource('guide', 'academy://guide', { title: 'How courses are built here', mimeType: 'text/plain' }, async (uri) => ({ contents: [{ uri: uri.href, text: GUIDE }] }));
  return server;
}

if (process.argv[1] && /index\.(js|ts)$/.test(process.argv[1])) {
  buildServer().connect(new StdioServerTransport()).then(() => console.error('SpotCLM Academy MCP server running on stdio')).catch(err => { console.error('Fatal error starting MCP server:', err); process.exit(1); });
}
void z; void text;
