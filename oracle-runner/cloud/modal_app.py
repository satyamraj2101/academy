"""Cloud video builder on Modal.

One lesson -> (AI writes the script) -> (every scene renders on its own container, in parallel) -> (join) -> (publish to the Academy).
The renderer is the same Node code the Video Studio uses; Modal only decides where each scene runs. Scenes are cached by a content
hash, so a re-run only renders what changed.

    modal run cloud/modal_app.py --course <courseId> --lesson <lessonId>      # one lesson
    modal run cloud/modal_app.py --course <courseId>                         # every lesson of the course without a video
    modal run cloud/modal_app.py --course <courseId> --dry-run               # plan only: how many scenes, estimated credit

Secrets live in the Modal secret "academy-cloud" (Academy URL + service key + Access token + AI keys). Nothing here is printed.
"""
import hmac
import json
import os
import pathlib
import subprocess
import tempfile
import threading

import modal

RUNNER = pathlib.Path(__file__).resolve().parent.parent  # oracle-runner/


def _account_name() -> str:
    """Which Modal account (workspace) this deployment belongs to, so a job the creator pinned to an account is taken by that account's worker only.
    In a container the name was set when the app was deployed (ACADEMY_MODAL_ACCOUNT); on the machine that deploys it is the active Modal profile
    (what `modal profile current` prints), unless ACADEMY_MODAL_ACCOUNT says otherwise. It must be the first part of this account's wake address
    (MODAL_JOBS_URL), e.g. "satyamraj620" for https://satyamraj620--academy-video-web.modal.run."""
    name = os.environ.get("ACADEMY_MODAL_ACCOUNT", "").strip()
    if not name:
        try:
            from modal import config as _cfg
            name = str(_cfg._profile or "")
        except Exception:
            name = ""
    return "".join(ch for ch in name.lower() if ch.isalnum() or ch == "-")[:40]

# Redeploy check 2026-12-16: a harmless edit so a change under oracle-runner/cloud/ starts the automatic deploy to every workspace.
def _deploy_sha() -> str:
    """The git commit this deployment was built from, so a check can tell whether a workspace is behind main. The deploy workflow sets
    DEPLOY_SHA; on a machine it falls back to the checkout's HEAD. Not a secret."""
    sha = os.environ.get("DEPLOY_SHA", "").strip()
    if not sha:
        try:
            sha = subprocess.run(["git", "rev-parse", "HEAD"], cwd=str(RUNNER), capture_output=True, text=True, timeout=10).stdout.strip()
        except Exception:
            sha = ""
    return sha if all(c in "0123456789abcdef" for c in sha) and len(sha) in (7, 40) else ""


def _deployed_at() -> str:
    """When this deployment was made (UTC, to the minute), so the workspaces table can show the last deploy. Not a secret."""
    import datetime as _dt
    return os.environ.get("DEPLOYED_AT", "").strip() or _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")


# Rough price of what one scene costs on this container size, for the dry-run estimate (USD per container-second).
# 2 cores at $0.0000131 per core-second + 4 GiB at $0.00000222 per GiB-second. Check modal.com/pricing; a dry run is only a guide.
USD_PER_CONTAINER_SECOND = 2 * 0.0000131 + 4 * 0.00000222
SECONDS_PER_VIDEO_SECOND = 2.0  # measured on a laptop at about 1.6 and expected a little slower on a cloud core; refined by the benchmark

image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("ffmpeg", "fontconfig", "curl", "ca-certificates", "gnupg")
    .run_commands(
        "curl -fsSL https://deb.nodesource.com/setup_22.x | bash -",
        "apt-get install -y nodejs",
    )
    .add_local_file(RUNNER / "package.json", "/app/package.json", copy=True)
    # The voice engine tries to fetch GPU files we do not use (and that 404); skip them.
    .run_commands("cd /app && npm install --omit=dev --onnxruntime-node-install-cuda=skip")
    # Download the ~90 MB voice model into the image once, so no container ever downloads it.
    .run_commands(
        "cd /app && node -e \"import('kokoro-js').then(async m => { await m.KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' }); console.log('voice model ready'); })\""
    )
    .pip_install("fastapi")  # only for the small web endpoint that wakes the worker; late in the image so the heavy layers stay cached
    .add_local_file(RUNNER / "cloud" / "cache_prune.py", "/root/cache_prune.py", copy=True)
    .add_local_file(RUNNER / "cloud" / "render_plan.py", "/root/render_plan.py", copy=True)
    .add_local_file(RUNNER / "cloud" / "voice_cache.py", "/root/voice_cache.py", copy=True)
    .add_local_file(RUNNER / "cloud" / "finished_video.py", "/root/finished_video.py", copy=True)
    .add_local_dir(RUNNER / "src", "/app/src", copy=True)
    .add_local_dir(RUNNER / "assets", "/app/assets", copy=True)
    .env({"ACADEMY_MODAL_ACCOUNT": _account_name(), "DEPLOY_SHA": _deploy_sha(), "DEPLOYED_AT": _deployed_at()})  # last, so the heavy layers above stay cached
)

