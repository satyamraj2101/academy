// Human labels for the test lessons, and the score of every reviewer against them.
//
//   node bench/label.mjs sheet [--lessons 01,04,06]       writes bench/labels/labels.csv: one row per scene; open it in Excel or Google Sheets and write
//                                                          y (weak: needs fixing before students see it) or n (fine) in the "weak" column
//   node bench/label.mjs score bench/results/a.json [b.json ...]
//                                                          compares every reviewer in those result files with your labels: kappa, catch rate, false alarms
//
// bench/labels/ is git-ignored like bench/lessons/: it holds course text. Label without looking at any reviewer's output. If a second person labels the same
// sheet (a second copy of the file), `score` can also be pointed at it with --labels other.csv: how much two people agree is the most any reviewer can be expected to.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sheetRows, toCsv, readLabels, compareWithHuman, reviewersIn, cohensKappa, pct, fmt } from './labels-lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const [mode, ...rest] = process.argv.slice(2);
const opt = (name, def) => { const i = rest.indexOf(`--${name}`); return i >= 0 ? rest[i + 1] : def; };
const files = rest.filter((x, i) => !x.startsWith('--') && !(rest[i - 1] || '').startsWith('--'));

if (mode === 'sheet') {
  const only = opt('lessons', '') ? String(opt('lessons')).split(',') : null;
  const lessons = fs.readdirSync(path.join(here, 'lessons')).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(fs.readFileSync(path.join(here, 'lessons', f), 'utf8'))).filter(l => !only || only.includes(l.id));
  if (!lessons.length) { console.error('no lessons: run bench/collect.mjs first'); process.exit(2); }
  const out = path.join(here, 'labels', 'labels.csv');
  if (fs.existsSync(out) && !rest.includes('--force')) { console.error(`${out} already exists (your labels may be in it). Use --force to start a new sheet.`); process.exit(2); }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const rows = sheetRows(lessons);
  fs.writeFileSync(out, '﻿' + toCsv(rows));
  console.log(`${rows.length - 1} scenes of ${lessons.length} lessons written to ${out}\nWrite y (weak) or n (fine) in the "weak" column. About 2 to 3 minutes a lesson.`);
} else if (mode === 'score') {
  const labelsFile = opt('labels', path.join(here, 'labels', 'labels.csv'));
  const labels = readLabels(fs.readFileSync(labelsFile, 'utf8'));
  const n = Object.keys(labels).length, weak = Object.values(labels).filter(Boolean).length;
  console.log(`labels: ${n} scenes labelled, ${weak} weak and ${n - weak} fine (${labelsFile})`);
  if (n < 20) console.log('Few labels: treat everything below as a first look only.');
  if (!files.length) { console.error('give one or more bench/results/*.json files'); process.exit(2); }
  const reviewers = files.flatMap(f => reviewersIn(JSON.parse(fs.readFileSync(f, 'utf8')), path.basename(f, '.json')));
  console.log('\nreviewer'.padEnd(66) + '| scenes | flagged | caught | false alarms | agree | kappa');
  for (const r of reviewers) {
    const c = compareWithHuman(r.rowsByLesson, labels);
    console.log(r.name.slice(0, 64).padEnd(65) + `| ${String(c.scenes).padStart(6)} | ${String(c.flagged).padStart(7)} | ${pct(c.catchRate).padStart(6)} | ${pct(c.falseAlarm).padStart(12)} | ${pct(c.agree).padStart(5)} | ${fmt(c.kappa).padStart(5)}`);
  }
  console.log('\ncaught = share of the scenes you marked weak that the reviewer flagged; false alarms = share of the scenes you marked fine that it flagged; kappa 0 = chance, 1 = perfect.');
  void cohensKappa;
} else {
  console.error('usage: label.mjs sheet | score <results.json...>');
  process.exit(2);
}
