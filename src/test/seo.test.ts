import { describe, it, expect } from 'vitest';
import { canonicalUrl, isIndexablePath, absoluteImage, DEFAULT_IMAGE } from '../lib/seo';
import { isIndexableHost, oneLine, xmlEscape, type PublicCourse } from '../../functions/_site';
import { robotsTxt } from '../../functions/robots.txt';
import { sitemapXml } from '../../functions/sitemap.xml';
import { llmsTxt } from '../../functions/llms.txt';

const course = (over: Partial<PublicCourse> = {}): PublicCourse => ({
  id: 'clm-101', title: 'CLM Foundations', subtitle: 'How a contract moves from request to renewal', description: null,
  level: 'Beginner', duration: '4 hours', updated_at: '2026-12-10T09:00:00Z', ...over,
});

describe('which pages may be indexed', () => {
  it('opens the public pages and closes the signed-in ones', () => {
    for (const p of ['/', '/courses', '/courses/clm-101', '/courses/clm-101/', '/practice', '/certifications', '/help']) expect(isIndexablePath(p), p).toBe(true);
    for (const p of ['/dashboard', '/settings', '/wallet', '/checkout/x', '/course-player/a/lesson/b', '/courses/x/review', '/login', '/admin/academy', '/practice/m1', '/preview/l1', '/nope']) expect(isIndexablePath(p), p).toBe(false);
  });
  it('gives each page one canonical address on the production host', () => {
    expect(canonicalUrl('/')).toBe('https://academy.spotclm.com/');
    expect(canonicalUrl('/courses/')).toBe('https://academy.spotclm.com/courses');
    expect(canonicalUrl('/courses/clm-101')).toBe('https://academy.spotclm.com/courses/clm-101');
  });
  it('falls back to the Academy card for a missing or relative-unsafe image', () => {
    expect(absoluteImage(null)).toBe(DEFAULT_IMAGE);
    expect(absoluteImage('img/x.png')).toBe(DEFAULT_IMAGE);
    expect(absoluteImage('/x.png')).toBe('https://academy.spotclm.com/x.png');
  });
});

describe('robots.txt', () => {
  it('only the real Academy host is indexable', () => {
    expect(isIndexableHost('https://academy.spotclm.com/robots.txt')).toBe(true);
    expect(isIndexableHost('https://spotclm-academy.pages.dev/robots.txt')).toBe(false);
    expect(isIndexableHost('https://abc123.spotclm-academy.pages.dev/')).toBe(false);
    expect(isIndexableHost('http://localhost:8788/')).toBe(false);
  });
  it('closes everything on the dev site', () => {
    expect(robotsTxt(false)).toBe('User-agent: *\nDisallow: /\n');
  });
  it('on prod points at the Academy sitemap, welcomes AI crawlers and closes private areas for all of them', () => {
    const t = robotsTxt(true);
    expect(t).toContain('Sitemap: https://academy.spotclm.com/sitemap.xml');
    expect(t).not.toContain('www.spotclm.com');
    for (const a of ['GPTBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended', 'OAI-SearchBot']) expect(t).toContain(`User-agent: ${a}`);
    // one shared group, so a named crawler cannot escape the private-path rules
    const group = t.split('\n\n')[1];
    expect(group).toContain('User-agent: GPTBot');
    expect(group).toContain('Disallow: /dashboard');
    expect(group).toContain('Disallow: /admin/');
  });
});

describe('sitemap.xml', () => {
  it('lists the public pages and every published course with its last change', () => {
    const x = sitemapXml([course(), course({ id: 'a&b', updated_at: null })]);
    expect(x).toContain('<loc>https://academy.spotclm.com/</loc>');
    expect(x).toContain('<loc>https://academy.spotclm.com/courses/clm-101</loc>\n    <lastmod>2026-12-10</lastmod>');
    expect(x).toContain('<loc>https://academy.spotclm.com/courses/a%26b</loc>');
    expect(x).not.toContain('www.spotclm.com');
    expect(x.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
  });
  it('still lists the pages when there are no courses', () => {
    expect(sitemapXml([])).toContain('<loc>https://academy.spotclm.com/courses</loc>');
  });
});

describe('llms.txt', () => {
  it('describes the Academy and links every course with its summary', () => {
    const t = llmsTxt([course()]);
    expect(t.startsWith('# SpotCLM Academy\n\n> ')).toBe(true);
    expect(t).toContain('- [CLM Foundations](https://academy.spotclm.com/courses/clm-101): How a contract moves from request to renewal (Beginner, 4 hours)');
    expect(t).not.toMatch(/\$\d/); // no consulting prices
  });
  it('keeps a course on one line and points to the catalogue when none are published', () => {
    expect(llmsTxt([course({ subtitle: 'line one\nline two' })])).toContain('line one line two');
    expect(llmsTxt([])).toContain('The course list is at https://academy.spotclm.com/courses.');
  });
});

describe('text helpers', () => {
  it('cuts long text at a word and escapes XML', () => {
    expect(oneLine('word '.repeat(100), 50).length).toBeLessThanOrEqual(53);
    expect(xmlEscape(`<a href="x">&'`)).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&apos;');
  });
});
