"""Builds several approved lesson videos on Modal and publishes them. Called by `scripts/batch.mjs build --go`.

    python cloud/build_batch.py <batchDir> <lessonNumber> [<lessonNumber> ...]

For each lesson it reads <batchDir>/L04/script.json and meta.json (lessonId, existing videoId), starts the Modal function
build_stage_from_script (which draws the pictures, speaks the lines on a GPU, draws the frames across many CPU workers, joins and
publishes), waits for all of them, and writes <batchDir>/L04/build.json with the result or the reason it failed. Modal runs at most two
builds at a time (max_containers=2 on that function); the rest wait their turn in Modal's queue, so nothing here needs to count.
"""
import json
import os
import sys
import time

import modal


def main() -> None:
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    base, numbers = sys.argv[1], [int(x) for x in sys.argv[2:]]
    fn = modal.Function.from_name("academy-video", "build_stage_from_script")
    calls = {}
    for n in numbers:
        d = os.path.join(base, f"L{n:02d}")
        with open(os.path.join(d, "script.json"), encoding="utf-8") as f:
            script_text = f.read()
        with open(os.path.join(d, "meta.json"), encoding="utf-8") as f:
            meta = json.load(f)
        script = json.loads(script_text)
        info = {"title": script.get("title"), "scenes": len(script.get("scenes", [])), "warnings": [], "ai": "batch: script written and approved before building", "engine": "stage"}
        calls[n] = (fn.spawn(meta["lessonId"], script_text, info, meta.get("videoId") or ""), time.time())
        print(f"started lesson {n}: {script.get('title')}", flush=True)
    failed = 0
    for n, (call, t0) in calls.items():
        d = os.path.join(base, f"L{n:02d}")
        try:
            summary = call.get(timeout=3 * 3600)
            out = {"ok": True, "summary": summary, "seconds": round(time.time() - t0), "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
            print(f"lesson {n} built: {summary.get('video_seconds')} s of video, published {summary.get('published')}", flush=True)
        except Exception as e:  # one failing lesson never stops the others
            failed += 1
            out = {"ok": False, "error": str(e)[-1500:], "seconds": round(time.time() - t0), "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
            print(f"lesson {n} FAILED: {str(e)[-300:]}", flush=True)
        with open(os.path.join(d, "build.json"), "w", encoding="utf-8") as f:
            json.dump(out, f, indent=2)
    sys.exit(1 if failed == len(calls) else 0)


if __name__ == "__main__":
    main()
