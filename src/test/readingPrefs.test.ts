import { describe, it, expect, beforeEach } from 'vitest';
import { parsePrefs, storageKey, clampStep, setReadingUser, updateReadingPrefs, resetReadingStore, TEXT_STEPS, CAPTION_STEPS, DEFAULT_PREFS } from '../lib/readingPrefs';
import { trackChoices, pickTrack, parseCaptionFile, languageName } from '../lib/captionTracks';
import { buildVideoContent } from '../../functions/api/academy/_interactiveVideo';

beforeEach(() => { localStorage.clear(); resetReadingStore(); });

describe('reading preferences', () => {
  it('starts from the defaults and ignores junk', () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('{bad')).toEqual(DEFAULT_PREFS);
    expect(parsePrefs(JSON.stringify({ textStep: 99, captionStep: -4, captionLang: '<script>' }))).toEqual({ textStep: TEXT_STEPS.length - 1, captionStep: 0, captionLang: null, audioLang: null, volume: 100 });
    expect(parsePrefs(JSON.stringify({ textStep: 'big' })).textStep).toBe(DEFAULT_PREFS.textStep);
    expect(clampStep(2.5, 5, 1)).toBe(1);
  });
  it('keeps what a learner chose, and keeps each learner separate', () => {
    setReadingUser('ann');
    updateReadingPrefs({ textStep: 4, captionStep: 3, captionLang: 'hi' });
    expect(JSON.parse(localStorage.getItem(storageKey('ann'))!)).toEqual({ textStep: 4, captionStep: 3, captionLang: 'hi', audioLang: null, volume: 100 });
    setReadingUser('bob');
    expect(JSON.parse(localStorage.getItem(storageKey('bob')) || 'null')).toBeNull(); // nothing leaks across
    updateReadingPrefs({ textStep: 0 });
    setReadingUser('ann');
    updateReadingPrefs({}); // reload ann
    expect(JSON.parse(localStorage.getItem(storageKey('ann'))!).textStep).toBe(4);
  });
  it('never goes past the smallest or largest step', () => {
    setReadingUser('cy');
    updateReadingPrefs({ textStep: 100, captionStep: 100 });
    expect(JSON.parse(localStorage.getItem(storageKey('cy'))!)).toMatchObject({ textStep: TEXT_STEPS.length - 1, captionStep: CAPTION_STEPS.length - 1 });
    updateReadingPrefs({ textStep: -5 });
    expect(JSON.parse(localStorage.getItem(storageKey('cy'))!).textStep).toBe(0);
  });
});

describe('audio preferences', () => {
  it('keeps the spoken language and volume, within range', () => {
    setReadingUser('dee');
    updateReadingPrefs({ audioLang: 'es', volume: 40 });
    expect(JSON.parse(localStorage.getItem(storageKey('dee'))!)).toMatchObject({ audioLang: 'es', volume: 40 });
    updateReadingPrefs({ volume: 250 });
    expect(JSON.parse(localStorage.getItem(storageKey('dee'))!).volume).toBe(100);
    updateReadingPrefs({ volume: -3 });
    expect(JSON.parse(localStorage.getItem(storageKey('dee'))!).volume).toBe(0);
    expect(parsePrefs(JSON.stringify({ audioLang: 'not a code', volume: 'loud' }))).toMatchObject({ audioLang: null, volume: 100 });
  });
});

