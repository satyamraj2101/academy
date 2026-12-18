// Google Colab batches (spec C6 to C8). Pure rules, unit-tested; ai-jobs/colab.ts applies them.
import { COLAB_ACCOUNT, COLAB_JOB_TYPES } from './_videoEdit';

export { COLAB_ACCOUNT, COLAB_JOB_TYPES };

/** After this long without the notebook being opened, the waiting list says so, so a batch is not forgotten. */
export const COLAB_STALE_HOURS = 24;
/** At most this many jobs are moved to Modal by one press. */
export const MAX_MOVE = 200;

export interface ColabWaiting { waiting: number; running: number; oldest: string | null; byType: Record<string, number> }

/** A plain sentence about the jobs waiting for Colab, or null when there are none. `stale` is true when the oldest waited a day or more. */
export function colabNote(w: ColabWaiting, now = Date.now()): { text: string; stale: boolean } | null {
  if (!w.waiting && !w.running) return null;
  const hours = w.oldest ? Math.max(0, (now - Date.parse(w.oldest)) / 3600_000) : 0;
  const stale = !!w.waiting && hours >= COLAB_STALE_HOURS;
  const parts: string[] = [];
  if (w.waiting) parts.push(`${w.waiting} job${w.waiting === 1 ? '' : 's'} waiting for the Colab notebook`);
  if (w.running) parts.push(`${w.running} running in Colab now`);
  let text = parts.join(', ') + '.';
  if (stale) text += ` The oldest has waited ${Math.floor(hours / 24)} day${Math.floor(hours / 24) === 1 ? '' : 's'}: open the notebook, or move them to Modal.`;
  return { text, stale };
}

/** Which job ids a "move to Modal" request names: none means every queued Colab job. Anything that is not an id is dropped. */
export function moveIds(raw: unknown): string[] | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter((x): x is string => typeof x === 'string' && /^[\w-]{1,80}$/.test(x)))].slice(0, MAX_MOVE);
}
