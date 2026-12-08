import type { ReactNode } from 'react';

/**
 * The navy band that opens the catalog, certification and help pages. Kept short: the title and one line on the left, the one
 * thing a visitor does on that page (search, verify) on the right, so the content starts within the first screen.
 */
export function PageBand({ title, subtitle, aside, children }: { title: string; subtitle?: ReactNode; aside?: ReactNode; children?: ReactNode }) {
  return (
    <section className="bg-[#0a255c] pb-6 pt-[92px] text-white dark:bg-surface-900 md:pb-8 md:pt-[104px]">
      <div className="page-frame">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <div className="min-w-0">
            <h1 className="text-3xl font-semibold leading-tight tracking-tight md:text-4xl">{title}</h1>
            {subtitle && <p className="mt-2 max-w-xl text-base leading-relaxed text-slate-300">{subtitle}</p>}
          </div>
          {aside && <div className="w-full lg:w-[460px] lg:shrink-0">{aside}</div>}
        </div>
        {children}
      </div>
    </section>
  );
}
