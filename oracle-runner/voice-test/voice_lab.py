"""Voice listening test on Modal GPUs (free credit only). Reads the same lines with several open voice engines and brings the clips back.

    modal run voice-test/voice_lab.py --engine chatterbox
    modal run voice-test/voice_lab.py --engine dia
    modal run voice-test/voice_lab.py --engine zonos

Each engine has its own image, so one that fails to install or run does not stop the others. Nothing here touches the Academy or its secrets.
"""
import io
import json
import pathlib

import modal

HERE = pathlib.Path(__file__).resolve().parent
app = modal.App("academy-voice-lab")
cache = modal.Volume.from_name("academy-voice-lab-cache", create_if_missing=True)  # model downloads, so a retry does not fetch them again
ENV = {"HF_HOME": "/cache/hf", "TRANSFORMERS_CACHE": "/cache/hf"}

img_chatterbox = modal.Image.debian_slim(python_version="3.11").apt_install("ffmpeg", "libsndfile1").pip_install("chatterbox-tts").env(ENV)
img_dia = modal.Image.debian_slim(python_version="3.11").apt_install("ffmpeg", "libsndfile1").pip_install("torch", "transformers>=4.55", "accelerate", "soundfile", "numpy").env(ENV)
img_zonos = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("ffmpeg", "libsndfile1", "espeak-ng", "git", "build-essential")
    .pip_install("torch", "torchaudio", "transformers", "huggingface_hub", "soundfile", "numpy", "einops", "inflect", "kanjize", "phonemizer", "sudachipy", "sudachidict_full", "pydantic")
    .run_commands("git clone --depth 1 https://github.com/Zyphra/Zonos.git /opt/zonos")
    .env({**ENV, "PYTHONPATH": "/opt/zonos"})
)

# Moods as Zonos reads them: [happiness, sadness, disgust, fear, surprise, anger, other, neutral]
EMOTION = {
    "excited, curious": [0.9, 0.05, 0.05, 0.05, 0.4, 0.05, 0.1, 0.3],
    "worried": [0.05, 0.3, 0.05, 0.7, 0.1, 0.05, 0.1, 0.2],
    "calm, warm": [0.3, 0.05, 0.05, 0.05, 0.05, 0.05, 0.1, 0.8],
    "inviting": [0.5, 0.05, 0.05, 0.05, 0.4, 0.05, 0.1, 0.4],
    "delighted": [1.0, 0.05, 0.05, 0.05, 0.5, 0.05, 0.1, 0.1],
    "curious, cheeky": [0.5, 0.05, 0.05, 0.05, 0.7, 0.05, 0.1, 0.3],
    "natural, thinking aloud": [0.2, 0.05, 0.05, 0.05, 0.2, 0.05, 0.1, 0.7],
}


def _wav_bytes(tensor, sr):
    import torch
    import torchaudio

    t = tensor.detach().float().cpu()
    if t.dim() == 1:
        t = t.unsqueeze(0)
    buf = io.BytesIO()
    torchaudio.save(buf, t, sr, format="wav")
    return buf.getvalue()


@app.function(image=img_chatterbox, gpu="L4", timeout=1800, volumes={"/cache": cache})
def chatterbox(lines: list, refs: dict) -> dict:
    import os
    import tempfile

    from chatterbox.tts import ChatterboxTTS

    model = ChatterboxTTS.from_pretrained(device="cuda")
    d = tempfile.mkdtemp()
    paths = {}
    for k, b in refs.items():
        paths[k] = os.path.join(d, f"{k}.wav")
        open(paths[k], "wb").write(b)
    out, log = {}, []
    for l in lines:
        ref = paths.get(l["who"].lower())
        variants = [("default_expressive", None, 0.85, 0.3), ("clone_flat", ref, 0.3, 0.5), ("clone_expressive", ref, 0.85, 0.3)]
        for name, prompt, exag, cfg in variants:
            try:
                kw = dict(exaggeration=exag, cfg_weight=cfg)
                if prompt:
                    kw["audio_prompt_path"] = prompt
                wav = model.generate(l["text"], **kw)
                out[f"chatterbox-{name}_{l['id']}.wav"] = _wav_bytes(wav, model.sr)
            except Exception as e:  # keep going: one failed clip should not lose the rest
                log.append(f"{name} {l['id']}: {type(e).__name__}: {str(e)[:200]}")
    return {"files": out, "log": log}


