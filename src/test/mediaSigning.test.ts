// @vitest-environment node
// Signed media links: a link names one file, one holder and one deadline; it cannot be changed, moved to another file or used late. And the pieces that sign a lesson's media.
import { describe, it, expect } from 'vitest';
import { PREVIEW_TTL_SECONDS, USER_TTL_SECONDS, assetKeyOf, isMediaKey, keyFromPath, mediaKeysOf, signAddress, signLesson, signMedia, signVideoBlock, verifyMedia } from '../../functions/api/academy/_media';

const SECRET = 'test-secret-for-media-links';
const NOW = Date.parse('2026-12-16T10:00:00Z');
const parse = (link: string) => { const u = new URL(link, 'https://x.test'); return { key: keyFromPath(u.pathname.replace('/api/academy/media/', '').split('/')), q: { e: u.searchParams.get('e'), u: u.searchParams.get('u'), s: u.searchParams.get('s') } }; };

describe('what counts as media', () => {
  it('video, voice and caption files and the video folders are media; pictures and documents are not', () => {
    for (const k of ['uploads/a/b.mp4', 'x.webm', 'x.M4A', 'c/x.vtt', 'videos/abc/final', 'audio/x', 'captions/en']) expect(isMediaKey(k), k).toBe(true);
    for (const k of ['uploads/cover.png', 'docs/guide.pdf', 'x.jpg', 'x.svg']) expect(isMediaKey(k), k).toBe(false);
  });
  it('only an /api/assets address of a media file is a media address', () => {
    expect(assetKeyOf('/api/assets/uploads/a%20b.mp4?x=1')).toBe('uploads/a b.mp4');
    expect(assetKeyOf('/api/assets/uploads/odd.name')).toBe('uploads/odd.name');       // a media field is signed whatever the file is called
    for (const v of ['https://cdn.example/x.mp4', '/api/academy/media/x.mp4?e=1', '/api/assets/../x.mp4', 5, null]) expect(assetKeyOf(v)).toBeNull();
  });
});

describe('a signed link', () => {
  it('verifies for its file, its holder and its time, and says who it is for', async () => {
    const link = await signMedia(SECRET, 'uploads/a/lesson 1.mp4', { kind: 'user', id: 'U1' }, USER_TTL_SECONDS, NOW);
    const { key, q } = parse(link);
    expect(key).toBe('uploads/a/lesson 1.mp4');
    expect(await verifyMedia(SECRET, key, q, NOW + 1000)).toEqual({ ok: true, sub: { kind: 'user', id: 'U1' } });
    const pv = parse(await signMedia(SECRET, 'a.mp4', { kind: 'preview' }, PREVIEW_TTL_SECONDS, NOW));
    expect(await verifyMedia(SECRET, pv.key, pv.q, NOW)).toEqual({ ok: true, sub: { kind: 'preview' } });
  });
  it('stops working after its deadline', async () => {
    const { key, q } = parse(await signMedia(SECRET, 'a.mp4', { kind: 'preview' }, 60, NOW));
    expect(await verifyMedia(SECRET, key, q, NOW + 30_000)).toMatchObject({ ok: true });
    expect(await verifyMedia(SECRET, key, q, NOW + 61_000)).toMatchObject({ ok: false, status: 403, reason: expect.stringMatching(/expired/) });
  });
  it('cannot be used for another file, for another holder, with a changed deadline, or with another secret', async () => {
    const { key, q } = parse(await signMedia(SECRET, 'paid/lesson.mp4', { kind: 'user', id: 'U1' }, 3600, NOW));
    expect(await verifyMedia(SECRET, 'paid/other.mp4', q, NOW)).toMatchObject({ ok: false, status: 403 });          // a preview link cannot be pointed at a paid file
    expect(await verifyMedia(SECRET, key, { ...q, u: 'u:U2' }, NOW)).toMatchObject({ ok: false, status: 403 });
    expect(await verifyMedia(SECRET, key, { ...q, u: 'p' }, NOW)).toMatchObject({ ok: false, status: 403 });        // a learner link cannot become an anonymous one
    expect(await verifyMedia(SECRET, key, { ...q, e: String(Number(q.e) + 86400) }, NOW)).toMatchObject({ ok: false, status: 403 });
    expect(await verifyMedia('another-secret', key, q, NOW)).toMatchObject({ ok: false, status: 403 });
  });
  it('malformed links are refused outright', async () => {
    for (const q of [{ e: 'x', u: 'p', s: 'a'.repeat(64) }, { e: '1', u: 'p', s: 'short' }, { e: '1', u: 'bad', s: 'a'.repeat(64) }, { e: null, u: null, s: null }]) expect(await verifyMedia(SECRET, 'a.mp4', q as any, NOW)).toMatchObject({ ok: false, status: 400 });
    expect(await verifyMedia(SECRET, '../a.mp4', { e: '99999999999', u: 'p', s: 'a'.repeat(64) }, NOW)).toMatchObject({ ok: false });
  });
});

