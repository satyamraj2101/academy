"""Runs the Academy's script and video jobs in Google Colab, for the jobs an admin sent to Colab ("Run on: Google Colab").

Spec C6 to C8. One Colab account, started by hand from colab/academy_batch.ipynb. The notebook:
  - pulls jobs from the site (it never listens for requests and never serves files),
  - runs them while the notebook is open: script writing, script review, and approved video renders,
  - uploads the results through the same admin API the Modal worker uses,
  - stops when the queue is empty, when the admin presses Stop, or before Colab's own session limit.

It reuses the engine's own steps (oracle-runner/src: the Node writer, reviewer, planner, frame drawer and publisher) and the engine's own voice code
(oracle-runner/cloud/studio_tts.py), run here on the Colab GPU instead of on Modal. Nothing in this file talks to Modal.

    python colab/academy_colab.py            # in Colab, from the notebook; needs the environment the notebook's key cell sets

Keys come from the environment (the notebook reads them from Colab's Secrets panel): ACADEMY_ADMIN_BASE_URL, ACADEMY_SERVICE_API_KEY (a key made
"for the Google Colab notebook" on the Service keys page), CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET, and optionally CF_ACCOUNT_ID and
CF_API_TOKEN (to listen back to the spoken lines). They are never written to a file.
"""
from __future__ import annotations

import importlib.util
import json
import os
import pathlib
import subprocess
import sys
import tempfile
import threading
import time
import types
import urllib.request
from concurrent.futures import ThreadPoolExecutor

REPO = pathlib.Path(__file__).resolve().parent.parent
RUNNER = REPO / "oracle-runner"
CLOUD = RUNNER / "cloud"

COLAB_ACCOUNT = "colab"                     # the reserved account name: only jobs pinned to it are taken here
JOB_TYPES = ["lesson_script_write", "lesson_script_review", "lesson_video_render"]
MAX_HOURS = 11.0                           # Colab ends a session at about 12 hours: no job is started after this
EMPTY_WAITS = [30, 60, 120]                # seconds to wait after an empty queue before asking again; after the last, stop
LEASE_BEAT_SECONDS = 60                    # the site's lease is 5 minutes: tell it every minute that the job is still running
API_TIMEOUT = 60


# ---------------------------------------------------------------- small helpers (unit-tested)

def runner_env(base: dict | None = None) -> dict:
    """The environment of every Node step: the keys the notebook set, and the Colab account name, so a claim asks only for Colab jobs."""
    env = dict(os.environ if base is None else base)
    env["ACADEMY_MODAL_ACCOUNT"] = COLAB_ACCOUNT
    return env


def missing_keys(env: dict) -> list:
    """The keys a run cannot start without."""
    return [k for k in ("ACADEMY_ADMIN_BASE_URL", "ACADEMY_SERVICE_API_KEY") if not (env.get(k) or "").strip()]


def frame_pieces(frames: int, cores: int) -> list:
    """How the frames of one video are shared out on this machine: one piece per core (Colab's T4 runtime has 2), never an empty piece."""
    import render_plan
    return render_plan.frame_ranges(frames, per_segment=1, max_pieces=max(1, cores))


def next_wait(empty_so_far: int) -> float | None:
    """How long to wait after the queue was found empty `empty_so_far` times in a row; None means stop. Few, spaced asks keep database reads low."""
    return EMPTY_WAITS[empty_so_far - 1] if 0 < empty_so_far <= len(EMPTY_WAITS) else None


def time_left(started: float, now: float, max_hours: float = MAX_HOURS) -> bool:
    """Whether a new job may still start: no job starts after `max_hours`, so Colab never cuts one off in the middle."""
    return now - started < max_hours * 3600


def reason(e: Exception) -> str:
    """The last meaningful line of a failure, for an admin to read (the Node steps print their plain-language reason last)."""
    lines = [l.strip() for l in str(e).splitlines() if l.strip()]
    return (lines[-1] if lines else "The job could not be finished in Colab.")[:400]


def summary_line(results: list) -> str:
    """One line on what a run did, for the notebook's last cell."""
    done = sum(1 for r in results if r.get("ok") and not r.get("deferred"))
    waiting = sum(1 for r in results if r.get("deferred"))
    failed = sum(1 for r in results if not r.get("ok"))
    parts = [f"{done} job{'s' if done != 1 else ''} done"]
    if waiting:
        parts.append(f"{waiting} waiting for the free AI limit")
    if failed:
        parts.append(f"{failed} failed (the reason is on each job in the admin)")
    return ", ".join(parts) + "."


