// The prompt check (Q8), step 2 scored: reads scripts that oracle-runner/src/stage/golden-write.mjs wrote for the fixed test set with the prompts of one checkout,
// and scores each with the set's own scorer. Skipped unless GOLDEN_SCRIPTS names that file, so `npm test` never needs the AI.
//   GOLDEN_SCRIPTS=new.json                         every lesson must score 6 of 6
//   GOLDEN_SCRIPTS=new.json GOLDEN_BASELINE=old.json no lesson may score lower than with the old prompts (the README's "no lesson got worse")
// Quiz scenes are left out (the scorer reads what Soomy says), and each scene's narration is what the scorer calls spoken.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import set from './golden/golden-set.json';
import { scoreScript, CHECKS, type Score } from './golden/score';

type Written = { scenes?: { kind: string; narration: string }[]; minutes?: number; notes?: string[]; error?: string };
const load = (p?: string): Record<string, Written> | null => (p ? JSON.parse(readFileSync(p, 'utf8')).lessons || {} : null);
const fresh = load(process.env.GOLDEN_SCRIPTS), base = load(process.env.GOLDEN_BASELINE);

const score = (w: Written | undefined, l: typeof set.lessons[number]): Score | null =>
  w?.scenes ? scoreScript({ scenes: w.scenes.filter(s => s.kind !== 'quiz').map(s => ({ spoken: s.narration })) }, l) : null;

describe.skipIf(!fresh)('the prompt check on freshly written scripts', () => {
  const rows = set.lessons.map(l => ({ l, now: score(fresh?.[l.id], l), before: base ? score(base[l.id], l) : undefined }));
  it('prints the scores', () => {
    for (const { l, now, before } of rows) {
      const w = fresh?.[l.id];
      const show = (s: Score | null | undefined) => (s ? `${s.total}/${CHECKS.length}${s.failed.length ? ` (${s.failed.join(', ')})` : ''}` : 'not written');
      console.log(`${l.id} ${l.title}: ${show(now)}${base ? `, before ${show(before)}` : ''}${w?.minutes ? `, about ${w.minutes} min` : ''}${w?.error ? ` - ${w.error}` : ''}`);
    }
    expect(rows.length).toBe(set.lessons.length);
  });
  it.each(rows.map(r => [r.l.id, r] as const))('%s is written and scores as it should', (_id, { l, now, before }) => {
    expect(now, `${l.id} was not written: ${fresh?.[l.id]?.error ?? 'missing'}`).not.toBeNull();
    if (base) { if (before) expect(now!.total, `${l.id} got worse: ${now!.failed.join(', ')}`).toBeGreaterThanOrEqual(before.total); }
    else expect(now).toEqual({ total: CHECKS.length, failed: [] });
  });
});
