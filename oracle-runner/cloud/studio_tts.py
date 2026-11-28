"""Soomy's voice: Chatterbox (MIT licence) on a Modal GPU, using the free credit. One call speaks every sentence of a lesson.

    modal run cloud/studio_tts.py --input items.json --outdir voice/
items.json: [{"id": "...", "text": "...", "exaggeration": 0.55, "cfg": 0.4}]. Writes <id>.wav for each sentence and timings.json.
"""
import io
import json
import pathlib

import modal

app = modal.App("academy-studio-tts")
cache = modal.Volume.from_name("academy-voice-lab-cache", create_if_missing=True)  # the model is downloaded once and kept
image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("ffmpeg", "libsndfile1")
    .pip_install("chatterbox-tts")
    .env({"HF_HOME": "/cache/hf", "TRANSFORMERS_CACHE": "/cache/hf"})
)


@app.function(image=image, gpu="L4", timeout=1800, volumes={"/cache": cache})
def speak(items: list) -> list:
    import torchaudio
    from chatterbox.tts import ChatterboxTTS

    model = ChatterboxTTS.from_pretrained(device="cuda")
    out = []
    for it in items:
        wav = model.generate(it["text"], exaggeration=float(it.get("exaggeration", 0.55)), cfg_weight=float(it.get("cfg", 0.4)))
        buf = io.BytesIO()
        torchaudio.save(buf, wav.detach().cpu(), model.sr, format="wav")
        out.append({"id": it["id"], "wav": buf.getvalue(), "sr": model.sr})
    return out


@app.local_entrypoint()
def main(input: str, outdir: str):
    items = json.loads(pathlib.Path(input).read_text(encoding="utf8"))
    res = speak.remote(items)
    out = pathlib.Path(outdir)
    out.mkdir(parents=True, exist_ok=True)
    for r in res:
        (out / f"{r['id']}.wav").write_bytes(r["wav"])
    (out / "timings.json").write_text(json.dumps([{"id": r["id"], "sr": r["sr"]} for r in res]), encoding="utf8")
    print(f"spoke {len(res)} sentences")
