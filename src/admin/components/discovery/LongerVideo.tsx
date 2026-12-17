import { useId } from 'react';
import { LONGER_MINUTES, NORMAL_MINUTES, RENDER, renderUsdFor, type DLesson } from './discoveryApi';
import { INPUT } from './ui';

interface Props { lesson: DLesson; onChange: (patch: Partial<DLesson>) => void; longerCount: number; total: number }

/**
 * Q11: a lesson video runs 4 to 6 minutes. Only when the content needs it does a lesson get a longer target, with a reason; the admin who saves it
 * approves it (an outside AI can only propose it, and the admin who approves that proposal approves the mark).
 */
export function LongerVideo({ lesson, onChange, longerCount, total }: Props) {
  const id = useId();
  const L = lesson.longer;
  const on = !!L;
  const set = (patch: Partial<NonNullable<DLesson['longer']>>) => {
    const { approvedBy: _a, approvedAt: _b, ...rest } = { minutes: L?.minutes ?? LONGER_MINUTES.min + 1, reason: L?.reason ?? '', ...patch };
    onChange({ longer: rest });
  };
  return (
    <fieldset className="space-y-2">
      <legend className="text-xs font-medium text-slate-600">Video length</legend>
      <label className="inline-flex items-center gap-2 min-h-[32px] px-2.5 rounded-lg border border-slate-200 text-xs text-slate-700 cursor-pointer">
        <input type="checkbox" checked={on} onChange={e => onChange({ longer: e.target.checked ? { minutes: LONGER_MINUTES.min + 1, reason: '' } : undefined })} />
        This lesson needs more than {NORMAL_MINUTES.max} minutes
      </label>
      {!on && <p className="text-xs text-slate-500">Lessons run {NORMAL_MINUTES.min} to {NORMAL_MINUTES.max} minutes. {longerCount ? `${longerCount} of ${total} lessons in this plan are marked longer.` : ''}</p>}
      {on && (
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <label className="text-xs text-slate-600" htmlFor={`${id}-min`}>About how many minutes
            <input id={`${id}-min`} type="number" min={LONGER_MINUTES.min} max={LONGER_MINUTES.max} className={INPUT} value={L!.minutes}
              onChange={e => set({ minutes: Math.max(LONGER_MINUTES.min, Math.min(LONGER_MINUTES.max, Number(e.target.value) || LONGER_MINUTES.min)) })} />
          </label>
          <label className="text-xs text-slate-600 sm:col-span-3" htmlFor={`${id}-why`}>Why the content needs it (required)
            <input id={`${id}-why`} className={INPUT} value={L!.reason} onChange={e => set({ reason: e.target.value })} placeholder="It walks through one full contract from request to signature." />
          </label>
          <p className="text-xs text-slate-500 sm:col-span-4" role="status">
            {!L!.reason.trim() ? 'Add a reason. Without one, the lesson stays at 4 to 6 minutes.'
              : L!.approvedBy ? `Approved by ${L!.approvedBy}. Changing the length or the reason approves it again under your name.`
              : `Saving approves this longer video under your name. Its render costs about $${renderUsdFor(L!.minutes).toFixed(2)} of Modal credit, against about $${RENDER.usd.toFixed(2)} for a normal lesson.`}
            {` ${longerCount} of ${total} lessons in this plan are marked longer.`}
          </p>
        </div>
      )}
    </fieldset>
  );
}
