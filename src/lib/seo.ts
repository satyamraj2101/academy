// Which addresses search engines may index, and the one address each page is known by. Used by RouteSeo (every page) and Seo
// (a page's own title and description). The server-side copies of these rules are in functions/_site.ts.
import { SITE } from './courseStructuredData';

export { SITE };
export const SITE_NAME = 'SpotCLM Academy';
export const DEFAULT_IMAGE = `${SITE}/og-image.png`;
export const DEFAULT_TITLE = 'SpotCLM Academy | Understand contracts and the technology that runs them';
export const DEFAULT_DESCRIPTION = 'Practical courses on contract lifecycle management (CLM) for legal, procurement and operations teams: video lessons, quizzes, graded assignments and certificates anyone can verify.';

// Public pages worth a search result. Everything else (signed-in pages, players, checkout, admin, sign-in dialogs) is noindex.
const INDEXABLE: RegExp[] = [
  /^\/$/,
  /^\/courses$/,
  /^\/courses\/[^/]+$/,
  /^\/practice$/,
  /^\/certifications$/,
  /^\/help$/,
];

/** The path without a trailing slash (except "/"). */
export const normalPath = (pathname: string) => (pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname) || '/';

export const isIndexablePath = (pathname: string) => INDEXABLE.some(re => re.test(normalPath(pathname)));

/** The canonical address of a page: the production host, the path, no query string or hash. */
export const canonicalUrl = (pathname: string) => {
  const p = normalPath(pathname);
  return p === '/' ? `${SITE}/` : `${SITE}${p}`;
};

/** An absolute https image address, or the Academy card when the image is missing or not absolute-able. */
export const absoluteImage = (u?: string | null) => {
  if (!u) return DEFAULT_IMAGE;
  if (/^https:\/\//i.test(u)) return u;
  if (u.startsWith('/')) return `${SITE}${u}`;
  return DEFAULT_IMAGE;
};
