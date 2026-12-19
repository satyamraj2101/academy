// The Modal budget guard. Videos are the one thing that costs real money (about $0.94 each of rented GPU and CPU, measured on the 2026-12-19 billing report), so a monthly budget can be set (the Pages
// variable MODAL_BUDGET_USD): approving a script is refused once the videos made this month, plus this one, would go over it. Pure functions, unit-tested.
import { RENDER, renderUsdFor } from './_aiEngine';

export interface Budget { monthlyUsd: number | null; warnPct: number }

/** The budget from the environment. Nothing set (or not a positive number) means no limit. */
export function budgetFrom(env: Record<string, unknown>): Budget {
  const v = Number(env?.MODAL_BUDGET_USD), w = Number(env?.MODAL_BUDGET_WARN_PCT);
  return { monthlyUsd: Number.isFinite(v) && v > 0 ? v : null, warnPct: Number.isFinite(w) && w >= 1 && w <= 100 ? Math.round(w) : 80 };
}

export const estimateUsd = (videos: number) => Math.round(Math.max(0, videos) * RENDER.usd * 100) / 100;

export type BudgetState = 'none' | 'ok' | 'warn' | 'over';

/** Where the month stands: how much of the budget is used, and whether to warn (from warnPct) or stop (at the budget). */
export function budgetState(spentUsd: number, b: Budget): { state: BudgetState; pct: number | null; leftUsd: number | null } {
  if (!b.monthlyUsd) return { state: 'none', pct: null, leftUsd: null };
  const pct = Math.round((spentUsd / b.monthlyUsd) * 100);
  return { state: spentUsd >= b.monthlyUsd ? 'over' : pct >= b.warnPct ? 'warn' : 'ok', pct, leftUsd: Math.max(0, Math.round((b.monthlyUsd - spentUsd) * 100) / 100) };
}

/** Would making `more` more videos go over the budget, counting `videosSoFar` already made this month? With `spentUsd` and `nextUsd` (F4), the
 *  check counts what the videos cost by their length rather than a flat price per video. */
export function wouldExceed(videosSoFar: number, more: number, b: Budget, byLength?: { spentUsd: number; nextUsd: number }): boolean {
  if (!b.monthlyUsd) return false;
  if (byLength) return byLength.spentUsd + byLength.nextUsd > b.monthlyUsd + 1e-9;
  return estimateUsd(videosSoFar + more) > b.monthlyUsd + 1e-9;
}
/** What a list of videos cost by their length in minutes (unknown length counts as a normal video). */
export const estimateUsdByLength = (minutes: (number | null | undefined)[]) => Math.round(minutes.reduce<number>((a, m) => a + renderUsdFor(m), 0) * 100) / 100;

export const overBudgetMessage = (videosSoFar: number, b: Budget) =>
  `The monthly Modal budget of $${b.monthlyUsd} would be exceeded (about $${estimateUsd(videosSoFar).toFixed(2)} spent on ${videosSoFar} video${videosSoFar === 1 ? '' : 's'} this month; one video is about $${RENDER.usd}). Raise MODAL_BUDGET_USD to make more.`;

// ---------------------------------------------------------------- true zero spend (C1, C2, C6)
// Spending is zero unless a person has switched paid use on. A budget of 0 in MODAL_BUDGET_USD means "no limit" above, so the zero limit is its own thing: while paid use is
// off, renders are limited to what the free Modal credit covers (MODAL_FREE_CREDIT_USD a month, 150 by default: five accounts at about $30), and a smaller MODAL_BUDGET_USD still wins.
export const DEFAULT_FREE_CREDIT_USD = 150;
export const freeCreditUsd = (env: Record<string, unknown>) => { const v = Number(env?.MODAL_FREE_CREDIT_USD); return Number.isFinite(v) && v > 0 ? v : DEFAULT_FREE_CREDIT_USD; };

export interface EffectiveBudget extends Budget { freeOnly: boolean; freeCreditUsd: number }
export function effectiveBudget(env: Record<string, unknown>, allowPaid: boolean): EffectiveBudget {
  const own = budgetFrom(env), credit = freeCreditUsd(env);
  if (allowPaid) return { ...own, freeOnly: false, freeCreditUsd: credit };
  const cap = own.monthlyUsd ? Math.min(own.monthlyUsd, credit) : credit;
  return { monthlyUsd: cap, warnPct: own.warnPct, freeOnly: true, freeCreditUsd: credit };
}
export const freeCreditMessage = (videosSoFar: number, b: EffectiveBudget) =>
  `Spending is set to zero, so rendering stops when the free Modal credit is used: about $${estimateUsd(videosSoFar).toFixed(2)} of $${b.monthlyUsd} this month on ${videosSoFar} video${videosSoFar === 1 ? '' : 's'}. It resumes when the credit renews, or when a person switches paid use on.`;
