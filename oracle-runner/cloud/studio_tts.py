"""The studio's voices: Chatterbox (MIT licence) on a Modal GPU, using the free credit. One call speaks every sentence of a lesson.

    modal run cloud/studio_tts.py --input items.json --outdir voice/
items.json: {"items": [{"id", "text", "exaggeration", "cfg", "voice"?}], "refs": {"lily": "<base64 wav of a reference voice>"}}
Soomy is Chatterbox's own default voice. An item with "voice": "lily" is spoken in the voice of the reference clip (a synthetic voice, not a real person).
Writes <id>.wav for each item.
"""
import base64
import io
import json
import os
import pathlib
import tempfile

import modal

app = modal.App("academy-studio-tts")
cache = modal.Volume.from_name("academy-voice-lab-cache", create_if_missing=True)  # the model is downloaded once and kept
image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("ffmpeg", "libsndfile1")
    .pip_install("chatterbox-tts")
    .env({"HF_HOME": "/cache/hf", "TRANSFORMERS_CACHE": "/cache/hf"})
)


# Any of these will do: the model fits all of them, and a shortage of one type must not stall a video. They are tried in this order.
@app.function(image=image, gpu=["L4", "T4", "A10G"], timeout=1800, volumes={"/cache": cache})
def speak(items: list, refs: dict) -> list:
    import torchaudio
    from chatterbox.tts import ChatterboxTTS

    model = ChatterboxTTS.from_pretrained(device="cuda")
    tmp = tempfile.mkdtemp()
    paths = {}
    for name, b64 in (refs or {}).items():
        paths[name] = os.path.join(tmp, f"{name}.wav")
        with open(paths[name], "wb") as f:
            f.write(base64.b64decode(b64))
    out = []
    for it in items:
        kw = dict(exaggeration=float(it.get("exaggeration", 0.55)), cfg_weight=float(it.get("cfg", 0.4)))
        if it.get("voice") in paths:
            kw["audio_prompt_path"] = paths[it["voice"]]
        wav = model.generate(it["text"], **kw)
        buf = io.BytesIO()
        torchaudio.save(buf, wav.detach().cpu(), model.sr, format="wav")
        out.append({"id": it["id"], "wav": buf.getvalue(), "sr": model.sr})
    return out


@app.local_entrypoint()
def main(input: str, outdir: str):
    req = json.loads(pathlib.Path(input).read_text(encoding="utf8"))
    res = speak.remote(req["items"], req.get("refs", {}))
    out = pathlib.Path(outdir)
    out.mkdir(parents=True, exist_ok=True)
    for r in res:
        (out / f"{r['id']}.wav").write_bytes(r["wav"])
    print(f"spoke {len(res)} lines")