work = modal.Volume.from_name("academy-work", create_if_missing=True)  # scripts persist here, so a paused run resumes later
# Every finished scene is kept here under a hash of its content, so changing one scene of a video only draws that scene again.
scene_cache = modal.Volume.from_name("academy-scene-cache", create_if_missing=True)
# Every finished voice line is kept here under a hash of what makes it sound the way it does (see voice_cache.py), so a retry, a small revision or a second
# render of the same script speaks only the lines that are new. Only the coordinator (the function that runs a render) touches it, never the GPU function.
VOICE_CACHE_DIR = "/voice-lines"
voice_lines = modal.Volume.from_name("academy-voice-lines", create_if_missing=True)
# A finished video is copied here (under its job id) before it is published, so a failed publish never means a new render (see finished_video.py). It lives on the "academy-work" volume.
FINISHED_DIR = "/work/finished"
finished_vol = work
app = modal.App("academy-video", image=image, secrets=[modal.Secret.from_name("academy-cloud"), modal.Secret.from_name("academy-llm")])


def _node(args, cwd="/app", check=True, stream=False, env=None):
    """Runs a Node step and returns its stdout. Only the tail of stderr is kept if it fails (it can hold URLs, never secrets).
    With stream=True the step's progress messages go straight to the container log (visible live in `modal app logs` and the
    Modal dashboard) instead of being held back until it finishes; the scripts only log lesson titles and timings."""
    if stream:
        p = subprocess.Popen(["node", *args], cwd=cwd, stdout=subprocess.PIPE, text=True, env=env)  # stderr is inherited
        out = p.communicate()[0]
        if check and p.returncode != 0:
            raise RuntimeError(f"node {' '.join(args[:2])} failed with exit code {p.returncode}")
        return out
    r = subprocess.run(["node", *args], cwd=cwd, capture_output=True, text=True, env=env)
    if check and r.returncode != 0:
        raise RuntimeError(f"node {' '.join(args[:2])} failed: {(r.stderr or r.stdout)[-1500:]}")
    return r.stdout


@app.function(cpu=2, memory=4096, timeout=900, max_containers=16, retries=modal.Retries(max_retries=2, initial_delay=2.0), volumes={"/cache": scene_cache})
def render_item(payload: dict) -> dict:
    """One scene or ship ride, rendered on its own container (or taken from the scene cache when it was drawn before).
    Returns the finished segment so the coordinator can join them."""
    try:
        scene_cache.reload()  # see scenes that other containers saved after this one started
    except Exception:
        pass  # a missed reload only means a cache miss
    with tempfile.TemporaryDirectory() as t:
        item_file = os.path.join(t, "item.json")
        with open(item_file, "w") as f:
            json.dump(payload, f)
        info = json.loads(_node(["src/cloud/scene.mjs", item_file, "/cache"]).strip().splitlines()[-1])
        d = os.path.join("/cache", info["key"])
        plain_path = os.path.join(d, "segment_plain.mp4")
        plain = open(plain_path, "rb").read() if os.path.exists(plain_path) else None  # ship rides have no captions, so no second version
        with open(os.path.join(d, "meta.json")) as m, open(os.path.join(d, "segment.mp4"), "rb") as s:
            out = {"key": info["key"], "meta": m.read(), "segment": s.read(), "segment_plain": plain, "stats": info.get("stats"), "cached": bool(info.get("cached"))}
        try:
            if out["cached"]:
                os.utime(os.path.join(d, "meta.json"), None)  # a scene still in use must not look old to the weekly clean-up
            scene_cache.commit()  # keep a new scene for the next change to this video, or record that an old one was used again
        except Exception:
            pass
        return out


