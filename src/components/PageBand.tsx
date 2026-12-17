import type { ReactNode } from 'react';

/**
 * The navy band that opens the catalog, certification and help pages. Kept short: the title and one line on the left, the one
 * thing a visitor does on that page (search, verify) on the right, so the content starts within the first screen.
 * `compact` is for people who are signed in and already know the place: a smaller title and tighter padding, so the courses start higher.
 */
export function PageBand({ title, subtitle, aside, children, compact = false }: { title: string; subtitle?: ReactNode; aside?: ReactNode; children?: ReactNode; compact?: boolean }) {
  return (
    <section className={`bg-[#0a255c] text-white dark:border-b dark:border-line dark:bg-surface ${compact ? 'pb-4 pt-[84px] md:pt-[92px]' : 'pb-6 pt-[92px] md:pb-8 md:pt-[104px]'}`}>
      <div className="page-frame">
        <div className={`flex flex-col lg:flex-row lg:items-end lg:justify-between lg:gap-12 ${compact ? 'gap-3' : 'gap-6'}`}>
          <div className="min-w-0">
            <h1 className={`font-semibold leading-tight tracking-tight ${compact ? 'text-2xl md:text-3xl' : 'text-3xl md:text-4xl'}`}>{title}</h1>
            {subtitle && <p className={`max-w-xl text-slate-300 ${compact ? 'mt-1 truncate text-sm' : 'mt-2 text-base leading-relaxed'}`}>{subtitle}</p>}
          </div>
          {aside && <div className="w-full lg:w-[460px] lg:shrink-0">{aside}</div>}
        </div>
        {children}
      </div>
    </section>
  );
}
