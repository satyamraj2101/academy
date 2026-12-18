import { test } from 'node:test';
import './_allow-paid.mjs';
import assert from 'node:assert/strict';
import { parseCsv, toCsv, sheetRows, readLabels, cohensKappa, compareWithHuman, reviewersIn, SHEET_HEADER } from '../bench/labels-lib.mjs';

const row = (n, v) => ({ n, scores: { accuracy: v, clarity: v, concreteness: v, flow: v, focus: v }, min: v });

test('CSV: quotes, commas, doubled quotes, line breaks inside a field, and a byte-order mark survive a round trip', () => {
  const rows = [['a', 'b,c', 'say "hi"', 'two\nlines', ''], ['1', '2', '3', '4', '5']];
  assert.deepEqual(parseCsv('﻿' + toCsv(rows)), rows);
  assert.deepEqual(parseCsv('x,y\r\n1,2\r\n\r\n3,4'), [['x', 'y'], ['1', '2'], ['3', '4']]);
  assert.deepEqual(parseCsv(''), []);
});

test('the sheet has one row per scene with what is said, and a quiz shows its question', () => {
  const lessons = [{ id: '03', kinds: ['hook', 'quiz'], parts: [{ narration: 'Hello   there.\nWelcome.' }, { quiz: { question: 'What is a contract?', options: ['A', 'B'] } }] }];
  const rows = sheetRows(lessons);
  assert.deepEqual(rows[0], SHEET_HEADER);
  assert.deepEqual(rows[1], ['03', 1, 'hook', 'Hello there. Welcome.', '', '']);
  assert.equal(rows[2][3], 'QUIZ: What is a contract? | A / B');
  assert.equal(rows.length, 3);
});

test('labels: y and n in any usual spelling count, anything else is not labelled yet, and lesson numbers are matched however they were typed', () => {
  const csv = toCsv([SHEET_HEADER, ['1', 1, 'hook', 'x', 'y', ''], ['01', 2, 'define', 'x', 'N', 'fine'], ['01', 3, 'define', 'x', '', ''], ['01', 4, 'define', 'x', 'maybe', ''], ['02', 1, 'hook', 'x', 'weak', '']]);
  assert.deepEqual(readLabels(csv), { '01:1': true, '01:2': false, '02:1': true });
  assert.throws(() => readLabels('a,b\n1,2'), /needs the columns/);
});

test('kappa: 1 for perfect agreement, 0 for chance, negative for worse than chance, and a reviewer that always says fine earns nothing', () => {
  assert.equal(cohensKappa([true, false, true, false], [true, false, true, false]), 1);
  assert.equal(cohensKappa([true, true, false, false], [true, false, true, false]), 0);
  assert.ok(cohensKappa([true, false, true, false], [false, true, false, true]) < 0);
  // 8 of 10 scenes are fine; a reviewer that flags nothing agrees on 80% but kappa is 0
  const human = [true, true, ...Array(8).fill(false)];
  assert.equal(cohensKappa(Array(10).fill(false), human), 0);
  assert.equal(cohensKappa([], []), null); assert.equal(cohensKappa([true], [true, false]), null);
  assert.equal(cohensKappa([false, false], [false, false]), 1, 'all agree there is nothing weak');
});

test('a reviewer against the human: caught, false alarms, agreement, and only the scenes both have', () => {
  const labels = { '01:1': true, '01:2': true, '01:3': false, '01:4': false, '01:5': false, '02:1': true };
  // scores of 2 are weak; 5 are fine. The reviewer catches scene 1, misses scene 2, falsely flags scene 4, and has no row for lesson 02
  const rev = { '01': [row(1, 2), row(2, 5), row(3, 5), row(4, 2), row(5, 5), row(6, 2)] };
  const c = compareWithHuman(rev, labels);
  assert.equal(c.scenes, 5, 'scene 6 has no label; lesson 02 has no reviewer rows');
  assert.deepEqual([c.tp, c.fn, c.fp, c.tn], [1, 1, 1, 2]);
  assert.equal(c.catchRate, 0.5); assert.equal(c.falseAlarm, 1 / 3); assert.equal(c.agree, 0.6);
  assert.ok(c.kappa > 0 && c.kappa < 0.5);
  assert.deepEqual(compareWithHuman({}, labels), { scenes: 0, humanWeak: 0, flagged: 0, tp: 0, fp: 0, fn: 0, tn: 0, agree: null, kappa: null, catchRate: null, falseAlarm: null });
});

test('the reviewers in a bench result: each setting of a judge run, each run of a single reviewer and of a panel', () => {
  const judge = { mode: 'judge', model: 'groq:gpt', settings: ['default', 'low'], lessons: { '01': { default: { ok: true, rows: [row(1, 5)] }, low: { ok: false } } } };
  const names = reviewersIn(judge, 'j').map(r => r.name);
  assert.deepEqual(names, ['j: groq:gpt (default)', 'j: groq:gpt (low)']);
  assert.deepEqual(Object.keys(reviewersIn(judge)[0].rowsByLesson), ['01']);
  assert.deepEqual(Object.keys(reviewersIn(judge)[1].rowsByLesson), [], 'a failed run has no rows');
  const panel = { mode: 'panel', runs: 2, single: 'groq:gpt', panel: ['a', 'b', 'c'], lessons: { '01': { single: [{ ok: true, rows: [row(1, 5)] }, { ok: true, rows: [row(1, 2)] }], panel: [{ ok: true, rows: [row(1, 5)] }, { ok: false }] } } };
  const p = reviewersIn(panel);
  assert.deepEqual(p.map(r => r.name), ['single groq:gpt (run 1)', 'single groq:gpt (run 2)', 'panel of 3 (run 1)', 'panel of 3 (run 2)']);
  assert.deepEqual(Object.keys(p[3].rowsByLesson), []);
  assert.deepEqual(reviewersIn({ mode: 'plan' }), []);
});