describe('caption tracks', () => {
  const tracks = [{ lang: 'hi', label: 'Hindi', src: '/api/assets/hi.vtt' }, { lang: 'HI', label: 'dup', src: '/api/assets/x.vtt' }, { lang: 'x', label: 'bad', src: '/a' }, { lang: 'es', label: '', src: '/api/assets/es.json' }];
  it('lists the original first, then each usable language once', () => {
    const c = trackChoices('English', tracks);
    expect(c.map(x => x.label)).toEqual(['English', 'Hindi', 'es']);
    expect(c[0].isDefault).toBe(true);
    expect(trackChoices('English', undefined)).toHaveLength(1);
  });
  it('picks the saved language when the video has it, otherwise the original', () => {
    const c = trackChoices('English', tracks);
    expect(pickTrack(c, 'hi').lang).toBe('hi');
    expect(pickTrack(c, 'HI').lang).toBe('hi');
    expect(pickTrack(c, 'fr').isDefault).toBe(true);
    expect(pickTrack(c, null).isDefault).toBe(true);
  });
  it('reads JSON caption files, both a plain list and one wrapped in captions', () => {
    const cues = [{ start: 2, end: 4, text: 'Second' }, { start: 0, end: 1.5, text: 'First', who: 'lily' }, { start: 5, end: 4, text: 'backwards' }, { start: 6, end: 7, text: '  ' }];
    expect(parseCaptionFile(JSON.stringify(cues))).toEqual([{ start: 0, end: 1.5, text: 'First', who: 'lily' }, { start: 2, end: 4, text: 'Second' }]);
    expect(parseCaptionFile(JSON.stringify({ captions: cues }))).toHaveLength(2);
    expect(parseCaptionFile('[]')).toBeNull();
    expect(parseCaptionFile('{"nope":1}')).toBeNull();
  });
  it('reads WebVTT: timings, multi-line cues, tags stripped, voice for Lily', () => {
    const vtt = 'WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.500\nHello <b>there</b>,\nlearner.\n\n00:01:02.250 --> 00:01:04.000\n<v Lily>A question?</v>\n\nNOTE skip me\n\n00:00:10.000 --> 00:00:09.000\nbackwards';
    expect(parseCaptionFile(vtt)).toEqual([{ start: 1, end: 3.5, text: 'Hello there, learner.' }, { start: 62.25, end: 64, text: 'A question?', who: 'lily' }]);
    expect(parseCaptionFile('plain text')).toBeNull();
    expect(parseCaptionFile('')).toBeNull();
  });
  it('names a language, falling back to its code', () => {
    expect(languageName('en')).toMatch(/English/i);
    expect(languageName('zz-not-real-code-xyz')).toBeTruthy();
  });
});

describe('audio tracks in published video content', () => {
  const base = { src: '/api/assets/a.mp4', title: 'T', duration: 100, chapters: [{ id: 'a', title: 'A', start: 0, end: 100 }], checkpoints: [] };
  it('keeps valid audio tracks and the language of the original sound', () => {
    const { content } = buildVideoContent({ ...base, audioLang: 'en', audioTracks: [{ lang: 'hi', label: 'Hindi', src: '/api/assets/hi.mp3' }] }, 'v1');
    expect(content?.audioTracks).toEqual([{ lang: 'hi', label: 'Hindi', src: '/api/assets/hi.mp3' }]);
    expect(content?.audioLang).toBe('en');
    expect(buildVideoContent(base, 'v1').content?.audioTracks).toBeUndefined();
  });
  it('refuses a bad code, an unsafe address or a repeated language', () => {
    expect(buildVideoContent({ ...base, audioTracks: [{ lang: '??', src: '/api/assets/a.mp3' }] }, 'v').error).toMatch(/language code/);
    expect(buildVideoContent({ ...base, audioTracks: [{ lang: 'hi', src: 'file:///c/x.mp3' }] }, 'v').error).toMatch(/src must be/);
    expect(buildVideoContent({ ...base, audioTracks: [{ lang: 'hi', src: '/api/assets/a.mp3' }, { lang: 'HI', src: '/api/assets/b.mp3' }] }, 'v').error).toMatch(/repeats/);
  });
});

describe('caption tracks in published video content', () => {
  const base = { src: '/api/assets/a.mp4', title: 'T', duration: 100, chapters: [{ id: 'a', title: 'A', start: 0, end: 100 }], checkpoints: [] };
  it('keeps valid tracks and the language of the default captions', () => {
    const { content } = buildVideoContent({ ...base, captionsLang: 'en', captionTracks: [{ lang: 'hi', label: 'Hindi', src: '/api/assets/hi.vtt' }, { lang: 'es', src: 'https://cdn.example.com/es.json' }] }, 'v1');
    expect(content?.captionTracks).toEqual([{ lang: 'hi', label: 'Hindi', src: '/api/assets/hi.vtt' }, { lang: 'es', label: 'es', src: 'https://cdn.example.com/es.json' }]);
    expect(content?.captionsLang).toBe('en');
    expect(buildVideoContent(base, 'v1').content?.captionTracks).toBeUndefined();
  });
  it('refuses a bad code, an unsafe address, or a repeated language', () => {
    expect(buildVideoContent({ ...base, captionTracks: [{ lang: 'english please', src: '/api/assets/a.vtt' }] }, 'v').error).toMatch(/language code/);
    expect(buildVideoContent({ ...base, captionTracks: [{ lang: 'hi', src: 'javascript:alert(1)' }] }, 'v').error).toMatch(/src must be/);
    expect(buildVideoContent({ ...base, captionTracks: [{ lang: 'hi', src: '/api/assets/../x.vtt' }] }, 'v').error).toMatch(/src must be/);
    expect(buildVideoContent({ ...base, captionTracks: [{ lang: 'hi', src: '/api/assets/a.vtt' }, { lang: 'HI', src: '/api/assets/b.vtt' }] }, 'v').error).toMatch(/repeats/);
  });
});