@app.function(image=img_dia, gpu="L4", timeout=1800, volumes={"/cache": cache})
def dia(lines: list, refs: dict) -> dict:
    import torch
    from transformers import AutoProcessor, DiaForConditionalGeneration

    model_id = "nari-labs/Dia-1.6B-0626"
    processor = AutoProcessor.from_pretrained(model_id)
    model = DiaForConditionalGeneration.from_pretrained(model_id).to("cuda")
    out, log = {}, []

    def run(name, text):
        try:
            torch.manual_seed(7)
            inputs = processor(text=[text], padding=True, return_tensors="pt").to("cuda")
            tokens = model.generate(**inputs, max_new_tokens=3072, guidance_scale=3.0, temperature=1.8, top_p=0.9, top_k=45)
            audio = processor.batch_decode(tokens)
            path = f"/tmp/{name}.wav"
            processor.save_audio(audio, path)
            out[f"dia-{name}.wav"] = open(path, "rb").read()
        except Exception as e:
            log.append(f"{name}: {type(e).__name__}: {str(e)[:300]}")

    for l in lines:
        run(l["id"], "[S1] " + l["text"])
    # A real exchange between two voices, with the non-speech sounds Dia can make.
    run("dialogue-contract", "[S1] A contract is a promise that the law will enforce. Both sides agree, and each side gets something in return. "
        "[S2] But Soomy, why does it have to be written down? Can't we just shake hands? (laughs) "
        "[S1] Good question! A handshake is a start. But writing it down means nobody has to guess later what was promised.")
    return {"files": out, "log": log}


@app.function(image=img_zonos, gpu="L4", timeout=2400, volumes={"/cache": cache})
def zonos(lines: list, refs: dict) -> dict:
    import traceback

    out = {}
    try:
        import io as _io

        import soundfile as sf
        import torch
        from zonos.conditioning import make_cond_dict
        from zonos.model import Zonos

        model = Zonos.from_pretrained("Zyphra/Zonos-v0.1-transformer", device="cuda")
        speakers = {}
        for k, b in refs.items():
            data, sr = sf.read(_io.BytesIO(b), dtype="float32")
            wav = torch.from_numpy(data).unsqueeze(0) if data.ndim == 1 else torch.from_numpy(data.T)
            speakers[k] = model.make_speaker_embedding(wav.to("cuda"), sr)
        out, log = {}, []
        for l in lines:
            try:
                cond = make_cond_dict(text=l["text"], speaker=speakers.get(l["who"].lower()), language="en-us", emotion=EMOTION[l["mood"]], device="cuda")
                codes = model.generate(model.prepare_conditioning(cond))
                wav = model.autoencoder.decode(codes).cpu()[0]
                buf = _io.BytesIO()
                sf.write(buf, wav.float().numpy().T if wav.dim() > 1 else wav.float().numpy(), model.autoencoder.sampling_rate, format="WAV")
                out[f"zonos-clone_{l['id']}.wav"] = buf.getvalue()
            except Exception as e:
                import traceback

                log.append(f"{l['id']}: {type(e).__name__}: {str(e)[:200]} @ {' | '.join(traceback.format_exc().strip().splitlines()[-6:-1])[:500]}")
        return {"files": out, "log": log}
    except Exception:
        return {"files": out, "log": ["SETUP FAILED: " + traceback.format_exc()[-3500:]]}


@app.local_entrypoint()
def main(engine: str = "chatterbox"):
    lines = json.loads((HERE / "lines.json").read_text(encoding="utf8"))
    refs = {n: (HERE / "audio" / f"ref_{n}.wav").read_bytes() for n in ("soomy", "indoo", "lily")}
    fn = {"chatterbox": chatterbox, "dia": dia, "zonos": zonos}[engine]
    res = fn.remote(lines, refs)
    out_dir = HERE / "audio"
    out_dir.mkdir(exist_ok=True)
    for name, data in res["files"].items():
        (out_dir / name).write_bytes(data)
    print(f"{engine}: {len(res['files'])} clips written")
    for entry in res["log"]:
        print("  problem:", entry)
