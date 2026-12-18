import { useCallback, useEffect, useState } from 'react';
import { Loader2, Plus, Sparkles, Trash2 } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { toast } from '../../../lib/toast';
import { BTN_PRIMARY, BTN_QUIET, INPUT } from '../discovery/ui';
import type { ButtonTarget, VideoButton } from '../../../../functions/api/academy/_interactiveVideo';

interface Suggestion { id: string; button: { at: number; seconds: number; label: string; target: ButtonTarget }; reason: string; source: string; proposedBy: string | null }
interface View { videos: { videoId: string; duration: number; buttons: VideoButton[]; suggestions: Suggestion[] }[]; facts: { isPreview: boolean; quizzes: { id: string; title: string }[]; exercises: { id: string }[]; assignments: { id: string; title: string }[]; downloads: string[] } | null; max: number }

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const describeTarget = (t: ButtonTarget) => t.type === 'link' ? `opens ${t.url}` : t.type === 'download' ? `downloads ${t.url.split('/').pop()}` : t.type === 'section' ? `scrolls to ${t.anchor}` : t.type === 'quiz' ? `scrolls to the quiz ${t.quizId}` : 'goes to the course page to enroll (shown only to visitors who have not enrolled)';
const err = (e: unknown) => { const raw = e instanceof Error ? e.message : String(e); try { return String(JSON.parse(raw).error || raw); } catch { return raw.slice(0, 240); } };

