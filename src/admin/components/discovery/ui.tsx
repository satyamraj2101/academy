import { useEffect, useId, useState } from 'react';
import { parseList } from '../../../../functions/api/admin/academy/_discovery';

export const INPUT = 'w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-base sm:text-sm text-slate-800 focus:outline-none focus:border-indigo-500';
export const CARD = 'bg-white rounded-xl border border-slate-200 shadow-sm p-4 sm:p-5';
export const BTN = 'inline-flex items-center justify-center gap-2 min-h-[40px] px-4 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600';
export const BTN_PRIMARY = `${BTN} bg-indigo-600 hover:bg-indigo-700 text-white`;
export const BTN_QUIET = `${BTN} border border-slate-200 bg-white hover:bg-slate-50 text-slate-700`;

/** A label, a line of help, and the control. The help is always visible: nothing here depends on hovering. */
export function Field({ label, help, children, htmlFor }: { label: string; help?: string; children: React.ReactNode; htmlFor?: string }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="block text-xs font-medium text-slate-600">{label}</label>
      {help && <p className="mt-0.5 mb-1.5 text-xs text-slate-500">{help}</p>}
      {!help && <div className="mb-1.5" />}
      {children}
    </div>
  );
}

/** One idea per line in a text box, kept as a list. The box keeps what is typed, even a blank line in the middle. */
export function LinesField({ label, help, value, onChange, rows = 4, placeholder }: { label: string; help?: string; value: string[]; onChange: (v: string[]) => void; rows?: number; placeholder?: string }) {
  const id = useId();
  const [text, setText] = useState(value.join('\n'));
  useEffect(() => { if (JSON.stringify(parseList(text)) !== JSON.stringify(value)) setText(value.join('\n')); /* the list changed from outside, e.g. the agent */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <Field label={label} help={help ?? 'One per line.'} htmlFor={id}>
      <textarea id={id} rows={rows} value={text} placeholder={placeholder} className={INPUT}
        onChange={e => { setText(e.target.value); onChange(parseList(e.target.value)); }} />
    </Field>
  );
}

export function Meter({ value, label }: { value: number; label: string }) {
  const tone = value >= 80 ? 'bg-emerald-500' : value >= 60 ? 'bg-indigo-500' : 'bg-slate-400';
  return (
    <div className="h-1.5 rounded-full bg-slate-100" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}>
      <div className={`h-full rounded-full transition-all ${tone}`} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export const Chip = ({ children, tone = 'slate' }: { children: React.ReactNode; tone?: 'slate' | 'green' | 'amber' | 'red' }) => (
  <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs ${tone === 'green' ? 'border-emerald-200 text-emerald-700 bg-emerald-50' : tone === 'amber' ? 'border-amber-200 text-amber-800 bg-amber-50' : tone === 'red' ? 'border-rose-200 text-rose-700 bg-rose-50' : 'border-slate-200 text-slate-600 bg-slate-50'}`}>{children}</span>
);
