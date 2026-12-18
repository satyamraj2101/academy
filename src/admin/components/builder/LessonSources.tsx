// Q15, Q16, X6: "Sources" for a lesson. Where its facts and pictures came from, whether each may be used, which vendor screen version a screenshot shows,
// when to look again, and a person's check on every vendor screenshot and logo before publish.
import { useCallback, useEffect, useState } from 'react';
import { BookMarked, Check, Loader2, Trash2, X } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { toast } from '../../../lib/toast';

type Kind = 'source' | 'screenshot' | 'logo' | 'import';
type Permission = 'own' | 'permitted' | 'public' | 'unknown' | 'not_allowed';
export interface SourceRecord { id: string; kind: Kind; ref: string; title: string; origin: string; permission: Permission; vendor: string; screenVersion: string; refreshBy: string | null; note: string; checkedBy: string | null; checkedAt: string | null }
interface Vendor { vendor: string; name: string; currentVersion: string }
interface State { sources: number; unrecorded: string[]; unchecked: number; outdated: number; dueForRefresh: number; notAllowed: number; unknown: number }
interface Data { records: SourceRecord[]; pictures: string[]; vendors: Vendor[]; state: State }

const KIND_NAMES: Record<Kind, string> = { source: 'Source for facts', screenshot: 'Vendor screenshot', logo: 'Logo', import: 'Imported material' };
const PERMISSION_NAMES: Record<Permission, string> = { own: 'Ours', permitted: 'Permission given', public: 'Public, free to use', unknown: 'Not known yet', not_allowed: 'May not be used' };
const blank = (kind: Kind = 'source', ref = ''): Omit<SourceRecord, 'id' | 'checkedBy' | 'checkedAt'> => ({ kind, ref, title: '', origin: '', permission: 'unknown', vendor: '', screenVersion: '', refreshBy: null, note: '' });
const short = (u: string) => (u.length > 48 ? `…${u.slice(-46)}` : u);