/** Timed buttons over one lesson video (B1 to B8). A person places them here; suggestions made from the video's chapters wait for approval. */
export function VideoButtonsPanel({ lessonId, videoId, courseId, onChanged }: { lessonId: string; videoId: string; courseId: string; onChanged: (buttons: VideoButton[]) => void }) {
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState('');
  const [form, setForm] = useState({ at: '', seconds: '8', label: '', type: 'link' as ButtonTarget['type'], value: '' });
  const [links, setLinks] = useState<{ url: string; ok: boolean; note: string }[] | null>(null);
  const v = view?.videos.find(x => x.videoId === videoId);

  const apply = (next: View) => { setView(next); const mine = next.videos.find(x => x.videoId === videoId); if (mine) onChanged(mine.buttons); };
  const load = useCallback(async () => { try { setView(await adminFetch(`/academy/video-buttons?lessonId=${encodeURIComponent(lessonId)}`) as View); } catch (e) { toast.error(err(e)); } }, [lessonId]);
  useEffect(() => { void load(); }, [load]);
  const call = async (name: string, body: unknown) => { setBusy(name); try { const r = await adminFetch('/academy/video-buttons', { method: 'POST', body: JSON.stringify(body) }) as View & { note?: string }; apply(r); if (r.note) toast.success(r.note); return true; } catch (e) { toast.error(err(e)); return false; } finally { setBusy(''); } };

  if (!v) return view ? null : <p className="text-xs text-slate-500">Loading buttons…</p>;
  const target = (): ButtonTarget | null => {
    const x = form.value.trim();
    if (form.type === 'enroll') return { type: 'enroll' };
    if (!x) return null;
    return form.type === 'link' ? { type: 'link', url: x } : form.type === 'download' ? { type: 'download', url: x } : form.type === 'quiz' ? { type: 'quiz', quizId: x } : { type: 'section', anchor: x };
  };
  const add = async () => {
    const t = target(); if (!t) { toast.error('Say where the button leads.'); return; }
    const ok = await call('add', { action: 'set', lessonId, videoId, buttons: [...v.buttons, { at: Number(form.at), seconds: Number(form.seconds), label: form.label, target: t }] });
    if (ok) setForm({ at: '', seconds: '8', label: '', type: 'link', value: '' });
  };
  const checkLinks = async () => { setBusy('links'); try { const r = await adminFetch(`/academy/video-buttons?courseId=${encodeURIComponent(courseId)}&check=links`) as { results: { url: string; ok: boolean; note: string }[] }; setLinks(r.results); } catch (e) { toast.error(err(e)); } finally { setBusy(''); } };
  const f = view?.facts;

  return (
    <section className="rounded-lg border border-slate-200 p-3 space-y-3" aria-label="Buttons over the video">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-medium text-slate-800 flex-1">Buttons over the video</h4>
        <button type="button" className={BTN_QUIET} disabled={!!busy} onClick={() => void call('suggest', { action: 'suggest', lessonId, videoId })}>{busy === 'suggest' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Sparkles className="w-4 h-4" aria-hidden />} Suggest from the chapters</button>
        <button type="button" className={BTN_QUIET} disabled={!!busy} onClick={() => void checkLinks()}>{busy === 'links' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : null} Check the course's links</button>
      </div>
      <p className="text-xs text-slate-500">A button shows over the picture for a few seconds and never pauses the video. Every button is also listed under the video. The enroll button shows only to visitors who have not enrolled.</p>

      {v.suggestions.length > 0 && (
        <ul className="space-y-2" aria-label="Suggested buttons waiting for you">
          {v.suggestions.map(s => (
            <li key={s.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-sm">
              <span className="flex-1 min-w-[14rem]"><strong>{s.button.label}</strong> at {clock(s.button.at)}: {describeTarget(s.button.target)}<span className="block text-xs text-amber-900">{s.reason}{s.source === 'connector' ? ` (suggested by ${s.proposedBy || 'an outside AI'})` : ''}</span></span>
              <button type="button" className={BTN_PRIMARY} disabled={!!busy} onClick={() => void call('approve', { action: 'decide', id: s.id, approve: true })}>Approve</button>
              <button type="button" className={BTN_QUIET} disabled={!!busy} onClick={() => void call('dismiss', { action: 'decide', id: s.id, approve: false })}>Dismiss</button>
            </li>
          ))}
        </ul>
      )}

      {v.buttons.length === 0 ? <p className="text-sm text-slate-500">No buttons yet.</p> : (
        <ul className="divide-y divide-slate-100" aria-label="Buttons on this video">
          {v.buttons.map(b => (
            <li key={b.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <span className="tabular-nums text-slate-500 w-14">{clock(b.at)}</span>
              <span className="flex-1 min-w-[12rem]"><strong>{b.label}</strong> <span className="text-slate-600">({b.seconds} s) {describeTarget(b.target)}</span>{b.late && <span className="block text-xs text-rose-700">After the end of the video. Move or remove it.</span>}</span>
              <button type="button" className="p-2 text-slate-500 hover:text-rose-700" aria-label={`Remove the button ${b.label}`} disabled={!!busy} onClick={() => void call('remove', { action: 'set', lessonId, videoId, buttons: v.buttons.filter(x => x.id !== b.id) })}><Trash2 className="w-4 h-4" aria-hidden /></button>
            </li>
          ))}
        </ul>
      )}

      {v.buttons.length < (view?.max || 12) && (
        <div className="grid sm:grid-cols-[5rem_5rem_1fr_9rem_1fr_auto] gap-2 items-end">
          <label className="text-xs text-slate-600">Second<input className={INPUT} inputMode="numeric" value={form.at} onChange={e => setForm({ ...form, at: e.target.value })} placeholder={`0 to ${Math.floor(v.duration)}`} /></label>
          <label className="text-xs text-slate-600">Stays (s)<input className={INPUT} inputMode="numeric" value={form.seconds} onChange={e => setForm({ ...form, seconds: e.target.value })} /></label>
          <label className="text-xs text-slate-600">Label<input className={INPUT} maxLength={40} value={form.label} onChange={e => setForm({ ...form, label: e.target.value })} placeholder="Open the clause" /></label>
          <label className="text-xs text-slate-600">Leads to
            <select className={INPUT} value={form.type} onChange={e => setForm({ ...form, type: e.target.value as ButtonTarget['type'], value: '' })}>
              <option value="link">A web link</option><option value="download">A file to download</option><option value="section">A part of the lesson</option><option value="quiz">A quiz</option><option value="enroll">The enroll page</option>
            </select>
          </label>
          {form.type === 'enroll' ? <span className="text-xs text-slate-500 pb-2">No more to fill in.</span> : form.type === 'quiz' && f?.quizzes.length ? (
            <label className="text-xs text-slate-600">Quiz<select className={INPUT} value={form.value} onChange={e => setForm({ ...form, value: e.target.value })}><option value="">Choose</option>{f.quizzes.map(q => <option key={q.id} value={q.id}>{q.title || q.id}</option>)}</select></label>
          ) : form.type === 'section' && f ? (
            <label className="text-xs text-slate-600">Part<select className={INPUT} value={form.value} onChange={e => setForm({ ...form, value: e.target.value })}><option value="">Choose</option>{f.exercises.map(x => <option key={x.id} value={`ex-${x.id}`}>An exercise</option>)}{f.assignments.map(a => <option key={a.id} value={`asn-${a.id}`}>{a.title || 'An assignment'}</option>)}</select></label>
          ) : (
            <label className="text-xs text-slate-600">{form.type === 'download' ? 'File address' : 'Address'}<input className={INPUT} value={form.value} onChange={e => setForm({ ...form, value: e.target.value })} placeholder={form.type === 'download' ? '/api/assets/…' : 'https://…'} /></label>
          )}
          <button type="button" className={BTN_PRIMARY} disabled={!!busy || !form.label.trim() || form.at === ''} onClick={() => void add()}><Plus className="w-4 h-4" aria-hidden /> Add</button>
        </div>
      )}
      {links && (links.length === 0 ? <p className="text-sm text-slate-600" role="status">The course has no outside links on its buttons.</p> : (
        <ul className="text-sm space-y-1" aria-label="Link check">{links.map(l => <li key={l.url} className={l.ok ? 'text-emerald-800' : 'text-rose-700'}>{l.ok ? 'Opens' : 'Broken'}: {l.url}{l.note ? ` (${l.note})` : ''}</li>)}</ul>
      ))}
    </section>
  );
}
