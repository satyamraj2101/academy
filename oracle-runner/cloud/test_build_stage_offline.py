"""The whole render flow of modal_app._build_stage, offline: Modal's calls (the GPU voice function, the frame workers, the Volumes), Node and ffmpeg are replaced by fakes.
Nothing here starts a container or spends credit. It proves the wiring: what is sent to the GPUs, what comes from the cache, and what happens when the publish fails."""
import json
import os
import pathlib
import tempfile
import unittest
from unittest import mock

try:
    import modal_app
    HAVE_MODAL = True
except Exception:       # modal is not installed here: the logic is still tested in the other files
    HAVE_MODAL = False

import finished_video

LINES = ["This is the sentence number %d of the whole lesson." % i for i in range(60)]


class FakeVolume:
    def __init__(self):
        self.commits = 0

    def reload(self):
        pass

    def commit(self):
        self.commits += 1


class Fake:
    """Records everything the render asks Modal, Node and ffmpeg to do."""

    def __init__(self, tmp, publish_outcomes):
        self.tmp = tmp
        self.speak_calls = []       # one entry per GPU call: the texts it was asked to speak
        self.frame_calls = 0
        self.publish_calls = 0
        self.outcomes = list(publish_outcomes)

    # --- node steps
    def node(self, args, cwd="/app", check=True, stream=False, env=None):
        step = args[1] if args[0].endswith("steps.mjs") else args[0]
        if step == "plan":
            out = args[3]
            os.makedirs(os.path.join(out, "voice"), exist_ok=True)
            items = [{"id": f"s{i}__0", "text": t, "exaggeration": 0.5, "cfg": 0.4} for i, t in enumerate(LINES)]
            pathlib.Path(out, "voice", "items.json").write_text(json.dumps({"items": items, "refs": {"soomy": "UkVG"}}))
            pathlib.Path(out, "script.json").write_text('{"scenes":[]}')
            return json.dumps({"total": len(items), "todo": len(items)})
        if step == "images":
            return "{}"
        if step == "assemble":
            out = args[2]
            pathlib.Path(out, "timeline.json").write_text(json.dumps({"duration": 4.0, "frames": 96, "fps": 24, "captions": []}))
            pathlib.Path(out, "master.wav").write_bytes(b"RIFF")
            return json.dumps({"frames": 96, "fps": 24, "duration": 4.0})
        if step.endswith("publish.mjs"):
            self.publish_calls += 1
            outcome = self.outcomes.pop(0) if self.outcomes else "ok"
            if outcome != "ok":
                raise RuntimeError(f"node publish.mjs failed: POST /academy/lesson-videos -> {outcome}")
            return json.dumps({"videoId": "new-video", "sectionId": "sec", "warning": "was not found in this lesson"})
        raise AssertionError(f"unexpected node step {args}")

    def run(self, cmd, **kw):
        pathlib.Path(cmd[-1]).write_bytes(b"MP4" * 50)      # ffmpeg writes the joined video
        return mock.Mock(returncode=0)

    # --- modal
    def speak_function(self):
        fake = self

        def result(it):
            return {"id": it["id"], "wav": b"RIFF" + it["text"].encode() * 20, "sr": 24000, "pace": 18.0, "usual": 18.0, "tries": 1, "stretch": 1.0, "pace_heard": 18.0, "heard": 0.95}

        def batch(items):
            fake.speak_calls.append([i["text"] for i in items])
            out = [result(i) for i in items]
            out[0]["_batch"] = {"gpu": "Tesla T4", "lines": len(items), "load_s": 15.0, "seconds": 120.0}
            return out

        class S:
            def remote(self, items, refs, qa):
                return batch(items)

            def starmap(self, args):
                return [batch(a[0]) for a in args]

        return S()

    def frames_function(self):
        fake = self

        class F:
            def starmap(self, args, order_outputs=True):
                fake.frame_calls += 1
                return [(b"SEG", 1.0) for _ in args]

        return F()


