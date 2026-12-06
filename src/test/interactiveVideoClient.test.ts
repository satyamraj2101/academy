import { describe, it, expect } from 'vitest';
import { parseContent, stopsOf, stopIndexAt, chapterAt, hintFor, mergeRanges, WatchTracker, firstUnwatched, formatTime, type IVContent } from '../lib/interactiveVideo';

const content: IVContent = {
  v: 1, videoId: 'v', title: 'T', src: '/api/assets/x.mp4', duration: 100,
  stations: [{ id: 'front', name: 'Front desk' }, { id: 'rev', name: 'Review table' }],
  chapters: [
    { index: 0, id: 'a', title: 'Intro', station: 'front', start: 0, end: 20, hint: 'say hi' },
    { index: 1, id: 'b', title: 'Hook', station: 'front', start: 20.5, end: 40, keyPoint: 'key' },
    { index: 2, id: 'c', title: 'Why', station: 'rev', start: 43, end: 70 },
    { index: 3, id: 'd', title: 'Recap', station: 'front', start: 73, end: 100 },
  ],
  checkpoints: [],
};

describe('route', () => {
  it('merges consecutive scenes at one station and treats a revisit as a new stop', () => {
    const stops = stopsOf(content);
    expect(stops.map(s => s.name)).toEqual(['Front desk', 'Review table', 'Front desk']);
    expect(stops[0]).toMatchObject({ start: 0, end: 40, chapterIds: ['a', 'b'] });
  });
  it('a ship ride belongs to the stop it is leaving', () => {
    const stops = stopsOf(content);
    expect(stopIndexAt(stops, 41)).toBe(0);
    expect(stopIndexAt(stops, 43)).toBe(1);
    expect(stopIndexAt(stops, 72)).toBe(1);
    expect(stopIndexAt(stops, 90)).toBe(2);
  });
  it('finds the chapter for a time, including times during a ride', () => {
    expect(chapterAt(content.chapters, 41)?.id).toBe('b');
    expect(chapterAt(content.chapters, 999)?.id).toBe('d');
    expect(chapterAt(content.chapters, 0)?.id).toBe('a');
  });
});

describe('hints and parsing', () => {
  it('prefers the hint, then the key point, then a friendly fallback', () => {
    expect(hintFor(content.chapters[0])).toBe('say hi');
    expect(hintFor(content.chapters[1])).toBe('key');
    expect(hintFor(content.chapters[2])).toMatch(/Nothing to add/);
    expect(hintFor(undefined)).toMatch(/Nothing to add/);
  });
  it('only accepts published interactive videos', () => {
    expect(parseContent(JSON.stringify(content))?.videoId).toBe('v');
    expect(parseContent('{"src":"x"}')).toBeNull();
    expect(parseContent('not json')).toBeNull();
  });
  it('formats times', () => expect(formatTime(125.9)).toBe('2:05'));
});

