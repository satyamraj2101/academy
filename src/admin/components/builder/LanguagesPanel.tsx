import { ModalAccountSelect } from './ModalAccountSelect';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Languages, Loader2, Mic, Trash2 } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { toast } from '../../../lib/toast';
import { LANGS, cleanLocale, langOf } from '../../../../functions/api/admin/academy/_locales';
import { errorText, post, stamp } from './videoWorkflowApi';

interface LocaleRow { id: string; locale: string; label: string; status: 'writing' | 'review' | 'rendering' | 'published' | 'failed'; stale: boolean; error?: string | null; note?: string | null; updated_at?: string; audio_src?: string | null; lang: { name: string; voice: boolean; rtl?: boolean } }
interface SceneRow { id: string; seconds: number; source: string; quiz: boolean; budget: number; text: string }
interface Detail extends LocaleRow { scenes: SceneRow[]; check: { problems: string[]; missing: string[]; over: { id: string; chars: number; budget: number }[] }; review?: { flagged?: { id: string; why: string }[] } | null; lang: LocaleRow['lang'] & { cps: number } }

const STATUS: Record<LocaleRow['status'], { label: string; tone: string }> = {
  writing: { label: 'Translating', tone: 'bg-sky-100 text-sky-900' }, review: { label: 'Ready for your review', tone: 'bg-amber-100 text-amber-900' },
  rendering: { label: 'Making the voice', tone: 'bg-sky-100 text-sky-900' }, published: { label: 'Live', tone: 'bg-emerald-100 text-emerald-900' }, failed: { label: 'Needs attention', tone: 'bg-rose-100 text-rose-900' },
};
const BOX = 'w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-indigo-600';

