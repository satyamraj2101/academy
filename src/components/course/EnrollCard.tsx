import type { ReactNode } from 'react';
import { CheckCircle2, Hourglass, Play } from 'lucide-react';
import { HapticButton } from '../HapticButton';
import { CourseThumbnail } from '../CourseThumbnail';
import { formatPrice } from '../CourseCard';

export interface EnrollState {
  /** The label on the main button. */
  label: string;
  onAction: () => void;
  disabled?: boolean;
  /** Set when the student owns the course: their progress replaces the price. */
  owned?: { percent: number; lessonsDone?: number; lessonsTotal?: number } | null;
  /** The curriculum is not finished: no price, no button. */
  notReady?: boolean;
  priceCents: number;
}

const primary = 'flex min-h-[48px] w-full items-center justify-center gap-2 rounded-control bg-primary px-5 text-base font-medium text-on-primary shadow-rest transition-colors hover:bg-primary-hover active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50';

export function OwnedProgress({ owned }: { owned: NonNullable<EnrollState['owned']> }) {
  return (
    <div>
      <p className="text-2xl font-semibold text-ink">{owned.percent >= 100 ? 'Course complete' : `${owned.percent}% complete`}</p>
      <div role="progressbar" aria-label="Course progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={owned.percent} className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full rounded-full bg-sky transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${owned.percent}%` }} />
      </div>
      {!!owned.lessonsTotal && owned.lessonsTotal > 0 && <p className="mt-2 text-sm text-muted">{owned.lessonsDone ?? 0} of {owned.lessonsTotal} lessons done</p>}
    </div>
  );
}

/** The 360 px card that stays beside the course on a desktop: preview thumbnail, price (or the student's progress), the main button, what is included. */
export function EnrollCard({ course, state, includes, previewLabel, onPreview, notice }: { course: any; state: EnrollState; includes: string[]; previewLabel?: string | null; onPreview?: () => void; notice?: ReactNode }) {
  return (
    <aside aria-label="Enroll in this course" className="hidden w-[360px] shrink-0 overflow-hidden rounded-card border border-line bg-surface shadow-raised lg:sticky lg:top-24 lg:block">
      <div className="relative aspect-video overflow-hidden bg-surface-2">
        <CourseThumbnail imageUrl={course.image_url} title={course.title} category={course.category} />
        {previewLabel && onPreview && (
          <button type="button" onClick={onPreview} className="absolute inset-0 flex items-center justify-center bg-navy/30 text-white transition-colors hover:bg-navy/45 focus-visible:outline-2 focus-visible:outline-offset-[-4px] focus-visible:outline-white">
            <span className="flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-medium text-navy shadow-raised"><Play className="h-4 w-4 fill-current" aria-hidden="true" />{previewLabel}</span>
          </button>
        )}
      </div>
      <div className="p-6">
        {state.owned ? <OwnedProgress owned={state.owned} /> : state.notReady ? (
          <p className="text-2xl font-semibold text-ink">Coming soon</p>
        ) : (
          <>
            <p className="tabular text-3xl font-semibold text-ink">{formatPrice(state.priceCents)}</p>
            <p className="mt-1 text-sm text-muted">{state.priceCents > 0 ? 'One-time payment, no subscription' : 'Free with a free account'}</p>
          </>
        )}
        {state.notReady && (
          <div role="status" className="mt-4 flex gap-3 rounded-control border border-warning/40 bg-warning-tint p-4 text-sm text-ink">
            <Hourglass className="mt-0.5 h-4 w-4 shrink-0 text-warning" strokeWidth={1.5} aria-hidden="true" />
            <p>We are still writing the lessons for this course, so enrolment is closed for now. It opens when every module is ready.</p>
          </div>
        )}
        {!state.notReady && <HapticButton className={`${primary} mt-5`} disabled={state.disabled} onClick={state.onAction}>{state.label}</HapticButton>}
        {notice}
        <p className="mt-6 text-sm font-medium text-ink">What's included</p>
        <ul className="mt-3 space-y-2.5 text-sm text-body">
          {includes.map(line => <li key={line} className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" strokeWidth={1.5} aria-hidden="true" />{line}</li>)}
        </ul>
      </div>
    </aside>
  );
}

/** Below 1024 px the card becomes a bar fixed to the bottom of the screen, just above the app's tab bar (about 65 px tall): price (or progress) on the left, the main button on the right. */
export function MobileEnrollBar({ state }: { state: EnrollState }) {
  if (state.notReady) return null;
  return (
    <div className="fixed inset-x-0 bottom-[calc(4.1rem+env(safe-area-inset-bottom,0px))] z-40 border-t border-line bg-surface/95 px-4 py-3 shadow-raised backdrop-blur lg:hidden">
      <div className="mx-auto flex max-w-xl items-center gap-4">
        <div className="min-w-0 shrink-0">
          {state.owned
            ? <><p className="tabular text-lg font-semibold leading-tight text-ink">{state.owned.percent}%</p><p className="text-xs text-muted">complete</p></>
            : <><p className="tabular text-lg font-semibold leading-tight text-ink">{formatPrice(state.priceCents)}</p><p className="text-xs text-muted">{state.priceCents > 0 ? 'One-time payment' : 'Free account'}</p></>}
        </div>
        <HapticButton className={`${primary} flex-1`} disabled={state.disabled} onClick={state.onAction}>{state.label}</HapticButton>
      </div>
    </div>
  );
}
