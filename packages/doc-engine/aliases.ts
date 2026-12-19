// Maps the engine's `@agmx/*` imports onto the source folders in this repo.
// The engine was a set of npm workspace packages in its source repo; here it
// is plain source that Vite, Vitest and tsc all compile directly, so nothing
// has to be built or published before the Academy can use it.
import path from 'node:path';
import type { Alias } from 'vite';

export function docEngineAliases(repoRoot: string): Alias[] {
  const engine = path.resolve(repoRoot, 'packages/doc-engine');
  return [
    { find: /^@agmx\/editor\/styles\.css$/, replacement: path.join(engine, 'editor/src/styles.css') },
    { find: /^@agmx\/editor\/server$/, replacement: path.join(engine, 'editor/src/server.ts') },
    { find: /^@agmx\/([a-z-]+)$/, replacement: path.join(engine, '$1/src/index.ts') },
  ];
}
