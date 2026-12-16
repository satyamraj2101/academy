import { adminFetch } from '../../hooks/useD1Query';
import { useCallback, useEffect, useState } from 'react';
import { Check, ExternalLink, Loader2, RefreshCw, Send, Sparkles } from 'lucide-react';
import { toast } from '../../../lib/toast';
import { errorText, publishApi, type AssetPiece, type AssetState, type PublishState } from '../publish/publishApi';

const CARD = 'bg-white rounded-xl border border-slate-200 shadow-sm p-4 sm:p-5';
const BTN = 'inline-flex items-center justify-center gap-2 min-h-[40px] px-4 rounded-lg text-sm font-medium disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600';
const PRIMARY = `${BTN} bg-indigo-600 hover:bg-indigo-700 text-white`, QUIET = `${BTN} border border-slate-200 bg-white hover:bg-slate-50 text-slate-700`;
const when = (iso?: string | null) => { if (!iso) return ''; const d = new Date(iso); return isNaN(+d) ? '' : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
const KIND_NAME: Record<string, string> = { cover: 'Cover image', share_image: 'Share image', lesson_thumb: 'Lesson thumbnail', description: 'Description', outcomes: 'Learning outcomes', seo_title: 'SEO title', meta_description: 'Meta description', tagline: 'Tagline', tags: 'Tags', instructor_bio: 'Instructor bio' };
const STATUS_TEXT: Record<string, string> = { built: 'Built, not sent', sent: 'Sent, waiting for review on prod', send_failed: 'Sending failed', pending: 'Waiting for review', approved: 'Approved, goes live on its date', live: 'Live', rejected: 'Rejected by prod', superseded: 'Replaced by a newer version', rolled_back: 'Rolled back' };

/** Publish (P1): the ready check, the asset pack, the numbered versions and what prod made of them. Editing stays on dev; prod only reviews (P6). */
export function PublishTab({ courseId }: { courseId: string }) {
  const [st, setSt] = useState<PublishState | null>(null);
  const [assets, setAssets] = useState<AssetState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(async () => {
    try { const [s, a] = await Promise.all([publishApi.state(courseId), publishApi.assets(courseId)]); setSt(s); setAssets(a); setError(''); } catch (e) { setError(errorText(e).message); }
  }, [courseId]);
  useEffect(() => { void load(); }, [load]);

  const run = async (name: string, f: () => Promise<void>) => { setBusy(name); try { await f(); await load(); } catch (e) { toast.error(errorText(e).message); } finally { setBusy(''); } };
  if (error && !st) return <p className="text-sm text-rose-700" role="alert">{error} <button className="underline" onClick={() => void load()}>Try again</button></p>;
  if (!st || !assets) return <div className="flex items-center gap-2 text-sm text-slate-500 py-6"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Checking the course</div>;

  const block = st.findings.filter(f => f.level === 'block'), warn = st.findings.filter(f => f.level === 'warn');
  return (
    <div className="py-6 space-y-5 max-w-4xl">
      <section className={`${CARD} space-y-3`} aria-label="Publish to production">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-lg font-medium text-slate-900 flex-1 min-w-[12rem]">Publish to production</h3>
          <a className={QUIET} href={`/courses/${courseId}`} target="_blank" rel="noreferrer"><ExternalLink className="w-4 h-4" aria-hidden /> Preview as a learner</a>
          <button type="button" className={PRIMARY} disabled={!st.canPublish || !!busy} onClick={() => void run('publish', async () => { const r = await publishApi.publish(courseId); toast.success(`Version ${r.version}: ${STATUS_TEXT[r.status] || r.status}`, r.message); })}>
            {busy === 'publish' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Send className="w-4 h-4" aria-hidden />} Publish version {st.nextVersion}
          </button>
        </div>
        <p className="text-sm text-slate-700" role="status">
          {st.liveVersion ? `Version ${st.liveVersion} is live on prod.` : 'Nothing is live on prod yet.'}{' '}
          {st.versions.length ? (st.changedSinceLast ? 'There are changes not published yet.' : 'Everything is published.') : ''}
          {!st.connected && ' Prod is not connected from this site yet, so a published version is built and kept here until it is.'}
        </p>
        <p className="text-xs text-slate-500">Publish sends a locked copy. Prod reviews the whole course and shows only what changed since the live version. Fixes are made here and published again; prod content is never edited by hand.</p>
        <p className="text-xs text-slate-500">{st.counts.lessons} lessons · {st.counts.quizzes} quizzes · {st.counts.media} files</p>

        {block.length > 0 && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 space-y-2" role="alert">
            <p className="text-sm font-medium text-rose-900">{block.length} thing{block.length === 1 ? '' : 's'} to fix before this can be published</p>
            <ul className="space-y-1 text-sm text-rose-900">{block.map(f => <li key={f.id}>{f.text}{f.lessons.length ? <span className="text-rose-700"> ({f.lessons.join(', ')}{f.lessons.length >= 6 ? ', …' : ''})</span> : null}{f.id === 'no-preview' && <> <button type="button" className="underline font-medium" disabled={!!busy} onClick={() => void run('preview', async () => { const r = await adminFetch('/academy/course-preview', { method: 'POST', body: JSON.stringify({ courseId, action: 'default' }) }) as { note: string }; toast.success(r.note); })}>Use the first lesson with a video</button></>}</li>)}</ul>
          </div>
        )}
        {warn.length > 0 && (
          <details className="rounded-lg border border-amber-200 bg-amber-50 p-3">
            <summary className="text-sm font-medium text-amber-900 cursor-pointer">{warn.length} note{warn.length === 1 ? '' : 's'}: prod can approve past these with a reason</summary>
            <ul className="mt-2 space-y-1 text-sm text-amber-900">{warn.map(f => <li key={f.id}>{f.text}</li>)}</ul>
          </details>
        )}
        {block.length === 0 && !st.changedSinceLast && st.versions.length > 0 && <p className="text-sm text-slate-600">Nothing has changed since version {st.versions[0].version}.</p>}
      </section>

      <AssetPack courseId={courseId} assets={assets} busy={busy} run={run} />

      <section className={`${CARD} space-y-3`} aria-label="Versions">
        <div className="flex items-center gap-2"><h3 className="text-base font-medium text-slate-900 flex-1">Versions</h3>
          <button type="button" className={QUIET} disabled={!!busy || !st.connected} onClick={() => void run('refresh', async () => { const r = await publishApi.refresh(courseId); toast.success(r.refreshed ? `${r.refreshed} version${r.refreshed === 1 ? '' : 's'} updated from prod` : 'Prod has nothing new'); })}><RefreshCw className="w-4 h-4" aria-hidden /> Ask prod</button></div>
        {st.versions.length === 0 ? <p className="text-sm text-slate-500">No version has been published yet.</p> : (
          <ul className="divide-y divide-slate-100">
            {st.versions.map(v => (
              <li key={v.id} className="py-2 text-sm">
                <div className="flex flex-wrap items-baseline gap-x-3"><span className="font-medium text-slate-900">Version {v.version}</span><span className="text-slate-700">{STATUS_TEXT[v.status] || v.status}</span><span className="text-xs text-slate-400">{when(v.created_at)} · {v.created_by}</span></div>
                {v.status === 'rejected' && v.decision_reason && <p className="mt-1 text-sm text-rose-800 bg-rose-50 rounded-lg p-2">Prod sent this back: {v.decision_reason}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function AssetPack({ courseId, assets, busy, run }: { courseId: string; assets: AssetState; busy: string; run: (n: string, f: () => Promise<void>) => Promise<void> }) {
  const [edit, setEdit] = useState<{ kind: string; text: string } | null>(null);
  const by = (k: string) => assets.pieces.find(p => p.kind === k && !p.ref);
  const images = assets.pieces.filter(p => ['cover', 'share_image'].includes(p.kind));
  const texts = ['description', 'outcomes', 'seo_title', 'meta_description', 'tagline', 'tags', 'instructor_bio'].map(k => by(k)).filter(Boolean) as AssetPiece[];
  const draftCount = assets.pieces.filter(p => p.status === 'draft').length;
  const textOf = (p: AssetPiece) => Array.isArray(p.content?.items) ? p.content.items.join('\n') : String(p.content?.text || '');
  const stateChip = (p: AssetPiece) => p.stale ? <span className="text-xs rounded-full bg-amber-100 text-amber-900 px-2 py-0.5">Out of date</span> : p.status === 'approved' ? <span className="text-xs rounded-full bg-emerald-100 text-emerald-900 px-2 py-0.5">Approved</span> : <span className="text-xs rounded-full bg-slate-100 text-slate-700 px-2 py-0.5">Draft</span>;
  return (
    <section className={`${CARD} space-y-4`} aria-label="Asset pack">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1 min-w-[12rem]"><h3 className="text-base font-medium text-slate-900">Asset pack</h3><p className="text-xs text-slate-500">The cover, share image, page text and share text. Drawn from the SpotCLM template and drafted from the plan; nothing counts until you approve it.</p></div>
        <button type="button" className={QUIET} disabled={!!busy} onClick={() => void run('gen', async () => { const r = await publishApi.generate(courseId); toast.success(`${r.drafted} pieces drafted`); })}>{busy === 'gen' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Sparkles className="w-4 h-4" aria-hidden />} {assets.pieces.length ? 'Draw and draft again' : 'Draw and draft'}</button>
        <button type="button" className={PRIMARY} disabled={!!busy || !draftCount} onClick={() => void run('approve', async () => { try { const r = await publishApi.approvePieces(courseId); toast.success(`${r.approved} approved`); } catch (e) { const t = errorText(e); toast.error(t.message, (t.detail.problems || []).join(' ')); } })}><Check className="w-4 h-4" aria-hidden /> Approve {draftCount || ''} piece{draftCount === 1 ? '' : 's'}</button>
      </div>
      {assets.missing.length > 0 && <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg p-2">Publish needs these approved: {assets.missing.join(', ')}.</p>}
      {assets.pieces.length === 0 ? <p className="text-sm text-slate-500">Nothing drafted yet.</p> : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {images.map(p => (
              <figure key={p.id} className="space-y-1">
                <img src={p.content?.url} alt={p.content?.alt || KIND_NAME[p.kind]} className="w-full rounded-lg border border-slate-200 bg-slate-100 aspect-video object-cover" loading="lazy" />
                <figcaption className="flex items-center gap-2 text-xs text-slate-600">{KIND_NAME[p.kind]} {stateChip(p)}{p.problems?.length ? <span className="text-rose-700">{p.problems[0]}</span> : null}</figcaption>
              </figure>
            ))}
          </div>
          <p className="text-xs text-slate-500">{assets.lessonThumbs} of {assets.lessons} lesson thumbnails approved.</p>
          <ul className="space-y-3">
            {texts.map(p => (
              <li key={p.id} className="text-sm space-y-1">
                <div className="flex items-center gap-2"><span className="font-medium text-slate-900">{KIND_NAME[p.kind]}</span> {stateChip(p)}
                  {edit?.kind !== p.kind && <button type="button" className="text-xs underline text-indigo-700" onClick={() => setEdit({ kind: p.kind, text: textOf(p) })}>Edit</button>}</div>
                {edit?.kind === p.kind ? (
                  <div className="space-y-2">
                    <textarea aria-label={`Edit ${KIND_NAME[p.kind]}`} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" rows={p.kind === 'outcomes' || p.kind === 'description' ? 5 : 2} value={edit.text} onChange={e => setEdit({ kind: p.kind, text: e.target.value })} />
                    <div className="flex gap-2">
                      <button type="button" className={PRIMARY} disabled={!!busy} onClick={() => void run('save', async () => { const list = p.kind === 'outcomes' || p.kind === 'tags'; const r = await publishApi.editPiece(courseId, p.kind, list ? { items: edit.text.split('\n').map(x => x.trim()).filter(Boolean) } : { text: edit.text }); if (r.problems.length) toast.error(r.problems[0]); setEdit(null); })}>Save</button>
                      <button type="button" className={QUIET} onClick={() => setEdit(null)}>Cancel</button>
                    </div>
                  </div>
                ) : <p className="text-slate-700 whitespace-pre-wrap">{textOf(p)}</p>}
                {p.problems?.length > 0 && edit?.kind !== p.kind && <p className="text-xs text-rose-700">{p.problems[0]}</p>}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
