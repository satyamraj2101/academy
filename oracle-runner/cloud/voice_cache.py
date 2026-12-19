"""The voice line cache: a line that was spoken once is never spoken (and paid for) again.

A render speaks every line of the script on a GPU (cloud/studio_tts.py). Until now nothing was kept between renders, so a retry, a small revision or a
second render of the same script paid for every line again (about 2/3 of a render's voice cost is the lines themselves). This module keeps each finished line,
the exact audio the voice step produced for it, on a Modal Volume under a key made of everything that decides how the line sounds:

    key = sha256( CODE_VERSION, GENERATION (model, pace, sampling and QA settings), exact text, mood (exaggeration, cfg), voice, the bytes of that voice's reference clip )

A line with the same key is, by construction, the line the voice step would make again (same text, same model settings, same reference clip), so a hit returns
the stored audio instead of making it again and the video sounds the same. ANY change to one of the parts is a different key (a miss): another word, another
mood, another speed, another reference clip, a new CODE_VERSION. The lines of a script that changed are the only ones spoken.

Pure Python (no Modal, no torch), so it is tested on its own (cloud/test_voice_cache.py, test/voicecache.test.mjs). modal_app._build_stage calls
speak_with_cache(); the GPU function itself is not changed, so the audio it makes is not changed.

Off switch: set ACADEMY_VOICE_CACHE=off in the secret/env of the video app, or "voiceCache": false in a job's payload (a person re-voicing on purpose).
Size: prune() removes the oldest lines first when the cache is over MAX_BYTES (and any line unused for MAX_AGE_DAYS); modal_app runs it after every render that stored lines and weekly.
"""
import ast
import base64
import hashlib
import json
import os
import re
import time

# Bump when the way a line is MADE changes in a way the fingerprint below cannot see (the model package version, the reference clip's meaning, the
# speech-to-text model used to check lines ...). Every cached line is then a miss once, and is made again with the new settings.
CODE_VERSION = "tts-1"

# What decides how a line sounds. Mirrors the constants of cloud/studio_tts.py (a test compares them): the same text, mood and reference clip with
# other numbers here is another voice, so these are part of every key.
GENERATION = {
    "model": "chatterbox-tts",
    "temperature": 0.68,
    "attempts": 4,
    "pace_tolerance": 0.10,
    "pronounce_min": 0.88,
    "min_chars": 28,
    "base_cps": 15.0,
    "voice_speed": 1.20,
    "target_cps": 18.0,
    "pause_cap": 0.22,
    "tempo_min": 0.88,
    "tempo_max": 1.18,
    "default_exaggeration": 0.5,
    "default_cfg": 0.4,
}

# sha1 of the code in cloud/studio_tts.py that makes a line (see fingerprint()). A test fails when that code changes, so nobody changes how a line is made
# without deciding whether the stored lines must be thrown away (bump CODE_VERSION) or are still right (update this value only).
FINGERPRINT = "457c097afd34"

MAX_BYTES = 3 * 1024**3        # a line is about half a megabyte; 3 GiB holds about 6,000 lines (60 lessons). Volumes include 1 TiB a month free.
MAX_AGE_DAYS = 90
MIN_CHARS_CACHED = 12          # shorter lines borrow their speed from the other lines of the batch (studio_tts.py), so they depend on their neighbours: not cached

_FUNCS = ("_seed", "_frames", "_active_seconds", "_longest_pause", "_cut_pauses", "_stretch", "_similarity", "speak")
_CONSTS = ("TEMPERATURE", "ATTEMPTS", "PACE_TOLERANCE", "PRONOUNCE_MIN", "MIN_CHARS", "BASE_CPS", "VOICE_SPEED", "TARGET_CPS", "PAUSE_CAP", "TEMPO_MIN", "TEMPO_MAX")


def enabled(env=None, payload=None) -> bool:
    """False when the cache is switched off by the environment (ACADEMY_VOICE_CACHE=off|0|false|no) or by the job ("voiceCache": false)."""
    env = os.environ if env is None else env
    if str(env.get("ACADEMY_VOICE_CACHE", "")).strip().lower() in ("off", "0", "false", "no"):
        return False
    if payload and payload.get("voiceCache") is False:
        return False
    return True


