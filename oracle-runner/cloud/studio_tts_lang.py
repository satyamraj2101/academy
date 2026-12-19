"""The studio voice in other languages: Chatterbox multilingual (MIT licence) on a Modal GPU, using the free credit.

A separate app from the English voice (cloud/studio_tts.py) on purpose: this needs a newer chatterbox-tts, and the English voice must not change.
One call speaks every line of one lesson in one language.

    modal deploy cloud/studio_tts_lang.py

items: [{"id", "text", "cps"?, "exaggeration"?, "cfg"?}], language_id: "hi", "es", ... (the 23 languages of chatterbox.mtl_tts.SUPPORTED_LANGUAGES).
Returns [{"id", "wav", "sr", "seconds", "pace", "tries"}]. The caller fits each scene's voice to its time, so no stretching is done here.
A line is made again, with another seed, when its pace is far from the language's usual pace (a stumble, a long silence or a loop).
"""
import hashlib
import io

import modal

app = modal.App("academy-studio-tts-lang")
cache = modal.Volume.from_name("academy-voice-lab-cache", create_if_missing=True)  # the model is downloaded once and kept
image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("ffmpeg", "libsndfile1")
    .pip_install("chatterbox-tts==0.1.7")
    .env({"HF_HOME": "/cache/hf", "TRANSFORMERS_CACHE": "/cache/hf"})
)

TEMPERATURE = 0.68      # a little calmer than the default 0.8: steadier delivery
ATTEMPTS = 3
PACE_TOLERANCE = 0.35   # a line this far from the language's usual speaking speed is made again
MIN_CHARS = 20


def _seed(text: str, k: int) -> int:
    return int(hashlib.sha1(f"{text}|{k}".encode()).hexdigest()[:8], 16)


def _speech_seconds(wav, sr: int) -> float:
    x = wav.detach().cpu().abs().flatten()
    if x.numel() == 0:
        return 0.0
    gate = 0.04 * float(x.max())
    idx = (x > gate).nonzero()
    if idx.numel() == 0:
        return 0.0
    return (int(idx[-1]) - int(idx[0])) / sr


# Cheapest GPU first (USD a spoken line: T4 0.0014, A10G 0.0018 to 0.0022, L4 0.0022; docs/render-cost.md) and a 10 s idle wait (the default is 60 s, paid by the one container of a language render).
@app.function(image=image, gpu=["T4", "L4", "A10G"], timeout=2400, volumes={"/cache": cache}, scaledown_window=10)
def speak_lang(items: list, language_id: str) -> list:
    import torch
    import torchaudio
    from chatterbox.mtl_tts import ChatterboxMultilingualTTS, SUPPORTED_LANGUAGES

    if language_id.lower() not in SUPPORTED_LANGUAGES:
        raise ValueError(f"There is no voice for '{language_id}'. Supported: {', '.join(SUPPORTED_LANGUAGES)}")
    model = ChatterboxMultilingualTTS.from_pretrained(device="cuda")

    def make(it, k):
        seed = _seed(it["text"], k)
        torch.manual_seed(seed)
        torch.cuda.manual_seed_all(seed)
        wav = model.generate(it["text"], language_id=language_id.lower(), exaggeration=float(it.get("exaggeration", 0.5)),
                             cfg_weight=float(it.get("cfg", 0.5)), temperature=TEMPERATURE)
        secs = _speech_seconds(wav, model.sr)
        return wav, secs, (len(it["text"]) / secs if secs > 0.2 else 0.0)

    out = []
    for it in items:
        cps = float(it.get("cps") or 0)
        judged = cps > 0 and len(it["text"]) >= MIN_CHARS
        off = (lambda p: 9.0 if p <= 0 else abs(p / cps - 1.0)) if judged else (lambda p: 0.0 if p > 0 else 9.0)
        best, tries = make(it, 0), 1
        while off(best[2]) > PACE_TOLERANCE and tries < ATTEMPTS:
            cand = make(it, tries)
            tries += 1
            if off(cand[2]) < off(best[2]):
                best = cand
        wav, secs, pace = best
        buf = io.BytesIO()
        torchaudio.save(buf, wav.detach().cpu(), model.sr, format="wav")
        out.append({"id": it["id"], "wav": buf.getvalue(), "sr": model.sr, "seconds": round(secs, 2), "pace": round(pace, 2), "tries": tries})
    return out
