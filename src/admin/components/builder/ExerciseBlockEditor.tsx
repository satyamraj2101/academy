import { useMemo, useRef, useState } from 'react';
import { ArrowDownUp, Calculator, Flag, Link2, Plus, Trash2 } from 'lucide-react';
import { LIMITS, newExercise, parseRedFlag, validateExercise, type ExerciseKind } from '../../../../functions/api/academy/_exercises';
import { ExerciseSection } from '../../../components/exercises/ExerciseSection';
import { KIND_LABEL } from '../../../components/exercises/ExerciseFrame';

type Draft = Record<string, any>;

const KINDS: { kind: ExerciseKind; icon: typeof Flag; blurb: string }[] = [
  { kind: 'order', icon: ArrowDownUp, blurb: 'Learners drag steps into the right order, such as the 8 stages.' },
  { kind: 'redflag', icon: Flag, blurb: 'Learners tap the risky phrases in a clause and see why.' },
  { kind: 'match', icon: Link2, blurb: 'Learners pair situations with answers, such as contract types.' },
  { kind: 'leak', icon: Calculator, blurb: 'A calculator for renewal notice windows or unclaimed discounts.' },
];

const input = 'w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-800 focus:outline-none focus:border-indigo-500';
const label = 'block text-xs font-medium text-slate-500 mb-1';
const small = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium transition-colors disabled:opacity-40';

const parse = (content: string): Draft | null => { try { const v = JSON.parse(content); return v && typeof v === 'object' ? v : null; } catch { return null; } };

export function ExerciseBlockEditor({ value, onChange, lessonId }: { value: string; onChange: (v: string) => void; lessonId: string }) {
  const draft = useMemo(() => (value ? parse(value) : null), [value]);
  const [showPreview, setShowPreview] = useState(false);
  const write = (d: Draft) => onChange(JSON.stringify(d));
  const patch = (p: Draft) => draft && write({ ...draft, ...p });

  if (!draft) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-slate-600">What kind of exercise is this?</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {KINDS.map(({ kind, icon: Icon, blurb }) => (
            <button key={kind} type="button" onClick={() => write(newExercise(kind))} className="text-left rounded-lg border border-slate-200 hover:border-indigo-400 hover:bg-slate-50 p-3 transition-colors">
              <span className="flex items-center gap-2 text-sm font-medium text-slate-900"><Icon className="w-4 h-4 text-slate-500" aria-hidden="true" /> {KIND_LABEL[kind]}</span>
              <span className="mt-1 block text-xs text-slate-500">{blurb}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  const kind = draft.kind as ExerciseKind;
  const check = validateExercise(draft);
  const errors = check.ok ? [] : check.errors;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-slate-800">{KIND_LABEL[kind] ?? 'Exercise'}</p>
        <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
          <input type="checkbox" checked={draft.required === true} onChange={e => patch({ required: e.target.checked })} />
          Learners must finish this to complete the lesson
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className={label}>Title</label><input className={input} maxLength={LIMITS.title} value={draft.title ?? ''} onChange={e => patch({ title: e.target.value })} placeholder="Short name shown above the exercise" /></div>
        <div><label className={label}>Instruction</label><input className={input} maxLength={LIMITS.prompt} value={draft.prompt ?? ''} onChange={e => patch({ prompt: e.target.value })} placeholder="What should the learner do?" /></div>
      </div>

      {kind === 'order' && <OrderFields draft={draft} patch={patch} />}
      {kind === 'redflag' && <RedFlagFields draft={draft} patch={patch} />}
      {kind === 'match' && <MatchFields draft={draft} patch={patch} />}
      {kind === 'leak' && <LeakFields draft={draft} patch={patch} />}

      <div>
        <label className={label}>Explanation shown after the learner gets it right (optional)</label>
        <textarea className={input} rows={3} maxLength={LIMITS.explanation} value={draft.explanation ?? ''} onChange={e => patch({ explanation: e.target.value })} />
      </div>

      {errors.length > 0 ? (
        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <p className="font-medium">Fix before saving the lesson:</p>
          <ul className="mt-1 list-disc pl-5 space-y-0.5">{errors.map(e => <li key={e}>{e}</li>)}</ul>
        </div>
      ) : (
        <div>
          <button type="button" className={small} onClick={() => setShowPreview(s => !s)}>{showPreview ? 'Hide the student preview' : 'Try it as a student'}</button>
          {showPreview && <div className="mt-3"><ExerciseSection content={value} lessonId={lessonId} preview /></div>}
        </div>
      )}
    </div>
  );
}

