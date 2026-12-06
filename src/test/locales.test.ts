import { describe, it, expect } from 'vitest';
import {
  LANGS, langOf, cleanLocale, slotsFrom, budgetChars, sceneTexts, sourceHash, checkTranslation, captionCues, toVtt, withTrack, withoutTrack, canMoveLocale, LEAD, TAIL, MAX_TEMPO,
} from '../../functions/api/admin/academy/_locales';

const script = () => ({ scenes: [
  { id: 's1', narration: 'A contract is a promise the law will enforce. Each side gives something.' },
  { id: 's2', narration: 'Now look at the parts.' },
  { id: 's3', narration: 'Quiz time!', quiz: { question: 'Q?', options: ['a', 'b', 'c'], answer: 1, explanation: 'x' } },
] });
const chapters = [{ id: 's1', start: 0, end: 12 }, { id: 's2', start: 12, end: 20 }, { id: 's3', start: 20 }];

describe('languages', () => {
  it('knows the voice languages and accepts any other as captions only', () => {
    expect(LANGS.length).toBeGreaterThanOrEqual(22);
    expect(langOf('hi')).toMatchObject({ code: 'hi', name: 'Hindi', voice: true });
    expect(langOf('pt-BR')).toMatchObject({ code: 'pt-BR', name: 'Portuguese', voice: true });
    expect(langOf('ar').rtl).toBe(true);
    expect(langOf('mr', 'Marathi')).toMatchObject({ code: 'mr', name: 'Marathi', voice: false });
    expect(langOf('mr').cps).toBeGreaterThan(5);
  });
  it('cleans a language code and refuses what is not one', () => {
    expect(cleanLocale(' HI ')).toBe('');            // codes are lower case; a mistyped one is refused, not guessed
    expect(cleanLocale('hi')).toBe('hi');
    expect(cleanLocale('pt-br')).toBe('pt-BR');
    expect(cleanLocale('x')).toBe('');
    expect(cleanLocale('hello world')).toBe('');
    expect(cleanLocale(7)).toBe('');
  });
});

describe('scene time', () => {
  it('turns chapters into slots, the last one running to the end', () => {
    const s = slotsFrom(chapters, 31);
    expect(s.map(x => [x.id, x.start, x.end, x.seconds])).toEqual([['s1', 0, 12, 12], ['s2', 12, 20, 8], ['s3', 20, 31, 11]]);
    expect(slotsFrom([{ id: 'b', start: 10 }, { id: 'a', start: 0 }], 30).map(x => x.id)).toEqual(['a', 'b']);
    expect(slotsFrom([], 30)).toEqual([]);
  });
  it('a scene can say about its time at the language pace, less the breath before and after', () => {
    const slot = slotsFrom(chapters, 31)[0];
    expect(budgetChars(slot, langOf('es'))).toBe(Math.floor((12 - LEAD - TAIL) * 15.5 * 1.12));
    expect(budgetChars(slot, langOf('zh'))).toBeLessThan(budgetChars(slot, langOf('es')) / 2);
    expect(budgetChars({ id: 'x', start: 0, end: 0.4, seconds: 0.4 }, langOf('es'))).toBe(0);
  });
});