def _build_from_script(script_text: str, lesson_id: str, publish: bool, replace_video_id: str, script_info: dict) -> dict:
    """Everything after the AI step: fan the scenes out, join them, and publish. Runs inside a Modal function."""
    work = tempfile.mkdtemp()
    script, out, cache = (os.path.join(work, n) for n in ("script.json", "out", "cache"))
    with open(script, "w") as f:
        f.write(script_text)
    plan = json.loads(_node(["src/cloud/plan.mjs", script]).strip().splitlines()[-1])

    payloads = [{"item": it["item"], "opts": plan["opts"]} for it in plan["items"]]
    results = list(render_item.map(payloads, order_outputs=True))
    for r in results:  # put every returned scene where the normal assembler expects its cache
        d = os.path.join(cache, r["key"])
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, "segment.mp4"), "wb") as f:
            f.write(r["segment"])
        if r.get("segment_plain"):
            with open(os.path.join(d, "segment_plain.mp4"), "wb") as f:
                f.write(r["segment_plain"])
        with open(os.path.join(d, "meta.json"), "w") as f:
            f.write(r["meta"])

    o = plan["opts"]
    # Every scene is already in the cache, so this only joins them (and writes captions + chapters).
    _node(["src/video/make-video.mjs", script, out, "--cache", cache, "--voice", o["voice"], "--fx", o["fx"], "--fps", str(o["fps"])])
    with open(os.path.join(out, "chapters.json")) as f:
        chapters = json.load(f)
    summary = {
        "lesson": lesson_id, "title": script_info.get("title"), "scenes": script_info.get("scenes"), "script_warnings": script_info.get("warnings"), "ai": script_info.get("ai"),
        "video_seconds": chapters["duration"], "rendered_items": len(results), "drawn_again": sum(1 for r in results if not r.get("cached")),
        "container_seconds": round(sum((r["stats"] or {}).get("voiceSeconds", 0) + (r["stats"] or {}).get("frameSeconds", 0) + (r["stats"] or {}).get("encodeSeconds", 0) for r in results if not r.get("cached")), 1),
    }
    if publish:
        name = f"{lesson_id}-cloud"
        pub = json.loads(_node(["src/cloud/publish.mjs", out, lesson_id, name, *([replace_video_id] if replace_video_id else [])], env={**os.environ, "VIDEO_SCRIPT_FILE": script}).strip().splitlines()[-1])  # the script is kept with the video so the AI can edit it later
        summary["published"] = {"videoId": pub.get("videoId"), "sectionId": pub.get("sectionId")}
    return summary


@app.function(cpu=1, memory=4096, timeout=3600)
def build_lesson(course_id: str, lesson_id: str, intro: bool = False, publish: bool = True, replace_video_id: str = "") -> dict:
    """One lesson, start to finish: the AI step, then render, join and publish."""
    work = tempfile.mkdtemp()
    script = os.path.join(work, "script.json")
    s = json.loads(_node(["src/cloud/script.mjs", course_id, lesson_id, script, *(["--intro"] if intro else [])], stream=True).strip().splitlines()[-1])
    with open(script) as f:
        return _build_from_script(f.read(), lesson_id, publish, replace_video_id, s)


@app.function(cpu=1, memory=2048, timeout=4 * 3600, volumes={"/work": work})
def write_scripts(course_id: str, lesson_ids: list, intro_lesson: str = "") -> dict:
    """The AI step for several lessons, one after another in ONE process, so the AI gateway paces every call against the provider
    limits in a single place. A lesson that cannot be written because AI capacity ran out is reported with the time to retry."""
    out_dir = f"/work/scripts/{course_id}"
    os.makedirs(out_dir, exist_ok=True)
    args = ["src/cloud/scripts.mjs", course_id, out_dir, ",".join(lesson_ids), *(["--intro", intro_lesson] if intro_lesson else [])]
    try:
        summary = json.loads(_node(args, stream=True).strip().splitlines()[-1])
    finally:
        work.commit()  # keep every script written so far, even if the step failed part-way
    scripts = {}
    for r in summary["results"]:
        path = os.path.join(out_dir, f"{r['lessonId']}.json")
        if r.get("ok") and os.path.exists(path):
            with open(path) as f:
                scripts[r["lessonId"]] = f.read()
    return {"results": summary["results"], "scripts": scripts, "quota": summary.get("quota")}


@app.function(cpu=1, memory=4096, timeout=3600, max_containers=4)
def build_from_script(lesson_id: str, script_text: str, info: dict, publish: bool = True, replace_video_id: str = "") -> dict:
    """Render, join and publish a lesson whose script is already written (no AI call here)."""
    return _build_from_script(script_text, lesson_id, publish, replace_video_id, info)


@app.function(cpu=1, memory=4096, timeout=3 * 3600, max_containers=2, volumes={VOICE_CACHE_DIR: voice_lines, "/work": work})
def build_stage_from_script(lesson_id: str, script_text: str, info: dict, replace_video_id: str = "") -> dict:
    """The stage engine's pictures, voice, frames, join and publish for a script that is already written and checked (no AI call here).
    Used to build a video from a script that was reviewed first (see cloud/build_stage_local.py)."""
    return _build_stage(script_text, lesson_id, replace_video_id, info)


@app.function(schedule=modal.Period(days=7), volumes={"/cache": scene_cache, VOICE_CACHE_DIR: voice_lines}, timeout=900)
def prune_scene_cache(max_age_days: int = 45, max_gb: float = 4.0) -> dict:
    """Weekly housekeeping: removes scenes nobody has used for max_age_days, and the oldest ones beyond max_gb (see cache_prune.py)."""
    import cache_prune
    try:
        scene_cache.reload()
    except Exception:
        pass
    result = cache_prune.prune("/cache", max_age_days=max_age_days, max_bytes=int(max_gb * 1024**3))
    scene_cache.commit()
    try:
        import voice_cache
        voice_lines.reload()
        vr = voice_cache.prune(VOICE_CACHE_DIR)
        voice_lines.commit()
        result["voice_lines"] = vr
        print(f"voice line cache: kept {vr['kept']}, removed {vr['removed']}, freed {vr['freed_bytes'] // 1048576} MB, {vr['left_bytes'] // 1048576} MB left")
    except Exception as e:
        print(f"voice line cache clean-up skipped: {e}")
    print(f"scene cache: kept {result['kept']}, removed {result['removed']}, freed {result['freed_bytes'] // 1048576} MB, {result['left_bytes'] // 1048576} MB left")
    return result


