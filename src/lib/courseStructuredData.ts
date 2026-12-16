// X12: the course page's details in the form search engines read as a course (schema.org Course, as JSON-LD), built from the same approved
// page content the asset pack drafts with the SEO title and meta description. Pure, so the page and the tests use the same output.

export const SITE = 'https://academy.spotclm.com';
const SUFFIX = ' | SpotCLM Academy';

export interface CourseForSeo {
  id: string; title: string; description?: string | null; subtitle?: string | null; level?: string | null; duration?: string | null;
  price_usd?: number | null; keywords?: string | null; thumbnail_url?: string | null; banner_url?: string | null; instructor_name?: string | null;
  has_certification?: number | boolean | null; certification_name?: string | null; language_tags?: string | null; page_json?: string | Record<string, unknown> | null;
}

export interface CoursePage { seo_title?: string; meta_description?: string; outcomes?: string[]; share_image_url?: string }

export function coursePage(c: CourseForSeo): CoursePage {
  const raw = c.page_json;
  let p: any = {};
  if (raw && typeof raw === 'object') p = raw;
  else if (typeof raw === 'string' && raw.trim()) { try { p = JSON.parse(raw); } catch { p = {}; } }
  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  return {
    ...(text(p.seo_title, 120) ? { seo_title: text(p.seo_title, 120) } : {}),
    ...(text(p.meta_description, 320) ? { meta_description: text(p.meta_description, 320) } : {}),
    ...(Array.isArray(p.outcomes) ? { outcomes: p.outcomes.map((o: unknown) => text(o, 200)).filter(Boolean).slice(0, 12) } : {}),
    ...(text(p.share_image_url, 500) ? { share_image_url: text(p.share_image_url, 500) } : {}),
  };
}

/** The page title and description: the approved SEO title and meta description when there are, the course's own otherwise. */
export function courseSeo(c: CourseForSeo): { title: string; description: string } {
  const p = coursePage(c);
  const title = p.seo_title || `${c.title}${SUFFIX}`;
  const description = p.meta_description || (c.subtitle || c.description || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  return { title, description };
}

const abs = (u: string | null | undefined) => {
  if (!u) return undefined;
  if (/^https:\/\//i.test(u)) return u;
  if (u.startsWith('/')) return `${SITE}${u}`;
  return undefined;
};

/** The schema.org Course object for one course. Fields the course does not have are left out rather than guessed. */
export function courseStructuredData(c: CourseForSeo): Record<string, unknown> {
  const p = coursePage(c);
  const seo = courseSeo(c);
  const url = `${SITE}/courses/${encodeURIComponent(c.id)}`;
  const price = Math.max(0, Number(c.price_usd) || 0) / 100;
  const image = abs(p.share_image_url) || abs(c.banner_url) || abs(c.thumbnail_url);
  const langs = (c.language_tags || '').split(/[,\s]+/).map(s => s.trim()).filter(s => /^[a-z]{2}(-[A-Za-z]{2})?$/.test(s));
  const keywords = (c.keywords || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 20);
  const provider = { '@type': 'Organization', name: 'SpotCLM Academy', sameAs: SITE };
  return {
    '@context': 'https://schema.org',
    '@type': 'Course',
    '@id': url,
    url,
    name: c.title,
    description: seo.description || c.title,
    provider,
    ...(image ? { image } : {}),
    ...(c.level ? { educationalLevel: c.level } : {}),
    ...(p.outcomes?.length ? { teaches: p.outcomes } : {}),
    ...(keywords.length ? { keywords: keywords.join(', ') } : {}),
    inLanguage: langs.length ? langs[0] : 'en',
    ...(c.has_certification ? { educationalCredentialAwarded: c.certification_name || `${c.title} certificate` } : {}),
    offers: [{ '@type': 'Offer', category: price > 0 ? 'Paid' : 'Free', price: price.toFixed(2), priceCurrency: 'USD', url, availability: 'https://schema.org/InStock' }],
    hasCourseInstance: [{ '@type': 'CourseInstance', courseMode: 'Online', ...(c.duration ? { courseWorkload: c.duration } : {}), ...(c.instructor_name ? { instructor: [{ '@type': 'Person', name: c.instructor_name }] } : {}) }],
  };
}

/** The JSON-LD text for a script tag. "<" is written as its escape so course text can never close the script tag. */
export const jsonLdText = (data: unknown) => JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