describe('signing a lesson', () => {
  const block = JSON.stringify({ videoId: 'v1', src: '/api/assets/videos/v1/final.mp4', srcPlain: '/api/assets/videos/v1/plain.mp4', captionsSrc: '/api/assets/videos/v1/en.vtt', captionTracks: [{ lang: 'hi', label: 'Hindi', src: '/api/assets/videos/v1/hi.vtt' }], audioTracks: [{ lang: 'hi', label: 'Hindi', src: '/api/assets/videos/v1/hi.m4a' }], scriptSrc: '/api/assets/videos/v1/script.json', poster: '/api/assets/uploads/cover.png', chapters: [] });
  it('every video, voice and caption address becomes a signed link, the script address is removed, pictures are left alone', async () => {
    const out = JSON.parse(await signVideoBlock(SECRET, block, { kind: 'preview' }, 3600));
    for (const v of [out.src, out.srcPlain, out.captionsSrc, out.captionTracks[0].src, out.audioTracks[0].src]) expect(v).toMatch(/^\/api\/academy\/media\/.+\?e=\d+&u=p&s=[0-9a-f]{64}$/);
    expect(out.scriptSrc).toBeUndefined(); expect(out.poster).toBe('/api/assets/uploads/cover.png'); expect(out.videoId).toBe('v1');
    expect(JSON.stringify(out)).not.toContain('/api/assets/videos');
  });
  it('signLesson covers the lesson\'s own video, video blocks and plain video blocks, and leaves text and other blocks as they are', async () => {
    const sections = [{ id: 's1', section_type: 'markdown', content: 'Read /api/assets/videos/not-a-video-field.mp4' }, { id: 's2', section_type: 'interactive_video', content: block }, { id: 's3', section_type: 'video', content: '/api/assets/uploads/a.mp4' }, { id: 's4', section_type: 'image', content: '/api/assets/uploads/p.png' }];
    const r = await signLesson(SECRET, { video_url: '/api/assets/uploads/legacy.mp4', title: 'x' } as any, sections, { kind: 'user', id: 'U1' }, 600);
    expect(r.lesson.video_url).toMatch(/\/api\/academy\/media\/uploads\/legacy\.mp4\?e=/);
    expect(r.sections[0].content).toBe(sections[0].content); expect(r.sections[3].content).toBe(sections[3].content);
    expect(r.sections[2].content).toMatch(/^\/api\/academy\/media\/uploads\/a\.mp4\?/); expect(JSON.parse(r.sections[1].content as string).src).toMatch(/u=u%3AU1/);
  });
  it('lists the media keys a lesson holds, so a preview link can be checked against them', () => {
    const keys = mediaKeysOf({ video_url: '/api/assets/uploads/legacy.mp4' }, [{ section_type: 'interactive_video', content: block }, { section_type: 'markdown', content: 'text' }]);
    expect(keys.sort()).toEqual(['uploads/legacy.mp4', 'videos/v1/en.vtt', 'videos/v1/final.mp4', 'videos/v1/hi.m4a', 'videos/v1/hi.vtt', 'videos/v1/plain.mp4'].sort());
  });
  it('an address that is not an asset (https, already signed) is returned as it was', async () => {
    expect(await signAddress(SECRET, 'https://cdn.example/x.mp4', { kind: 'preview' }, 60)).toBe('https://cdn.example/x.mp4');
  });
});
