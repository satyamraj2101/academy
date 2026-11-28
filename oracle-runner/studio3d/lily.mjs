// Lily, the CLM analyst the course follows. A hand-drawn Open Peeps character (art released under CC0, so it is free for commercial use without credit),
// with one fixed look and many expressions. `lilyInner(face)` returns the drawing as SVG content in a 704 x 704 box, ready to place inside any card.
//   faces: smile, smileBig, concerned, awe, explaining, calm, cute, driven, fear, serious, ...
import { createAvatar } from '@dicebear/core';
import * as peeps from '@dicebear/open-peeps';

export const LILY = { head: 'bun2', skinColor: 'ae5d29', headContrastColor: '2c1b18', clothingColor: '8fa7df', accessories: 'glasses2' };

export function lilyInner(face = 'smile') {
  const svg = createAvatar(peeps, {
    seed: 'lily', face: [face], head: [LILY.head], skinColor: [LILY.skinColor], headContrastColor: [LILY.headContrastColor], clothingColor: [LILY.clothingColor],
    accessories: [LILY.accessories], accessoriesProbability: 100, facialHairProbability: 0, maskProbability: 0, size: 704,
  }).toString();
  // The kit clips every drawing to its square, which cuts a tall bun flat; the clip is dropped so the whole hairstyle shows.
  const body = svg.replace(/^<\?xml[^>]*>/, '').replace(/<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/\s*clip-path="[^"]*"/g, '');
  // This hairstyle is drawn with a flat top where the kit's square ends; a round cap in the same solid colour completes the bun.
  return `<ellipse cx="237" cy="8" rx="93" ry="42" fill="#000000"/>` + body;
}
