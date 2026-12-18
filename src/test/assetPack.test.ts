import { describe, it, expect } from 'vitest';
import { draftText, renderImage, wrapTitle, sourceHash, isStale, missingRequired, checkText, courseFieldsFrom, type PackFacts } from '../../functions/api/admin/academy/_assetPack';

const facts = (over: Partial<PackFacts> = {}): PackFacts => ({
  title: 'Contract Lifecycle Management: the foundations', level: 'Beginner', category: 'CLM', duration: '4 weeks', description: '',
  goal: 'Learn how a contract moves from request to renewal, and where it goes wrong. Then fix the weak points.', audience: 'for in-house counsel new to CLM',
  topic: 'Contract lifecycle', moduleTitles: ['Why contracts need managing', 'The lifecycle stages'], lessons: [{ id: 'L1', title: 'What is a contract' }, { id: 'L2', title: 'Request and authoring' }],
  objectives: ['Name the stages of the lifecycle', 'Explain why contracts leak value', 'Name the stages of the lifecycle'], keywords: ['CLM'], ...over,
});

describe('text drafts (A2, A3, X11)', () => {
  it('drafts the page text from the plan, within the limits search engines and share cards show', () => {
    const t = draftText(facts());
    expect(t.description).toContain('Learn how a contract moves'); expect(t.description).toContain('Made for in-house counsel new to CLM.');
    expect(t.outcomes).toEqual(['Name the stages of the lifecycle', 'Explain why contracts leak value']);       // no repeats
    expect(t.seo_title.length).toBeLessThanOrEqual(60); expect(t.seo_title.endsWith(' | SpotCLM Academy')).toBe(true);
    expect(t.meta_description.length).toBeLessThanOrEqual(155); expect(t.tagline.length).toBeLessThanOrEqual(90);
    expect(t.tags).toEqual(expect.arrayContaining(['CLM', 'Why contracts need managing']));
  });
  it('without a plan it still drafts something usable from the course itself', () => {
    const t = draftText(facts({ goal: '', objectives: [], audience: '', description: 'A short course on contracts.' }));
    expect(t.description).toBe('A short course on contracts.'); expect(t.outcomes[0]).toMatch(/^Work confidently with why contracts need managing/);
  });
  it('checks the limits when a person edits', () => {
    expect(checkText('seo_title', { text: 'x'.repeat(61) })[0]).toMatch(/over 60/);
    expect(checkText('outcomes', { items: ['one'] })[0]).toMatch(/at least two/);
    expect(checkText('description', { text: 'short' })[0]).toMatch(/too short/);
    expect(checkText('tagline', { text: 'A fine tagline for the course.' })).toEqual([]);
  });
});

describe('images from the brand template (A1, X9)', () => {
  it('draws a real SVG in the size each place needs, with the SpotCLM name, the title and alt text', () => {
    const c = renderImage('cover', { title: 'Contract Lifecycle Management', subtitle: 'Beginner · CLM' });
    expect(c).toMatchObject({ width: 1280, height: 720, readable: true, problems: [] });
    expect(c.svg).toContain('viewBox="0 0 1280 720"'); expect(c.svg).toContain('SpotCLM'); expect(c.svg).toContain('Contract Lifecycle Management'); expect(c.svg).toContain('#0a255c');
    expect(c.alt).toMatch(/Cover image for the course "Contract Lifecycle Management"/);
    expect(renderImage('share_image', { title: 'x' })).toMatchObject({ width: 1200, height: 630 });
    expect(renderImage('lesson_thumb', { title: 'x' })).toMatchObject({ width: 640, height: 360 });
  });
  it('escapes the title, so it can never break the picture', () => { expect(renderImage('cover', { title: 'A & B <script>"x"' }).svg).not.toContain('<script>'); });
  it('a very long title shrinks a little, then is flagged as too long for a phone (X9)', () => {
    const long = renderImage('cover', { title: 'An extremely long title that goes on and on about the lifecycle of contracts in very large organisations across many countries and many regulated industries' });
    expect(long.readable).toBe(false); expect(long.problems[0]).toMatch(/too long/);
    expect(wrapTitle('one two three four five six', 9, 2)).toEqual({ lines: ['one two', 'three …'], truncated: true });
  });
});

describe('out of date (A6) and what Publish lacks (A5)', () => {
  const rows = (f: PackFacts, kinds: string[]) => kinds.map(kind => ({ kind: kind as any, ref: '', status: 'approved', source_hash: sourceHash(kind as any, f) }));
  it('a piece is out of date once what it was made from changes', () => {
    const f = facts(); const row = rows(f, ['cover'])[0];
    expect(isStale(row, f)).toBe(false);
    expect(isStale(row, facts({ title: 'A new title' }))).toBe(true);
    const d = rows(f, ['description'])[0];
    expect(isStale(d, facts({ objectives: ['A different outcome'] }))).toBe(true);
    expect(isStale(d, facts({ title: 'x' }))).toBe(true);
    const thumb = { kind: 'lesson_thumb' as any, ref: 'L1', status: 'approved', source_hash: sourceHash('lesson_thumb', f, 'L1') };
    expect(isStale(thumb, facts({ lessons: [{ id: 'L1', title: 'Renamed' }, { id: 'L2', title: 'x' }] }))).toBe(true);
  });
  it('lists the required pieces that are missing, draft, or out of date', () => {
    const f = facts();
    expect(missingRequired(rows(f, ['cover', 'share_image', 'description', 'outcomes', 'seo_title', 'meta_description']), f)).toEqual([]);
    expect(missingRequired([...rows(f, ['cover', 'share_image', 'description', 'outcomes', 'seo_title']), { kind: 'meta_description', ref: '', status: 'draft', source_hash: '' }], f)).toEqual(['meta_description']);
    expect(missingRequired(rows(f, ['cover', 'share_image', 'description', 'outcomes', 'seo_title', 'meta_description']), facts({ title: 'Renamed' }))).toEqual(expect.arrayContaining(['cover', 'seo_title']));
  });
});

describe('what approved pieces write onto the course', () => {
  it('visible fields go to the course, page content to page_json, only when approved', () => {
    const r = courseFieldsFrom([
      { kind: 'description', ref: '', status: 'approved', content: { text: 'The description.' } }, { kind: 'tagline', ref: '', status: 'approved', content: { text: 'Tagline.' } },
      { kind: 'tags', ref: '', status: 'approved', content: { items: ['CLM', 'Contracts'] } }, { kind: 'cover', ref: '', status: 'approved', content: { url: '/api/assets/c.svg' } },
      { kind: 'outcomes', ref: '', status: 'approved', content: { items: ['One', 'Two'] } }, { kind: 'seo_title', ref: '', status: 'draft', content: { text: 'Draft only' } },
      { kind: 'lesson_thumb', ref: 'L1', status: 'approved', content: { url: '/api/assets/t.svg' } },
    ], { keep: 'me' });
    expect(r.columns).toEqual({ description: 'The description.', subtitle: 'Tagline.', keywords: 'CLM, Contracts', thumbnail_url: '/api/assets/c.svg', banner_url: '/api/assets/c.svg' });
    expect(r.page).toEqual({ keep: 'me', outcomes: ['One', 'Two'] });
  });
});
