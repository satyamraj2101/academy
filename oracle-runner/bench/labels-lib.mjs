// Human labels for the test lessons, and how well a reviewer agrees with them. Pure functions (no network, no files), so they are unit-tested.
// A person marks every scene of the test lessons "weak" (needs fixing before students see it) or "fine"; a reviewer's verdict on the same scene is isWeak(row).
// Raw agreement flatters a reviewer that says "fine" almost every time, so the main figure is Cohen's kappa (agreement beyond what chance would give).
import { isWeak } from '../src/stage/review.mjs';

/** Parses CSV text with quoted fields (commas and quotes inside quotes, doubled quotes, line breaks inside quotes). Returns an array of rows (arrays of strings). */
export function parseCsv(text) {
  const rows = []; let row = [], field = '', quoted = false;
  const s = String(text).replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else quoted = false; } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(field); field = ''; if (row.some(x => x !== '')) rows.push(row); row = []; }
    else field += c;
  }
  row.push(field); if (row.some(x => x !== '')) rows.push(row);
  return rows;
}
export const toCsv = (rows) => rows.map(r => r.map(v => { const t = String(v ?? ''); return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; }).join(',')).join('\r\n') + '\r\n';

export const SHEET_HEADER = ['lesson', 'scene', 'kind', 'says', 'weak (y or n)', 'why (optional)'];

/** The sheet to label: one row per scene of each lesson, with what is said (a quiz: its question). */
export function sheetRows(lessons) {
  const rows = [SHEET_HEADER];
  for (const l of lessons) l.parts.forEach((sc, i) => {
    const says = sc.quiz ? `QUIZ: ${sc.quiz.question} | ${(sc.quiz.options || []).join(' / ')}` : String(sc.narration || '');
    rows.push([l.id, i + 1, l.kinds?.[i] || '', says.replace(/\s+/g, ' ').trim().slice(0, 600), '', '']);
  });
  return rows;
}

/** The human verdicts: { "lesson:scene": true (weak) | false (fine) }. Rows with nothing or something else in the weak column are not labelled yet. */
export function readLabels(csvText) {
  const rows = parseCsv(csvText), head = (rows.shift() || []).map(h => h.trim().toLowerCase());
  const col = (name) => head.findIndex(h => h.startsWith(name));
  const [iL, iS, iW] = [col('lesson'), col('scene'), col('weak')];
  if (iL < 0 || iS < 0 || iW < 0) throw new Error('The labels file needs the columns lesson, scene and weak.');
  const out = {};
  for (const r of rows) {
    const v = String(r[iW] || '').trim().toLowerCase();
    const weak = /^(y|yes|weak|1|true)$/.test(v) ? true : /^(n|no|fine|ok|0|false)$/.test(v) ? false : null;
    if (weak !== null) out[`${String(r[iL]).trim().padStart(2, '0')}:${Number(r[iS])}`] = weak;
  }
  return out;
}

/** Cohen's kappa of two lists of yes/no verdicts of the same length: 1 is perfect, 0 is what chance gives, below 0 is worse than chance. null when it cannot be told. */
export function cohensKappa(a, b) {
  const n = a.length; if (!n || n !== b.length) return null;
  const agree = a.filter((x, i) => x === b[i]).length / n;
  const pa = a.filter(Boolean).length / n, pb = b.filter(Boolean).length / n;
  const chance = pa * pb + (1 - pa) * (1 - pb);
  return chance === 1 ? (agree === 1 ? 1 : null) : (agree - chance) / (1 - chance);
}

/** How a reviewer's verdicts compare with the human's on the scenes both have: counts, kappa, catch rate (human-weak scenes it flagged), false-alarm rate (human-fine scenes it flagged). */
export function compareWithHuman(rowsByLesson, labels) {
  const human = [], rev = [];
  for (const [lesson, rows] of Object.entries(rowsByLesson)) for (const r of rows || []) {
    const k = `${String(lesson).padStart(2, '0')}:${r.n}`;
    if (k in labels) { human.push(labels[k]); rev.push(isWeak(r)); }
  }
  const tp = human.filter((h, i) => h && rev[i]).length, fn = human.filter((h, i) => h && !rev[i]).length, fp = human.filter((h, i) => !h && rev[i]).length, tn = human.filter((h, i) => !h && !rev[i]).length;
  return { scenes: human.length, humanWeak: tp + fn, flagged: tp + fp, tp, fp, fn, tn, agree: human.length ? (tp + tn) / human.length : null, kappa: cohensKappa(rev, human), catchRate: tp + fn ? tp / (tp + fn) : null, falseAlarm: fp + tn ? fp / (fp + tn) : null };
}

/** The reviewers found in a bench result file: [{ name, rowsByLesson }]. Handles the `judge` and the `panel` kinds of run. */
export function reviewersIn(result, file = '') {
  const out = [], tag = file ? `${file}: ` : '';
  if (result.mode === 'judge') {
    for (const s of result.settings || []) out.push({ name: `${tag}${result.model} (${s})`, rowsByLesson: Object.fromEntries(Object.entries(result.lessons).filter(([, v]) => v[s]?.ok).map(([id, v]) => [id, v[s].rows])) });
  } else if (result.mode === 'panel') {
    for (const kind of ['single', 'panel']) for (let run = 0; run < (result.runs || 1); run++) {
      const label = kind === 'single' ? `${tag}single ${result.single}` : `${tag}panel of ${(result.panel || []).length}`;
      out.push({ name: `${label} (run ${run + 1})`, rowsByLesson: Object.fromEntries(Object.entries(result.lessons).filter(([, v]) => v[kind]?.[run]?.ok).map(([id, v]) => [id, v[kind][run].rows])) });
    }
  }
  return out;
}

export const pct = (x) => (x == null ? '-' : `${Math.round(100 * x)}%`);
export const fmt = (x) => (x == null ? '-' : x.toFixed(2));
