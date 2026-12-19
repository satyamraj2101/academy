// The engine's unit tests run in Node, as they did in the source repo. The
// Academy's own suite runs in jsdom with app-wide setup files, which these
// tests neither need nor expect (fflate and the zip tests compare Uint8Arrays
// across realms, which jsdom breaks).
import { defineConfig } from 'vitest/config';
import { docEngineAliases } from './aliases';

const repoRoot = new URL('../..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

export default defineConfig({
  root: repoRoot,
  resolve: { alias: docEngineAliases(repoRoot) },
  test: {
    include: ['packages/doc-engine/*/src/**/*.test.{ts,tsx}'],
    environment: 'node',
  },
});