def fingerprint(source: str) -> str:
    """A short hash of the code that makes a line: the helper functions, the body of speak() (not its decorator, so the GPU list or the idle window can be
    tuned without throwing the cache away) and the constants. Blank lines, full-line comments and line endings do not count."""
    source = source.replace("\r\n", "\n")
    tree = ast.parse(source)
    lines = source.split("\n")
    parts = []
    for node in tree.body:
        keep = False
        if isinstance(node, ast.FunctionDef) and node.name in _FUNCS:
            start = node.body[0].lineno - 1       # the body only: the decorator and the signature are not what a line sounds like
            if node.name != "speak":
                start = node.lineno - 1
            seg = lines[start:node.end_lineno]
            keep = True
        elif isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id in _CONSTS for t in node.targets):
            seg = lines[node.lineno - 1:node.end_lineno]
            keep = True
        if keep:
            parts.extend(re.sub(r"\s+$", "", l) for l in seg if l.strip() and not l.lstrip().startswith("#"))
    return hashlib.sha1("\n".join(parts).encode("utf8")).hexdigest()[:12]


def _ref_digest(refs: dict, voice) -> str:
    """Which reference clip a line is spoken from: a hash of the clip's bytes (not its name), so replacing the clip is a new voice."""
    if not voice or voice not in (refs or {}):
        return "default"
    try:
        raw = base64.b64decode(refs[voice])
    except Exception:
        raw = str(refs[voice]).encode()
    return hashlib.sha1(raw).hexdigest()[:16]


def voice_of(item: dict, refs: dict):
    """The same rule as studio_tts.speak: the item's own voice if it has a clip, else Soomy's clip, else none."""
    v = item.get("voice") or ("soomy" if "soomy" in (refs or {}) else None)
    return v if v in (refs or {}) else None


def line_key(item: dict, refs: dict) -> str:
    """The key of a line. The id is NOT part of it (the same sentence in another scene is the same audio)."""
    v = voice_of(item, refs)
    material = [CODE_VERSION, GENERATION, str(item["text"]), float(item.get("exaggeration", GENERATION["default_exaggeration"])), float(item.get("cfg", GENERATION["default_cfg"])), v or "default", _ref_digest(refs, v)]
    return hashlib.sha256(json.dumps(material, sort_keys=True, ensure_ascii=False).encode("utf8")).hexdigest()


def cacheable(item: dict, result: dict) -> bool:
    """Only a line that stood on its own and was heard back correctly is kept: a line that stayed below the pronunciation check after its retries must get a fresh try next time."""
    if len(str(item["text"])) < MIN_CHARS_CACHED or not result.get("wav") or not result.get("pace"):
        return False
    heard = result.get("heard")
    return heard is None or heard >= GENERATION["pronounce_min"]


def _paths(root: str, key: str):
    d = os.path.join(root, key[:2])
    return d, os.path.join(d, key + ".wav"), os.path.join(d, key + ".json")


def lookup(root: str, key: str, now=None):
    """The stored line ({"wav": bytes, ...meta}) or None. A half-written or damaged entry is a miss. A hit refreshes the line's age so a line in use is never cleaned away."""
    _d, wav_path, meta_path = _paths(root, key)
    try:
        with open(meta_path, "r", encoding="utf8") as f:
            meta = json.load(f)
        with open(wav_path, "rb") as f:
            wav = f.read()
        if meta.get("key") != key or meta.get("bytes") != len(wav) or len(wav) < 44:
            return None
        t = time.time() if now is None else now
        os.utime(meta_path, (t, t))
        return {**meta, "wav": wav}
    except (OSError, ValueError):
        return None