describe('WatchTracker', () => {
  const play = (tr: WatchTracker, from: number, to: number) => { for (let t = from; t <= to; t += 0.25) tr.tick(t, true); };
  it('counts played time only', () => {
    const tr = new WatchTracker();
    play(tr, 0, 10);
    tr.tick(10, false);
    expect(tr.seconds()).toBeCloseTo(10, 0);
  });
  it('a seek forward does not count as watching the skipped part', () => {
    const tr = new WatchTracker();
    play(tr, 0, 5);
    play(tr, 60, 65); // jumped ahead
    expect(tr.seconds()).toBeCloseTo(10, 0);
    expect(tr.snapshot()).toHaveLength(2);
  });
  it('re-watching earlier material does not double count', () => {
    const tr = new WatchTracker();
    play(tr, 0, 10);
    play(tr, 2, 8); // went back and replayed
    expect(tr.seconds()).toBeCloseTo(10, 0);
  });
  it('keeps what was watched in an earlier session', () => {
    const tr = new WatchTracker([[0, 30]]);
    play(tr, 30, 40);
    expect(tr.seconds()).toBeCloseTo(40, 0);
  });
  it('merges touching ranges', () => expect(mergeRanges([[0, 10], [10.2, 20], [50, 60]])).toEqual([[0, 20], [50, 60]]));

  // ISS-063: a lesson stuck at 99% with "100% watched" although the whole video was played.
  const playTimed = (tr: WatchTracker, from: number, to: number, stepS: number, wallStepMs: number, wall0 = 0) => {
    let wall = wall0;
    for (let t = from; t <= to + 1e-9; t += stepS) { tr.tick(t, true, wall); wall += wallStepMs; }
    return wall;
  };
  it('a late timer (busy page, background tab, 2x speed) does not lose the seconds in between', () => {
    const tr = new WatchTracker();
    const wall = playTimed(tr, 0, 60, 2, 1000); // 2x speed, ticks a full second apart: 2 s of video per tick
    tr.tick(60, false, wall);
    expect(tr.seconds()).toBeCloseTo(60, 0);
    expect(tr.snapshot()).toHaveLength(1);
  });
  it('a background tab ticking once a minute still counts what was played', () => {
    const tr = new WatchTracker();
    const wall = playTimed(tr, 0, 300, 60, 60_000);
    tr.tick(300, false, wall);
    expect(tr.seconds()).toBeCloseTo(300, 0);
  });
  it('a jump faster than real time is still a seek', () => {
    const tr = new WatchTracker();
    const wall = playTimed(tr, 0, 5, 0.2, 200);
    playTimed(tr, 60, 65, 0.2, 200, wall); // 55 s further after 0.2 s of real time
    expect(tr.seconds()).toBeCloseTo(10, 0);
    expect(tr.snapshot()).toHaveLength(2);
  });
  it('a reported seek closes the stretch even when the jump is small', () => {
    const tr = new WatchTracker();
    const wall = playTimed(tr, 0, 5, 0.2, 200);
    tr.seek();
    playTimed(tr, 6.2, 10, 0.2, 200, wall);
    expect(tr.snapshot()).toEqual([[0, expect.closeTo(5, 1)], [6.2, expect.closeTo(10, 1)]]);
  });
  it('pausing or reaching the end keeps the last fraction of a second', () => {
    const tr = new WatchTracker();
    const wall = playTimed(tr, 0, 119.8, 0.2, 200);
    tr.tick(120, false, wall); // 'ended' at the real end, after the last tick saw 119.8
    expect(tr.snapshot()).toEqual([[0, 120]]);
  });
});

describe('firstUnwatched', () => {
  it('finds the start of the first part not played', () => expect(firstUnwatched([[0, 40], [52, 120]], 120)).toBe(40));
  it('finds a missing start', () => expect(firstUnwatched([[51, 120]], 120)).toBe(0));
  it('finds a missing end', () => expect(firstUnwatched([[0, 100]], 120)).toBe(100));
  it('ignores gaps under a second and returns null when all was played', () => expect(firstUnwatched([[0, 50], [50.6, 119.5]], 120)).toBeNull());
});

import { captionAt } from '../lib/interactiveVideo';
describe('captionAt', () => {
  const list = [{ start: 0, end: 2, text: 'a' }, { start: 2.1, end: 4, text: 'b' }, { start: 6, end: 8, text: 'c', who: 'lily' as const }];
  it('finds the line being spoken', () => {
    expect(captionAt(list, 1)?.text).toBe('a');
    expect(captionAt(list, 3)?.text).toBe('b');
    expect(captionAt(list, 7)?.who).toBe('lily');
  });
  it('shows nothing in the gaps, before the start, or with no captions', () => {
    expect(captionAt(list, 5)).toBeUndefined();
    expect(captionAt(list, 9)).toBeUndefined();
    expect(captionAt(undefined, 1)).toBeUndefined();
    expect(captionAt([], 1)).toBeUndefined();
  });
});
