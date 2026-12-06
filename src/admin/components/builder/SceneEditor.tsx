import { useMemo } from 'react';
import { applyScriptEdit, LIMITS, MOODS, type SceneEdit } from '../../../../functions/api/admin/academy/_scriptEdit';
import type { Scene } from './videoWorkflowApi';

const BOX = 'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-indigo-600';
const Count = ({ n, max }: { n: number; max: number }) => <span className={`text-xs tabular-nums ${n > max ? 'text-rose-700' : 'text-slate-500'}`}>{n} of {max}</span>;

/**
 * The words of one scene, as plain boxes. Each box shows its limit, and the problems the video maker would find (a cue phrase that is no
 * longer in the narration, a question without three options) are shown as you type, so the save is never refused for a surprise.
 */
export function SceneEditor({ scene, index, edit, onChange }: { scene: Scene & Record<string, any>; index: number; edit: SceneEdit; onChange: (e: SceneEdit) => void }) {
  const merged = { ...scene, ...edit, ...(edit.quiz ? { quiz: { ...scene.quiz, ...edit.quiz } } : {}) } as Record<string, any>;
  const narration: string = merged.narration ?? '';
  const quiz = scene.quiz ? { question: '', options: ['', '', ''], answer: 0, explanation: '', ...scene.quiz, ...edit.quiz } : null;
  const set = (patch: SceneEdit) => onChange({ ...edit, ...patch });
  const problems = useMemo(() => applyScriptEdit({ scenes: [scene] }, null, { scenes: { [scene.id || '']: edit } }).problems, [scene, edit]);
  const id = (k: string) => `se-${index}-${k}`;

  return (
    <div className="mt-2 space-y-3 rounded-lg bg-slate-50 p-3">
      {!quiz && (
        <div>
          <div className="flex items-baseline justify-between"><label htmlFor={id('n')} className="text-xs font-medium text-slate-700">What Soomy says</label><Count n={narration.length} max={LIMITS.narration} /></div>
          <textarea id={id('n')} rows={4} className={BOX} value={narration} onChange={e => set({ narration: e.target.value })} />
        </div>
      )}
      {quiz && (
        <div className="space-y-2">
          <div>
            <div className="flex items-baseline justify-between"><label htmlFor={id('q')} className="text-xs font-medium text-slate-700">Question</label><Count n={quiz.question.length} max={LIMITS.question} /></div>
            <input id={id('q')} className={BOX} value={quiz.question} onChange={e => set({ quiz: { ...quiz, question: e.target.value } })} />
          </div>
          <fieldset>
            <legend className="text-xs font-medium text-slate-700">Answers, with the right one marked</legend>
            {[0, 1, 2].map(k => (
              <div key={k} className="mt-1 flex items-center gap-2">
                <input type="radio" name={id('a')} aria-label={`Option ${k + 1} is the right answer`} checked={quiz.answer === k} onChange={() => set({ quiz: { ...quiz, answer: k } })} />
                <input aria-label={`Option ${k + 1}`} className={BOX} value={quiz.options[k] ?? ''} onChange={e => { const o = [...quiz.options]; o[k] = e.target.value; set({ quiz: { ...quiz, options: o } }); }} />
              </div>
            ))}
          </fieldset>
          <div>
            <div className="flex items-baseline justify-between"><label htmlFor={id('x')} className="text-xs font-medium text-slate-700">Why that answer is right</label><Count n={quiz.explanation.length} max={LIMITS.explanation} /></div>
            <textarea id={id('x')} rows={2} className={BOX} value={quiz.explanation} onChange={e => set({ quiz: { ...quiz, explanation: e.target.value } })} />
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label htmlFor={id('i')} className="text-xs font-medium text-slate-700">Indoo's short line <span className="font-normal text-slate-500">(optional)</span></label>
          <input id={id('i')} className={BOX} value={merged.indoo?.say ?? ''} onChange={e => set({ indoo: e.target.value.trim() ? { say: e.target.value, ...(merged.indoo?.at ? { at: merged.indoo.at } : {}) } : null })} />
          {merged.indoo?.say && <input aria-label="Indoo appears when Soomy says" placeholder="Appears when Soomy says… (a phrase from the narration)" className={`${BOX} mt-1`} value={merged.indoo?.at ?? ''} onChange={e => set({ indoo: { say: merged.indoo.say, ...(e.target.value ? { at: e.target.value } : {}) } })} />}
        </div>
        <div>
          <label htmlFor={id('h')} className="text-xs font-medium text-slate-700">Hint for the Ask Indoo button <span className="font-normal text-slate-500">(optional)</span></label>
          <input id={id('h')} className={BOX} value={merged.hint ?? ''} onChange={e => set({ hint: e.target.value })} />
        </div>
        {scene.card?.type === 'story' && (
          <div className="md:col-span-2">
            <label htmlFor={id('l')} className="text-xs font-medium text-slate-700">What Lily asks</label>
            <input id={id('l')} className={BOX} value={merged.lily?.say ?? ''} onChange={e => set({ lily: e.target.value.trim() ? { ...(merged.lily || {}), say: e.target.value } : null })} />
            {merged.lily?.say && <input aria-label="Lily speaks just before Soomy says" placeholder="Just before Soomy says… (a phrase from the narration)" className={`${BOX} mt-1`} value={merged.lily?.before ?? ''} onChange={e => set({ lily: { ...merged.lily, before: e.target.value } })} />}
          </div>
        )}
        <div>
          <label htmlFor={id('m')} className="text-xs font-medium text-slate-700">How Soomy sounds</label>
          <select id={id('m')} className={BOX} value={merged.mood || 'warm'} onChange={e => set({ mood: e.target.value })}>{MOODS.map(m => <option key={m} value={m}>{m}</option>)}</select>
        </div>
      </div>

      <fieldset>
        <legend className="text-xs font-medium text-slate-700">Key terms shown to the learner <span className="font-normal text-slate-500">(up to 3)</span></legend>
        {[0, 1, 2].map(k => {
          const t = (merged.terms || [])[k] || { term: '', meaning: '' };
          const upd = (patch: Partial<{ term: string; meaning: string }>) => { const all = [0, 1, 2].map(j => (j === k ? { ...t, ...patch } : (merged.terms || [])[j] || { term: '', meaning: '' })); set({ terms: all.filter(x => x.term || x.meaning) }); };
          return (
            <div key={k} className="mt-1 grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2">
              <input aria-label={`Term ${k + 1}`} className={BOX} value={t.term} onChange={e => upd({ term: e.target.value })} />
              <input aria-label={`Meaning of term ${k + 1}`} className={BOX} value={t.meaning} onChange={e => upd({ meaning: e.target.value })} />
            </div>
          );
        })}
      </fieldset>

      {problems.length > 0 && <ul role="alert" className="space-y-0.5 text-xs text-rose-700">{problems.map(p => <li key={p}>{p}</li>)}</ul>}
    </div>
  );
}