def store(root: str, key: str, result: dict, now=None) -> bool:
    """Keeps one finished line. The audio is written first and the small meta file last (it is what makes an entry valid), each through a temporary name, so a container that stops half-way leaves no entry that could be read."""
    d, wav_path, meta_path = _paths(root, key)
    try:
        os.makedirs(d, exist_ok=True)
        wav = result["wav"]
        meta = {"key": key, "bytes": len(wav), "stored": now if now is not None else time.time(), "code": CODE_VERSION}
        for k in ("sr", "pace", "usual", "tries", "stretch", "pace_heard", "heard", "longest_pause"):
            if k in result:
                meta[k] = result[k]
        for path, data, mode in ((wav_path, wav, "wb"), (meta_path, json.dumps(meta), "w")):
            tmp = f"{path}.tmp{os.getpid()}"
            with open(tmp, mode, **({} if mode == "wb" else {"encoding": "utf8"})) as f:
                f.write(data)
            os.replace(tmp, path)
        if now is not None:
            os.utime(meta_path, (now, now))
        return True
    except OSError:
        return False


def prune(root: str, max_bytes: int = MAX_BYTES, max_age_days: float = MAX_AGE_DAYS, now=None, dry_run: bool = False) -> dict:
    """Oldest first: removes lines unused for max_age_days, then the oldest of the rest while the cache is over max_bytes. Returns {"kept", "removed", "freed_bytes", "left_bytes"}."""
    now = time.time() if now is None else now
    entries = []
    if os.path.isdir(root):
        for sub in os.listdir(root):
            sd = os.path.join(root, sub)
            if not os.path.isdir(sd):
                continue
            for name in os.listdir(sd):
                p = os.path.join(sd, name)
                if name.endswith(".json"):
                    try:
                        size = os.path.getsize(p) + os.path.getsize(p[:-5] + ".wav")
                        entries.append({"meta": p, "wav": p[:-5] + ".wav", "mtime": os.path.getmtime(p), "bytes": size})
                    except OSError:
                        entries.append({"meta": p, "wav": p[:-5] + ".wav", "mtime": 0, "bytes": 0})   # a meta without its audio is junk
                elif ".tmp" in name:
                    try:
                        if now - os.path.getmtime(p) > 3600:        # left by a container that stopped half-way
                            entries.append({"meta": p, "wav": p, "mtime": 0, "bytes": os.path.getsize(p)})
                    except OSError:
                        pass
    entries.sort(key=lambda e: e["mtime"])
    cutoff = now - max_age_days * 86400
    remove = [e for e in entries if e["mtime"] < cutoff]
    keep = [e for e in entries if e["mtime"] >= cutoff]
    left = sum(e["bytes"] for e in keep)
    while keep and left > max_bytes:
        e = keep.pop(0)
        remove.append(e)
        left -= e["bytes"]
    if not dry_run:
        for e in remove:
            for p in {e["meta"], e["wav"]}:
                try:
                    os.remove(p)
                except OSError:
                    pass
    return {"kept": len(keep), "removed": len(remove), "freed_bytes": sum(e["bytes"] for e in remove), "left_bytes": left}


def speak_with_cache(items: list, refs: dict, speak_batches, root=None, use_cache: bool = True, now=None) -> dict:
    """Speaks the lines that are not in the cache and takes the others from it.

    items          the lines as modal_app/voice.mjs build them: {id, text, exaggeration, cfg, voice?}
    speak_batches  a function: the lines still to be spoken -> a list of batches (each a list of line results {id, wav, ...}); the GPU calls live there
    root           the cache folder (the Volume); None or missing = no cache (every line is spoken)

    Returns {"results": {id: result}, "cached": n of lines taken from the cache, "spoken": n of lines made now, "stored": n kept, "batches": [...]}."""
    live = bool(use_cache and root and os.path.isdir(root))
    keys = {it["id"]: line_key(it, refs) for it in items} if live else {}
    results, todo = {}, []
    for it in items:
        hit = lookup(root, keys[it["id"]], now) if live else None
        if hit:
            results[it["id"]] = {"id": it["id"], "wav": hit["wav"], "cached": True}
        else:
            todo.append(it)
    batches = speak_batches(todo) if todo else []
    stored = 0
    by_id = {it["id"]: it for it in todo}
    for batch in batches:
        for r in batch:
            results[r["id"]] = r
            if live and r["id"] in by_id and cacheable(by_id[r["id"]], r) and store(root, keys[r["id"]], r, now):
                stored += 1
    return {"results": results, "cached": len(items) - len(todo), "spoken": len(todo), "stored": stored, "batches": batches}
