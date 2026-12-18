// How fast Soomy talks. The voice is brought to a steady pace of characters per second OF ACTUAL SPEECH (a pause inside a line is not counted and is
// cut to PAUSE_CAP, so a long gap at a comma can neither hide a rushed line nor make a slow one drag). The base is a teacher's pace for beginners and
// VOICE_SPEED says how much faster than that the lessons are spoken: 1.20x (was 1.30x until Dec 2026; slowed a little because it sounded rushed). cloud/studio_tts.py holds the same numbers; a test compares them.
export const BASE_CPS = 15;
export const PAUSE_CAP = 0.22;
export const VOICE_SPEED = 1.2;
export const TARGET_CPS = Math.round(BASE_CPS * VOICE_SPEED * 10) / 10;       // 18
export const MAX_TEMPO = 1.18;                                                // how far a line may be sped up or slowed (0.88) to reach it: kept small, stretching hard is what made lines sound rushed or smeared
export const MIN_TEMPO = 0.88;

// The word counts the script writers ask for were set for the 1.30x voice. A slower voice takes longer to say the same words, so the counts are scaled by
// this factor to keep a lesson inside its 4 to 6 minutes (course-rules.mjs lengthReport, batch.mjs estimateMinutes): 1.20 / 1.30 = 0.92.
export const WORD_PACE = Math.round((VOICE_SPEED / 1.3) * 100) / 100;
