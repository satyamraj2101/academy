import { beforeEach, describe, expect, it } from 'vitest';
import { addBookmark, finishFirstText, loadSpeed, nextUnlocksIn, parseBookmarks, removeBookmark, saveSpeed, sectionMinutes, shortcutFor, SPEED_KEY } from '../lib/playerPrefs';

beforeEach(() => { try { localStorage.removeItem(SPEED_KEY); } catch { /* */ } });

describe('playback speed', () => {
  it('defaults to 1 and remembers a valid speed', () => {
    expect(loadSpeed()).toBe(1);
    saveSpeed(1.5);
    expect(loadSpeed()).toBe(1.5);
  });
  it('ignores a saved value that is not an allowed speed', () => {
    localStorage.setItem(SPEED_KEY, '9');
    expect(loadSpeed()).toBe(1);
  });
});

describe('shortcuts', () => {
  const press = (key: string, target: any = { tagName: 'DIV' }) => shortcutFor({ key, target });
  it('maps the documented keys', () => {
    expect(press(' ')).toBe('toggle');
    expect(press('ArrowLeft')).toBe('back');
    expect(press('ArrowRight')).toBe('forward');
    expect(press('n')).toBe('next-section');
    expect(press('/')).toBe('panel');
    expect(press('?')).toBe('help');
    expect(press('b')).toBe('bookmark');
  });
  it('never fires while typing, and Space on a button stays a click', () => {
    expect(press('n', { tagName: 'TEXTAREA' })).toBeNull();
    expect(press('/', { tagName: 'INPUT' })).toBeNull();
    expect(press(' ', { tagName: 'BUTTON' })).toBeNull();
    expect(press('n', { tagName: 'DIV', isContentEditable: true })).toBeNull();
  });
  it('leaves browser shortcuts alone', () => {
    expect(shortcutFor({ key: 'n', ctrlKey: true, target: { tagName: 'DIV' } })).toBeNull();
    expect(shortcutFor({ key: 'b', metaKey: true, target: { tagName: 'DIV' } })).toBeNull();
  });
});

describe('bookmarks', () => {
  it('keeps them in video order, names an unnamed one by its time, and ignores a repeat second', () => {
    let l = addBookmark([], 95.7, '', 1);
    l = addBookmark(l, 12, 'Definition', 2);
    l = addBookmark(l, 12.4, 'Again', 3);
    expect(l.map(b => b.time)).toEqual([12, 95]);
    expect(l[1].label).toBe('At 1:35');
  });
  it('puts a place-in-the-notes bookmark last and can remove one', () => {
    let l = addBookmark([], null, 'Clause list', 1);
    l = addBookmark(l, 5, '', 2);
    expect(l.map(b => b.time)).toEqual([5, null]);
    expect(removeBookmark(l, l[0].id)).toHaveLength(1);
  });
  it('drops junk from storage', () => {
    expect(parseBookmarks('not json')).toEqual([]);
    expect(parseBookmarks(JSON.stringify([{ id: 'a', time: 3, label: 'ok' }, { id: 5 }, null]))).toHaveLength(1);
  });
});

describe('frame, gate and locked lessons', () => {
  it('estimates minutes plainly', () => {
    expect(sectionMinutes('reading', { text: 'word '.repeat(400) })).toBe(2);
    expect(sectionMinutes('reading', { text: '' })).toBe(0);
    expect(sectionMinutes('video', { videoMinutes: 7.4 })).toBe(7);
    expect(sectionMinutes('quiz')).toBe(5);
  });
  it('words the gate as Next unlocks in 0:42', () => {
    expect(nextUnlocksIn(42)).toBe('Next unlocks in 0:42');
  });
  it('names the first unfinished earlier lesson for a locked one', () => {
    const ls = [{ id: 'a', title: 'Intro', completed: true }, { id: 'b', title: 'Scope', completed: false }, { id: 'c', title: 'Risks', completed: false }];
    expect(finishFirstText(ls, 'c')?.title).toBe('Scope');
    expect(finishFirstText(ls, 'c')?.sentence).toContain('"Scope"');
    expect(finishFirstText(ls, 'b')).toBeNull();
    expect(finishFirstText(ls, 'a')).toBeNull();
  });
});
