import { useId, useState } from 'react';
import { Info } from 'lucide-react';
import { FIELD_INFO, GUIDE, type FieldKey } from './courseWizardInfo';

/**
 * A small info button that opens a plain explanation under the field it belongs to.
 * It opens on click or keyboard, not on hover, so it works on touch screens and for screen readers.
 */
export function InfoTip({ field }: { field: FieldKey }) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  const info = FIELD_INFO[field];
  return (
    <span className="inline-block align-middle">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        aria-label={`About ${info.title.toLowerCase()}`}
        onClick={() => setOpen(o => !o)}
        onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}
        className="ml-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
      >
        <Info className="h-4 w-4" strokeWidth={1.5} aria-hidden />
      </button>
      {open && (
        <span id={panel} role="note" className="mt-2 block rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600 font-normal">
          <span className="block font-medium text-slate-800">{info.title}</span>
          <span className="block mt-1">{info.what}</span>
          {info.effect && <span className="block mt-1"><span className="text-slate-500">What it changes: </span>{info.effect}</span>}
          {info.example && <span className="block mt-1"><span className="text-slate-500">Example: </span>{info.example}</span>}
          {info.tip && <span className="block mt-1"><span className="text-slate-500">Tip: </span>{info.tip}</span>}
        </span>
      )}
    </span>
  );
}

/** Every feature of course creation, one line each, opened on request. */
export function WizardGuide({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const panel = useId();
  return (
    <section aria-label="What the wizard can do" className="rounded-xl border border-slate-200 bg-white">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen(o => !o)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left min-h-[44px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600 rounded-xl"
      >
        <span>
          <span className="block text-sm font-medium text-slate-900">Everything this wizard can do</span>
          <span className="block text-xs text-slate-500">{GUIDE.length} features, from the brief to publishing</span>
        </span>
        <span className="text-xs text-slate-500 shrink-0">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <ol id={panel} className="divide-y divide-slate-100 border-t border-slate-100">
          {GUIDE.map((g, i) => (
            <li key={g.id} className="flex gap-3 px-4 py-3">
              <span className="w-5 shrink-0 text-xs font-mono text-slate-400 pt-0.5 tabular-nums">{i + 1}</span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900">{g.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{g.body}</p>
                <p className="mt-1 text-xs text-slate-400">{g.where}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
