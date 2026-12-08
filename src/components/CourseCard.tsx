import { Link } from 'react-router-dom';
import { Clock, Lock, Star } from 'lucide-react';
import { CourseThumbnail } from './CourseThumbnail';

export function formatPrice(cents: number): string {
  return cents > 0 ? `$${(cents / 100).toLocaleString()}` : 'Free';
}

/**
 * One course in the catalog. The cover carries the colour, everything else stays quiet: level and length in one muted line, the
 * title, two lines of description and the price. The whole card is one link, and Preview opens the side panel without nesting a
 * button inside that link.
 */
export function CourseCard({ course, onPreview }: { course: any; onPreview?: (course: any) => void }) {
  const prereq = course.prerequisites?.length > 0 ? course.prerequisites : null;
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-card border border-slate-200 bg-white transition duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-raised focus-within:ring-2 focus-within:ring-sky-500 focus-within:ring-offset-2 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700 dark:focus-within:ring-offset-slate-950">
      <div className="relative aspect-[16/9] overflow-hidden bg-slate-100 dark:bg-slate-800">
        <CourseThumbnail imageUrl={course.image_url} title={course.title} category={course.category} />
      </div>

      <div className="flex flex-1 flex-col p-5">
        <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
          {course.level}
          <span className="mx-2 text-slate-300 dark:text-slate-600" aria-hidden="true">/</span>
          <Clock className="mr-1 inline h-3.5 w-3.5 -translate-y-px" strokeWidth={1.5} aria-hidden="true" />{course.duration}
        </p>

        <h3 className="mt-3 text-lg font-medium leading-snug text-slate-900 dark:text-white">
          <Link to={`/courses/${course.id}`} className="outline-none after:absolute after:inset-0 after:content-['']">
            {course.title}
          </Link>
        </h3>

        {course.description && (
          <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{course.description}</p>
        )}

        {prereq && (
          <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <Lock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
            <span className="truncate">After {prereq[0].title}{prereq.length > 1 ? ` and ${prereq.length - 1} more` : ''}</span>
          </p>
        )}

        <div className="mt-auto flex items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="flex items-baseline gap-3">
            <span className="tabular text-lg font-medium text-slate-900 dark:text-white">{formatPrice(course.price_usd)}</span>
            {course.review_count > 0 && (
              <span className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" strokeWidth={1.5} aria-hidden="true" />
                <span className="tabular">{course.avg_rating.toFixed(1)}</span>
              </span>
            )}
          </div>
          {onPreview && (
            <button
              type="button"
              onClick={() => onPreview(course)}
              className="relative z-10 min-h-[36px] rounded-control px-3 text-sm font-medium text-[#0a255c] transition-colors hover:bg-slate-100 dark:text-sky-300 dark:hover:bg-slate-800"
            >
              Preview
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
