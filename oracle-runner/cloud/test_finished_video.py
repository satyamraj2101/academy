import json
import os
import pathlib
import tempfile
import unittest

import finished_video as fv


def make_build(root, video=b"MP4DATA" * 100):
    d = os.path.join(root, "build")
    os.makedirs(d, exist_ok=True)
    pathlib.Path(d, "video.mp4").write_bytes(video)
    pathlib.Path(d, "timeline.json").write_text(json.dumps({"duration": 12.5, "captions": []}))
    pathlib.Path(d, "script.json").write_text('{"scenes":[]}')
    return d


class KeepTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = os.path.join(self.tmp.name, "finished")
        self.build = make_build(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def test_keep_find_restore_and_forget(self):
        key = fv.video_key("abc123", "lesson-1", "SCRIPT")
        self.assertIsNone(fv.find(self.root, key))
        self.assertTrue(fv.keep(self.root, "job-9", key, self.build, "lesson-1", now=1000))
        found = fv.find(self.root, key, now=1100)
        self.assertEqual(os.path.basename(found), "job-9")
        dest = os.path.join(self.tmp.name, "restored")
        fv.restore(found, dest)
        self.assertEqual(pathlib.Path(dest, "video.mp4").read_bytes(), pathlib.Path(self.build, "video.mp4").read_bytes())
        self.assertEqual(json.loads(pathlib.Path(dest, "timeline.json").read_text())["duration"], 12.5)
        self.assertTrue(os.path.isfile(os.path.join(dest, "script.json")))
        fv.forget(self.root, "job-9")
        self.assertIsNone(fv.find(self.root, key, now=1100))

    def test_another_script_lesson_or_deploy_is_not_the_same_video(self):
        keys = {fv.video_key("abc", "L1", "S"), fv.video_key("abd", "L1", "S"), fv.video_key("abc", "L2", "S"), fv.video_key("abc", "L1", "S2")}
        self.assertEqual(len(keys), 4, "a newer deploy (new look) or an edited script must never be answered with an old video")
        fv.keep(self.root, "j", fv.video_key("abc", "L1", "S"), self.build, "L1", now=0)
        self.assertIsNone(fv.find(self.root, fv.video_key("abd", "L1", "S"), now=10))

    def test_a_kept_video_expires_and_is_cleaned(self):
        key = fv.video_key("a", "L", "S")
        fv.keep(self.root, "old", key, self.build, "L", now=0)
        fv.keep(self.root, "new", fv.video_key("a", "L", "S2"), self.build, "L", now=4 * 86400)
        self.assertIsNone(fv.find(self.root, key, now=4 * 86400))
        self.assertEqual(fv.prune(self.root, now=4 * 86400), 1)
        self.assertEqual(os.listdir(self.root), ["new"])

    def test_a_half_copied_folder_and_a_missing_video_are_never_found(self):
        key = fv.video_key("a", "L", "S")
        os.makedirs(os.path.join(self.root, "half"))
        pathlib.Path(self.root, "half", "video.mp4").write_bytes(b"x")             # no meta file yet
        self.assertIsNone(fv.find(self.root, key, now=1))
        os.remove(os.path.join(self.build, "video.mp4"))
        self.assertFalse(fv.keep(self.root, "j", key, self.build, "L", now=1))
        self.assertIsNone(fv.find(self.root, key, now=1))

    def test_newest_of_two_is_found(self):
        key = fv.video_key("a", "L", "S")
        fv.keep(self.root, "first", key, self.build, "L", now=100)
        fv.keep(self.root, "second", key, self.build, "L", now=200)
        self.assertEqual(os.path.basename(fv.find(self.root, key, now=300)), "second")


class RetryTest(unittest.TestCase):
    def test_retries_up_to_three_times_with_the_delays_and_returns_the_first_success(self):
        slept, calls = [], []

        def publish():
            calls.append(1)
            if len(calls) < 3:
                raise RuntimeError("POST /academy/lesson-videos -> 502: bad gateway")
            return {"videoId": "v"}

        out = fv.publish_with_retry(publish, delays=(15, 45, 120), sleep=slept.append, log=lambda *_: None)
        self.assertEqual(out, {"videoId": "v"})
        self.assertEqual((len(calls), slept), (3, [15, 45]))

    def test_gives_up_after_three_retries_and_raises_the_last_error(self):
        slept, calls = [], []

        def publish():
            calls.append(1)
            raise RuntimeError(f"failed {len(calls)}")

        with self.assertRaisesRegex(RuntimeError, "failed 4"):
            fv.publish_with_retry(publish, delays=(15, 45, 120), sleep=slept.append, log=lambda *_: None)
        self.assertEqual((len(calls), slept), (4, [15, 45, 120]))

    def test_no_wait_when_it_works_the_first_time(self):
        slept = []
        self.assertEqual(fv.publish_with_retry(lambda: 7, sleep=slept.append), 7)
        self.assertEqual(slept, [])


if __name__ == "__main__":
    unittest.main()
