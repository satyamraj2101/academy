// How much lesson text there is to make a video from. The same limits as the engine (oracle-runner/src/stage/plan-fix.mjs): under 120 characters there is
// nothing to write from, under 700 the video will be very short and may repeat itself, under 1,200 it will be a little shorter.
export const MIN_TEXT = 120;
export const VERY_SHORT_TEXT = 700;
export const SHORT_TEXT = 1200;

export type TextLevel = 'too-little' | 'very-short' | 'short' | 'ok';

export function lessonTextLevel(chars: number): { level: TextLevel; label: string; hint: string } {
  const n = Math.max(0, Math.floor(Number(chars) || 0));
  if (n < MIN_TEXT) return { level: 'too-little', label: 'Too little text', hint: `Only ${n} characters of lesson text: write the lesson first.` };
  if (n < VERY_SHORT_TEXT) return { level: 'very-short', label: 'Very short text', hint: `${n} characters of lesson text. The video will be short and may repeat itself. Add more text for a fuller video.` };
  if (n < SHORT_TEXT) return { level: 'short', label: 'Short text', hint: `${n} characters of lesson text, so the video will be a little shorter. More text gives a fuller video.` };
  return { level: 'ok', label: '', hint: '' };
}