// ---- per-kind fields ----------------------------------------------------------------------------------------------------
function OrderFields({ draft, patch }: { draft: Draft; patch: (p: Draft) => void }) {
  const items: Draft[] = Array.isArray(draft.items) ? draft.items : [];
  const set = (n: number, p: Draft) => patch({ items: items.map((it, i) => (i === n ? { ...it, ...p } : it)) });
  const swap = (a: number, b: number) => { if (b < 0 || b >= items.length) return; const next = items.slice(); [next[a], next[b]] = [next[b], next[a]]; patch({ items: next }); };
  return (
    <div className="space-y-2">
      <p className={label}>Steps, written in the CORRECT order (learners see them shuffled)</p>
      {items.map((it, n) => (
        <div key={it.id ?? n} className="grid gap-2 sm:grid-cols-[2rem_1fr_1fr_auto] items-start">
          <span className="pt-2 text-center font-mono text-xs text-slate-500">{n + 1}</span>
          <input className={input} maxLength={LIMITS.itemText} value={it.text ?? ''} onChange={e => set(n, { text: e.target.value })} placeholder="Step" aria-label={`Step ${n + 1}`} />
          <input className={input} maxLength={LIMITS.why} value={it.why ?? ''} onChange={e => set(n, { why: e.target.value })} placeholder="Why it comes here (optional)" aria-label={`Why step ${n + 1}`} />
          <span className="flex gap-1">
            <button type="button" className={small} onClick={() => swap(n, n - 1)} disabled={n === 0} aria-label="Move up">↑</button>
            <button type="button" className={small} onClick={() => swap(n, n + 1)} disabled={n === items.length - 1} aria-label="Move down">↓</button>
            <button type="button" className={small} onClick={() => patch({ items: items.filter((_, i) => i !== n) })} disabled={items.length <= 2} aria-label="Remove step"><Trash2 className="w-4 h-4" aria-hidden="true" /></button>
          </span>
        </div>
      ))}
      <button type="button" className={small} disabled={items.length >= LIMITS.orderItems} onClick={() => patch({ items: [...items, { id: `i${Date.now().toString(36)}`, text: '' }] })}><Plus className="w-4 h-4" aria-hidden="true" /> Add a step</button>
    </div>
  );
}

