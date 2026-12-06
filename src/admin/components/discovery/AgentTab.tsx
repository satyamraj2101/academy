import { useState } from 'react';
import { Check, Loader2, MessageCircleQuestion, ScanSearch, X } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { discoveryApi, parseError, applyOps, LIMITS, newId, type DiscoveryDoc, type Finding, type Question } from './discoveryApi';
import { BTN_PRIMARY, BTN_QUIET, CARD, Chip, INPUT } from './ui';

type Asked = Question & { answer: string };
type Review = { summary: string; findings: Finding[] };

/** What the agent has said so far. Kept by the page, so it is still there after a visit to another tab. */
export function useAgentStore() {
  const [questions, setQuestions] = useState<Asked[]>([]);
  const [review, setReview] = useState<Review | null>(null);
  const [done, setDone] = useState<Record<string, boolean>>({});
  return { questions, setQuestions, review, setReview, done, setDone };
}
export type AgentStore = ReturnType<typeof useAgentStore>;

interface Props { id: string; doc: DiscoveryDoc; update: (fn: (d: DiscoveryDoc) => DiscoveryDoc) => void; flush: () => Promise<boolean>; store: AgentStore }

const SEVERITY = { gap: ['Missing', 'amber'], conflict: ['Conflict', 'red'], order: ['Order', 'amber'], tip: ['Tip', 'slate'] } as const;

/** The discovery agent: it asks what the plan is missing, and checks that everything lines up. It proposes; the creator decides. */
export function AgentTab({ id, update, flush, store }: Props) {
  const [busy, setBusy] = useState<'interview' | 'align' | null>(null);
  const { questions, setQuestions, review, setReview, done, setDone } = store;

  const ask = async (kind: 'interview' | 'align') => {
    setBusy(kind);
    try {
      if (!(await flush())) { toast.error('Your latest changes could not be saved, so the agent would read an old version.'); return; }
      if (kind === 'interview') { const r = await discoveryApi.interview(id); setQuestions(r.questions.map(q => ({ ...q, answer: '' }))); }
      else { setDone({}); setReview(await discoveryApi.align(id)); }
    } catch (e) { toast.error(parseError(e).message); } finally { setBusy(null); }
  };

  const saveAnswers = () => {
    const answered = questions.filter(q => q.answer.trim());
    if (!answered.length) return;
    update(d => ({ ...d, notes: [...d.notes, ...answered.map(q => ({ id: newId('note'), title: q.q.replace(/\?$/, ''), text: q.answer.trim() }))].slice(0, LIMITS.notes) }));
    setQuestions(qs => qs.filter(q => !q.answer.trim()));
    toast.success(`${answered.length} answer${answered.length === 1 ? '' : 's'} saved as notes`);
  };

  const applyFix = (f: Finding) => {
    if (!f.op) return;
    update(d => applyOps(d, [f.op!]).doc);
    setDone(x => ({ ...x, [f.id]: true }));
  };
  const fixable = (review?.findings || []).filter(f => f.op && !done[f.id]);

  return (
    <div className="space-y-5">
      <section className={`${CARD} space-y-3`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-medium text-slate-900">Interview me</h2>
            <p className="text-xs text-slate-500">The agent reads the plan and asks the questions whose answers would help most. Each answer you give becomes a note.</p>
          </div>
          <button type="button" className={BTN_PRIMARY} disabled={!!busy} onClick={() => void ask('interview')}>
            {busy === 'interview' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <MessageCircleQuestion className="w-4 h-4" aria-hidden />} Ask me questions
          </button>
        </div>
        {questions.map((q, i) => (
          <div key={q.q} className="rounded-lg border border-slate-200 p-3 space-y-2">
            <label htmlFor={`q-${i}`} className="block text-sm font-medium text-slate-900">{q.q}</label>
            {q.why && <p className="text-xs text-slate-500">{q.why}</p>}
            <textarea id={`q-${i}`} rows={3} className={INPUT} value={q.answer} onChange={e => setQuestions(qs => qs.map((x, j) => (j === i ? { ...x, answer: e.target.value } : x)))} />
            <button type="button" className="text-xs text-slate-500 underline underline-offset-2 min-h-[32px]" onClick={() => setQuestions(qs => qs.filter((_, j) => j !== i))}>Skip this question</button>
          </div>
        ))}
        {questions.some(q => q.answer.trim()) && <button type="button" className={BTN_PRIMARY} onClick={saveAnswers}>Save answers as notes</button>}
      </section>

      <section className={`${CARD} space-y-3`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-medium text-slate-900">Check that it all lines up</h2>
            <p className="text-xs text-slate-500">The agent looks for gaps, overlaps, wrong order, terms used before they are explained, and a mismatch between audience, level and content. It never invents facts.</p>
          </div>
          <button type="button" className={BTN_PRIMARY} disabled={!!busy} onClick={() => void ask('align')}>
            {busy === 'align' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <ScanSearch className="w-4 h-4" aria-hidden />} Check alignment
          </button>
        </div>
        {review && (
          <div className="space-y-3" aria-live="polite">
            {review.summary && <p className="text-sm text-slate-700">{review.summary}</p>}
            {!review.findings.length && <p className="text-sm text-emerald-700">Nothing to fix.</p>}
            {fixable.length > 1 && <button type="button" className={BTN_QUIET} onClick={() => { update(d => applyOps(d, fixable.map(f => f.op!)).doc); setDone(x => ({ ...x, ...Object.fromEntries(fixable.map(f => [f.id, true])) })); }}>Apply all {fixable.length} fixes</button>}
            <ul className="space-y-2">
              {review.findings.map(f => {
                const applied = done[f.id], [label, tone] = SEVERITY[f.severity];
                return (
                  <li key={f.id} className={`rounded-lg border border-slate-200 p-3 space-y-2 ${applied ? 'opacity-60' : ''}`}>
                    <div className="flex items-start gap-2"><Chip tone={tone}>{label}</Chip><p className="text-sm text-slate-800 min-w-0">{f.text}</p></div>
                    {f.op && (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2">
                        <p className="text-xs text-slate-600 flex-1 min-w-0">{f.label}</p>
                        {applied ? <span className="inline-flex items-center gap-1 text-xs text-emerald-700"><Check className="w-3.5 h-3.5" aria-hidden /> Applied</span>
                          : <button type="button" className={BTN_QUIET} onClick={() => applyFix(f)}>Apply</button>}
                        {!applied && <button type="button" aria-label={`Dismiss: ${f.text.slice(0, 40)}`} className="p-2 rounded-lg text-slate-400 hover:bg-white" onClick={() => setReview(r => r && { ...r, findings: r.findings.filter(x => x.id !== f.id) })}><X className="w-4 h-4" aria-hidden /></button>}
                      </div>
                    )}
                    {!f.op && <p className="text-xs text-slate-500">This needs your answer. Add it as a note or in the outline.</p>}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
