// Lily, the CLM analyst the course follows: a hand-drawn Open Peeps character (art released under CC0, free for commercial use without credit),
// one fixed look, many expressions. lilyInner(face) returns the drawing as SVG content in a 704 x 704 box.
// faces: smile, smileBig, concerned, awe, explaining, calm, cute, driven, fear, serious ...
import { createAvatar } from '@dicebear/core';
import * as peeps from '@dicebear/open-peeps';

export const LILY = { head: 'bun2', skinColor: 'ae5d29', headContrastColor: '2c1b18', clothingColor: '8fa7df', accessories: 'glasses2' };
const cache = new Map();

export function lilyInner(face = 'smile') {
  if (cache.has(face)) return cache.get(face);
  const svg = createAvatar(peeps, {
    seed: 'lily', face: [face], head: [LILY.head], skinColor: [LILY.skinColor], headContrastColor: [LILY.headContrastColor], clothingColor: [LILY.clothingColor],
    accessories: [LILY.accessories], accessoriesProbability: 100, facialHairProbability: 0, maskProbability: 0, size: 704,
  }).toString();
  // The kit clips each drawing to its square; the clip is dropped, and this hairstyle (drawn with a flat top) gets a round cap in the same solid black.
  const body = svg.replace(/^<\?xml[^>]*>/, '').replace(/<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/\s*clip-path="[^"]*"/g, '');
  const out = `<ellipse cx="237" cy="8" rx="93" ry="42" fill="#000000"/>${body}`;
  cache.set(face, out);
  return out;
}