# ---------------------------------------------------------------- the engine's voice code, without Modal

class _ModalStub(types.ModuleType):
    """Just enough of the `modal` package for studio_tts.py to load as plain Python: its decorators leave the functions as they are."""

    class _Chain:
        def __getattr__(self, _name):
            return lambda *a, **k: self

    def __init__(self):
        super().__init__("modal")
        chain = self._Chain()
        self.Image = chain
        self.Volume = types.SimpleNamespace(from_name=lambda *a, **k: None)
        self.Secret = types.SimpleNamespace(from_name=lambda *a, **k: None)

        class App:
            def __init__(self, *a, **k):
                pass

            def function(self, *a, **k):
                return lambda f: f

            def local_entrypoint(self, *a, **k):
                return lambda f: f

        self.App = App


def load_studio_tts():
    """studio_tts.py, loaded with a stand-in for `modal`, so its `speak` runs right here on the Colab GPU. The real package (if installed) is put back after."""
    saved = sys.modules.get("modal")
    sys.modules["modal"] = _ModalStub()
    try:
        spec = importlib.util.spec_from_file_location("academy_studio_tts", CLOUD / "studio_tts.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod
    finally:
        if saved is None:
            sys.modules.pop("modal", None)
        else:
            sys.modules["modal"] = saved


_models: dict = {}


def keep_voice_model_loaded():
    """speak() loads the voice model every time it is called; on Modal each call is a fresh GPU anyway. Here the same GPU speaks every lesson,
    so the model is loaded once and kept for the whole run."""
    from chatterbox.tts import ChatterboxTTS
    if getattr(ChatterboxTTS, "_colab_cached", False):
        return
    original = ChatterboxTTS.from_pretrained

    def cached(*a, **k):
        key = repr((a, sorted(k.items())))
        if key not in _models:
            _models[key] = original(*a, **k)
        return _models[key]

    ChatterboxTTS.from_pretrained = cached
    ChatterboxTTS._colab_cached = True


# ---------------------------------------------------------------- the run

class ColabRunner:
    def __init__(self, env: dict | None = None, cores: int | None = None, log=print):
        self.env = runner_env(env)
        self.cores = cores or os.cpu_count() or 2
        self.log = log
        self._tts = None
        sys.path.insert(0, str(CLOUD))   # render_plan.py

    # Node steps ------------------------------------------------------
    def node(self, args, check=True):
        r = subprocess.run(["node", *args], cwd=str(RUNNER), capture_output=True, text=True, env=self.env)
        if check and r.returncode != 0:
            raise RuntimeError(f"node {' '.join(args[:2])} failed: {(r.stderr or r.stdout)[-1500:]}")
        return r.stdout

    def node_json(self, args):
        return json.loads(self.node(args).strip().splitlines()[-1])

    # the admin API, for the one call the Node steps do not offer -----------
    def give_back(self, job_id: str) -> bool:
        """Puts a job that was stopped by hand back in the queue, still pinned to Colab, without counting it as a failed try."""
        base = (self.env.get("ACADEMY_ADMIN_BASE_URL") or "").rstrip("/")
        headers = {"Content-Type": "application/json", "Authorization": f"Bearer {self.env.get('ACADEMY_SERVICE_API_KEY', '')}"}
        if self.env.get("CF_ACCESS_CLIENT_ID") and self.env.get("CF_ACCESS_CLIENT_SECRET"):
            headers["CF-Access-Client-Id"] = self.env["CF_ACCESS_CLIENT_ID"]
            headers["CF-Access-Client-Secret"] = self.env["CF_ACCESS_CLIENT_SECRET"]
        body = json.dumps({"status": "queued", "runAfter": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "progress": {"step": "Stopped in Colab: waiting for the notebook"}}).encode()
        try:
            urllib.request.urlopen(urllib.request.Request(f"{base}/api/admin/academy/ai-jobs/{job_id}", data=body, method="PATCH", headers=headers), timeout=API_TIMEOUT)
            return True
        except Exception:
            return False

    def claim(self):
        return self.node_json(["src/cloud/video-edit.mjs", "claim", ",".join(JOB_TYPES)])["job"]

    # voice and frames, on this machine ------------------------------------
    def speak(self, items, refs, qa):
        if self._tts is None:
            self._tts = load_studio_tts()
            keep_voice_model_loaded()
        return self._tts.speak(items, refs, qa)

    def draw_frames(self, out: str, frames: int) -> list:
        """Draws the frames in one piece per core at the same time; returns the paths of the silent pieces, in order, and how long each took."""
        pieces = frame_pieces(frames, self.cores)
        tl = os.path.join(out, "timeline.json")

        def one(i_range):
            i, (a, b) = i_range
            t0 = time.time()
            d = tempfile.mkdtemp()
            with open(tl) as f, open(os.path.join(d, "timeline.json"), "w") as g:
                g.write(f.read())
            seg = os.path.join(out, f"seg{i:02d}.mp4")
            self.node(["src/stage/steps.mjs", "frames", d, str(a), str(b), seg])
            return seg, round(time.time() - t0, 1)

        with ThreadPoolExecutor(max_workers=len(pieces) or 1) as ex:
            return list(ex.map(one, enumerate(pieces)))

    def build_stage(self, script_text: str, lesson_id: str, replace_video_id: str, info: dict, step) -> dict:
        """The same steps as the Modal engine's _build_stage (modal_app.py), with the voice and the frames made on this machine."""
        t_start, marks = time.time(), []

        def mark(text):
            marks.append((text, time.time()))
            step(text)

        work = tempfile.mkdtemp()
        script_file, out = os.path.join(work, "in.json"), os.path.join(work, "out")
        with open(script_file, "w") as f:
            f.write(script_text)
        plan = self.node_json(["src/stage/steps.mjs", "plan", script_file, out])
        mark("Making the pictures")
        try:
            self.node(["src/stage/steps.mjs", "images", out])
        except Exception:
            pass  # a missing picture is never an error: the cards lay themselves out without one
        mark("Speaking the lines")
        with open(os.path.join(out, "voice", "items.json")) as f:
            req = json.load(f)
        raw = os.path.join(out, "voice", "raw")
        os.makedirs(raw, exist_ok=True)
        voice_batches = []
        if req["items"]:
            qa = {"account": self.env.get("CF_ACCOUNT_ID"), "token": self.env.get("CF_API_TOKEN")}
            batch = self.speak(req["items"], req["refs"], qa)
            if batch and batch[0].get("_batch"):
                voice_batches.append(batch[0]["_batch"])
            for r in batch:
                with open(os.path.join(raw, f"{r['id']}.wav"), "wb") as f:
                    f.write(r["wav"])
        asm = self.node_json(["src/stage/steps.mjs", "assemble", out])
        mark("Drawing the frames")
        segs = self.draw_frames(out, asm["frames"])
        mark("Joining the video")
        with open(os.path.join(out, "segments.txt"), "w") as f:
            f.write("\n".join(f"file '{p}'" for p, _s in segs))
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", os.path.join(out, "segments.txt"), "-i", os.path.join(out, "master.wav"),
                        "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest", os.path.join(out, "video.mp4")], check=True)
        mark("Publishing")
        pub = self.node_json(["src/stage/publish.mjs", out, lesson_id, *([replace_video_id] if replace_video_id else [])])
        t_end = time.time()
        timings = {"Planning": round((marks[0][1] if marks else t_end) - t_start, 1)}
        for i, (text, t0) in enumerate(marks):
            timings[text] = round((marks[i + 1][1] if i + 1 < len(marks) else t_end) - t0, 1)
        timings["Total"] = round(t_end - t_start, 1)
        seg_seconds = sorted(s for _p, s in segs)
        return {"lesson": lesson_id, "title": info.get("title"), "scenes": info.get("scenes"), "script_warnings": info.get("warnings"), "ai": info.get("ai"),
                "engine": "stage", "ranOn": COLAB_ACCOUNT, "timings": timings, "voice_gpus": 1 if req["items"] else 0, "frame_workers": len(segs), "voice_batches": voice_batches,
                "frame_seconds": {"min": seg_seconds[0], "median": seg_seconds[len(seg_seconds) // 2], "max": seg_seconds[-1]} if seg_seconds else None,
                "video_seconds": round(asm["duration"], 1), "rendered_items": len(segs), "drawn_again": len(segs), "spoken_lines": plan.get("todo"),
                "published": {"videoId": pub.get("videoId"), "sectionId": pub.get("sectionId")}}

    # one job ----------------------------------------------------------
    def run_job(self, job: dict) -> dict:
        """One Colab job: write a script, review one, or render an approved one. The same steps, in the same order, as the Modal worker."""
        jid, p = job["id"], job.get("payload") or {}
        jtype = job.get("type")
        state = {"step": "Starting in Colab"}
        stop = threading.Event()

        def step(text):
            state["step"] = text
            self.log(f"  {text}")
            self.node(["src/cloud/video-edit.mjs", "progress", jid, f"{text} (Colab)"], check=False)

        def beat():
            while not stop.wait(LEASE_BEAT_SECONDS):
                self.node(["src/cloud/video-edit.mjs", "progress", jid, f"{state['step']} (Colab)"], check=False)

        threading.Thread(target=beat, daemon=True).start()
        d = tempfile.mkdtemp()
        job_file, script_file, result_file = (os.path.join(d, n) for n in ("job.json", "script.json", "result.json"))
        try:
            with open(job_file, "w") as f:
                json.dump(job, f)
            if jtype == "lesson_script_write":
                step("Writing the script")
                info = self.node_json(["src/cloud/video-edit.mjs", "draft-script", job_file, script_file])
                if info.get("deferred"):
                    return {"job": jid, "ok": True, "deferred": True}
                with open(result_file, "w") as f:
                    json.dump({"draftId": p.get("draftId"), "lessonId": p.get("lessonId"), "scenes": info.get("scenes"), "minutes": info.get("minutes"), "ai": info.get("ai"), "revised": info.get("revised"), "ranOn": COLAB_ACCOUNT}, f)
            elif jtype == "lesson_script_review":
                step("Reviewing the saved script")
                info = self.node_json(["src/cloud/video-edit.mjs", "review-script", job_file])
                if info.get("deferred"):
                    return {"job": jid, "ok": True, "deferred": True}
                with open(result_file, "w") as f:
                    json.dump({**info, "lessonId": p.get("lessonId"), "ranOn": COLAB_ACCOUNT}, f)
            elif jtype == "lesson_video_render":
                step("Checking the approved script")
                info = self.node_json(["src/cloud/video-edit.mjs", "render-script", job_file, script_file])
                step("Rendering the scenes")
                with open(script_file) as f:
                    summary = self.build_stage(f.read(), p["lessonId"], p.get("videoId") or "", info, step)
                vid = (summary.get("published") or {}).get("videoId") or ""
                self.node(["src/cloud/video-edit.mjs", "draft-done", p["draftId"], vid])
                with open(result_file, "w") as f:
                    json.dump({**summary, "lessonId": p["lessonId"], "draftId": p["draftId"]}, f)
            else:
                raise RuntimeError(f"Colab does not run '{jtype}' jobs. Move it to Modal.")
            self.node(["src/cloud/video-edit.mjs", "finish", jid, "done", result_file])
            return {"job": jid, "type": jtype, "ok": True, "timings": (json.load(open(result_file)).get("timings") if jtype == "lesson_video_render" else None)}
        except KeyboardInterrupt:
            stop.set()
            back = self.give_back(jid)
            self.log(f"Stopped. The job {'went back to the queue for the next Colab run' if back else 'will go back to the queue in about 5 minutes'}.")
            raise
        except Exception as e:
            if p.get("draftId"):
                self.node(["src/cloud/video-edit.mjs", "draft-failed", p["draftId"], reason(e)], check=False)
            self.node(["src/cloud/video-edit.mjs", "finish", jid, "failed", reason(e)], check=False)
            return {"job": jid, "type": jtype, "ok": False, "error": reason(e)}
        finally:
            stop.set()

    def run(self, max_hours: float = MAX_HOURS, sleep=time.sleep, clock=time.time) -> list:
        """Takes Colab jobs one at a time until the queue stays empty, the time limit is near, or Stop is pressed."""
        missing = missing_keys(self.env)
        if missing:
            raise SystemExit(f"Set these in Colab's Secrets panel first: {', '.join(missing)}")
        started, results, empty = clock(), [], 0
        while time_left(started, clock(), max_hours):
            job = self.claim()
            if not job:
                empty += 1
                wait = next_wait(empty)
                if wait is None:
                    self.log("No more Colab jobs. The run is over; you can close the notebook.")
                    break
                self.log(f"No Colab job waiting. Asking again in {int(wait)} seconds.")
                sleep(wait)
                continue
            empty = 0
            self.log(f"{job.get('type')} for lesson {(job.get('payload') or {}).get('lessonId', '?')}")
            results.append(self.run_job(job))
        else:
            self.log(f"Stopped before Colab's {int(max_hours)} hour limit. Jobs still waiting stay for the next run.")
        self.log(summary_line(results))
        return results


if __name__ == "__main__":
    ColabRunner().run()