/** The other languages of one lesson video: add one, read and change the translation, then make the voice and captions. The picture is never made again. */
export function LanguagesPanel({ lessonId }: { lessonId: string }) {
  const [rows, setRows] = useState<LocaleRow[] | null>(null);
  const [error, setError] = useState('');
  const [pick, setPick] = useState('');
  const [custom, setCustom] = useState({ code: '', label: '' });
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { const r = await adminFetch(`/academy/video-locales?lessonId=${encodeURIComponent(lessonId)}`) as { locales: LocaleRow[] }; setRows(r.locales); setError(''); }
    catch (e) { setError(errorText(e, 'The languages could not be loaded.')); }
  }, [lessonId]);
  useEffect(() => { void load(); }, [load]);
  const active = !!rows?.some(r => r.status === 'writing' || r.status === 'rendering');
  useEffect(() => { if (!active) return; const t = window.setInterval(() => { void load(); }, 6000); return () => clearInterval(t); }, [active, load]);

  const have = useMemo(() => new Set((rows || []).map(r => r.locale.toLowerCase())), [rows]);
  const choices = LANGS.filter(l => !have.has(l.code));
  const code = pick === '__other' ? cleanLocale(custom.code) : pick;
  const label = pick === '__other' ? custom.label.trim() : '';

  const add = async () => {
    setBusy('add');
    try {
      await post('/academy/video-locales', { action: 'translate', lessonId, locale: code, ...(label ? { label } : {}) });
      toast.success('Translating', 'The text is ready for your review in a few minutes. Nothing is spoken until you approve it.');
      setPick(''); setCustom({ code: '', label: '' }); await load();
    } catch (e: any) { toast.error('Could not start', errorText(e)); } finally { setBusy(''); }
  };
  const again = async (r: LocaleRow) => {
    setBusy(r.id);
    try { await post('/academy/video-locales', { action: 'translate', lessonId, locale: r.locale, label: r.label }); await load(); toast.success('Translating again'); }
    catch (e) { toast.error('Could not start', errorText(e)); } finally { setBusy(''); }
  };
  const remove = async (r: LocaleRow) => {
    if (!window.confirm(`Remove ${r.label} from this video? Learners will no longer be able to choose it. The video and its other languages stay.`)) return;
    setBusy(r.id);
    try { await post('/academy/video-locales', { action: 'remove', id: r.id }); await load(); } catch (e) { toast.error('Could not remove', errorText(e)); } finally { setBusy(''); }
  };

  if (open) return <LocaleReview id={open} onBack={() => { setOpen(null); void load(); }} />;

  return (
    <section aria-labelledby="langs-h" className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
      <div>
        <h4 id="langs-h" className="text-sm font-semibold text-slate-900 flex items-center gap-2"><Languages className="w-4 h-4" aria-hidden="true" /> Other languages</h4>
        <p className="mt-0.5 text-xs text-slate-600">Each language adds a voice and captions that follow this video scene by scene. The picture stays as it is, so the cards on screen stay in English. Learners choose their language in the player.</p>
      </div>
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      {!rows && !error && <p className="text-sm text-slate-500 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Loading</p>}
      {rows && rows.length === 0 && <p className="text-sm text-slate-500">No other language yet.</p>}
      {rows && rows.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {rows.map(r => (
            <li key={r.id} className="p-3 flex flex-wrap items-center gap-x-3 gap-y-2">
              <div className="min-w-0 flex-1 basis-48">
                <p className="text-sm font-medium text-slate-900">{r.label} <span className="font-normal text-slate-500">({r.locale})</span></p>
                <p className="text-xs text-slate-500">{r.lang.voice ? 'Voice and captions' : 'Captions only: there is no voice for this language yet'}{r.updated_at ? ` · ${stamp(r.updated_at)}` : ''}</p>
                {r.status === 'failed' && r.error && <p className="text-xs text-rose-700" role="alert">{r.error}</p>}
                {r.note && <p className="text-xs text-amber-800">{r.note}</p>}
              </div>
              <span className={`text-xs font-medium px-2 py-1 rounded-md ${STATUS[r.status].tone}`}>{STATUS[r.status].label}</span>
              {r.stale && <span className="text-xs font-medium px-2 py-1 rounded-md bg-amber-100 text-amber-900">The English script changed</span>}
              {(r.status === 'writing' || r.status === 'rendering') && <Loader2 className="w-4 h-4 animate-spin text-slate-400" aria-label="Working" />}
              {['review', 'published', 'failed'].includes(r.status) && <button type="button" onClick={() => setOpen(r.id)} className="min-h-[40px] px-3 rounded-lg border border-slate-300 text-sm font-medium text-slate-800 hover:bg-slate-50" aria-label={`Open the ${r.label} text`}>{r.status === 'review' ? 'Review' : 'Open'}</button>}
              {['published', 'failed', 'review'].includes(r.status) && (r.stale || r.status === 'failed') && <button type="button" disabled={busy === r.id} onClick={() => void again(r)} className="min-h-[40px] px-3 text-sm font-medium text-indigo-700 hover:bg-indigo-50 rounded-lg">Translate again</button>}
              {r.status !== 'rendering' && <button type="button" disabled={busy === r.id} onClick={() => void remove(r)} aria-label={`Remove ${r.label}`} className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-slate-100"><Trash2 className="w-4 h-4" aria-hidden="true" /></button>}
            </li>
          ))}
        </ul>
      )}
      <ModalAccountSelect />
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor="lang-pick" className="block text-xs font-medium text-slate-700">Add a language</label>
          <select id="lang-pick" value={pick} onChange={e => setPick(e.target.value)} className={`${BOX} min-w-[14rem]`}>
            <option value="">Choose…</option>
            {choices.map(l => <option key={l.code} value={l.code}>{l.name} ({l.native})</option>)}
            <option value="__other">Another language (captions only)…</option>
          </select>
        </div>
        {pick === '__other' && (
          <>
            <div><label htmlFor="lang-code" className="block text-xs font-medium text-slate-700">Code</label><input id="lang-code" className={`${BOX} w-24`} placeholder="mr" value={custom.code} onChange={e => setCustom(c => ({ ...c, code: e.target.value }))} /></div>
            <div><label htmlFor="lang-name" className="block text-xs font-medium text-slate-700">Name shown to learners</label><input id="lang-name" className={`${BOX} w-44`} placeholder="Marathi" value={custom.label} onChange={e => setCustom(c => ({ ...c, label: e.target.value }))} /></div>
          </>
        )}
        <button type="button" onClick={() => void add()} disabled={!code || busy === 'add' || (pick === '__other' && !label)} className="min-h-[40px] inline-flex items-center gap-2 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-50">
          {busy === 'add' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Languages className="w-4 h-4" aria-hidden="true" />} Translate
        </button>
        {code && <p className="text-xs text-slate-500 basis-full">{langOf(code, label).voice ? `${langOf(code, label).name} gets a voice and captions.` : `There is no voice model for ${label || code} yet. It gets captions only, and a voice can be added later.`}</p>}
      </div>
    </section>
  );
}

