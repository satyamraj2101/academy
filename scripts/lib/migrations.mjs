// Which migrations each database gets (deploy/migrations.json), and a check that the school's code never touches a table that
// only a studio-only migration creates.
import fs from 'node:fs';
import path from 'node:path';
import { checkSplit } from './targets.mjs';

export function migrationFiles(root = process.cwd()) {
  return fs.readdirSync(path.join(root, 'migrations')).filter(f => f.endsWith('.sql')).sort();
}

export function loadManifest(root = process.cwd()) {
  return JSON.parse(fs.readFileSync(path.join(root, 'deploy', 'migrations.json'), 'utf8'));
}

/** The migrations a target's database gets, in order. */
export function migrationsFor(target, root = process.cwd()) {
  const skip = new Set(target === 'school' ? loadManifest(root).studioOnly.map(m => m.file) : []);
  return migrationFiles(root).filter(f => !skip.has(f));
}

/** Names of the tables a migration file creates. */
export function tablesCreatedBy(file, root = process.cwd()) {
  const sql = fs.readFileSync(path.join(root, 'migrations', file), 'utf8');
  return [...sql.matchAll(/CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+([a-z_][a-z0-9_]*)/gi)].map(m => m[1]);
}

/** Readable problems: unknown files in the manifest, and school code that names a studio-only table. */
export function checkMigrations(root = process.cwd()) {
  const problems = [];
  const manifest = loadManifest(root);
  const files = new Set(migrationFiles(root));
  const listed = [...manifest.studioOnly, ...manifest.mixed];
  for (const m of listed) if (!files.has(m.file)) problems.push(`deploy/migrations.json lists ${m.file}, which does not exist`);

  const studioTables = new Set(manifest.studioOnly.flatMap(m => (files.has(m.file) ? tablesCreatedBy(m.file, root) : [])));
  // A table that a shared or mixed migration also creates is not studio-only.
  for (const f of migrationFiles(root)) {
    if (manifest.studioOnly.some(m => m.file === f)) continue;
    for (const t of tablesCreatedBy(f, root)) studioTables.delete(t);
  }

  const { built } = checkSplit(root);
  for (const [, source] of built.school) {
    const text = fs.readFileSync(path.join(root, source), 'utf8');
    for (const t of studioTables) if (new RegExp(`\\b${t}\\b`).test(text)) problems.push(`school: ${source} uses ${t}, which only a studio migration creates`);
  }
  return { problems, studioTables: [...studioTables].sort() };
}