export function LessonSources({ lessonId }: { lessonId: string }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Data | null>(null);
  const [form, setForm] = useState<(ReturnType<typeof blank> & { id?: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [vendor, setVendor] = useState({ name: '', currentVersion: '' });

  const load = useCallback(async () => {
    try { setData(await adminFetch(`/academy/lesson-sources?lessonId=${encodeURIComponent(lessonId)}`) as Data); }
    catch (e: any) { toast.error('Could not load the sources', e?.message); setData(null); }
  }, [lessonId]);
  useEffect(() => { if (open) { setData(null); setForm(null); load(); } }, [open, load]);

  const post = async (body: unknown, done?: string) => {
    setBusy(true);
    try { await adminFetch('/academy/lesson-sources', { method: 'POST', body: JSON.stringify(body) }); if (done) toast.success(done); await load(); return true; }
    catch (e: any) { let msg = e?.message || ''; try { msg = JSON.parse(msg).error || msg; } catch { /* plain text */ } toast.error('Not saved', msg); return false; }
    finally { setBusy(false); }
  };
  const save = async () => { if (form && await post({ action: 'save', lessonId, id: form.id, record: form }, 'Saved')) setForm(null); };

  const st = data?.state;
  const issues = st ? st.notAllowed + st.unchecked + st.outdated + st.dueForRefresh + st.unrecorded.length + (st.sources ? 0 : 1) : 0;
  const vendorOf = (r: SourceRecord) => data?.vendors.find(v => v.vendor === r.vendor.trim().toLowerCase());

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="min-h-[40px] inline-flex items-center gap-1.5 px-3 text-sm font-medium text-slate-600 hover:text-slate-900">
        <BookMarked className="w-4 h-4" aria-hidden="true" /> Sources
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-black/40" role="dialog" aria-modal="true" aria-label="Lesson sources">
          <div className="bg-white sm:rounded-xl w-full h-full sm:h-auto sm:max-w-3xl sm:max-h-[85vh] flex flex-col overflow-hidden shadow-lg">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div><h3 className="font-medium text-slate-900">Sources and pictures</h3><p className="text-xs text-slate-500">Where this lesson's facts and pictures came from, and whether they may be used. Vendor screenshots and logos are checked before publish.</p></div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="p-2 text-slate-500 hover:text-slate-800"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {!data && <div className="flex justify-center p-6"><Loader2 className="w-5 h-5 animate-spin text-slate-400" /></div>}
              {data && st && (
                <>
                  <p className={`text-sm ${issues ? 'text-amber-800' : 'text-emerald-700'}`}>
                    {issues ? [
                      st.notAllowed && `${st.notAllowed} may not be used`, st.unchecked && `${st.unchecked} not checked yet`, st.outdated && `${st.outdated} show an old screen`,
                      st.dueForRefresh && `${st.dueForRefresh} past the refresh date`, st.unrecorded.length && `${st.unrecorded.length} picture${st.unrecorded.length === 1 ? '' : 's'} with no record`, !st.sources && 'no source named for the facts',
                    ].filter(Boolean).join(', ') + '.' : 'Every picture has a record, and the facts have a source.'}
                  </p>

                  <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {data.records.length === 0 && <li className="p-4 text-sm text-slate-500">Nothing recorded yet.</li>}
                    {data.records.map(r => {
                      const v = vendorOf(r), old = r.kind === 'screenshot' && v && r.screenVersion && v.currentVersion.toLowerCase() !== r.screenVersion.toLowerCase();
                      return (
                        <li key={r.id} className="p-3 flex flex-wrap items-start gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-slate-900">{r.title || r.origin} <span className="ml-1 text-xs font-normal text-slate-500">{KIND_NAMES[r.kind]}</span></p>
                            <p className="text-xs text-slate-500 break-all">{[r.origin && r.title ? r.origin : '', r.ref && short(r.ref), r.vendor && `${r.vendor} ${r.screenVersion}`, r.refreshBy && `look again by ${r.refreshBy}`].filter(Boolean).join(' · ')}</p>
                            <p className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
                              <span className={`rounded px-1.5 py-0.5 ${r.permission === 'not_allowed' ? 'bg-red-50 text-red-700' : r.permission === 'unknown' ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-600'}`}>{PERMISSION_NAMES[r.permission]}</span>
                              {old && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-700">Current {v!.name} screen is {v!.currentVersion}</span>}
                              {(r.kind === 'screenshot' || r.kind === 'logo') && (r.checkedAt ? <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">Checked by {String(r.checkedBy || '').split('@')[0]}</span> : <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-700">Not checked</span>)}
                            </p>
                          </div>
                          <div className="flex items-center gap-1">
                            {(r.kind === 'screenshot' || r.kind === 'logo') && !r.checkedAt && <button type="button" disabled={busy} onClick={() => post({ action: 'check', id: r.id }, 'Marked as checked')} className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 px-2 py-1 text-xs text-emerald-700 hover:bg-emerald-50"><Check className="w-3.5 h-3.5" /> I checked it</button>}
                            <button type="button" onClick={() => setForm({ ...r })} className="rounded-lg px-2 py-1 text-xs text-slate-600 hover:bg-slate-100">Edit</button>
                            <button type="button" disabled={busy} onClick={() => post({ action: 'delete', id: r.id })} aria-label="Delete record" className="rounded-lg p-1.5 text-slate-400 hover:text-red-600"><Trash2 className="w-3.5 h-3.5" /></button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  {st.unrecorded.length > 0 && (
                    <div className="text-xs text-slate-600">
                      <p className="font-medium text-slate-700">Pictures with no record</p>
                      <ul className="mt-1 space-y-1">{st.unrecorded.map(p => <li key={p} className="flex items-center gap-2"><span className="break-all">{short(p)}</span><button type="button" onClick={() => setForm(blank('screenshot', p))} className="shrink-0 text-indigo-600 hover:underline">Add a record</button></li>)}</ul>
                    </div>
                  )}

                  {form ? (
                    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
                      <div className="grid gap-2 sm:grid-cols-2">
                        <label className="block">What it is<select value={form.kind} onChange={e => setForm({ ...form, kind: e.target.value as Kind })} className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1.5">{(Object.keys(KIND_NAMES) as Kind[]).map(k => <option key={k} value={k}>{KIND_NAMES[k]}</option>)}</select></label>
                        <label className="block">May it be used?<select value={form.permission} onChange={e => setForm({ ...form, permission: e.target.value as Permission })} className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1.5">{(Object.keys(PERMISSION_NAMES) as Permission[]).map(k => <option key={k} value={k}>{PERMISSION_NAMES[k]}</option>)}</select></label>
                        <label className="block">Name<input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="DocuSign admin guide" className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1.5" /></label>
                        <label className="block">Where it came from<input value={form.origin} onChange={e => setForm({ ...form, origin: e.target.value })} placeholder="A link, a file name or a person" className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1.5" /></label>
                        {(form.kind === 'screenshot' || form.kind === 'logo') && <label className="block sm:col-span-2">Picture in the lesson<select value={form.ref} onChange={e => setForm({ ...form, ref: e.target.value })} className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1.5"><option value="">Pick a picture</option>{[...new Set([...data.pictures, form.ref].filter(Boolean))].map(p => <option key={p} value={p}>{short(p)}</option>)}</select></label>}
                        {form.kind === 'screenshot' && <>
                          <label className="block">Vendor<input list="vendor-names" value={form.vendor} onChange={e => setForm({ ...form, vendor: e.target.value })} placeholder="DocuSign" className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1.5" /></label>
                          <label className="block">Screen version shown<input value={form.screenVersion} onChange={e => setForm({ ...form, screenVersion: e.target.value })} placeholder="2026 R2" className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1.5" /></label>
                        </>}
                        <label className="block">Look at it again by<input type="date" value={form.refreshBy || ''} onChange={e => setForm({ ...form, refreshBy: e.target.value || null })} className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1.5" /></label>
                        <label className="block">Note<input value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} className="mt-1 w-full rounded border border-slate-200 bg-white px-2 py-1.5" /></label>
                      </div>
                      <datalist id="vendor-names">{data.vendors.map(v => <option key={v.vendor} value={v.name} />)}</datalist>
                      <div className="flex gap-2"><button type="button" disabled={busy} onClick={save} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-white hover:bg-indigo-700 disabled:opacity-50">Save</button><button type="button" onClick={() => setForm(null)} className="rounded-lg px-3 py-1.5 text-slate-600 hover:bg-slate-100">Cancel</button></div>
                      {form.id && (form.kind === 'screenshot' || form.kind === 'logo') && <p className="text-xs text-slate-500">Changing the picture, vendor, version or permission needs a new check.</p>}
                    </div>
                  ) : (
                    <button type="button" onClick={() => setForm(blank())} className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50">Add a source</button>
                  )}

                  <details className="rounded-lg border border-slate-200 p-3 text-sm">
                    <summary className="cursor-pointer font-medium text-slate-700">Current vendor screen versions</summary>
                    <p className="mt-1 text-xs text-slate-500">Shared by every course. A screenshot of an older version is flagged.</p>
                    <ul className="mt-2 space-y-1">{data.vendors.map(v => <li key={v.vendor} className="flex items-center justify-between text-xs"><span>{v.name}: <b>{v.currentVersion}</b></span><button type="button" onClick={() => post({ action: 'vendor_delete', vendor: v.vendor })} className="text-slate-400 hover:text-red-600">Remove</button></li>)}</ul>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <input aria-label="Vendor name" value={vendor.name} onChange={e => setVendor({ ...vendor, name: e.target.value })} placeholder="Vendor" className="rounded border border-slate-200 px-2 py-1 text-xs" />
                      <input aria-label="Current screen version" value={vendor.currentVersion} onChange={e => setVendor({ ...vendor, currentVersion: e.target.value })} placeholder="Current version" className="rounded border border-slate-200 px-2 py-1 text-xs" />
                      <button type="button" disabled={busy || !vendor.name.trim() || !vendor.currentVersion.trim()} onClick={async () => { if (await post({ action: 'vendor', ...vendor }, 'Vendor version saved')) setVendor({ name: '', currentVersion: '' }); }} className="rounded border border-slate-200 px-2 py-1 text-xs hover:bg-slate-50 disabled:opacity-50">Set</button>
                    </div>
                  </details>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
