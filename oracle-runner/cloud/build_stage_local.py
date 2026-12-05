"""Builds one lesson video in the cloud from a script that was already written and checked on this computer.

    python cloud/build_stage_local.py <lessonId> <script.json> [<replaceVideoId>]

The script is the one `scripts/provider-test.mjs` (or the course tools) saved; the pictures, the voice (GPU), the frames (many CPU workers),
the join and the publish all run on Modal in the deployed app "academy-video" (function build_stage_from_script). Prints the summary when done.
Needs `modal deploy cloud/modal_app.py` to have been run after build_stage_from_script was added.
"""
import json
import sys

import modal


def main() -> None:
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    lesson_id, script_path = sys.argv[1], sys.argv[2]
    replace_video_id = sys.argv[3] if len(sys.argv) > 3 else ""
    with open(script_path, encoding="utf-8") as f:
        script_text = f.read()
    script = json.loads(script_text)
    info = {"title": script.get("title"), "scenes": len(script.get("scenes", [])), "warnings": [], "ai": "script written on this computer", "engine": "stage"}
    fn = modal.Function.from_name("academy-video", "build_stage_from_script")
    print(json.dumps(fn.remote(lesson_id, script_text, info, replace_video_id), indent=2))


if __name__ == "__main__":
    main()
