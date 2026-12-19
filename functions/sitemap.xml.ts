// /sitemap.xml, built from the database so a course appears the moment it is published and drops out when it is unpublished.
import { SITE, PUBLIC_PAGES, courseUrl, publicCourses, textResponse, xmlEscape, type PublicCourse } from './_site';

interface Env { DB?: D1Database }

const day = (s: string | null | undefined) => {
  const d = s ? new Date(s) : null;
  return d && !isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : null;
};

export function sitemapXml(courses: PublicCourse[]) {
  const newest = courses.map(c => day(c.updated_at)).filter(Boolean).sort().pop() || null;
  const url = (loc: string, lastmod: string | null) =>
    `  <url>\n    <loc>${xmlEscape(loc)}</loc>${lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : ''}\n  </url>`;
  const pages = PUBLIC_PAGES.map(p => url(`${SITE}${p.path}`, p.path === '/' || p.path === '/courses' ? newest : null));
  const courseUrls = courses.map(c => url(courseUrl(c.id), day(c.updated_at)));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...pages, ...courseUrls].join('\n')}\n</urlset>\n`;
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) =>
  textResponse(sitemapXml(await publicCourses(env.DB)), 'application/xml', request.url);