function RedFlagFields({ draft, patch }: { draft: Draft; patch: (p: Draft) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const source: string = draft.source ?? '';
  const parsed = useMemo(() => parseRedFlag(source), [source]);
  const wrap = (risky: boolean) => {
    const el = ref.current; if (!el) return;
    const a = el.selectionStart, b = el.selectionEnd;
    if (a === b) return;
    const sel = source.slice(a, b);
    patch({ source: source.slice(0, a) + (risky ? `{{!${sel}|why this is a problem}}` : `{{${sel}}}`) + source.slice(b) });
  };
  const risky = parsed.chunks.filter(c => c.risky).length;
  return (
    <div className="space-y-2">
      <label className={label}>The clause (write original wording, not text copied from someone else's contract)</label>
      <textarea ref={ref} className={`${input} font-mono`} rows={7} maxLength={LIMITS.redflagSource} value={source} onChange={e => patch({ source: e.target.value })}
        placeholder="The Supplier may change the fees {{!at any time without notice|no notice and no limit on the change}} and the agreement lasts {{twelve months|a clear, fixed term}}." />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={small} onClick={() => wrap(false)}>Make selection a fine phrase</button>
        <button type="button" className={small} onClick={() => wrap(true)}>Make selection a risky phrase</button>
        <span className="text-xs text-slate-500">{parsed.chunks.length} tappable ({risky} risky, {parsed.chunks.length - risky} fine). Select text first, then use a button.</span>
      </div>
      <p className="text-xs text-slate-500">Format: <code>{'{{fine phrase}}'}</code> or <code>{'{{!risky phrase|why it is a problem}}'}</code>. Text outside the braces cannot be tapped.</p>
    </div>
  );
}

function MatchFields({ draft, patch }: { draft: Draft; patch: (p: Draft) => void }) {
  const pairs: Draft[] = Array.isArray(draft.pairs) ? draft.pairs : [];
  const set = (n: number, p: Draft) => patch({ pairs: pairs.map((it, i) => (i === n ? { ...it, ...p } : it)) });
  const distractors: string[] = Array.isArray(draft.distractors) ? draft.distractors : [];
  return (
    <div className="space-y-2">
      <p className={label}>Situations and their correct answers</p>
      {pairs.map((p, n) => (
        <div key={p.id ?? n} className="grid gap-2 sm:grid-cols-[2fr_1fr_2fr_auto] items-start">
          <input className={input} maxLength={LIMITS.itemText} value={p.situation ?? ''} onChange={e => set(n, { situation: e.target.value })} placeholder="Situation" aria-label={`Situation ${n + 1}`} />
          <input className={input} maxLength={80} value={p.answer ?? ''} onChange={e => set(n, { answer: e.target.value })} placeholder="Answer" aria-label={`Answer ${n + 1}`} />
          <input className={input} maxLength={LIMITS.why} value={p.why ?? ''} onChange={e => set(n, { why: e.target.value })} placeholder="Why (optional)" aria-label={`Why ${n + 1}`} />
          <button type="button" className={small} onClick={() => patch({ pairs: pairs.filter((_, i) => i !== n) })} disabled={pairs.length <= 2} aria-label="Remove situation"><Trash2 className="w-4 h-4" aria-hidden="true" /></button>
        </div>
      ))}
      <button type="button" className={small} disabled={pairs.length >= LIMITS.matchPairs} onClick={() => patch({ pairs: [...pairs, { id: `p${Date.now().toString(36)}`, situation: '', answer: '' }] })}><Plus className="w-4 h-4" aria-hidden="true" /> Add a situation</button>
      <div>
        <label className={label}>Extra wrong choices (comma separated, up to {LIMITS.distractors})</label>
        <input className={input} value={distractors.join(', ')} onChange={e => patch({ distractors: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })} placeholder="SOW, SLA" />
      </div>
    </div>
  );
}

function LeakFields({ draft, patch }: { draft: Draft; patch: (p: Draft) => void }) {
  const s: Draft = draft.setup && typeof draft.setup === 'object' ? draft.setup : { mode: 'renewal' };
  const mode = s.mode === 'discount' ? 'discount' : 'renewal';
  const setS = (p: Draft) => patch({ setup: { ...s, ...p } });
  const num = (k: string, lbl: string) => (
    <div key={k}><label className={label}>{lbl}</label><input className={input} type="number" value={s[k] ?? ''} onChange={e => setS({ [k]: e.target.value === '' ? undefined : Number(e.target.value) })} /></div>
  );
  return (
    <div className="space-y-3">
      <div>
        <label className={label}>Which calculator</label>
        <select className={input} value={mode} onChange={e => patch({ setup: e.target.value === 'discount' ? { mode: 'discount', threshold: 100000, discountPct: 5, spend: 90000 } : { mode: 'renewal', annualValue: 120000, termMonths: 12, noticeDays: 90, upliftPct: 5, daysToRenewal: 60 } })}>
          <option value="renewal">Renewal notice window (auto-renewals)</option>
          <option value="discount">Volume discount that may go unclaimed</option>
        </select>
      </div>
      <p className={label}>Starting numbers the learner sees (they can change them)</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {mode === 'renewal'
          ? [num('annualValue', 'Value per year'), num('termMonths', 'Renewal length (months)'), num('noticeDays', 'Notice needed (days)'), num('upliftPct', 'Price increase (%)'), num('daysToRenewal', 'Days until renewal')]
          : [num('threshold', 'Spend needed'), num('discountPct', 'Discount (%)'), num('spend', 'Spend so far')]}
      </div>
    </div>
  );
}
