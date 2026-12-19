"""The studio's voices: Chatterbox (MIT licence) on a Modal GPU, using the free credit. One call speaks every sentence of a lesson.

    modal run cloud/studio_tts.py --input items.json --outdir voice/
items.json: {"items": [{"id", "text", "exaggeration", "cfg", "voice"?}], "refs": {"lily": "<base64 wav of a reference voice>"}}
Soomy is Chatterbox's own default voice. An item with "voice": "lily" is spoken in the voice of the reference clip (a synthetic voice, not a real person).
Writes <id>.wav for each item.

A voice model gives a slightly different reading every time, so the same voice can come out a little fast, slow or odd from one line to the next.
To keep Soomy (and Lily) the same person all through a lesson:
  - every line is made with a fixed seed (the same text always sounds the same) and a calm sampling temperature;
  - every line is spoken from the same reference clip of Soomy (refs['soomy']): one speaker, one pitch, one pace, instead of a new one per sentence;
  - each line is checked: its speaking pace (characters per second of real speech, pauses inside it not counted) must be close to the target pace,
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
ATTEMPTS = 4            # first try plus up to three more seeds for a line whose pace is off or has a long gap inside (measured: more tries did not make the pace steadier)
PACE_TOLERANCE = 0.10   # how far a line's pace may be from the target before it is made again
PRONOUNCE_MIN = 0.88    # a line must be heard back at least this well (by words) or it is made again
MIN_CHARS = 28          # shorter lines are too short to judge by pace
# PACE is measured in characters per second of ACTUAL speech: the quiet inside a line is not counted (a long pause at a comma used to hide a line
# that was spoken far too fast, or make a slow one sound slower). Numbers mirror src/stage/pace.mjs; a test compares them.
BASE_CPS = 15.0         # a teacher's pace for beginners (about 150 words a minute with natural pauses)
VOICE_SPEED = 1.20      # lessons are spoken 1.20x faster than that
TARGET_CPS = round(BASE_CPS * VOICE_SPEED, 1)   # 18.0 characters a second of speech
PAUSE_CAP = 0.22        # a pause inside a line is cut to this many seconds: no long gaps at a comma, no breathless run-on
TEMPO_MIN, TEMPO_MAX = 0.88, 1.18   # how far a line may be slowed or sped up to reach the pace. Kept small: stretching more than this is what made some lines sound rushed, others drawn out and smeared. A voice clip with the right pace in it (see REF below) makes the stretch small.


def _seed(text: str, k: int) -> int:
    return int(hashlib.sha1(f"{text}|{k}".encode()).hexdigest()[:8], 16)


def _frames(wav, sr: int):
    """The line as 20 ms frames: which are speech (above a gate 32 dB under the loudest) and how many samples a frame has."""
    x = wav.detach().cpu().abs().flatten()
    hop = max(1, int(sr * 0.02))
    n = x.numel() // hop
    if n == 0:
        return None, hop, x
    env = x[: n * hop].reshape(n, hop).amax(dim=1)
    return env > float(env.max()) * 0.025, hop, x


def _active_seconds(wav, sr: int) -> float:
    """How long the real speech is, from the first to the last sound, with every pause inside counted at most PAUSE_CAP long."""
    act, hop, _ = _frames(wav, sr)
    if act is None or not bool(act.any()):
        return 0.0
    idx = act.nonzero().flatten()
    first, last = int(idx[0]), int(idx[-1])
    total, run = 0.0, 0
    for v in act[first:last + 1].tolist():
        if v:
            total += min(run * 0.02, PAUSE_CAP) if run else 0.0
            run = 0
            total += 0.02
        else:
            run += 1
    return total


def _longest_pause(wav, sr: int) -> float:
    act, hop, _ = _frames(wav, sr)
    if act is None or not bool(act.any()):
        return 0.0
    idx = act.nonzero().flatten()
    best, run = 0, 0
    for v in act[int(idx[0]):int(idx[-1]) + 1].tolist():
        if v:
            best, run = max(best, run), 0
        else:
            run += 1
    return best * 0.02


def _cut_pauses(wav, sr: int):
    """The line with every pause inside it cut to PAUSE_CAP (and the silence at both ends trimmed to a small margin), so nothing drags."""
    import torch
    act, hop, _ = _frames(wav, sr)
    w = wav.detach().cpu()
    if act is None or not bool(act.any()):
        return w
    mono = w if w.dim() == 1 else w.reshape(-1)
    idx = act.nonzero().flatten()
    first, last = int(idx[0]), int(idx[-1])
    keep = int(PAUSE_CAP * sr)
    pieces, start, run = [], first, 0
    flags = act.tolist()
    for i in range(first, last + 1):
        if flags[i]:
            if run * hop > keep:
                pieces.append(mono[start * hop:(i - run) * hop + keep])
                start = i
            run = 0
        else:
            run += 1
    pieces.append(mono[start * hop:min(mono.numel(), (last + 1) * hop)])
    margin = int(0.06 * sr)
    out = torch.cat(pieces)
    out = torch.cat([torch.zeros(margin), out, torch.zeros(margin)])
    return out.unsqueeze(0)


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


# Any of these will do: the model fits all of them, and a shortage of one type must not stall a video. Modal tries them in the order given, so the cheapest comes first.
# Measured over 14 renders (docs/render-cost.md): USD per spoken line T4 0.0014, A10G 0.0018 to 0.0022, L4 0.0022 (T4 is 1.4x slower than an A10, which only lengthens the
# voice step by a minute; the voice that comes out is the same model, seed, reference clip and settings, and the T4 has voiced 22 batches in real renders already).
# scaledown_window: how long a container waits for another call after its batch. The model is loaded INSIDE speak() on every call, so a warm container still pays the
# 10 to 17 s load: waiting bought only a quicker container start, and the next render of a lesson starts minutes later, after any window. It used to be 120 s, which was 47%
# of a render's voice bill (10 containers x 120 s idle). 10 s keeps a call that follows at once (the next batch of the same render) on the same container.
@app.function(image=image, gpu=["T4", "L4", "A10G"], timeout=2400, volumes={"/cache": cache}, scaledown_window=10)
def speak(items: list, refs: dict, qa: dict = None) -> list:
    import time
    import torch
    import torchaudio
    from chatterbox.tts import ChatterboxTTS

    t_start = time.time()
    model = ChatterboxTTS.from_pretrained(device="cuda")
    load_s = time.time() - t_start
    tmp = tempfile.mkdtemp()
    paths = {}
    for name, b64 in (refs or {}).items():
        paths[name] = os.path.join(tmp, f"{name}.wav")
        with open(paths[name], "wb") as f:
            f.write(base64.b64decode(b64))

    def voice_of(it):
        """The reference clip a line is spoken from. One fixed clip for the whole lesson (and every lesson) keeps the same voice, pitch and pace
        from line to line; without it the model invents a slightly different speaker for every sentence."""
        v = it.get("voice") or ("soomy" if "soomy" in paths else None)
        return v if v in paths else None

    def make(it, k):
        seed = _seed(it["text"], k)
        torch.manual_seed(seed)
        torch.cuda.manual_seed_all(seed)
        kw = dict(exaggeration=float(it.get("exaggeration", 0.5)), cfg_weight=float(it.get("cfg", 0.4)), temperature=TEMPERATURE)
        v = voice_of(it)
        if v:
            kw["audio_prompt_path"] = paths[v]
        wav = model.generate(it["text"], **kw)
        dur = _active_seconds(wav, model.sr)
        return wav, (len(it["text"]) / dur if dur > 0.2 else 0.0), seed, _longest_pause(wav, model.sr)

    def off(c, text):
        """How far an attempt is from what we want: its pace from the target, and a penalty for a long pause inside the line (a stumble or a gap)."""
        _w, pace, _s, longest = c
        if pace <= 0:
            return 9.0
        return abs(pace / TARGET_CPS - 1.0) + (0.3 if longest > 0.5 and len(text) < 160 else 0.0)

    # 1. every line once, and again (other seeds) while its pace is not the target pace or it has a long gap inside; the closest attempt is kept
    out = []
    for it in items:
        judged = len(it["text"]) >= MIN_CHARS
        best = make(it, 0)
        tries = 1
        while judged and off(best, it["text"]) > PACE_TOLERANCE and tries < ATTEMPTS:
            cand = make(it, tries)
            tries += 1
            if off(cand, it["text"]) < off(best, it["text"]):
                best = cand
        wav, pace, seed, longest = best
        wav = _cut_pauses(wav, model.sr)                         # nothing drags inside a line
        buf = io.BytesIO()
        torchaudio.save(buf, wav, model.sr, format="wav")
        # the pace is measured again on the line as it will be heard (pauses cut), so the stretch is exact
        dur = _active_seconds(wav, model.sr)
        pace = (len(it["text"]) / dur) if dur > 0.2 else 0.0
        factor = max(TEMPO_MIN, min(TEMPO_MAX, TARGET_CPS / pace)) if (pace > 0 and len(it["text"]) >= 12) else None
        out.append({"id": it["id"], "wav": buf.getvalue(), "sr": model.sr, "pace": round(pace, 2), "usual": TARGET_CPS, "tries": tries, "factor": factor, "voice": voice_of(it) or "default", "longest_pause": round(longest, 2)})

    # a line too short to judge by its own pace gets the usual stretch of the others
    fs = sorted(o["factor"] for o in out if o["factor"])
    typical = fs[len(fs) // 2] if fs else 1.0
    for o in out:
        f = o["factor"] if o["factor"] else typical
        o["stretch"] = round(f, 3)
        if abs(f - 1.0) > 0.03:
            o["wav"] = _stretch(o["wav"], f)
        o["pace_heard"] = round(o["pace"] * f, 2)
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
                wav2, _pace2, _seed2, _long2 = make(it, k)
                wav2 = _cut_pauses(wav2, model.sr)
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
    # how this batch went (which GPU, how long the model took to load, how long all of it took): the render keeps it in its result, so a slow GPU or a slow load can be seen
    info = {"gpu": torch.cuda.get_device_name(0), "lines": len(items), "load_s": round(load_s, 1), "seconds": round(time.time() - t_start, 1)}
    for o in out:
        o["_batch"] = info
    return out


@app.local_entrypoint()
def main(input: str, outdir: str):
    req = json.loads(pathlib.Path(input).read_text(encoding="utf8"))
    res = speak.remote(req["items"], req.get("refs", {}))
    out = pathlib.Path(outdir)
    out.mkdir(parents=True, exist_ok=True)
    for r in res:
        (out / f"{r['id']}.wav").write_bytes(r["wav"])
        print(f"{r['id']}: pace {r['pace']} -> {r.get('pace_heard')} (target {r['usual']}), {r['tries']} tries, stretch {r['stretch']}, longest gap {r.get('longest_pause')}")
    print(f"spoke {len(res)} lines")
