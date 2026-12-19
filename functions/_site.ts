// What crawlers are told about the Academy: the one public address, which hosts may be indexed, and the published courses.
// Shared by /robots.txt, /sitemap.xml and /llms.txt.
import { liveCourseSql } from './api/academy/_courseVisibility';

export const SITE = 'https://academy.spotclm.com';
const PROD_HOSTS = new Set(['academy.spotclm.com']);

/** Only the real Academy address may be indexed. The dev site, preview deployments and localhost tell crawlers to stay out. */
export const isIndexableHost = (url: string) => {
  try { return PROD_HOSTS.has(new URL(url).hostname); } catch { return false; }
};

/** The public pages that are not courses, in the order the sitemap and llms.txt list them. */
export const PUBLIC_PAGES: { path: string; title: string; about: string }[] = [
  { path: '/', title: 'SpotCLM Academy', about: 'Home: what the Academy teaches and who it is for.' },
  { path: '/courses', title: 'Courses', about: 'Every published course, with level, length and price.' },
  { path: '/practice', title: 'Practice simulator', about: 'Practise contract review in a sandbox: check a vendor contract against a company playbook and get scored on every clause.' },
  { path: '/certifications', title: 'Certifications', about: 'What each certificate proves, and a form to verify any certificate code.' },
  { path: '/help', title: 'Help and contact', about: 'Answers to common questions and a way to reach the team.' },
];

export interface PublicCourse {
  id: string;
  title: string;
  subtitle: string | null;
  description: string | null;
  level: string | null;
  duration: string | null;
  updated_at: string | null;
}

export const courseUrl = (id: string) => `${SITE}/courses/${encodeURIComponent(id)}`;

/** Published courses only, newest change first. An empty list when the database is not bound or the query fails. */
export async function publicCourses(db: D1Database | undefined): Promise<PublicCourse[]> {
  if (!db) return [];
  try {
    const { results } = await db.prepare(
      `SELECT c.id, c.title, c.subtitle, c.description, c.level, c.duration, c.updated_at
       FROM academy_courses c WHERE ${liveCourseSql('c')} ORDER BY c.updated_at DESC LIMIT 500`
    ).all<PublicCourse>();
    return results || [];
  } catch (e) {
    console.error('publicCourses failed', e);
    return [];
  }
}

/** Text crawlers can cache for an hour; robots headers keep non-production hosts out of every index. */
export function textResponse(body: string, contentType: string, requestUrl: string) {
  const headers: Record<string, string> = {
    'Content-Type': `${contentType}; charset=utf-8`,
    'Cache-Control': 'public, max-age=3600',
  };
  if (!isIndexableHost(requestUrl)) headers['X-Robots-Tag'] = 'noindex';
  return new Response(body, { status: 200, headers });
}

/** One line of plain text: no line breaks, runs of spaces collapsed, cut at a word near max. */
export function oneLine(s: string | null | undefined, max = 220) {
  const t = (s || '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 30)).trim()}...`;
}

export const xmlEscape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
