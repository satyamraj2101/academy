// How fast Soomy talks. The voice is brought to a steady pace of characters per second; the base is a teacher's pace for beginners (about 150 words a
// minute) and VOICE_SPEED says how much faster than that the lessons are spoken. It was 1.0 and felt slow, so lessons are now spoken at 1.30x.
// cloud/studio_tts.py holds the same number for the GPU step (TARGET_CPS there is BASE_CPS * VOICE_SPEED); a test compares the two.
export const BASE_CPS = 14;
export const VOICE_SPEED = 1.3;
export const TARGET_CPS = Math.round(BASE_CPS * VOICE_SPEED * 10) / 10;       // 18.2
export const MAX_TEMPO = 1.4;                                                 // how far a line may be sped up to reach it (the voice's own pace is about 19, a slow line is about 14)