@app.function(cpu=1, memory=2048, timeout=3600)
def run_jobs() -> str:
    """Runs the course-writing runner in the cloud until the job queue is empty (course from a prompt, document or transcript)."""
    r = subprocess.run(["node", "src/index.mjs", "--once"], cwd="/app", capture_output=True, text=True)
    tail = "" if r.returncode == 0 else "\n[stderr]\n" + r.stderr[-2000:]
    return (r.stdout or "")[-8000:] + tail


# One core: drawing the frames is single-threaded (resvg), so a second core was paid for and never used. Halves the frame-drawing CPU cost.
@app.function(cpu=1, memory=6144, timeout=1800, max_containers=64, retries=modal.Retries(max_retries=2, initial_delay=2.0))      # 64 = render_plan.FRAME_MAX_WORKERS
def render_stage_frames(timeline_json: str, start: int, end: int) -> tuple:
    """Draws frames [start, end) of a stage video; returns (the silent video segment, the seconds it took here)."""
    import time
    t0 = time.time()
    d = tempfile.mkdtemp()
    with open(os.path.join(d, "timeline.json"), "w") as f:
        f.write(timeline_json)
    seg = os.path.join(d, "seg.mp4")
    _node(["src/stage/steps.mjs", "frames", d, str(start), str(end), seg])
    with open(seg, "rb") as f:
        return f.read(), round(time.time() - t0, 1)


