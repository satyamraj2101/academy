// Looks inside a built school bundle (the JavaScript the browser downloads) for anything that belongs to the studio. The studio's
// admin screens call the studio's endpoints by address, so if one of those addresses is in the school bundle, a studio screen
// got in. Also checks the staged functions folder against the manifest.
import fs from 'node:fs';
import path from 'node:path';
import { checkSplit, variantOf } from './targets.mjs';

/** Words that only the studio's code and secrets use. A school function file must never mention them. */
export const STUDIO_WORDS = [/modal\.com/i, /\bMODAL_[A-Z_]+/, /KEYVAULT_MASTER_KEY/, /academy_ai_keys?\b/, /academy_ai_jobs/, /oracle-runner/i, /academy-video/i];

/** The addresses of the studio-only admin endpoints, for example /academy/ai-engine. */
export function studioAddresses(root = process.cwd()) {
  const { kind, files } = checkSplit(root);
  const out = new Set();
  const prefix = 'functions/api/admin/';
  for (const f of files) {
    if (kind[f] !== 'studio' || !f.startsWith(prefix) || variantOf(f)) continue;
    const rel = f.slice(prefix.length).replace(/\.(ts|tsx|js|mjs)$/, '');
    const parts = rel.split('/');
    if (parts[parts.length - 1].startsWith('_')) continue; // a helper, not an address
    const name = parts.map(p => (p.startsWith('[') ? null : p)).filter(Boolean).join('/');
    if (name) out.add(name);
  }
  // an address the school build answers itself (name.school.ts) is not a studio address
  for (const f of files) { const v = variantOf(f); if (v && v.target === 'school') out.delete(v.base.slice(prefix.length).replace(/\.(ts|tsx|js|mjs)$/, '')); }
  return [...out].sort();
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

/** Lines saying what in a built folder should not be there. */
export function scanSchoolBundle(distDir, root = process.cwd()) {
  const problems = [];
  const addresses = studioAddresses(root);
  const js = walk(distDir).filter(f => /\.(js|mjs)$/.test(f));
  for (const file of js) {
    const text = fs.readFileSync(file, 'utf8');
    for (const a of addresses) {
      // the studio screens write the address as '/academy/<name>' (optionally followed by / ? or a quote)
      // `a` already starts with "academy/", so the address is "/" plus it
      if (new RegExp(`/${a.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?=[/?'"\`])`).test(text)) problems.push(`${path.relative(distDir, file)} calls the studio address /${a}`);
    }
    for (const w of STUDIO_WORDS) if (w.test(text)) problems.push(`${path.relative(distDir, file)} mentions ${w}`);
  }
  return problems;
}
