// npm run check:split  : lists what is wrong with the studio / school split (exit 1 if anything is).
import { checkSplit } from './lib/targets.mjs';
import { checkMigrations, migrationsFor } from './lib/migrations.mjs';

const split = checkSplit();
const { kind, files } = split;
const mig = checkMigrations();
const problems = [...split.problems, ...mig.problems];
const count = v => files.filter(f => kind[f] === v).length;
console.log(`${files.length} function files: ${count('studio')} studio only, ${count('school')} school only, ${count('both')} both`);
console.log(`${migrationsFor('studio').length} migrations for the studio database, ${migrationsFor('school').length} for the school database`);
if (problems.length) {
  console.log(`\n${problems.length} problem(s):`);
  for (const p of problems) console.log('  ' + p);
  process.exit(1);
}
console.log('The split is clean.');
