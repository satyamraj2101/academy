import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { DEFAULT_DESCRIPTION, DEFAULT_TITLE, SITE_NAME, absoluteImage, canonicalUrl, isIndexablePath } from '../lib/seo';

// Search and share tags are kept as ONE tag each in <head>: the tags index.html already carries (which crawlers that skip
// JavaScript read) are updated in place. react-helmet-async on React 19 renders every instance's tags side by side, so a page
// and a layout both setting og:title would leave two; that is why these tags are not set through <Helmet>.

type Tag = { kind: 'name' | 'property'; key: string; content: string } | { kind: 'link'; key: string; href: string };

function upsert(tag: Tag) {
  if (tag.kind === 'link') {
    let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${tag.key}"]`);
    if (!el) { el = document.createElement('link'); el.rel = tag.key; document.head.appendChild(el); }
    el.href = tag.href;
    return;
  }
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${tag.kind}="${tag.key}"]`);
  if (!el) { el = document.createElement('meta'); el.setAttribute(tag.kind, tag.key); document.head.appendChild(el); }
  el.setAttribute('content', tag.content);
}

const titleTags = (title: string): Tag[] => [
  { kind: 'property', key: 'og:title', content: title },
  { kind: 'name', key: 'twitter:title', content: title },
];
const descriptionTags = (d: string): Tag[] => [
  { kind: 'name', key: 'description', content: d },
  { kind: 'property', key: 'og:description', content: d },
  { kind: 'name', key: 'twitter:description', content: d },
];
const imageTags = (src: string): Tag[] => [
  { kind: 'property', key: 'og:image', content: src },
  { kind: 'name', key: 'twitter:image', content: src },
];
const robots = (indexable: boolean): Tag => ({ kind: 'name', key: 'robots', content: indexable ? 'index, follow, max-image-preview:large' : 'noindex, follow' });

/**
 * Rendered once in the app layout, before the routes. On every route change it resets the head to the Academy's defaults and
 * sets the page's canonical address, og:url, and noindex when the page is not public. A page's own <Seo> runs after it and wins.
 */
export function RouteSeo() {
  const { pathname } = useLocation();
  useEffect(() => {
    const canonical = canonicalUrl(pathname);
    [
      { kind: 'link', key: 'canonical', href: canonical } as Tag,
      { kind: 'property', key: 'og:url', content: canonical } as Tag,
      { kind: 'property', key: 'og:type', content: 'website' } as Tag,
      { kind: 'property', key: 'og:site_name', content: SITE_NAME } as Tag,
      robots(isIndexablePath(pathname)),
      ...titleTags(DEFAULT_TITLE),
      ...descriptionTags(DEFAULT_DESCRIPTION),
      ...imageTags(absoluteImage(null)),
    ].forEach(upsert);
  }, [pathname]);
  return null;
}

interface SeoProps {
  /** The full page title, as it should show in the browser tab and the search result. */
  title: string;
  description?: string;
  /** Share card image; absolute or site-relative. Leave out for the Academy card. */
  image?: string | null;
  type?: 'website' | 'article';
  /** Force noindex on a page that is otherwise public (a not-found state, a preview). */
  noindex?: boolean;
}

/** A page's own title, description and share card, mirrored into the Open Graph and Twitter tags so shared links match. */
export function Seo({ title, description, image, type, noindex }: SeoProps) {
  useEffect(() => {
    const tags: Tag[] = [...titleTags(title)];
    if (description) tags.push(...descriptionTags(description));
    if (image !== undefined) tags.push(...imageTags(absoluteImage(image)));
    if (type) tags.push({ kind: 'property', key: 'og:type', content: type });
    if (noindex) tags.push(robots(false));
    tags.forEach(upsert);
  }, [title, description, image, type, noindex]);
  // The tab title goes through React's own <title> handling, like every other page's.
  return <title>{title}</title>;
}
