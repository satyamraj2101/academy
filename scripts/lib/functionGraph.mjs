// Reads every file under functions/ and works out which other files it imports, so the two admin builds (studio and school)
// can be checked against each other: a school file must never reach a studio file, directly or through a shared helper.
import fs from 'node:fs';
import path from 'node:path';

const SOURCE = /\.(ts|tsx|js|mjs)$/;

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

/** Every source file under functions/, as repository-relative paths with forward slashes. */
export function listFunctionFiles(root = process.cwd()) {
  return walk(path.join(root, 'functions'))
    .filter(f => SOURCE.test(f))
    .map(f => path.relative(root, f).split(path.sep).join('/'))
    .sort();
}

function resolveImport(from, spec, known) {
  if (!spec.startsWith('.')) return null; // a package: not ours to classify
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.mjs`, `${base}/index.ts`]) if (known.has(c)) return c;
  return `outside:${base}`; // reaches out of functions/ (for example into src/)
}

const IMPORT = /(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|import\s*['"]([^'"]+)['"]/g;

/** { file: [files it imports] }. Imports that leave functions/ are kept as "outside:<path>". */
export function importGraph(root = process.cwd()) {
  const files = listFunctionFiles(root);
  const known = new Set(files);
  const graph = {};
  for (const f of files) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    const found = new Set();
    for (const m of src.matchAll(IMPORT)) {
      const r = resolveImport(f, m[1] || m[2] || m[3] || '', known);
      if (r) found.add(r);
    }
    graph[f] = [...found].sort();
  }
  return graph;
}

/** Everything a set of files can reach by following imports, the files themselves included. */
export function reach(graph, starts) {
  const seen = new Set();
  const stack = [...starts];
  while (stack.length) {
    const f = stack.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    for (const d of graph[f] || []) stack.push(d);
  }
  return seen;
}
