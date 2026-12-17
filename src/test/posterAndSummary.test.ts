import { describe, it, expect } from 'vitest';
import { buildVideoContent, suggestPosterAt, posterTimeIn } from '../../functions/api/academy/_interactiveVideo';
import { posterOf } from '../lib/interactiveVideo';
import { summaryOf, summaryHtml, summaryFileName, PAGE_WORDS } from '../../functions/api/academy/_lessonSummary';

const input = (over: Record<string, unknown> = {}) => ({
  src: '/api/assets/abc.mp4', title: 'What is CLM?', duration: 100, stations: [],
  chapters: [{ id: 'a', title: 'Intro', start: 0, end: 10 }, { id: 'b', title: 'Clauses', start: 10, end: 40 }, { id: 'c', title: 'Caps', start: 40, end: 100, keyPoint: 'A cap limits what you pay' }],
  checkpoints: [], ...over,
});

describe('poster frame (X10)', () => {
  it('keeps a poster from the course files with the second it was taken at, and refuses other addresses', () => {
    expect(buildVideoContent(input({ poster: '/api/assets/p.jpg', posterAt: 42 }), 'v').content).toMatchObject({ poster: '/api/assets/p.jpg', posterAt: 42 });
    expect(buildVideoContent(input({ poster: '/api/assets/p.jpg', posterAt: 500 }), 'v').content!.posterAt).toBeUndefined();
    expect(buildVideoContent(input({ poster: 'javascript:alert(1)' }), 'v').error).toMatch(/poster/);
    expect(buildVideoContent(input(), 'v').content!.poster).toBeUndefined();
    expect(posterOf({ poster: '/api/assets/p.jpg' })).toBe('/api/assets/p.jpg');
    expect(posterOf({ poster: 'http://evil.test/x.jpg' })).toBeUndefined();
    expect(posterOf({})).toBeUndefined();
  });
  it('suggests the first scene after the opening that carries a key point, a little into it', () => {
    expect(suggestPosterAt({ chapters: input().chapters as any, duration: 100 })).toEqual({ chapterId: 'c', at: 43 });
    expect(suggestPosterAt({ chapters: input().chapters.slice(0, 2) as any, duration: 100 })).toEqual({ chapterId: 'b', at: 13 });
    expect(posterTimeIn({ start: 0, end: 3 })).toBe(1);
  });
});

describe('one-page summary (X13)', () => {
  const text = `## Who pays\nAn **indemnity** moves a loss to the other side. It is common in services deals.\n\n- The supplier pays for its own breach\n- Third-party claims are covered\n\n## Caps\nA **liability cap** limits the total. Most caps are a multiple of fees. Some losses sit outside the cap.\n\n![diagram](/api/assets/d.png)`;
  it('keeps the headings, the lesson\'s own points, the first sentences where there is no list, and the bold terms', () => {
    const s = summaryOf('Indemnity **basics**', [text]);
    expect(s.title).toBe('Indemnity basics');
    expect(s.parts).toEqual([
      { heading: 'Who pays', points: ['The supplier pays for its own breach', 'Third-party claims are covered'] },
      { heading: 'Caps', points: ['A liability cap limits the total.'] },
    ]);
    expect(s.terms).toEqual(['indemnity', 'liability cap']);
    expect(s.cut).toBe(false);
  });
  it('stops at about one page and says so', () => {
    const long = Array.from({ length: 30 }, (_, i) => `## Part ${i}\n${Array.from({ length: 4 }, (_, j) => `- point ${j} ${'word '.repeat(10)}`).join('\n')}`).join('\n');
    const s = summaryOf('Long', [long]);
    expect(s.cut).toBe(true);
    expect(s.words).toBeLessThanOrEqual(PAGE_WORDS);
  });
  it('makes a page that loads nothing and escapes every word, with a safe file name', () => {
    const html = summaryHtml(summaryOf('<script>x</script>', ['- <img src=x onerror=alert(1)> a point']), 'Risk & caps');
    expect(html).not.toContain('<script>x');
    expect(html).not.toMatch(/<img/);
    expect(html).toContain('Risk &amp; caps');
    expect(html).toContain("default-src 'none'");
    expect(summaryFileName('Indemnity: who pays?')).toBe('Indemnity-who-pays-summary.html');
  });
});