describe('what is translated', () => {
  it('lists the narration of each scene, and a question scene as the quiz line', () => {
    expect(sceneTexts(script())).toEqual([
      { id: 's1', text: 'A contract is a promise the law will enforce. Each side gives something.', quiz: false },
      { id: 's2', text: 'Now look at the parts.', quiz: false }, { id: 's3', text: 'Quiz time!', quiz: true }]);
  });
  it('the fingerprint changes with the words and not with anything else', () => {
    const a = sourceHash(script()), s = script();
    expect(sourceHash(s)).toBe(a);
    (s.scenes[0] as any).mood = 'calm'; (s.scenes[0] as any).card = { type: 'hook' };
    expect(sourceHash(s)).toBe(a);
    s.scenes[1].narration = 'Now look at the main parts.';
    expect(sourceHash(s)).not.toBe(a);
    expect(a).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe('checking a translation', () => {
  const slots = slotsFrom(chapters, 31), hi = langOf('hi');
  it('is fine when every scene has text that fits', () => {
    const r = checkTranslation(slots, { s1: 'अनुबंध एक वादा है।', s2: 'अब हिस्सों को देखें।', s3: 'प्रश्न का समय!' }, hi, sceneTexts(script()));
    expect(r).toMatchObject({ ok: true, problems: [], missing: [], over: [] });
  });
  it('lists missing scenes, lines that cannot fit, and unknown scenes', () => {
    const r = checkTranslation(slots, { s1: 'अ'.repeat(400), s2: '  ', zz: 'x' }, hi, sceneTexts(script()));
    expect(r.ok).toBe(false);
    expect(r.missing).toEqual(['s2', 's3']);
    expect(r.over[0]).toMatchObject({ id: 's1', chars: 400 });
    expect(r.problems.join('\n')).toMatch(/Scene s1: 400 characters will not fit its 12.0 seconds/);
    expect(r.problems.join('\n')).toMatch(/no scene "zz"/);
  });
  it('a scene that has nothing to say in English needs nothing in the other language', () => {
    const src = [{ id: 's1', text: 'Hello.' }, { id: 's2', text: '' }];
    expect(checkTranslation(slotsFrom([{ id: 's1', start: 0, end: 5 }, { id: 's2', start: 5, end: 9 }], 9), { s1: 'Hola.' }, langOf('es'), src).ok).toBe(true);
  });
});

describe('captions', () => {
  it('splits a text at sentences and shares the time by length, ending exactly at the end', () => {
    const c = captionCues('A contract is a promise. It is enforced by the law, so each side must keep it.', 10, 20);
    expect(c.length).toBe(2);
    expect(c[0].start).toBe(10);
    expect(c[c.length - 1].end).toBe(20);
    expect(c[0].end).toBe(c[1].start);
    expect(c[0].end).toBeLessThan(15);
  });
  it('splits a long sentence at a comma or a space, never in a word, and each cue is short', () => {
    const long = 'When both sides agree on the price, the date and the work to be done, the agreement is formed and the law will help to enforce it if one side does not keep its word.';
    const c = captionCues(long, 0, 20);
    expect(c.length).toBeGreaterThan(1);
    expect(c.every(x => x.text.length <= 90)).toBe(true);
    expect(c.map(x => x.text).join(' ')).toBe(long);
  });
  it('returns nothing for no text or no time', () => { expect(captionCues('', 0, 5)).toEqual([]); expect(captionCues('Hi', 5, 5)).toEqual([]); });
  it('writes WebVTT the player can read', () => {
    expect(toVtt([{ start: 0, end: 2.5, text: 'Hello' }, { start: 3661.5, end: 3662, text: 'World' }])).toBe('WEBVTT\n\n1\n00:00:00.000 --> 00:00:02.500\nHello\n\n2\n01:01:01.500 --> 01:01:02.000\nWorld\n');
  });
});

describe('tracks on the video block', () => {
  it('a new voice replaces the same language and never removes another', () => {
    const a = withTrack(undefined, { lang: 'hi', label: 'Hindi', src: '/api/assets/a.mp3' });
    const b = withTrack(a, { lang: 'es', label: 'Spanish', src: '/api/assets/b.mp3' });
    const c = withTrack(b, { lang: 'HI', label: 'Hindi', src: '/api/assets/c.mp3' });
    expect(c.map(t => `${t.lang}:${t.src}`)).toEqual(['es:/api/assets/b.mp3', 'HI:/api/assets/c.mp3']);
    expect(withoutTrack(c, 'es').map(t => t.lang)).toEqual(['HI']);
    expect(withoutTrack(undefined, 'es')).toEqual([]);
  });
});

describe('the life of a language', () => {
  it('writes, is reviewed, is voiced, goes live; a change sends it back to review or writing', () => {
    expect(canMoveLocale('writing', 'review')).toBe(true);
    expect(canMoveLocale('review', 'rendering')).toBe(true);
    expect(canMoveLocale('rendering', 'published')).toBe(true);
    expect(canMoveLocale('published', 'review')).toBe(true);
    expect(canMoveLocale('writing', 'published')).toBe(false);
    expect(canMoveLocale('rendering', 'review')).toBe(false);
    expect(canMoveLocale('nope', 'review')).toBe(false);
  });
});

describe('the server and the worker agree', () => {
  it('have the same languages, speaking speeds and limits', async () => {
    const w: any = await import('../../oracle-runner/src/locale/fit.mjs');
    expect(Object.fromEntries(LANGS.map(l => [l.code, l.cps]))).toEqual(w.CPS);
    expect(LANGS.every(l => l.voice === w.hasVoice(l.code))).toBe(true);
    expect([w.LEAD, w.TAIL, w.MAX_TEMPO, w.DEFAULT_CPS]).toEqual([LEAD, TAIL, MAX_TEMPO, langOf('zz').cps]);
    const slot = slotsFrom(chapters, 31)[0];
    for (const l of ['es', 'hi', 'ja', 'zz']) expect(w.budgetChars(slot.seconds, l)).toBe(budgetChars(slot, langOf(l)));
    const text = 'When both sides agree on the price, the date and the work to be done, the agreement is formed and the law will help to enforce it if one side does not keep its word.';
    expect(w.captionCues(text, 3, 15)).toEqual(captionCues(text, 3, 15));
    expect(w.toVtt(w.captionCues(text, 3, 15))).toBe(toVtt(captionCues(text, 3, 15)));
  });
});
