import type { ReactNode } from 'react';

/**
 * The navy band that opens the catalog and certification pages. The faint rings on the right are the same orbit the home page
 * draws, so the three pages read as one place.
 */
export function PageBand({ title, subtitle, children, actions }: { title: string; subtitle: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <section className="relative overflow-hidden bg-[#0a255c] pb-10 pt-[104px] text-white dark:bg-surface-900 md:pb-14 md:pt-[128px]">
      <svg aria-hidden="true" viewBox="0 0 400 400" className="pointer-events-none absolute -right-24 top-1/2 hidden h-[460px] w-[460px] -translate-y-1/2 md:block">
        <g fill="none" stroke="#fff" strokeOpacity="0.1">
          <circle cx="200" cy="200" r="196" />
          <circle cx="200" cy="200" r="140" />
          <circle cx="200" cy="200" r="84" />
        </g>
        <circle cx="200" cy="4" r="6" fill="#38bdf8" fillOpacity="0.8" />
        <circle cx="340" cy="200" r="5" fill="#38bdf8" fillOpacity="0.5" />
        <circle cx="116" cy="200" r="4" fill="#fff" fillOpacity="0.4" />
      </svg>
      <div className="page-frame relative">
        <p className="text-sm text-sky-300">SpotCLM Academy</p>
        <h1 className="mt-3 text-4xl font-semibold leading-[1.1] tracking-tight md:text-5xl">{title}</h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-slate-300">{subtitle}</p>
        {actions && <div className="mt-8 flex flex-wrap gap-3">{actions}</div>}
        {children}
      </div>
    </section>
  );
}
