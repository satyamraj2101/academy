// Reads deploy/targets.json and answers: which build does this function file belong to, and does each build stay clear of the
// other's code. Used by scripts/stage-deploy.mjs (to copy the right files) and by src/test/targets.test.ts (to fail the build).
//
// A file named  name.school.ts  (or name.studio.ts) is that build's own version of name.ts: it is copied over name.ts when that
// build is staged, so the address stays the same and the other build never sees it.
import fs from 'node:fs';
import path from 'node:path';
import { importGraph, listFunctionFiles, outsideFiles } from './functionGraph.mjs';

export const TARGETS = ['studio', 'school'];

const VARIANT = /^(.*)\.(school|studio)\.(ts|tsx|js|mjs)$/;

/** { base, target } when the file is a build's own version of another file, else null. */
export function variantOf(file) {
  const m = VARIANT.exec(file);
  return m ? { base: `${m[1]}.${m[3]}`, target: m[2] } : null;
}

function globToRegex(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') { re += '.*'; i++; if (glob[i + 1] === '/') i++; }
    else if (c === '*') re += '[^/]*';
    else re += c.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`, 'i'); // file names mix cases (_courseChecklist.ts), the rules should not care
}

export function loadRules(root = process.cwd()) {
  const json = JSON.parse(fs.readFileSync(path.join(root, 'deploy', 'targets.json'), 'utf8'));
  return json.rules.map(r => ({ ...r, re: globToRegex(r.match) }));
}

/** 'studio' | 'school' | 'both' for a file, or null when no rule covers it. */
export function classify(file, rules) {
  const v = variantOf(file);
  if (v) return v.target;
  return rules.find(r => r.re.test(file))?.target ?? null;
}

export const ships = (classification, target) => classification === 'both' || classification === target;

/**
 * What one build contains, as { address: source file }. The address is where the file ends up (name.ts); the source is where it
 * is read from (name.ts or its name.school.ts version).
 */
export function contents(target, kind, files) {
  const out = new Map();
  for (const f of files) {
    if (variantOf(f)) continue;
    if (ships(kind[f], target)) out.set(f, f);
  }
  for (const f of files) {
    const v = variantOf(f);
    if (v && v.target === target) out.set(v.base, f);
  }
  return out;
}

/**
 * Everything wrong with the split, as readable lines: files no rule covers, variants with nothing to replace, and files in a
 * build that import (directly or through a helper) a file that does not ship in the same build.
 */
export function checkSplit(root = process.cwd()) {
  const rules = loadRules(root);
  const files = listFunctionFiles(root);
  const graph = importGraph(root);
  const problems = [];
  const kind = Object.fromEntries(files.map(f => [f, classify(f, rules)]));

  for (const f of files) {
    if (!kind[f]) problems.push(`no rule covers ${f}`);
    const v = variantOf(f);
    if (v && !files.includes(v.base)) problems.push(`${f} is a ${v.target} version of ${v.base}, which does not exist`);
  }

  const built = {};
  for (const target of TARGETS) {
    built[target] = contents(target, kind, files);
    for (const [address, source] of built[target]) {
      for (const d of graph[source]) {
        if (d.startsWith('outside:')) continue; // shared pure code outside functions/ is allowed in both builds
        if (!built[target].has(d)) problems.push(`${target}: ${source} imports ${d}, which does not ship in ${target}`);
      }
    }
  }
  // Files outside functions/ that a build's functions import (the video engine's readers, for one) have to be shipped with it, and the school
  // build must not carry the engine at all.
  const outside = {};
  for (const target of TARGETS) {
    outside[target] = outsideFiles([...built[target].values()], graph, root);
    for (const m of outside[target].missing) problems.push(`${target}: ${m.from} imports ${m.spec}, which does not exist`);
  }
  for (const f of outside.school.files) if (/^(oracle-runner|mcp-server|mcp-remote)\//.test(f)) problems.push(`school: carries ${f}, which belongs to the studio side`);
  return { problems, kind, graph, files, rules, built, outside };
}
