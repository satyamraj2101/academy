import { useEffect, useState } from 'react';
import { Plus, Trash2, TriangleAlert, Check } from 'lucide-react';
import { MAX_OPTIONS, MIN_OPTIONS, questionProblems, removeOption, withQuestion, type Question } from '../../../lib/videoQuestions';

const inputCls = 'w-full min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-800 focus:outline-none focus:border-sky-400';

function QuestionCard({ q, n, total, onSave }: { q: Question; n: number; total: number; onSave: (next: Pick<Question, 'question' | 'options' | 'answer' | 'explanation'>) => void }) {
  const [draft, setDraft] = useState({ question: q.question, options: q.options, answer: q.answer, explanation: q.explanation || '' });
  useEffect(() => setDraft({ question: q.question, options: q.options, answer: q.answer, explanation: q.explanation || '' }), [q.question, q.options, q.answer, q.explanation]);
  const problems = questionProblems(draft);
  const changed = JSON.stringify(draft) !== JSON.stringify({ question: q.question, options: q.options, answer: q.answer, explanation: q.explanation || '' });
  const set = (patch: Partial<typeof draft>) => setDraft(d => ({ ...d, ...patch }));
  const mm = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

  return (
    <fieldset className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
      <legend className="px-1 text-xs font-medium text-slate-700">Question {n} of {total} · the video pauses at {mm(q.pauseAt)}</legend>
      <label className="block">
        <span className="text-[11px] font-medium text-slate-500">Question (shown after "Quiz time")</span>
        <textarea rows={2} value={draft.question} maxLength={300} onChange={e => set({ question: e.target.value })} className={`${inputCls} resize-y`} />
      </label>
      <div className="space-y-1.5" role="radiogroup" aria-label={`Options for question ${n}`}>
        <span className="text-[11px] font-medium text-slate-500">Options. Mark the right one.</span>
        {draft.options.map((o, j) => (
          <div key={j} className="flex items-center gap-2">
            <input type="radio" name={`ans-${q.sceneId}`} checked={draft.answer === j} onChange={() => set({ answer: j })} aria-label={`Option ${'ABCDEF'[j]} is the right answer`} className="h-4 w-4 shrink-0 accent-emerald-600" />
            <span className="w-4 shrink-0 font-mono text-xs text-slate-500">{'ABCDEF'[j]}</span>
            <input value={o} maxLength={160} onChange={e => set({ options: draft.options.map((x, k) => (k === j ? e.target.value : x)) })} aria-label={`Option ${'ABCDEF'[j]}`} className={inputCls} />
            <button type="button" disabled={draft.options.length <= MIN_OPTIONS} onClick={() => set(removeOption(draft.options, draft.answer, j))} aria-label={`Remove option ${'ABCDEF'[j]}`} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30"><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
          </div>
        ))}
        {draft.options.length < MAX_OPTIONS && (
          <button type="button" onClick={() => set({ options: [...draft.options, ''] })} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2 text-sm text-sky-700 hover:bg-sky-50"><Plus className="h-4 w-4" aria-hidden="true" />Add an option</button>
        )}
      </div>
      <label className="block">
        <span className="text-[11px] font-medium text-slate-500">Explanation (shown after the learner answers)</span>
        <textarea rows={2} value={draft.explanation} maxLength={300} onChange={e => set({ explanation: e.target.value })} className={`${inputCls} resize-y`} />
      </label>
      {problems.length > 0 && changed && <p className="flex items-start gap-1.5 text-xs text-rose-700" role="alert"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />{problems.join(' ')}</p>}
      <div className="flex items-center gap-2">
        <button type="button" disabled={!changed || problems.length > 0} onClick={() => onSave({ ...draft, explanation: draft.explanation.trim() || null })} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-sky-600 px-4 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-50"><Check className="h-4 w-4" aria-hidden="true" />Save question</button>
        {!changed && <span className="text-xs text-slate-500">No changes.</span>}
      </div>
    </fieldset>
  );
}

/** Edit the questions of an interactive video directly. The video is not made again: it only says "Quiz time" and waits. */
export function VideoQuestionsEditor({ value, onChange }: { value: string; onChange: (json: string) => void }) {
  let questions: Question[] = [];
  try { questions = JSON.parse(value).checkpoints || []; } catch { /* the block above already says the data is unreadable */ }
  if (!questions.length) return null;
  return (
    <div className="space-y-2" aria-label="Edit the video's questions">
      <p className="text-sm font-medium text-slate-800">Questions in the video</p>
      <p className="text-xs text-slate-600">The video itself only says "Quiz time". The question, options and explanation are drawn by the player from here, so you can change them any time without making the video again. A learner's first answer stands; remember to save the lesson after editing.</p>
      {questions.map((q, i) => <QuestionCard key={q.sceneId} q={q} n={i + 1} total={questions.length} onSave={next => onChange(withQuestion(value, q.sceneId, next))} />)}
    </div>
  );
}
