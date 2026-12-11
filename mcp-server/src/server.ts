// The tools and the server itself, with nothing that needs a computer's disk, so the same code runs locally (index.ts) and online (the connector).
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { AcademyClient, configFromEnv } from './client.js';
import { registerTools, type ToolDef } from './tool.js';
import type { FileAccess } from './files.js';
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

export const SERVER_VERSION = '3.1.0';

export const ALL_TOOLS: ToolDef<any>[] = [
  { name: 'get_academy_guide', title: 'How courses are built here', readOnly: true, description: 'Read this first. How plans, courses, lessons, quizzes, videos and languages fit together, the order to build a course in, and the rules.', input: {}, run: async () => GUIDE } as ToolDef<any>,
  ...planTools, ...courseTools, ...structureTools, ...contentTools, ...assessmentTools, ...libraryTools, ...videoTools, ...manageTools, ...checkTools, ...engineTools,
];

export function buildServer(api = new AcademyClient(configFromEnv()), files?: FileAccess) {
  const server = new McpServer({ name: 'spotclm-academy', version: SERVER_VERSION }, { instructions: GUIDE });
  registerTools(server, { api, files }, ALL_TOOLS);
  server.registerResource('guide', 'academy://guide', { title: 'How courses are built here', mimeType: 'text/plain' }, async (uri) => ({ contents: [{ uri: uri.href, text: GUIDE }] }));
  return server;
}
