"""The studio's voices: Chatterbox (MIT licence) on a Modal GPU, using the free credit. One call speaks every sentence of a lesson.

    modal run cloud/studio_tts.py --input items.json --outdir voice/
items.json: {"items": [{"id", "text", "exaggeration", "cfg", "voice"?}], "refs": {"lily": "<base64 wav of a reference voice>"}}
Soomy is Chatterbox's own default voice. An item with "voice": "lily" is spoken in the voice of the reference clip (a synthetic voice, not a real person).
Writes <id>.wav for each item.

A voice model gives a slightly different reading every time, so the same voice can come out a little fast, slow or odd from one line to the next.
To keep Soomy (and Lily) the same person all through a lesson:
  - every line is made with a fixed seed (the same text always sounds the same) and a calm sampling temperature;
  - each line is checked: its speaking pace (characters per second of real speech) must be close to the lesson's usual pace for that voice,
    and not a glitch (a stumble, a long silence, a loop). A line that fails is made again with another seed, and the best attempt is kept;
  - a line that is still a little fast or slow is gently stretched (pitch kept) so the pace is even.
"""
import base64
import hashlib
import io
import os
import statistics
import subprocess
import tempfile
import pathlib
import json
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import modal

app = modal.App("academy-studio-tts")
cache = modal.Volume.from_name("academy-voice-lab-cache", create_if_missing=True)  # the model is downloaded once and kept
image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("ffmpeg", "libsndfile1")
    .pip_install("chatterbox-tts")
    .env({"HF_HOME": "/cache/hf", "TRANSFORMERS_CACHE": "/cache/hf"})
)

TEMPERATURE = 0.68      # a little calmer than the default 0.8: steadier delivery
ATTEMPTS = 4            # first try plus up to three more seeds for a line that fails the check
PACE_TOLERANCE = 0.14   # how far a line's pace may be from the usual one before it is made again
PRONOUNCE_MIN = 0.88    # a line must be heard back at least this well (by words) or it is made again
MIN_CHARS = 28          # shorter lines are too short to judge by pace
BASE_CPS = 14.0         # a teacher's pace for beginners: about 150 words a minute
VOICE_SPEED = 1.30      # lessons are spoken 1.30x faster than that (the same number as VOICE_SPEED in src/stage/pace.mjs; a test compares them)
TARGET_CPS = round(BASE_CPS * VOICE_SPEED, 1)   # 18.2 characters a second (the model's own pace is about 19)
TEMPO_MIN, TEMPO_MAX = 0.62, 1.40   # how far a line may be slowed or sped up to reach it (a slow line is about 14 characters a second, and 1.30x of the base pace is 18.2)


def _seed(text: str, k: int) -> int:
    return int(hashlib.sha1(f"{text}|{k}".encode()).hexdigest()[:8], 16)


def _speech_seconds(wav, sr: int) -> float:
    """How long the real speech is: the stretch between the first and the last moment the sound is clearly above the background."""
    x = wav.detach().cpu().abs().flatten()
    if x.numel() == 0:
        return 0.0
    gate = 0.04 * float(x.max())
    idx = (x > gate).nonzero()
    if idx.numel() == 0:
        return 0.0
    return (int(idx[-1]) - int(idx[0])) / sr


def _stretch(wav_bytes: bytes, factor: float) -> bytes:
    """Change the speed by `factor` (above 1 is faster) keeping the pitch."""
    d = tempfile.mkdtemp()
    a, b = os.path.join(d, "a.wav"), os.path.join(d, "b.wav")
    with open(a, "wb") as f:
        f.write(wav_bytes)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", a, "-filter:a", f"atempo={factor:.4f}", "-c:a", "pcm_s16le", b], check=True)
    with open(b, "rb") as f:
        return f.read()


def _transcribe(wav_bytes: bytes, qa: dict):
    """What Cloudflare's speech-to-text hears in a line (None if it cannot be reached): used to catch a line that was spoken wrongly."""
    try:
        body = json.dumps({"audio": base64.b64encode(wav_bytes).decode(), "language": "en"}).encode()
        req = urllib.request.Request(
            f"https://api.cloudflare.com/client/v4/accounts/{qa['account']}/ai/run/@cf/openai/whisper-large-v3-turbo", data=body, method="POST",
            headers={"Authorization": f"Bearer {qa['token']}", "Content-Type": "application/json"})
        return json.loads(urllib.request.urlopen(req, timeout=60).read())["result"]["text"]
    except Exception:
        return None


def _similarity(text: str, heard) -> float:
    """How much of the written line was actually heard, 0 to 1, by words (numbers and punctuation do not matter)."""
    import difflib
    import re
    a = re.findall(r"[a-z]+", text.lower())
    b = re.findall(r"[a-z]+", (heard or "").lower())
    return 1.0 if len(a) < 4 else difflib.SequenceMatcher(None, a, b).ratio()


