import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, Clock, Eye, Layers, Lock, Star } from 'lucide-react';
import { CourseThumbnail } from './CourseThumbnail';
import { useAcademy } from '../academy/context';
import { useAuthDialog } from '../academy/AuthDialog';
import { academyAPI } from '../academy/api';
import { courseHref, clmPlatforms, formatDuration, continueLabel, ownership } from '../lib/courseMeta';

export function formatPrice(cents: number): string {
  return cents > 0 ? `$${(cents / 100).toLocaleString()}` : 'Free';
}

/** Five stars filled to the rounded rating, with the number and the count of reviews. A course nobody has rated yet says so. */
export function Rating({ value, count, className = '' }: { value?: number; count?: number; className?: string }) {
  if (!count || !value) return <span className={`text-xs text-slate-500 dark:text-slate-400 ${className}`}>Not rated yet</span>;
  const filled = Math.round(value);
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 ${className}`} aria-label={`Rated ${value.toFixed(1)} out of 5 from ${count} reviews`}>
      <span className="tabular font-medium text-slate-900 dark:text-white">{value.toFixed(1)}</span>
      <span className="flex" aria-hidden="true">
        {[1, 2, 3, 4, 5].map(n => (
          <Star key={n} className={`h-3.5 w-3.5 ${n <= filled ? 'fill-amber-400 text-amber-400' : 'fill-slate-200 text-slate-200 dark:fill-slate-700 dark:text-slate-700'}`} strokeWidth={1} />
        ))}
      </span>
      <span className="tabular">({count})</span>
    </span>
  );
}

/** A badge only when the data earns it: free, or taken by at least ten learners. */
export function courseBadge(course: any): string | null {
  if (course.price_usd === 0) return 'Free';
  if (course.enrollment_count >= 10) return 'Popular';
  return null;
}

/**
 * One course for sale. The cover carries the colour; the rest answers what a buyer asks in order: what is it, who teaches it, how
 * good is it, how long, how much. Enroll goes straight to checkout (or sign up first). The whole card is also one link to the
 * course page, and Preview opens the side panel, neither nested inside the other.
 */
export function CourseCard({ course, onPreview, layout = 'grid', enrollment }: { course: any; onPreview?: (course: any) => void; layout?: 'grid' | 'list'; enrollment?: { progress_percent?: number | null; lessons_done?: number | null; lessons_total?: number | null } | null }) {
  const navigate = useNavigate();
  const { user } = useAcademy();
  const { openAuth } = useAuthDialog();
  const prereq = course.prerequisites?.length > 0 ? course.prerequisites : null;
  const badge = courseBadge(course);
  const platforms = clmPlatforms(course.platforms);
  const duration = formatDuration(course.duration);
  const owned = ownership(enrollment);
  // The lesson the student is on: lessons open in order, so it is the one after the lessons they have finished.
  const lessonNo = enrollment && Number(enrollment.lessons_total) > 0 ? Math.min(Number(enrollment.lessons_done) || 0, Number(enrollment.lessons_total) - 1) + 1 : null;
  const href = courseHref(course);
  const list = layout === 'list';

  // A course the student already owns never offers "Enroll now": it goes back into the course, or to its page when it is finished.
  const openOwned = async () => {
    if (owned?.kind === 'review') { navigate(href); return; }
    try {
      const res: any = await academyAPI.courses.start(course.id);
      navigate(res?.lessonId ? `/course-player/${course.id}/lesson/${res.lessonId}` : href);
    } catch { navigate(href); }
  };

  const enrol = () => {
    const target = course.price_usd > 0 ? `/checkout/${course.id}` : `/courses/${course.id}`;
    if (!user) openAuth('signup', { redirect: target });
    else navigate(target);
  };

  return (
    <article className={`group relative flex overflow-hidden rounded-card border border-slate-200 bg-white transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-raised focus-within:ring-2 focus-within:ring-sky-500 focus-within:ring-offset-2 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700 dark:focus-within:ring-offset-slate-950 ${list ? 'flex-col sm:flex-row' : 'flex-col'}`}>
      <div className={`relative shrink-0 overflow-hidden bg-slate-100 dark:bg-slate-800 ${list ? 'aspect-[16/9] sm:aspect-auto sm:w-[340px]' : 'aspect-[16/9]'}`}>
        <CourseThumbnail imageUrl={course.image_url} title={course.title} category={course.category} />
        {badge && (
          <span className="absolute right-3 top-3 z-10 rounded-control bg-white px-2.5 py-1 text-xs font-medium text-primary shadow-rest">{badge}</span>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col p-5">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {course.category}{course.instructor_name ? <> <span aria-hidden="true">·</span> {course.instructor_name}</> : null}
        </p>

        <h3 className="mt-1.5 text-lg font-semibold leading-snug tracking-tight text-slate-900 dark:text-white">
          <Link to={href} className="outline-none after:absolute after:inset-0 after:content-['']">
            {course.title}
          </Link>
        </h3>

        {/* A new course shows no rating line at all, rather than a row of "Not rated yet" across the catalog. */}
        {course.review_count > 0 && <Rating value={course.avg_rating} count={course.review_count} className="mt-2" />}

        {course.description && (
          <p className={`mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400 line-clamp-2`}>{course.description}</p>
        )}

        <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-400">
          <span className="flex items-center gap-1.5"><Layers className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />{course.level}</span>
          {duration && <span className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />{duration}</span>}
          {platforms.length > 0 && <span className="truncate">{platforms.slice(0, 2).join(', ')}{platforms.length > 2 ? ` +${platforms.length - 2}` : ''}</span>}
        </p>

        {prereq && (
          <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <Lock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span className="truncate">After {prereq[0].title}{prereq.length > 1 ? ` and ${prereq.length - 1} more` : ''}</span>
          </p>
        )}

        {owned ? (
          <div className="mt-auto pt-5">
            <div className="mb-3 flex items-center gap-3">
              <div role="progressbar" aria-label={`Your progress in ${course.title}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={owned.percent} className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div className="h-full rounded-full bg-sky-500" style={{ width: `${owned.percent}%` }} />
              </div>
              {owned.kind === 'review'
                ? <span className="inline-flex items-center gap-1 text-xs font-medium text-success"><CheckCircle2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />Completed</span>
                : <span className="tabular text-xs text-muted">{owned.percent}%</span>}
            </div>
            <button
              type="button"
              onClick={openOwned}
              className="relative z-10 min-h-[40px] w-full rounded-control bg-primary px-4 text-sm font-medium text-on-primary transition-colors hover:bg-primary-hover active:scale-[0.98]"
            >
              {continueLabel(owned, lessonNo)}
            </button>
          </div>
        ) : (
        <div className="mt-auto flex items-center justify-between gap-3 pt-5">
          <span className="tabular text-xl font-semibold text-slate-900 dark:text-white">{formatPrice(course.price_usd)}</span>
          <div className="relative z-10 flex items-center gap-2">
            {onPreview && (
              <button
                type="button"
                onClick={() => onPreview(course)}
                aria-label={`Preview ${course.title}`}
                className="flex h-10 w-10 items-center justify-center rounded-control border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <Eye className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={enrol}
              className="min-h-[40px] rounded-control bg-primary px-4 text-sm font-medium text-on-primary transition-colors hover:bg-primary-hover active:scale-[0.98]"
            >
              {course.price_usd > 0 ? 'Enroll now' : 'Start free'}
            </button>
          </div>
        </div>
        )}
      </div>
    </article>
  );
}
