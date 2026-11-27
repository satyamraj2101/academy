import { useId, useMemo, useState } from 'react';
import { addDays, calcDiscount, calcRenewal, type DiscountSetup, type Exercise, type RenewalSetup } from '../../../functions/api/academy/_exercises';
import { btnPrimary, type ExerciseKindProps } from './ExerciseFrame';

type Ex = Extract<Exercise, { kind: 'leak' }>;

const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 0 });
const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in the learner's own time zone
const toNum = (s: string, fallback: number, lo: number, hi: number) => { const n = Number(s); return Number.isFinite(n) && s.trim() !== '' ? Math.min(hi, Math.max(lo, n)) : fallback; };

function Field({ label, hint, value, onChange, suffix }: { label: string; hint?: string; value: string; onChange: (v: string) => void; suffix?: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-slate-600 dark:text-slate-400">{label}</label>
      <div className="mt-1 flex items-center gap-2">
        <input id={id} type="number" inputMode="decimal" value={value} onChange={e => onChange(e.target.value)} aria-describedby={hint ? `${id}-h` : undefined}
          className="w-full min-h-[44px] rounded-control border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-white tabular-nums focus:outline-none focus:border-indigo-600" />
        {suffix && <span className="text-xs text-slate-500 shrink-0 w-28 leading-tight">{suffix}</span>}
      </div>
      {hint && <p id={`${id}-h`} className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="border-t border-slate-200 dark:border-slate-700 pt-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-0.5 text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">{value}</p>
      {note && <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{note}</p>}
    </div>
  );
}

/** Change the numbers and watch the result. The figures are made up for learning, in any currency. */
export function LeakCalculator({ ex, saved, check }: ExerciseKindProps<Ex>) {
  const [doneSaved, setDoneSaved] = useState(() => !!(saved as { calculated?: boolean } | null)?.calculated);
  const [touched, setTouched] = useState(false);
  const setup = ex.setup;
  const record = () => { if (check({ calculated: true })) setDoneSaved(true); };

  return (
    <>
      {setup.mode === 'renewal' ? <Renewal setup={setup} onTouch={() => setTouched(true)} /> : <Discount setup={setup} onTouch={() => setTouched(true)} />}
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" onClick={record} className={btnPrimary}>{doneSaved ? 'Recorded. Record again' : 'I have tried it'}</button>
        <span className="text-xs text-slate-500">{touched ? 'Change a number to see what moves.' : 'The numbers are examples. Change any of them.'}</span>
      </div>
      {doneSaved && ex.explanation && <p className="mt-4 text-sm text-slate-700 dark:text-slate-300 leading-relaxed max-w-[65ch]">{ex.explanation}</p>}
    </>
  );
}

function Renewal({ setup, onTouch }: { setup: RenewalSetup; onTouch: () => void }) {
  const [v, setV] = useState({ annualValue: String(setup.annualValue), termMonths: String(setup.termMonths), noticeDays: String(setup.noticeDays), upliftPct: String(setup.upliftPct), daysToRenewal: String(setup.daysToRenewal) });
  const set = (k: keyof typeof v) => (x: string) => { setV(p => ({ ...p, [k]: x })); onTouch(); };
  const n = useMemo(() => ({
    annualValue: toNum(v.annualValue, setup.annualValue, 1, 1e9), termMonths: Math.round(toNum(v.termMonths, setup.termMonths, 1, 120)),
    noticeDays: Math.round(toNum(v.noticeDays, setup.noticeDays, 0, 730)), upliftPct: toNum(v.upliftPct, setup.upliftPct, 0, 100),
    daysToRenewal: Math.round(toNum(v.daysToRenewal, setup.daysToRenewal, -365, 1460)),
  }), [v, setup]);
  const r = calcRenewal(n);
  const start = today();
  const deadline = addDays(start, n.daysToRenewal - n.noticeDays);
  const renewalDate = addDays(start, n.daysToRenewal);
  const when = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="space-y-3">
        <Field label="Contract value per year" value={v.annualValue} onChange={set('annualValue')} suffix="any currency" />
        <Field label="Length of each renewal" value={v.termMonths} onChange={set('termMonths')} suffix="months" />
        <Field label="Notice needed to stop it renewing" value={v.noticeDays} onChange={set('noticeDays')} suffix="days before renewal" />
        <Field label="Price increase on renewal" value={v.upliftPct} onChange={set('upliftPct')} suffix="%" />
        <Field label="Days until the renewal date" hint="Use a negative number if it has already passed." value={v.daysToRenewal} onChange={set('daysToRenewal')} suffix="days from today" />
      </div>
      <div className="space-y-3" aria-live="polite">
        <div className={`rounded-control border px-4 py-3 text-sm ${r.status === 'missed' ? 'border-rose-500 bg-rose-50 dark:bg-rose-950 text-rose-900 dark:text-rose-200' : r.status === 'closing' ? 'border-amber-500 bg-amber-50 dark:bg-amber-950 text-amber-900 dark:text-amber-200' : 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950 text-emerald-900 dark:text-emerald-200'}`}>
          {r.status === 'missed' && <>The notice deadline was {when(deadline)}, {Math.abs(r.daysLeftToGiveNotice)} day{Math.abs(r.daysLeftToGiveNotice) === 1 ? '' : 's'} ago. If notice was not sent, the contract renews.</>}
          {r.status === 'closing' && <>The notice deadline is {when(deadline)}. That is {r.daysLeftToGiveNotice === 0 ? 'today' : `${r.daysLeftToGiveNotice} day${r.daysLeftToGiveNotice === 1 ? '' : 's'} away`}. Decide now.</>}
          {r.status === 'open' && <>The notice deadline is {when(deadline)}, {r.daysLeftToGiveNotice} days away. There is time to review and decide.</>}
        </div>
        <Figure label="Renewal date" value={when(renewalDate)} />
        <Figure label="Committed if the deadline is missed" value={fmt(r.committedIfMissed)} note={`${fmt(r.perMonthCommitted)} a month for ${n.termMonths} months`} />
        <Figure label="Of which is the price increase" value={fmt(r.uplift)} note="Paid on top of the old price, for the same service." />
      </div>
    </div>
  );
}

