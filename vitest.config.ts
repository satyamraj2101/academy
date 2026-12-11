import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { existsSync } from 'node:fs';

export default defineConfig({
  define: { __TARGET__: JSON.stringify(process.env.APP_TARGET === 'school' ? 'school' : 'studio') },
  plugins: [react()],
  test: {
    globals: true,
    // the MCP server tests need that package's own dependencies (cd mcp-server && npm install); without them they are left out, not failed
    exclude: existsSync('mcp-server/node_modules/@modelcontextprotocol') ? [] : ['src/test/mcpTools.test.ts', '**/node_modules/**'],
    include: ['src/**/*.test.{ts,tsx}'], // the oracle-runner and .claude folders have their own node:test suites
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
    },
  },
});
