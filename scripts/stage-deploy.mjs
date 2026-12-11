// Builds one of the two deployments into .deploy/<target>/ and, with --deploy, sends it to Cloudflare.
//
//   node scripts/stage-deploy.mjs studio            build the studio (dev account) into .deploy/studio
//   node scripts/stage-deploy.mjs school            build the school (prod account) into .deploy/school
//   node scripts/stage-deploy.mjs studio --deploy   ...and deploy it to the dev Pages project
//
// The folder holds exactly what that deployment contains: the front end built for that target, and only the function files that
// target ships (deploy/targets.json). It sits inside the repository so the functions find node_modules by walking up.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkSplit } from './lib/targets.mjs';
import { checkMigrations } from './lib/migrations.mjs';
import { scanSchoolBundle } from './lib/schoolBundle.mjs';

const target = process.argv[2];
const deploy = process.argv.includes('--deploy');
if (target !== 'studio' && target !== 'school') {
  console.error('Usage: node scripts/stage-deploy.mjs <studio|school> [--deploy]');
  process.exit(2);
}

const root = process.cwd();
const out = path.join(root, '.deploy', target);
const isWindows = process.platform === 'win32';
const run = (cmd, args, env = {}) => {
  const r = spawnSync(cmd, args, { stdio: 'inherit', shell: isWindows, cwd: root, env: { ...process.env, ...env } });
  if (r.status !== 0) { console.error(`\n${cmd} ${args.join(' ')} failed`); process.exit(r.status || 1); }
};

// 1. The split must be clean before anything is built.
const { problems: splitProblems, built, outside } = checkSplit(root);
const problems = [...splitProblems, ...checkMigrations(root).problems];
if (problems.length) {
  console.error('The studio / school split is not clean:\n  ' + problems.join('\n  '));
  process.exit(1);
}

// 2. Front end, built for this target.
run('npx', ['vite', 'build'], { APP_TARGET: target });
run('node', ['scripts/prerender.mjs'], { APP_TARGET: target });

// 3. Stage the folder.
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.cpSync(path.join(root, 'dist'), path.join(out, 'dist'), { recursive: true });
fs.copyFileSync(path.join(root, 'wrangler.toml'), path.join(out, 'wrangler.toml'));
let copied = 0;
for (const [address, source] of built[target]) {
  const to = path.join(out, address); // address is functions/...
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(path.join(root, source), to);
  copied++;
}
// files outside functions/ that those functions import go in the same place relative to them, so the bundler finds them
for (const f of outside[target].files) {
  const to = path.join(out, f);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(path.join(root, f), to);
  copied++;
}
console.log(`\nStaged ${target}: ${copied} files (${outside[target].files.length} from outside functions/), front end built for ${target}.`);

// 4. The school must not carry any studio code.
if (target === 'school') {
  const found = scanSchoolBundle(path.join(out, 'dist'), root);
  const words = [];
  for (const [, source] of built.school) {
    const text = fs.readFileSync(path.join(root, source), 'utf8');
    for (const w of [/modal\.com/i, /KEYVAULT_MASTER_KEY/, /academy_ai_jobs/, /oracle-runner/i]) if (w.test(text)) words.push(`${source} mentions ${w}`);
  }
  const all = [...found, ...words];
  if (all.length) {
    console.error('\nThe school build carries studio code:\n  ' + all.join('\n  '));
    process.exit(1);
  }
  console.log('Checked: no studio endpoint, screen or secret name in the school build.');
}

// 5. Deploy, from inside the staged folder so only its functions are uploaded.
if (deploy) {
  if (target === 'school') {
    console.error('Deploying the school is disabled until the prod promotion plan is approved (ISS-009).');
    process.exit(1);
  }
  const r = spawnSync('npx', ['wrangler', 'pages', 'deploy', 'dist', '--project-name', 'spotclm-academy', '--branch', 'main'], { stdio: 'inherit', shell: isWindows, cwd: out });
  process.exit(r.status ?? 1);
}