/** One language: the English and the translation side by side, scene by scene, with room for each line, then approve to make the voice. */
export function LocaleReview({ id, onBack }: { id: string; onBack: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [text, setText] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<'' | 'save' | 'approve'>('');
  const [over, setOver] = useState<{ id: string; chars: number; budget: number }[] | null>(null);

  const load = useCallback(async () => {
    try { const r = await adminFetch(`/academy/video-locales?id=${encodeURIComponent(id)}`) as Detail; setD(r); setText(Object.fromEntries(r.scenes.map(s => [s.id, s.text]))); }
    catch (e) { setError(errorText(e, 'The language could not be opened.')); }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const changed = d ? d.scenes.filter(s => (text[s.id] ?? '') !== s.text) : [];
  const save = async () => {
    setBusy('save');
    try { await post('/academy/video-locales', { action: 'edit', id, lines: Object.fromEntries(changed.map(s => [s.id, text[s.id]])) }); toast.success('Saved'); await load(); }
    catch (e) { toast.error('Not saved', errorText(e)); } finally { setBusy(''); }
  };
  const approve = async (allowLong = false) => {
    setBusy('approve');
    try {
      if (changed.length) await post('/academy/video-locales', { action: 'edit', id, lines: Object.fromEntries(changed.map(s => [s.id, text[s.id]])) });
      await post('/academy/video-locales', { action: 'approve', id, ...(allowLong ? { allowLong: true } : {}) });
      toast.success('Making the voice', 'The voice and the captions are added to the video in a few minutes.'); onBack();
    } catch (e: any) {
      if (e?.detail?.over) setOver(e.detail.over); else toast.error('Not approved', errorText(e));
    } finally { setBusy(''); }
  };

  if (error) return <div className="p-4"><button type="button" onClick={onBack} className="text-sm text-indigo-700">Back</button><p className="mt-2 text-sm text-rose-700" role="alert">{error}</p></div>;
  if (!d) return <div className="p-8 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-slate-400" aria-label="Loading" /></div>;
  const flagged = new Map((d.review?.flagged || []).map(f => [f.id, f.why]));
  const editable = ['review', 'published', 'failed'].includes(d.status);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 min-h-[36px] text-sm text-slate-600 hover:text-slate-900"><ArrowLeft className="w-4 h-4" aria-hidden="true" /> Languages</button>
        <h4 className="text-sm font-semibold text-slate-900">{d.label} <span className="font-normal text-slate-500">· {STATUS[d.status].label}</span></h4>
      </div>
      {d.status === 'failed' && d.error && <p role="alert" className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-sm text-rose-900">{d.error}</p>}
      {d.stale && <p role="status" className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-sm text-amber-900">The English script changed after this was translated. Check each scene, or go back and translate again.</p>}
      {!d.lang.voice && <p role="status" className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700">There is no voice for this language yet, so approving adds captions only.</p>}
      <ol className="space-y-3">
        {d.scenes.map((s, i) => {
          const n = (text[s.id] ?? '').length, tooLong = s.budget > 0 && n > s.budget * 1.15;
          return (
            <li key={s.id} className={`rounded-xl border bg-white p-3 ${flagged.has(s.id) ? 'border-rose-400' : 'border-slate-200'}`}>
              <p className="text-xs text-slate-500 tabular-nums">Scene {i + 1} · {s.seconds} seconds{s.quiz ? ' · question' : ''}</p>
              <p className="mt-1 text-sm text-slate-700 whitespace-pre-line">{s.source || <span className="text-slate-400">Nothing is said here.</span>}</p>
              {s.source && (
                <div className="mt-2">
                  <div className="flex items-baseline justify-between"><label htmlFor={`lt-${s.id}`} className="text-xs font-medium text-slate-700">{d.label}</label><span className={`text-xs tabular-nums ${tooLong ? 'text-rose-700' : 'text-slate-500'}`}>{n} of about {s.budget}</span></div>
                  <textarea id={`lt-${s.id}`} rows={3} dir={d.lang.rtl ? 'rtl' : 'ltr'} disabled={!editable} className={BOX} value={text[s.id] ?? ''} onChange={e => setText(t => ({ ...t, [s.id]: e.target.value }))} />
                  {tooLong && <p className="mt-1 text-xs text-rose-700">This is longer than the scene allows. The voice would have to rush; shorten it.</p>}
                  {flagged.has(s.id) && <p className="mt-1 text-xs text-rose-700" role="alert">{flagged.get(s.id)}</p>}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {over && (
        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 space-y-2">
          <p>{over.length} line{over.length === 1 ? ' is' : 's are'} longer than their scene: {over.map(o => `${o.id} (${o.chars} of about ${o.budget})`).join(', ')}.</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setOver(null)} className="min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-sm">Shorten them</button>
            <button type="button" onClick={() => { setOver(null); void approve(true); }} className="min-h-[40px] px-3 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-sm font-medium">Make the voice anyway</button>
          </div>
        </div>
      )}
      {editable && (
        <div className="flex flex-wrap items-center gap-2 justify-end border-t border-slate-200 pt-3">
          <p className="mr-auto text-sm text-slate-600 tabular-nums" aria-live="polite">{changed.length ? `${changed.length} scene${changed.length === 1 ? '' : 's'} changed` : 'No changes'}</p>
          <button type="button" onClick={() => void save()} disabled={!changed.length || !!busy} className="min-h-[44px] px-4 rounded-lg border border-slate-300 text-sm font-medium text-slate-800 disabled:opacity-50">{busy === 'save' ? 'Saving…' : 'Save changes'}</button>
          <button type="button" onClick={() => void approve()} disabled={!!busy} className="min-h-[44px] inline-flex items-center gap-2 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium disabled:opacity-50">
            {busy === 'approve' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Mic className="w-4 h-4" aria-hidden="true" />} {d.lang.voice ? 'Approve and make the voice' : 'Approve and add the captions'}
          </button>
        </div>
      )}
    </div>
  );
}