def _build_stage(script_text: str, lesson_id: str, replace_video_id: str, info: dict, step=lambda text: None, use_voice_cache: bool = True, job_id: str = "") -> dict:
    """The new engine, after the AI step: speak every line on a GPU, draw the frames across many workers, join, and publish."""
    import math
    import time

    import finished_video
    import render_plan
    import voice_cache

    # how long each step took, saved with the job result: this is how we see where the minutes of a video go (the voice, the frames, the join ...)
    t_start, marks, outer_step = time.time(), [], step

    def step(text: str):  # noqa: F811 - the same name on purpose: every step() call below is timed
        marks.append((text, time.time()))
        outer_step(text)

    work = tempfile.mkdtemp()
    script_file, out = os.path.join(work, "in.json"), os.path.join(work, "out")
    with open(script_file, "w") as f:
        f.write(script_text)
    kept_root = FINISHED_DIR if os.path.isdir(os.path.dirname(FINISHED_DIR)) else None   # None where the volume is not mounted
    fkey = finished_video.video_key(os.environ.get("DEPLOY_SHA", ""), lesson_id, script_text)
    fjob = job_id or f"{lesson_id[:8]}-{fkey[:8]}"

    def publish_finished() -> dict:
        """Publishes the finished video in `out`; a failure is tried again (three times, with a pause) and then reported WITH the video kept, never discarded."""
        def once():
            return json.loads(_node(["src/stage/publish.mjs", out, lesson_id, *([replace_video_id] if replace_video_id else [])]).strip().splitlines()[-1])
        try:
            pub_ = finished_video.publish_with_retry(once)
        except Exception as e:
            kept_note = " The finished video was kept: trying this job again publishes it without rendering again." if kept_root else ""
            raise RuntimeError(f"{_reason(e)}{kept_note}")
        if kept_root:
            finished_video.forget(kept_root, fjob)
            try:
                finished_vol.commit()
            except Exception:
                pass
        return pub_

    if kept_root:
        try:
            finished_vol.reload()
        except Exception:
            pass
        old = finished_video.find(kept_root, fkey)
        if old:       # an earlier try of this same script on this same code drew everything and then could not publish: publish that video, draw nothing
            print(f"a finished video of this script was kept ({os.path.basename(old)}): publishing it without rendering again")
            finished_video.restore(old, out)
            step("Publishing")
            with open(os.path.join(out, "timeline.json")) as f:
                tl_done = json.load(f)
            pub = publish_finished()
            return {"lesson": lesson_id, "title": info.get("title"), "scenes": info.get("scenes"), "script_warnings": info.get("warnings"), "ai": info.get("ai"), "engine": "stage",
                    "reused_finished_video": os.path.basename(old), "video_seconds": round(tl_done["duration"], 1), "timings": {"Total": round(time.time() - t_start, 1)},
                    "voice_gpus": 0, "frame_workers": 0, "voice_batches": [], "voice_lines": {"cached": 0, "spoken": 0, "stored": 0}, "spoken_lines": 0, "rendered_items": 0, "drawn_again": 0,
                    "published": {"videoId": pub.get("videoId"), "sectionId": pub.get("sectionId"), **({"warning": pub["warning"]} if pub.get("warning") else {})}}
    plan = json.loads(_node(["src/stage/steps.mjs", "plan", script_file, out]).strip().splitlines()[-1])
    step("Making the pictures")
    try:
        _node(["src/stage/steps.mjs", "images", out])
    except Exception:
        pass  # a missing picture is never an error: the cards lay themselves out without one
    step("Speaking the lines")
    with open(os.path.join(out, "voice", "items.json")) as f:
        req = json.load(f)
    raw = os.path.join(out, "voice", "raw")
    os.makedirs(raw, exist_ok=True)
    voice_gpus = 0
    voice_batches = []
    voice_stats = {"cached": 0, "spoken": 0, "stored": 0}
    if req["items"]:
        speak = modal.Function.from_name("academy-studio-tts", "speak")
        qa = {"account": os.environ.get("CF_ACCOUNT_ID"), "token": os.environ.get("CF_API_TOKEN")}   # lets the voice step listen to its own lines
        cache_on = voice_cache.enabled(payload={"voiceCache": use_voice_cache}) and os.path.isdir(VOICE_CACHE_DIR)
        if cache_on:
            try:
                voice_lines.reload()      # see the lines other renders kept after this container started
            except Exception:
                pass

        def speak_batches(todo: list) -> list:
            """The lines the cache does not have, dealt out to as many GPUs as their number needs (render_plan.voice_groups): a few full GPUs, not many nearly empty ones."""
            nonlocal voice_gpus
            groups = render_plan.voice_groups(todo)
            print(f"speaking {len(todo)} of {len(req['items'])} lines on {len(groups)} GPU{'s' if len(groups) != 1 else ''}")
            voice_gpus = len(groups)
            return [speak.remote(groups[0], req["refs"], qa)] if len(groups) == 1 else list(speak.starmap([(g, req["refs"], qa) for g in groups]))

        done = voice_cache.speak_with_cache(req["items"], req["refs"], speak_batches, VOICE_CACHE_DIR if cache_on else None)
        voice_stats = {k: done[k] for k in voice_stats}
        if cache_on and done["stored"]:
            try:
                voice_cache.prune(VOICE_CACHE_DIR)      # oldest lines first, only when over the size cap
                voice_lines.commit()
            except Exception:
                pass                                    # a line that could not be kept is only spoken again next time
        print(f"voice lines: {voice_stats['cached']} from the cache, {voice_stats['spoken']} spoken now, {voice_stats['stored']} kept for next time (cache {'on' if cache_on else 'off'})")
        for batch in done["batches"]:
            if batch and batch[0].get("_batch"):
                voice_batches.append(batch[0]["_batch"])
        for lid, r in done["results"].items():
            with open(os.path.join(raw, f"{lid}.wav"), "wb") as f:
                f.write(r["wav"])
    asm = json.loads(_node(["src/stage/steps.mjs", "assemble", out]).strip().splitlines()[-1])
    step("Drawing the frames")
    frames = asm["frames"]
    ranges = render_plan.frame_ranges(frames)          # at most 32 pieces (it was 12): the frames of one video are drawn side by side
    with open(os.path.join(out, "timeline.json")) as f:
        tl_text = f.read()
    results = list(render_stage_frames.starmap([(tl_text, a, b) for a, b in ranges], order_outputs=True))
    segs = [r[0] for r in results]
    seg_seconds = sorted(r[1] for r in results)      # how long each piece took: if they are all about as long as each other the pieces are what costs, if not the start of a worker is
    step("Joining the video")
    listing = []
    for i, data in enumerate(segs):
        path = os.path.join(out, f"seg{i:02d}.mp4")
        with open(path, "wb") as f:
            f.write(data)
        listing.append(f"file '{path}'")
    with open(os.path.join(out, "segments.txt"), "w") as f:
        f.write("\n".join(listing))
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", os.path.join(out, "segments.txt"), "-i", os.path.join(out, "master.wav"),
                    "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest", os.path.join(out, "video.mp4")], check=True)
    if kept_root:       # keep the finished video before the publish step: whatever happens next, the work is not lost
        if finished_video.keep(kept_root, fjob, fkey, out, lesson_id):
            try:
                finished_video.prune(kept_root)
                finished_vol.commit()
            except Exception:
                pass
    step("Publishing")
    pub = publish_finished()
    t_end = time.time()
    timings = {"Planning": round((marks[0][1] if marks else t_end) - t_start, 1)}
    for i, (text, t0) in enumerate(marks):
        timings[text] = round((marks[i + 1][1] if i + 1 < len(marks) else t_end) - t0, 1)
    timings["Total"] = round(t_end - t_start, 1)
    return {"lesson": lesson_id, "title": info.get("title"), "scenes": info.get("scenes"), "script_warnings": info.get("warnings"), "ai": info.get("ai"), "engine": "stage", "timings": timings, "voice_gpus": voice_gpus, "frame_workers": len(ranges), "voice_batches": voice_batches, "voice_lines": voice_stats,
            "frame_seconds": {"min": seg_seconds[0], "median": seg_seconds[len(seg_seconds) // 2], "max": seg_seconds[-1]} if seg_seconds else None,
            "video_seconds": round(asm["duration"], 1), "rendered_items": len(ranges), "drawn_again": len(ranges), "spoken_lines": plan["todo"],
            "published": {"videoId": pub.get("videoId"), "sectionId": pub.get("sectionId"), **({"warning": pub["warning"]} if pub.get("warning") else {})}}


def _reason(e: Exception) -> str:
    """The last meaningful line of a failure, for an admin to read (the video-edit step prints its plain-language reason last)."""
    lines = [l.strip() for l in str(e).splitlines() if l.strip()]
    return (lines[-1] if lines else "The video could not be rebuilt.")[:400]


def _run_video_edit(job: dict) -> dict:
    """One video job. Five kinds: 'lesson_script_write' writes a script and saves it as a draft for a person to review (nothing is rendered);
    'lesson_video_render' renders a script a person APPROVED and publishes it; 'lesson_video_edit' is the older one-step path (write, render, publish);
    'lesson_script_review' reviews a saved script whose review had to wait for the free AI limits; 'lesson_script_translate' translates the narration into another language for a person to review; 'lesson_voice_render' makes the voice and the
    captions of an approved translation and puts them on the existing video (the picture is not made again)."""
    jid, p = job["id"], job["payload"]
    jtype = job.get("type") or "lesson_video_edit"
    state = {"step": "Starting"}
    stop = threading.Event()

    def step(text: str):
        state["step"] = text
        _node(["src/cloud/video-edit.mjs", "progress", jid, text], check=False)

    def beat():  # keeps the job's lease alive through the long steps
        while not stop.wait(60):
            _node(["src/cloud/video-edit.mjs", "progress", jid, state["step"]], check=False)

    threading.Thread(target=beat, daemon=True).start()
    d = tempfile.mkdtemp()
    job_file, script_file, result_file = (os.path.join(d, n) for n in ("job.json", "script.json", "result.json"))
    try:
        with open(job_file, "w") as f:
            json.dump(job, f)
        if jtype == "lesson_script_write":
            step("Writing the script")
            info = json.loads(_node(["src/cloud/video-edit.mjs", "draft-script", job_file, script_file]).strip().splitlines()[-1])
            if info.get("deferred"):  # the free AI limit ran out: the job was put back in the queue to start when it starts again, so nothing is lost or marked failed
                return {"job": jid, "ok": True, "deferred": True}
            with open(result_file, "w") as f:
                json.dump({"draftId": p.get("draftId"), "lessonId": p["lessonId"], "scenes": info.get("scenes"), "minutes": info.get("minutes"), "ai": info.get("ai"), "revised": info.get("revised")}, f)
            _node(["src/cloud/video-edit.mjs", "finish", jid, "done", result_file])
            return {"job": jid, "ok": True}
        if jtype == "lesson_script_review":
            step("Reviewing the saved script")
            info = json.loads(_node(["src/cloud/video-edit.mjs", "review-script", job_file]).strip().splitlines()[-1])
            if info.get("deferred"):  # the free reviewers are used up again: the job was put back in the queue for the next reset
                return {"job": jid, "ok": True, "deferred": True}
            with open(result_file, "w") as f:
                json.dump({**info, "lessonId": p.get("lessonId")}, f)
            _node(["src/cloud/video-edit.mjs", "finish", jid, "done", result_file])
            return {"job": jid, "ok": True}
        if jtype == "lesson_script_translate":
            step("Translating the narration")
            info = json.loads(_node(["src/cloud/locale.mjs", "translate", job_file]).strip().splitlines()[-1])
            if info.get("deferred"):  # the free AI limit ran out: the job was put back in the queue to start when it starts again
                return {"job": jid, "ok": True, "deferred": True}
            with open(result_file, "w") as f:
                json.dump({**info, "lessonId": p["lessonId"]}, f)
            _node(["src/cloud/video-edit.mjs", "finish", jid, "done", result_file])
            return {"job": jid, "ok": True}
        if jtype == "lesson_voice_render":
            vdir = os.path.join(d, "voice")
            step("Reading the approved text")
            plan = json.loads(_node(["src/cloud/locale.mjs", "plan", job_file, vdir]).strip().splitlines()[-1])
            if plan.get("voice") and plan.get("lines"):
                step("Speaking the lines")
                with open(os.path.join(vdir, "items.json")) as f:
                    req = json.load(f)
                os.makedirs(os.path.join(vdir, "raw"), exist_ok=True)
                speak_lang = modal.Function.from_name("academy-studio-tts-lang", "speak_lang")
                for r in speak_lang.remote(req["items"], req["language_id"]):
                    with open(os.path.join(vdir, "raw", f"{r['id']}.wav"), "wb") as f:
                        f.write(r["wav"])
            step("Fitting the voice to the scenes")
            asm = json.loads(_node(["src/cloud/locale.mjs", "assemble", job_file, vdir]).strip().splitlines()[-1])
            step("Putting it on the video")
            pub = json.loads(_node(["src/cloud/locale.mjs", "publish", job_file, vdir]).strip().splitlines()[-1])
            with open(result_file, "w") as f:
                json.dump({**asm, **pub, "lessonId": p["lessonId"], "locale": p.get("locale")}, f)
            _node(["src/cloud/video-edit.mjs", "finish", jid, "done", result_file])
            return {"job": jid, "ok": True}
        if jtype == "lesson_video_render":
            step("Checking the approved script")
            info = json.loads(_node(["src/cloud/video-edit.mjs", "render-script", job_file, script_file]).strip().splitlines()[-1])
            step("Rendering the scenes")
            with open(script_file) as f:
                summary = _build_stage(f.read(), p["lessonId"], p.get("videoId") or "", info, step, p.get("voiceCache") is not False, jid)
            vid = (summary.get("published") or {}).get("videoId") or ""
            _node(["src/cloud/video-edit.mjs", "draft-done", p["draftId"], vid])
            with open(result_file, "w") as f:
                json.dump({**summary, "lessonId": p["lessonId"], "draftId": p["draftId"]}, f)
            _node(["src/cloud/video-edit.mjs", "finish", jid, "done", result_file])
            return {"job": jid, "ok": True}
        # The new engine writes and renders the whole video; an admin's hand-edited scenes (the older editor) still use the older renderer.
        engine = p.get("engine") or ("legacy" if p.get("script") else "stage")
        step("Writing the new script")
        info = json.loads(_node(["src/cloud/video-edit.mjs", "stage-script" if engine == "stage" else "script", job_file, script_file]).strip().splitlines()[-1])
        step("Rendering the scenes")
        with open(script_file) as f:
            if engine == "stage":
                summary = _build_stage(f.read(), p["lessonId"], p.get("videoId") or "", info, step, p.get("voiceCache") is not False, jid)
            else:
                summary = _build_from_script(f.read(), p["lessonId"], True, p.get("videoId") or "", info)
        with open(result_file, "w") as f:
            json.dump({**summary, "lessonId": p["lessonId"], "oldVideoId": p.get("videoId") or None, "ai": info.get("ai"), "usedSavedScript": info.get("usedSavedScript")}, f)
        _node(["src/cloud/video-edit.mjs", "finish", jid, "done", result_file])
        return {"job": jid, "ok": True}
    except Exception as e:  # report to the admin instead of leaving the job running until its lease runs out
        if jtype in ("lesson_script_translate", "lesson_voice_render"):  # the language shows the reason too, and goes back to be fixed
            _node(["src/cloud/locale.mjs", "fail", job_file, _reason(e)], check=False)
        elif p.get("draftId"):  # the draft shows the reason too, so the person reviewing it is not left waiting
            _node(["src/cloud/video-edit.mjs", "draft-failed", p["draftId"], _reason(e)], check=False)
        _node(["src/cloud/video-edit.mjs", "finish", jid, "failed", _reason(e)], check=False)
        return {"job": jid, "ok": False, "error": _reason(e)}
    finally:
        stop.set()


def _claimable_types() -> list:
    """The video jobs THIS workspace can really do. A video needs the GPU voice apps ('academy-studio-tts', and 'academy-studio-tts-lang' for another
    language) to be deployed in the same Modal workspace. A workspace that lacks one must leave those jobs in the queue for a workspace that has it,
    instead of taking them and failing ("App 'academy-studio-tts' not found")."""
    def has(app_name: str, fn: str) -> bool:
        try:
            modal.Function.from_name(app_name, fn).hydrate()
            return True
        except Exception:
            return False
    types = ["lesson_script_write", "lesson_script_translate", "lesson_script_review"]               # these only need the AI, not a GPU
    if has("academy-studio-tts", "speak"):
        types += ["lesson_video_render", "lesson_video_edit"]
    else:
        print("academy-studio-tts is not deployed in this workspace: video renders are left for another workspace")
    if has("academy-studio-tts-lang", "speak_lang"):
        types += ["lesson_voice_render"]
    else:
        print("academy-studio-tts-lang is not deployed in this workspace: language voices are left for another workspace")
    return types


@app.function(cpu=1, memory=2048, timeout=3600, max_containers=2, volumes={VOICE_CACHE_DIR: voice_lines, "/work": work})
def drain_video_jobs() -> str:
    """Works through the queued lesson-video edit jobs one after another, then stops (so nothing sits idle and costs credit)."""
    out = []
    types = _claimable_types()
    while True:
        job = json.loads(_node(["src/cloud/video-edit.mjs", "claim", ",".join(types)]).strip().splitlines()[-1])["job"]
        if not job:
            break
        out.append(_run_video_edit(job))
    return json.dumps(out)


@app.function(schedule=modal.Period(minutes=30), cpu=0.25, memory=512, timeout=60)
def wake_deferred() -> int:
    """Every half hour: are there jobs that were waiting for a free AI limit to start again, and is it time? If so, start the video worker.
    Should cost a few seconds of a quarter core when there is nothing to do. The billing report showed about 120 s billed for every run (the old 120 s timeout), so the
    question to the Academy now gives up after 15 s (instead of 60 s and two retries) and the function after 45 s: a slow answer is simply "nothing due, ask again in half an hour"."""
    try:
        due = int(_node(["src/cloud/video-edit.mjs", "due"], env={**os.environ, "ACADEMY_API_TIMEOUT_MS": "15000"}).strip().splitlines()[-1])
    except Exception:
        return 0
    if due:
        drain_video_jobs.spawn()
    return due


@app.function(max_containers=2)
@modal.asgi_app()
def web():
    """POST /kick wakes the workers: the Academy calls it right after queueing a job, with a shared token. It starts the video
    and course workers in the background and returns at once; both exit by themselves when the queue is empty."""
    from fastapi import FastAPI, Header, HTTPException

    api = FastAPI()

    @api.post("/kick")
    def kick(authorization: str = Header(default="")):
        token = os.environ.get("MODAL_JOBS_TOKEN", "")
        if not token or not hmac.compare_digest(authorization.encode(), f"Bearer {token}".encode()):
            raise HTTPException(status_code=401, detail="unauthorized")
        drain_video_jobs.spawn()
        run_jobs.spawn()
        return {"started": True}

    @api.get("/version")
    def version():
        """Which commit and account this worker was deployed from. No secrets."""
        return {"sha": os.environ.get("DEPLOY_SHA", ""), "account": os.environ.get("ACADEMY_MODAL_ACCOUNT", ""), "deployedAt": os.environ.get("DEPLOYED_AT", "")}

    return api


def _local_node(args):
    r = subprocess.run(["node", "--env-file=.env", *args], cwd=str(RUNNER), capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError((r.stderr or r.stdout)[-1500:])
    return r.stdout


@app.local_entrypoint()
def prune():
    """modal run cloud/modal_app.py::prune   -> runs the scene cache clean-up now."""
    print(prune_scene_cache.remote())


@app.local_entrypoint()
def jobs():
    """modal run cloud/modal_app.py::jobs   -> works through the queued course jobs in the cloud, then stops."""
    print(run_jobs.remote())


@app.local_entrypoint()
def main(course: str, lesson: str = "", intro: bool = False, dry_run: bool = False, no_publish: bool = False, replace: bool = False, replace_video: str = ""):
    if lesson and replace_video and not dry_run:
        # Rebuild one lesson and swap it in for an existing video (keeps one video per lesson).
        print(json.dumps(build_lesson.remote(course, lesson, intro, not no_publish, replace_video)))
        return
    if lesson:
        lessons = [{"id": lesson, "title": lesson, "hasVideo": False}]
    else:
        lessons = [l for l in json.loads(_local_node(["src/cloud/lessons.mjs", course]).strip().splitlines()[-1]) if replace or not l["hasVideo"]]
    print(f"{len(lessons)} lesson(s) to build for course {course}")
    if dry_run:
        # A lesson video is roughly 2-4 minutes; the estimate is a guide, the real number comes from the first run.
        for l in lessons:
            print(" -", l["title"])
        low, high = 120, 240
        for label, secs in (("low", low), ("high", high)):
            est = len(lessons) * secs * SECONDS_PER_VIDEO_SECOND * USD_PER_CONTAINER_SECOND
            print(f"estimated credit ({label}, {secs}s of video per lesson): about ${est:.2f}")
        return
    # Stage 1: every script, written one after another through the AI gateway (so provider limits are respected in one place).
    ids = [l["id"] for l in lessons]
    stage1 = write_scripts.remote(course, ids, lesson if intro else "")
    info = {r["lessonId"]: r for r in stage1["results"]}
    for r in stage1["results"]:
        if not r.get("ok"):
            print("SCRIPT NOT WRITTEN", r["lessonId"], r.get("error"), "| retry after", r.get("retryAt"))
    ready = [i for i in ids if i in stage1["scripts"]]
    print(f"{len(ready)} of {len(ids)} scripts written; rendering them in parallel")
    # Stage 2: render, join and publish, in parallel (no AI call).
    results = list(build_from_script.map(ready, [stage1["scripts"][i] for i in ready], [info[i] for i in ready], [not no_publish] * len(ready), return_exceptions=True))
    for lid, r in zip(ready, results):
        print(("FAILED " + lid + " " + str(r)[:300]) if isinstance(r, Exception) else json.dumps(r))
