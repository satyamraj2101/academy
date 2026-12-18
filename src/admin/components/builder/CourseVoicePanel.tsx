import { useEffect, useMemo, useState } from 'react';
import { Lock, Plus, Trash2 } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { applyPronunciations, cleanPronunciations, MAX_ENTRIES, type Pronunciation } from '../../../../functions/api/admin/academy/_videoVoice';

interface VoiceView {
  pronunciations: Pronunciation[]; voice: string; style: string; locked: boolean; lockedAt: string | null;
  voices: { id: string; label: string }[]; styles: { id: string; label: string }[];
}

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/** X1, X2: the course's narrator voice and look (locked once a script is approved for a video) and its pronunciation list. */
export function CourseVoicePanel({ courseId }: { courseId: string }) {
  const [v, setV] = useState<VoiceView | null>(null);
  const [rows, setRows] = useState<Pronunciation[]>([]);
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [trial, setTrial] = useState('');

  useEffect(() => {
    let live = true;
    adminFetch(`/academy/video-voice?courseId=${encodeURIComponent(courseId)}`)
      .then((r: any) => { if (!live) return; setV(r); setRows(r.pronunciations || []); setSaved(JSON.stringify(r.pronunciations || [])); })
      .catch((e: any) => live && setError(e?.message || 'Could not load the voice settings'));
    return () => { live = false; };
  }, [courseId]);

  const check = useMemo(() => cleanPronunciations(rows), [rows]);
  const dirty = JSON.stringify(check.ok ? check.list : rows) !== saved;
  const heard = useMemo(() => (trial && check.ok ? applyPronunciations(trial, check.list) : ''), [trial, check]);

  const post = async (body: Record<string, unknown>) => {
    setBusy(true); setError('');
    try {
      const r: any = await adminFetch('/academy/video-voice', { method: 'POST', body: JSON.stringify({ courseId, ...body }) });
      setV(r); setRows(r.pronunciations || []); setSaved(JSON.stringify(r.pronunciations || []));
    } catch (e: any) { setError(e?.message || 'Could not save'); } finally { setBusy(false); }
  };
  const setRow = (i: number, k: keyof Pronunciation, val: string) => setRows(rs => rs.map((r, j) => (j === i ? { ...r, [k]: val } : r)));

  if (!v) return <div className="p-6 text-sm text-slate-600">{error || 'Loading…'}</div>;
  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6 space-y-6">
      <section aria-labelledby="cv-look" className="space-y-3">
        <h2 id="cv-look" className="text-base font-semibold text-slate-900">Narrator and look</h2>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="text-sm text-slate-700">Narrator voice
            <select value={v.voice} disabled={v.locked || busy} onChange={e => post({ voice: e.target.value })} className="mt-1 block w-full min-h-[44px] rounded-lg border border-slate-300 px-3 bg-white disabled:bg-slate-100">
              {v.voices.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
          <label className="text-sm text-slate-700">Visual style
            <select value={v.style} disabled={v.locked || busy} onChange={e => post({ style: e.target.value })} className="mt-1 block w-full min-h-[44px] rounded-lg border border-slate-300 px-3 bg-white disabled:bg-slate-100">
              {v.styles.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
        </div>
        <p className="text-xs text-slate-600 flex items-start gap-1.5">
          {v.locked
            ? <><Lock className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" /> Locked on {day(v.lockedAt)}, when the first script of this course was approved for a video, so every video of the course matches.</>
            : 'These lock when the first script of this course is approved for a video, so videos made weeks apart still match.'}
        </p>
      </section>

      <section aria-labelledby="cv-words" className="space-y-3">
        <h2 id="cv-words" className="text-base font-semibold text-slate-900">Pronunciation list</h2>
        <p className="text-sm text-slate-600">How the narrator says vendor names and CLM terms. Only the voice changes: captions and the screen keep the written word. Each new voice-over uses the list.</p>
        {rows.length > 0 && (
          <div className="space-y-2">
            {rows.map((r, i) => (
              <div key={i} className="flex flex-wrap sm:flex-nowrap gap-2 items-center">
                <input aria-label={`Written word ${i + 1}`} value={r.written} onChange={e => setRow(i, 'written', e.target.value)} placeholder="Written, e.g. Icertis" className="flex-1 min-w-[10rem] min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
                <input aria-label={`Say it as ${i + 1}`} value={r.say} onChange={e => setRow(i, 'say', e.target.value)} placeholder="Say it as, e.g. eye sir tis" className="flex-1 min-w-[10rem] min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
                <button type="button" onClick={() => setRows(rs => rs.filter((_, j) => j !== i))} aria-label={`Remove ${r.written || `row ${i + 1}`}`} className="min-h-[44px] px-3 text-slate-500 hover:text-red-700"><Trash2 className="w-4 h-4" /></button>
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={rows.length >= MAX_ENTRIES} onClick={() => setRows(rs => [...rs, { written: '', say: '' }])} className="min-h-[44px] inline-flex items-center gap-2 px-4 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"><Plus className="w-4 h-4" aria-hidden="true" /> Add a word</button>
          <button type="button" disabled={!dirty || !check.ok || busy} onClick={() => check.ok && post({ pronunciations: check.list })} className="min-h-[44px] px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-50">{busy ? 'Saving…' : 'Save the list'}</button>
        </div>
        {'error' in check && <p role="alert" className="text-sm text-red-700">{check.error}</p>}
        <label className="block text-sm text-slate-700">Try a sentence
          <input value={trial} onChange={e => setTrial(e.target.value)} placeholder="Icertis and SAP Ariba store the contract." className="mt-1 block w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm" />
        </label>
        {heard && <p className="text-sm text-slate-700" aria-live="polite">The narrator says: <span className="font-medium">{heard}</span></p>}
      </section>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
  );
}
