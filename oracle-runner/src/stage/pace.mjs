// How fast Soomy talks. The voice is brought to a steady pace of characters per second OF ACTUAL SPEECH (a pause inside a line is not counted and is
// cut to PAUSE_CAP, so a long gap at a comma can neither hide a rushed line nor make a slow one drag). The base is a teacher's pace for beginners and
// VOICE_SPEED says how much faster than that the lessons are spoken: 1.30x. cloud/studio_tts.py holds the same numbers; a test compares them.
export const BASE_CPS = 15;
export const PAUSE_CAP = 0.22;
export const VOICE_SPEED = 1.3;
export const TARGET_CPS = Math.round(BASE_CPS * VOICE_SPEED * 10) / 10;       // 19.5
export const MAX_TEMPO = 1.18;                                                // how far a line may be sped up or slowed (0.88) to reach it: kept small, stretching hard is what made lines sound rushed or smeared
export const MIN_TEMPO = 0.88;
