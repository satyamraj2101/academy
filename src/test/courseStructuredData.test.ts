import { describe, it, expect } from 'vitest';
import { courseSeo, courseStructuredData, jsonLdText } from '../lib/courseStructuredData';

const course = { id: 'c-1', title: 'Contract redlining', description: 'Learn redlining.', level: 'Beginner', duration: '4 weeks', price_usd: 4900, keywords: 'CLM, redlining', thumbnail_url: '/api/assets/cover.png', instructor_name: 'Satyam Raj', has_certification: 1, certification_name: 'Redlining certificate', language_tags: 'en', page_json: JSON.stringify({ seo_title: 'Contract redlining course | SpotCLM Academy', meta_description: 'Redline contracts with confidence.', outcomes: ['Spot one-sided clauses'] }) };

describe('course structured data (X12)', () => {
  it('uses the approved SEO title and meta description', () => {
    expect(courseSeo(course)).toEqual({ title: 'Contract redlining course | SpotCLM Academy', description: 'Redline contracts with confidence.' });
    expect(courseSeo({ id: 'x', title: 'Plain', description: 'Own text' })).toEqual({ title: 'Plain | SpotCLM Academy', description: 'Own text' });
  });
  it('builds a schema.org Course with the price, outcomes and certificate', () => {
    const d = courseStructuredData(course) as any;
    expect(d['@type']).toBe('Course');
    expect(d.url).toBe('https://academy.spotclm.com/courses/c-1');
    expect(d.provider.name).toBe('SpotCLM Academy');
    expect(d.offers[0]).toMatchObject({ category: 'Paid', price: '49.00', priceCurrency: 'USD' });
    expect(d.teaches).toEqual(['Spot one-sided clauses']);
    expect(d.image).toBe('https://academy.spotclm.com/api/assets/cover.png');
    expect(d.educationalCredentialAwarded).toBe('Redlining certificate');
    expect(d.hasCourseInstance[0]).toMatchObject({ courseMode: 'Online', courseWorkload: '4 weeks' });
    expect((courseStructuredData({ id: 'f', title: 'Free one' }) as any).offers[0].category).toBe('Free');
  });
  it('never lets course text close the script tag, and survives bad page data', () => {
    const t = jsonLdText(courseStructuredData({ ...course, title: '</script><script>alert(1)</script>', page_json: '{not json' }));
    expect(t).not.toContain('</script>');
    expect(JSON.parse(t).name).toBe('</script><script>alert(1)</script>');
  });
});