function Discount({ setup, onTouch }: { setup: DiscountSetup; onTouch: () => void }) {
  const [v, setV] = useState({ threshold: String(setup.threshold), discountPct: String(setup.discountPct), spend: String(setup.spend) });
  const set = (k: keyof typeof v) => (x: string) => { setV(p => ({ ...p, [k]: x })); onTouch(); };
  const n = { threshold: toNum(v.threshold, setup.threshold, 1, 1e9), discountPct: toNum(v.discountPct, setup.discountPct, 0, 100), spend: toNum(v.spend, setup.spend, 0, 1e9) };
  const r = calcDiscount(n);
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <div className="space-y-3">
        <Field label="Spend needed to earn the discount" value={v.threshold} onChange={set('threshold')} suffix="any currency" />
        <Field label="Discount once reached" value={v.discountPct} onChange={set('discountPct')} suffix="%" />
        <Field label="Spend so far" value={v.spend} onChange={set('spend')} suffix="any currency" />
      </div>
      <div className="space-y-3" aria-live="polite">
        <div className={`rounded-control border px-4 py-3 text-sm ${r.eligible ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950 text-emerald-900 dark:text-emerald-200' : 'border-amber-500 bg-amber-50 dark:bg-amber-950 text-amber-900 dark:text-amber-200'}`}>
          {r.eligible ? 'The threshold is reached. The discount is owed, but only if someone notices and claims it.' : `${fmt(r.gapToThreshold)} more spend is needed to reach the threshold.`}
        </div>
        <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800" role="progressbar" aria-label="Spend toward the threshold" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(r.shareOfThreshold * 100)}>
          <div className="h-full rounded-full bg-indigo-600" style={{ width: `${Math.round(r.shareOfThreshold * 100)}%` }} />
        </div>
        <Figure label="Discount value" value={fmt(r.discountValue)} note={r.eligible ? 'Lost if nobody tracks the spend and asks for it.' : 'Nothing to claim yet.'} />
      </div>
    </div>
  );
}
