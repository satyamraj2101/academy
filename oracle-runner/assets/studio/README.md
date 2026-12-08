# Studio assets

- `soomy_ref.wav`: the one fixed reference clip of Soomy's voice (9.5 s, a synthetic voice made by the studio's own voice model, not a real person).
  Every line of every lesson is spoken from it (`src/stage/voice.mjs` sends it, `cloud/studio_tts.py` uses it as `audio_prompt_path`), so Soomy keeps
  the same pitch, tone and pace from sentence to sentence. Do not change it casually: changing it changes the voice of every new video, and
  the voice lines that were already made are made again (their cache key contains a fingerprint of this file).
  To replace it: choose lines of steady pitch (about 120 Hz) at a natural pace of about 19 characters a second, with no pauses inside, join them to 6 to 10 s,
  and compare old and new on the same lines with the voice check (spread of pace, pitch and brightness per line) before using it.
- `lily_ref.wav`: an older reference clip kept for experiments (Lily has no voice of her own: Soomy reads her questions).
