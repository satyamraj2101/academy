import { useState, type FormEvent } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Home, Mail, Search } from 'lucide-react';

/**
 * 404. It renders inside the normal layout (top bar, footer, tab bar), so it is never a dead end: a clear title, a way to search
 * the catalogue, and the two places most people wanted. Unknown addresses used to be served the home page (a "soft 404"); they are not.
 */
export function NotFoundComponent() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [q, setQ] = useState('');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const term = q.trim();
    navigate(term ? `/courses?q=${encodeURIComponent(term)}` : '/courses');
  };

  return (
    <div className="flex min-h-[70vh] w-full flex-col items-center justify-center px-6 pb-16 pt-[120px] text-center">
      <Helmet>
        <title>Page not found | SpotCLM Academy</title>
        <meta name="robots" content="noindex" />
      </Helmet>

      <p className="text-sm font-medium text-muted">Error 404</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight text-ink md:text-4xl">We can't find that page</h1>
      <p className="mt-3 max-w-md text-base leading-relaxed text-muted">
        The link may be out of date, or the address may have a typo
        {pathname && pathname !== '/' ? <> (<span className="break-all font-mono text-sm">{pathname}</span>)</> : null}. Search for what you wanted, or pick one of these.
      </p>

      <form onSubmit={submit} role="search" className="mt-8 flex w-full max-w-md gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" strokeWidth={1.5} aria-hidden="true" />
          <input
            type="search" value={q} onChange={e => setQ(e.target.value)} aria-label="Search courses" placeholder="Search courses"
            className="min-h-[48px] w-full rounded-control border border-strong bg-surface pl-11 pr-3 text-base text-ink outline-none placeholder:text-muted focus:border-focus focus:ring-2 focus:ring-focus/40"
          />
        </div>
        <button type="submit" className="min-h-[48px] rounded-control bg-primary px-5 text-sm font-medium text-on-primary transition-colors hover:bg-primary-hover">Search</button>
      </form>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row">
        <Link to="/courses" className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-control border border-strong bg-surface px-6 text-sm font-medium text-ink transition-colors hover:bg-surface-2">
          Browse all courses
        </Link>
        <Link to="/" className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-control border border-strong bg-surface px-6 text-sm font-medium text-ink transition-colors hover:bg-surface-2">
          <Home className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /> Go to the home page
        </Link>
      </div>

      <Link to="/help#contact" className="mt-8 inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-ink">
        <Mail className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /> Followed a link here? Let us know
      </Link>
    </div>
  );
}
