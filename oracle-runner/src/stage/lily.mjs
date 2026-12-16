// Lily, the CLM analyst the course follows: a hand-drawn Open Peeps character (art released under CC0, free for commercial use without credit),
// one fixed look, many expressions. lilyInner(face) returns the drawing as SVG content in a 704 x 704 box.
// faces: smile, smileBig, concerned, awe, explaining, calm, cute, driven, fear, serious ...
import { createAvatar } from '@dicebear/core';
import * as peeps from '@dicebear/open-peeps';

// Looks for the asking character, all from the same Open Peeps kit (no new artwork). `lily` is the default.
export const LOOKS = {
  lily: { head: 'bun2', skinColor: 'ae5d29', headContrastColor: '2c1b18', clothingColor: '8fa7df', accessories: 'glasses2' },
  priya: { head: 'long', skinColor: 'd08b5b', headContrastColor: '2c1b18', clothingColor: 'e279c7', accessories: '' },
  ananya: { head: 'hijab', skinColor: 'edb98a', headContrastColor: '4a312c', clothingColor: '78e185', accessories: 'glasses' },
  omar: { head: 'flatTop', skinColor: '694d3d', headContrastColor: '2c1b18', clothingColor: 'ffcf77', accessories: '' },
  mei: { head: 'bangs', skinColor: 'ffdbb4', headContrastColor: '2c1b18', clothingColor: '9ddadb', accessories: 'glasses3' },
  sam: { head: 'afro', skinColor: 'ae5d29', headContrastColor: '2c1b18', clothingColor: 'e78276', accessories: '' },
};
export const LOOK_NAMES = Object.keys(LOOKS);
export const LILY = { head: 'bun2', skinColor: 'ae5d29', headContrastColor: '2c1b18', clothingColor: '8fa7df', accessories: 'glasses2' };
const cache = new Map();

export function lilyInner(face = 'smile', look = 'lily') {
  const L = LOOKS[look] || LILY, key = `${look in LOOKS ? look : 'lily'}:${face}`;
  if (cache.has(key)) return cache.get(key);
  const svg = createAvatar(peeps, {
    seed: 'lily', face: [face], head: [L.head], skinColor: [L.skinColor], headContrastColor: [L.headContrastColor], clothingColor: [L.clothingColor],
    ...(L.accessories ? { accessories: [L.accessories], accessoriesProbability: 100 } : { accessoriesProbability: 0 }), facialHairProbability: 0, maskProbability: 0, size: 704,
  }).toString();
  // The kit clips each drawing to its square; the clip is dropped, and this hairstyle (drawn with a flat top) gets a round cap in the same solid black.
  const body = svg.replace(/^<\?xml[^>]*>/, '').replace(/<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/\s*clip-path="[^"]*"/g, '');
  const out = `<ellipse cx="237" cy="8" rx="93" ry="42" fill="#000000"/>${body}`;
  cache.set(key, out);
  return out;
}