@unittest.skipUnless(HAVE_MODAL, "modal is not installed")
class BuildStageOffline(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        t = self.tmp.name
        os.makedirs(os.path.join(t, "work"))
        os.makedirs(os.path.join(t, "voice-lines"))
        self.voice_dir, self.finished_dir = os.path.join(t, "voice-lines"), os.path.join(t, "work", "finished")
        self.vol_v, self.vol_f = FakeVolume(), FakeVolume()

    def tearDown(self):
        self.tmp.cleanup()

    def render(self, fake, **kw):
        patches = [
            mock.patch.object(modal_app, "_node", fake.node),
            mock.patch.object(modal_app.subprocess, "run", fake.run),
            mock.patch.object(modal_app.modal.Function, "from_name", staticmethod(lambda app, fn: fake.speak_function())),
            mock.patch.object(modal_app, "render_stage_frames", fake.frames_function()),
            mock.patch.object(modal_app, "VOICE_CACHE_DIR", self.voice_dir),
            mock.patch.object(modal_app, "FINISHED_DIR", self.finished_dir),
            mock.patch.object(modal_app, "voice_lines", self.vol_v),
            mock.patch.object(modal_app, "finished_vol", self.vol_f),
            mock.patch.object(finished_video.time, "sleep", lambda s: self.slept.append(s)),
            mock.patch.dict(os.environ, {"DEPLOY_SHA": "abc1234", "ACADEMY_VOICE_CACHE": kw.pop("cache_env", "on")}),
        ]
        self.slept = []
        for p in patches:
            p.start()
        try:
            return modal_app._build_stage('{"s":1}', "lesson-0001", "old-video", {"title": "T", "scenes": 3}, lambda text: None, **kw)
        finally:
            mock.patch.stopall()

    def test_a_fresh_render_uses_four_full_gpus_and_keeps_every_line(self):
        fake = Fake(self.tmp.name, ["ok"])
        r = self.render(fake)
        self.assertEqual(len(fake.speak_calls), 3, "60 lines: three GPUs of 20")          # 60 lines / 24 per GPU = 3
        self.assertEqual(sorted(len(c) for c in fake.speak_calls), [20, 20, 20])
        self.assertEqual(r["voice_gpus"], 3)
        self.assertEqual(r["voice_lines"], {"cached": 0, "spoken": 60, "stored": 60})
        self.assertEqual(r["published"]["videoId"], "new-video")
        self.assertIn("warning", r["published"])
        self.assertEqual(os.listdir(self.finished_dir) if os.path.isdir(self.finished_dir) else [], [], "a published video's copy is removed")

    def test_the_same_script_again_speaks_nothing(self):
        self.render(Fake(self.tmp.name, ["ok"]))
        fake = Fake(self.tmp.name, ["ok"])
        r = self.render(fake)
        self.assertEqual(fake.speak_calls, [], "every line came from the cache: no GPU call at all")
        self.assertEqual(r["voice_lines"], {"cached": 60, "spoken": 0, "stored": 0})
        self.assertEqual(r["voice_gpus"], 0)
        self.assertEqual(r["voice_batches"], [])

    def test_off_switch_speaks_everything(self):
        self.render(Fake(self.tmp.name, ["ok"]))
        for kw in ({"use_voice_cache": False}, {"cache_env": "off"}):
            fake = Fake(self.tmp.name, ["ok"])
            r = self.render(fake, **kw)
            self.assertEqual(r["voice_lines"]["cached"], 0, kw)
            self.assertEqual(sum(len(c) for c in fake.speak_calls), 60, kw)

    def test_a_small_revision_speaks_only_the_changed_line_on_one_gpu(self):
        self.render(Fake(self.tmp.name, ["ok"]))
        LINES[7] = "This sentence was reworded after the first render of the lesson."
        try:
            fake = Fake(self.tmp.name, ["ok"])
            r = self.render(fake)
        finally:
            LINES[7] = "This is the sentence number 7 of the whole lesson."
        self.assertEqual(r["voice_lines"], {"cached": 59, "spoken": 1, "stored": 1})
        self.assertEqual(fake.speak_calls, [["This sentence was reworded after the first render of the lesson."]])

    def test_a_failed_publish_is_retried_and_then_succeeds_with_no_second_render(self):
        fake = Fake(self.tmp.name, ["502 bad gateway", "502 bad gateway", "ok"])
        r = self.render(fake)
        self.assertEqual(fake.publish_calls, 3)
        self.assertEqual(self.slept, [15, 45])
        self.assertEqual(fake.frame_calls, 1)
        self.assertEqual(r["published"]["videoId"], "new-video")

    def test_a_publish_that_never_works_keeps_the_finished_video_and_the_next_try_only_publishes_it(self):
        fake = Fake(self.tmp.name, ["404 not found"] * 4)
        with self.assertRaisesRegex(RuntimeError, "finished video was kept"):
            self.render(fake)
        self.assertEqual(fake.publish_calls, 4, "the first try and three retries")
        self.assertEqual(self.slept, [15, 45, 120])
        kept = os.listdir(self.finished_dir)
        self.assertEqual(len(kept), 1)
        self.assertGreater(os.path.getsize(os.path.join(self.finished_dir, kept[0], "video.mp4")), 0)
        # the next try of the same script on the same code: no voice, no frames, no join, just the publish
        again = Fake(self.tmp.name, ["ok"])
        r = self.render(again)
        self.assertEqual((again.speak_calls, again.frame_calls, again.publish_calls), ([], 0, 1))
        self.assertEqual(r["reused_finished_video"], kept[0])
        self.assertEqual(r["published"]["videoId"], "new-video")
        self.assertEqual(os.listdir(self.finished_dir), [], "published: the copy is removed")

    def test_a_kept_video_is_not_used_for_a_different_script(self):
        with self.assertRaises(RuntimeError):
            self.render(Fake(self.tmp.name, ["boom"] * 4))
        # same code, other script text: another key, so it is rendered as normal
        key_same = finished_video.video_key("abc1234", "lesson-0001", '{"s":1}')
        key_other = finished_video.video_key("abc1234", "lesson-0001", '{"s":2}')
        self.assertNotEqual(key_same, key_other)
        self.assertIsNone(finished_video.find(self.finished_dir, key_other))
        self.assertIsNotNone(finished_video.find(self.finished_dir, key_same))


if __name__ == "__main__":
    unittest.main()
