"""A finished video is never thrown away.

On 2026-12-19 a render did all its work (voice, 128 frame pieces, the join) and then FAILED at the publish step (the video it was to replace was not in the lesson any more).
The finished mp4 was discarded with the container, and the next try rendered everything again: about $0.85 for nothing.

Now the finished video, its timeline (captions, chapters) and its script are copied to a Modal Volume under the job's id before the publish step, the publish is tried again up to
three times with a delay (a network or server hiccup), and if it still fails the job fails WITH the video kept. A later try of the same script on the same deployed code finds
it by key and only publishes it: no voice, no frames, no join. After a successful publish the copy is removed. Old copies are cleaned away after a few days.

Pure Python (no Modal), tested in cloud/test_finished_video.py; modal_app._build_stage does the wiring.
"""
import hashlib
import json
import os
import shutil
import time

FILES = ("video.mp4", "timeline.json", "script.json")     # what publish.mjs needs
RETRY_DELAYS = (15, 45, 120)                              # seconds before the first, second and third retry of a failed publish
MAX_AGE_S = 3 * 86400                                     # a kept video is only worth reusing for a few days (the lesson changes, the code changes)


def video_key(deploy_sha: str, lesson_id: str, script_text: str) -> str:
    """The same script for the same lesson on the same deployed code gives the same video. A newer deploy (new look) or an edited script is another key, so a kept video is never published in place of a better render."""
    return hashlib.sha256(json.dumps([deploy_sha or "", lesson_id, script_text], ensure_ascii=False).encode("utf8")).hexdigest()[:24]


def keep(root: str, job_id: str, key: str, src_dir: str, lesson_id: str, now=None) -> bool:
    """Copies the finished files under root/<job_id>/. The meta file is written last, so a half-copied folder is never found."""
    now = time.time() if now is None else now
    d = os.path.join(root, "".join(c for c in str(job_id) if c.isalnum() or c in "-_")[:80] or "job")
    try:
        os.makedirs(d, exist_ok=True)
        for name in FILES:
            src = os.path.join(src_dir, name)
            if not os.path.isfile(src):
                if name == "script.json":
                    continue
                return False
            shutil.copyfile(src, os.path.join(d, name))
        with open(os.path.join(d, "meta.json"), "w", encoding="utf8") as f:
            json.dump({"key": key, "job": job_id, "lesson": lesson_id, "kept": now, "files": [n for n in FILES if os.path.isfile(os.path.join(d, n))]}, f)
        return True
    except OSError:
        return False


def find(root: str, key: str, now=None, max_age_s: float = MAX_AGE_S):
    """The folder of a kept video with this key (the newest), or None."""
    now = time.time() if now is None else now
    best = None
    if not root or not os.path.isdir(root):
        return None
    for name in os.listdir(root):
        d = os.path.join(root, name)
        try:
            with open(os.path.join(d, "meta.json"), encoding="utf8") as f:
                meta = json.load(f)
            ok = meta.get("key") == key and now - float(meta["kept"]) <= max_age_s and os.path.getsize(os.path.join(d, "video.mp4")) > 0 and os.path.isfile(os.path.join(d, "timeline.json"))
        except (OSError, ValueError, KeyError):
            continue
        if ok and (best is None or meta["kept"] > best[0]):
            best = (meta["kept"], d)
    return best[1] if best else None


def restore(folder: str, dest_dir: str) -> None:
    """Puts a kept video's files where publish.mjs expects them."""
    os.makedirs(dest_dir, exist_ok=True)
    for name in FILES:
        src = os.path.join(folder, name)
        if os.path.isfile(src):
            shutil.copyfile(src, os.path.join(dest_dir, name))


def forget(root: str, job_id: str) -> None:
    """After a successful publish the copy is not needed any more."""
    d = os.path.join(root, "".join(c for c in str(job_id) if c.isalnum() or c in "-_")[:80] or "job")
    if os.path.isdir(d) and os.path.isfile(os.path.join(d, "meta.json")):
        shutil.rmtree(d, ignore_errors=True)


def prune(root: str, max_age_s: float = MAX_AGE_S, now=None) -> int:
    """Removes kept videos older than max_age_s (and folders without a readable meta file older than that). Returns how many."""
    now = time.time() if now is None else now
    n = 0
    if not root or not os.path.isdir(root):
        return 0
    for name in os.listdir(root):
        d = os.path.join(root, name)
        if not os.path.isdir(d):
            continue
        try:
            with open(os.path.join(d, "meta.json"), encoding="utf8") as f:
                kept = float(json.load(f)["kept"])
        except (OSError, ValueError, KeyError):
            try:
                kept = os.path.getmtime(d)
            except OSError:
                continue
        if now - kept > max_age_s:
            shutil.rmtree(d, ignore_errors=True)
            n += 1
    return n


def publish_with_retry(publish, delays=RETRY_DELAYS, sleep=None, log=print):
    """Calls publish() and, if it raises, again after each delay (so up to len(delays) retries). Returns its result; raises the last error when every try failed."""
    last = None
    sleep = sleep or time.sleep           # looked up now, so a test can replace the clock
    for attempt in range(len(delays) + 1):
        try:
            return publish()
        except Exception as e:
            last = e
            if attempt < len(delays):
                log(f"publishing failed ({str(e).splitlines()[-1][:200] if str(e) else type(e).__name__}); trying again in {delays[attempt]} s ({attempt + 1} of {len(delays)})")
                sleep(delays[attempt])
    raise last
