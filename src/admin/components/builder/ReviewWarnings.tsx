import { useState } from 'react';
import { ChevronDown, ChevronRight, TriangleAlert } from 'lucide-react';
import { describeIssue, shotFor, type Issue, type IssueTarget } from './reviewIssues';
import { mmss, type DraftFull, type DraftVideo, type Flag, type Scene } from './videoWorkflowApi';

interface Props {
  draft: DraftFull; scenes: Scene[];
  /** The script can be rewritten by AI (in review, or published). */
  canSend: boolean;
  /** Single scenes can be rewritten (the draft kept its written parts). */
  sceneLevel: boolean;
  /** Set when there are unsent comments or edits that sending now would drop. */
  pending: boolean;
  busy: boolean;
  onPlace: (issue: Issue) => void;
  onSend: (issue: Issue) => void;
  onDismiss: (flag: Flag, dismissed: boolean) => void;
}

const btn = 'min-h-[36px] inline-flex items-center gap-1.5 px-3 rounded-lg text-xs font-medium disabled:opacity-50';

/** The frame of the video at the scene's time, so the problem can be seen without playing the whole video. */
function Frame({ video, scene, n }: { video: DraftVideo | null | undefined; scene: Scene | undefined; n: number }) {
  const shot = video ? shotFor(video.chapters, scene?.id) : null;
  if (!video || !shot) return <p className="text-xs text-slate-500">No screenshot: there is no video of this scene yet. It appears here once the video is made.</p>;
  return (
    <figure className="max-w-md">
      <video src={`${video.src}#t=${shot.time}`} preload="metadata" muted playsInline controls aria-label={`Screenshot of scene ${n} at ${mmss(shot.time)}`} className="w-full rounded-lg border border-slate-200 bg-slate-900 aspect-video" />
      <figcaption className="mt-1 text-xs text-slate-600 tabular-nums">Frame at {mmss(shot.time)} · scene {n} runs {mmss(shot.start)} to {mmss(shot.end)}{video.isThisVersion ? '' : ' · from the video students watch now, not from this version'}</figcaption>
    </figure>
  );
}

function Target({ t, draft, scenes }: { t: IssueTarget; draft: DraftFull; scenes: Scene[] }) {
  return (
    <li className="rounded-lg border border-slate-200 p-2 space-y-1.5">
      <p><span className="font-semibold">Where:</span> {t.where}</p>
      <p><span className="font-semibold">Problem:</span> {t.problem}</p>
      <p><span className="font-semibold">Suggested prompt:</span> {t.prompt}</p>
      {[t.n, ...t.alsoSee].map(n => <Frame key={n} video={draft.video} scene={scenes[n - 1]} n={n} />)}
    </li>
  );
}

export function ReviewWarnings({ draft, scenes, canSend, sceneLevel, pending, busy, onPlace, onSend, onDismiss }: Props) {
  const [open, setOpen] = useState<string | null>(null);
  const [showDismissed, setShowDismissed] = useState(false);
  const review = draft.review || {};
  const flags = review.flags || [];
  const dismissed = new Set(review.dismissed || []);
  const active = flags.filter(f => !dismissed.has(f.text)), hidden = flags.filter(f => dismissed.has(f.text));
  if (!flags.length) return null;

  const row = (f: Flag, isDismissed: boolean) => {
    const on = open === f.text;
    const issue = on ? describeIssue(f, review, scenes) : null;
    const perScene = !!issue?.targets.length && sceneLevel;
    const hasPrompt = !!issue && (issue.targets.length > 0 || !!issue.notePrompt);
    return (
      <li key={f.text}>
        <div className="flex items-start gap-2">
          <TriangleAlert className={`w-4 h-4 mt-1.5 shrink-0 ${isDismissed ? 'text-slate-400' : f.level === 'block' ? 'text-rose-700' : f.level === 'warn' ? 'text-amber-700' : 'text-slate-400'}`} aria-hidden="true" />
          <p className={`flex-1 py-1 ${isDismissed ? 'text-slate-500' : ''}`}>{f.level === 'block' && !isDismissed && <span className="mr-1.5 rounded bg-rose-100 px-1.5 py-0.5 text-xs font-semibold text-rose-800">Must fix</span>}{f.text}</p>
          <button type="button" onClick={() => setOpen(on ? null : f.text)} aria-expanded={on} aria-label={`Details: ${f.text}`} className={`${btn} shrink-0 text-indigo-700 hover:bg-white`}>
            {on ? <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" /> : <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />} Details
          </button>
        </div>
        {issue && (
          <div className="ml-6 my-1 rounded-lg bg-white border border-amber-200 p-3 space-y-2 text-slate-800">
            <p><span className="font-semibold">What:</span> {issue.what}</p>
            <p><span className="font-semibold">Why fix it:</span> {issue.why}</p>
            {issue.targets.length > 0
              ? <ul className="space-y-2">{issue.targets.map(t => <Target key={t.n} t={t} draft={draft} scenes={scenes} />)}</ul>
              : issue.notePrompt && <><p><span className="font-semibold">Where:</span> the whole script</p><p><span className="font-semibold">Suggested prompt:</span> {issue.notePrompt}</p></>}
            <div className="flex flex-wrap gap-2 pt-1">
              {canSend && hasPrompt && <>
                <button type="button" onClick={() => onPlace(issue)} disabled={busy} className={`${btn} border border-indigo-600 text-indigo-700`}>{perScene ? 'Put on the scenes to review first' : 'Put in the note to review first'}</button>
                <button type="button" onClick={() => onSend(issue)} disabled={busy || pending} className={`${btn} bg-indigo-600 text-white hover:bg-indigo-700`}>{perScene ? `Send now (${issue.targets.length} scene${issue.targets.length === 1 ? '' : 's'})` : 'Send now (rewrites the whole script)'}</button>
              </>}
              <button type="button" onClick={() => onDismiss(f, !isDismissed)} disabled={busy} className={`${btn} text-slate-700 hover:bg-slate-100`}>{isDismissed ? 'Bring this warning back' : 'This is expected, dismiss'}</button>
            </div>
            {canSend && hasPrompt && pending && <p className="text-xs text-slate-500">"Send now" is off while you have comments or edits that are not sent yet.</p>}
          </div>
        )}
      </li>
    );
  };

  return (
    <section aria-label="Look at these first" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
      <h4 className="font-semibold">Look at these first</h4>
      {active.some(f => f.level === 'block') && <p className="mt-1 text-rose-800" role="status">This script cannot be approved until the Must fix items are rewritten or dismissed.</p>}
      {active.length ? <ul className="mt-1">{active.map(f => row(f, false))}</ul> : <p className="mt-1">Every warning has been dismissed.</p>}
      {hidden.length > 0 && (
        <>
          <button type="button" onClick={() => setShowDismissed(v => !v)} aria-expanded={showDismissed} className="mt-1 min-h-[32px] text-xs text-slate-600 underline underline-offset-2">{showDismissed ? 'Hide' : 'Show'} {hidden.length} dismissed</button>
          {showDismissed && <ul>{hidden.map(f => row(f, true))}</ul>}
        </>
      )}
    </section>
  );
}
