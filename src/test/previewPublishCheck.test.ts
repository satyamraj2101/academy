// A11: a paid course must have one free preview lesson with a video before it can be published; a free course needs none.
import { describe, it, expect } from 'vitest';
import { checkPackage } from '../../functions/api/admin/academy/_publishCheck';

const pkg = (course: any, lessons: any[], blocks: any[] = []) => ({ course: { title: 'Foundation', description: 'A course about contracts and how to read them', level: 'Beginner', category: 'CLM', has_certification: 1, ...course }, lessons, blocks, quizzes: [], media: [], assets: [], modules: [] }) as any;
const ids = (p: any) => checkPackage(p).filter(f => f.id === 'no-preview');
const video = [{ lesson_id: 'L1', section_type: 'interactive_video', content: '{}' }];

describe('the free preview check', () => {
  it('blocks a paid course that has no free preview lesson, and says how to fix it', () => {
    const f = ids(pkg({ price_usd: 30, price_inr: 2500 }, [{ id: 'L1', title: 'One', is_preview: 0 }], video));
    expect(f).toHaveLength(1); expect(f[0].level).toBe('block'); expect(f[0].text).toMatch(/free preview lesson with a video/); expect(f[0].text).toMatch(/Free preview/);
  });
  it('blocks a preview lesson that has no video, naming it', () => {
    const f = ids(pkg({ price_inr: 2500 }, [{ id: 'L1', title: 'Intro', is_preview: 1 }], []));
    expect(f).toHaveLength(1); expect(f[0].text).toMatch(/has no video/); expect(f[0].lessons).toEqual(['Intro']);
  });
  it('passes a paid course whose preview lesson has a video (a block or the older video address)', () => {
    expect(ids(pkg({ price_usd: 30 }, [{ id: 'L1', title: 'One', is_preview: 1 }], video))).toHaveLength(0);
    expect(ids(pkg({ price_usd: 30 }, [{ id: 'L1', title: 'One', is_preview: 1, video_url: '/api/assets/videos/a.mp4' }]))).toHaveLength(0);
  });
  it('asks nothing of a free course', () => {
    expect(ids(pkg({ price_usd: 0, price_inr: 0 }, [{ id: 'L1', title: 'One', is_preview: 0 }], video))).toHaveLength(0);
  });
});
