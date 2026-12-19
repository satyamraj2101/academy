import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { existsSync } from 'node:fs';
import { docEngineAliases } from './packages/doc-engine/aliases';

export default defineConfig({
  define: { __TARGET__: JSON.stringify(process.env.APP_TARGET === 'school' ? 'school' : 'studio'), __RUNNER_SHA__: JSON.stringify('c'.repeat(40)) },
  plugins: [react()],
  resolve: { alias: [...docEngineAliases(new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), { find: 'cloudflare:workers', replacement: new URL('./src/test/stubs/cloudflareWorkers.ts', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1') }] },
  test: {
    // the connector's OAuth library imports a module that only exists in Workers; inlining it lets the alias above stand in for it
    server: { deps: { inline: ['@cloudflare/workers-oauth-provider'] } },
    globals: true,
    // the suite is large and runs many screens at once: a test that is only slow on a busy machine should not fail
    testTimeout: 20_000,
    // the MCP server tests need that package's own dependencies (cd mcp-server && npm install); without them they are left out, not failed
    exclude: ['**/node_modules/**', ...(existsSync('mcp-server/node_modules/@modelcontextprotocol') ? [] : ['src/test/mcpTools.test.ts']), ...(existsSync('mcp-remote/node_modules/jose') ? [] : ['src/test/mcpRemote.test.ts'])],
    include: ['src/**/*.test.{ts,tsx}'], // the oracle-runner and .claude folders have their own node:test suites
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
    },
  },
});
