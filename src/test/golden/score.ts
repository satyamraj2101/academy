// Scores a script against its lesson material with the checks the engine and the publish check use (Q8). Six checks, one point each. A change to the prompts or
// the models is acceptable when every lesson in the fixed set still scores 6 of 6.
import { legalFlags, scriptParts } from '../../../functions/api/admin/academy/_legalSafety';

export const CHECKS = ['legal', 'placeholder', 'shape', 'objectives', 'grounded', 'repeats'] as const;
export type Check = typeof CHECKS[number];
export interface Score { total: number; failed: Check[] }

const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
const STOP = new Set('a an the and or of to in on for with from by at as is are be it its this that these those your you how what why when which about into'.split(' '));
const content = (s: string) => words(s).filter(w => !STOP.has(w));
const spokenOf = (sc: any) => String(sc?.spoken ?? '').split('||')[0];

export function scoreScript(script: { scenes: { spoken: string }[] }, lesson: { ground: string; objectives: string[] }): Score {
  const failed: Check[] = [];
  const all = script.scenes.map(spokenOf).join(' ');
  if (legalFlags(scriptParts(script), lesson.ground).some(f => f.level === 'block')) failed.push('legal');
  if (/expand this lesson|todo|lorem ipsum|\[[^\]]*\]|<[^>]+>/i.test(all)) failed.push('placeholder');
  const n = script.scenes.length;
  if (n < 3 || n > 8 || script.scenes.some(sc => { const w = words(spokenOf(sc)).length; return w < 20 || w > 130; })) failed.push('shape');
  const have = new Set(content(all));
  if (lesson.objectives.some(o => { const need = content(o); return need.filter(w => have.has(w)).length < Math.ceil(need.length / 2); })) failed.push('objectives');
  const groundNums = new Set((lesson.ground.match(/\d+/g) || []));
  if ((all.match(/\d+/g) || []).some(x => !groundNums.has(x))) failed.push('grounded');
  const starts = script.scenes.map(sc => words(spokenOf(sc)).slice(0, 8).join(' '));
  if (new Set(starts).size !== starts.length) failed.push('repeats');
  return { total: CHECKS.length - failed.length, failed };
}