# Any of these will do: the model fits all of them, and a shortage of one type must not stall a video. They are tried in this order.
@app.function(image=image, gpu=["L4", "T4", "A10G"], timeout=2400, volumes={"/cache": cache})
def speak(items: list, refs: dict, qa: dict = None) -> list:
    import torch
    import torchaudio
    from chatterbox.tts import ChatterboxTTS

    model = ChatterboxTTS.from_pretrained(device="cuda")
    tmp = tempfile.mkdtemp()
    paths = {}
    for name, b64 in (refs or {}).items():
        paths[name] = os.path.join(tmp, f"{name}.wav")
        with open(paths[name], "wb") as f:
            f.write(base64.b64decode(b64))

    def make(it, k):
        seed = _seed(it["text"], k)
        torch.manual_seed(seed)
        torch.cuda.manual_seed_all(seed)
        kw = dict(exaggeration=float(it.get("exaggeration", 0.5)), cfg_weight=float(it.get("cfg", 0.45)), temperature=TEMPERATURE)
        if it.get("voice") in paths:
            kw["audio_prompt_path"] = paths[it["voice"]]
        wav = model.generate(it["text"], **kw)
        dur = _speech_seconds(wav, model.sr)
        return wav, (len(it["text"]) / dur if dur > 0.2 else 0.0), seed

    # 1. every line once
    first = {}
    for it in items:
        first[it["id"]] = make(it, 0)

    # 2. the usual pace of each voice in this lesson (the middle one of its longer lines)
    usual = {}
    for voice in {it.get("voice") or "soomy" for it in items}:
        paces = [first[it["id"]][1] for it in items if (it.get("voice") or "soomy") == voice and len(it["text"]) >= MIN_CHARS and first[it["id"]][1] > 0]
        usual[voice] = statistics.median(paces) if paces else 0.0

    # 3. lines that fail the check are made again; the closest to the usual pace is kept
    out = []
    for it in items:
        voice = it.get("voice") or "soomy"
        ref = usual.get(voice) or 0.0
        best = first[it["id"]]
        judged = ref > 0 and len(it["text"]) >= MIN_CHARS
        def off(p):  # how far a pace is from the usual one (a glitch counts as far)
            return 9.0 if p <= 0 else abs(p / ref - 1.0)
        tries = 1
        while judged and off(best[1]) > PACE_TOLERANCE and tries < ATTEMPTS:
            cand = make(it, tries)
            tries += 1
            if off(cand[1]) < off(best[1]):
                best = cand
        wav, pace, seed = best
        buf = io.BytesIO()
        torchaudio.save(buf, wav.detach().cpu(), model.sr, format="wav")
        data = buf.getvalue()
        # every line is brought to the teaching pace; a line too short to judge by its own pace gets the voice's usual stretch
        factor = TARGET_CPS / pace if (judged and pace > 0) else None
        if factor is not None:
            factor = max(TEMPO_MIN, min(TEMPO_MAX, factor))
        out.append({"id": it["id"], "wav": data, "sr": model.sr, "pace": round(pace, 2), "usual": round(ref, 2), "tries": tries, "factor": factor, "voice": voice})

    typical = {}
    for voice in {o["voice"] for o in out}:
        fs = sorted(o["factor"] for o in out if o["voice"] == voice and o["factor"])
        typical[voice] = fs[len(fs) // 2] if fs else (TARGET_CPS / ref if (ref := usual.get(voice, 0)) else 1.0)
    for o in out:
        f = o["factor"] if o["factor"] else max(TEMPO_MIN, min(TEMPO_MAX, typical[o["voice"]]))
        o["stretch"] = round(f, 3)
        if abs(f - 1.0) > 0.03:
            o["wav"] = _stretch(o["wav"], f)
        o.pop("factor"); o.pop("voice")

    # Listen to every line with a speech-to-text model: a line that was spoken wrongly (a word skipped, garbled or invented) is made again.
    if qa and qa.get("account") and qa.get("token"):
        by_id = {it["id"]: it for it in items}

        def heard(o):
            return _transcribe(o["wav"], qa)

        with ThreadPoolExecutor(max_workers=8) as ex:
            texts = list(ex.map(heard, out))
        for o, h in zip(out, texts):
            o["heard"] = _similarity(by_id[o["id"]]["text"], h) if h is not None else None
        for o in out:
            if o["heard"] is None or o["heard"] >= PRONOUNCE_MIN:
                continue
            it = by_id[o["id"]]
            best = (o["heard"], o["wav"])
            for k in range(ATTEMPTS, ATTEMPTS + 4):
                wav2, _pace2, _seed2 = make(it, k)
                buf2 = io.BytesIO()
                torchaudio.save(buf2, wav2.detach().cpu(), model.sr, format="wav")
                data2 = buf2.getvalue()
                if abs(o["stretch"] - 1.0) > 0.03:
                    data2 = _stretch(data2, o["stretch"])
                sim = _similarity(it["text"], _transcribe(data2, qa))
                if sim > best[0]:
                    best = (sim, data2)
                if sim >= PRONOUNCE_MIN:
                    break
            o["heard"], o["wav"] = best
            o["tries"] += 1
        print(f"listened to {len(out)} lines: {sum(1 for o in out if o.get('heard') is not None and o['heard'] < PRONOUNCE_MIN)} still below {PRONOUNCE_MIN} after retries")
    return out


@app.local_entrypoint()
def main(input: str, outdir: str):
    req = json.loads(pathlib.Path(input).read_text(encoding="utf8"))
    res = speak.remote(req["items"], req.get("refs", {}))
    out = pathlib.Path(outdir)
    out.mkdir(parents=True, exist_ok=True)
    for r in res:
        (out / f"{r['id']}.wav").write_bytes(r["wav"])
        print(f"{r['id']}: pace {r['pace']} (usual {r['usual']}), {r['tries']} tries, stretch {r['stretch']}")
    print(f"spoke {len(res)} lines")
