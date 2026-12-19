"""Tests for the Colab runner. Plain Python, no GPU, no network:  python3 -m unittest discover -s colab"""
import sys
import unittest

import academy_colab as ac


class Helpers(unittest.TestCase):
    def test_every_node_step_asks_for_colab_jobs_only(self):
        env = ac.runner_env({"ACADEMY_MODAL_ACCOUNT": "satyamraj620", "X": "1"})
        self.assertEqual(env["ACADEMY_MODAL_ACCOUNT"], "colab")
        self.assertEqual(env["X"], "1")

    def test_missing_keys(self):
        self.assertEqual(ac.missing_keys({}), ["ACADEMY_ADMIN_BASE_URL", "ACADEMY_SERVICE_API_KEY"])
        self.assertEqual(ac.missing_keys({"ACADEMY_ADMIN_BASE_URL": "https://x", "ACADEMY_SERVICE_API_KEY": " "}), ["ACADEMY_SERVICE_API_KEY"])
        self.assertEqual(ac.missing_keys({"ACADEMY_ADMIN_BASE_URL": "https://x", "ACADEMY_SERVICE_API_KEY": "sk_1"}), [])

    def test_frames_are_shared_one_piece_per_core_exactly_once(self):
        sys.path.insert(0, str(ac.CLOUD))
        for frames, cores in [(7200, 2), (7201, 2), (5, 8), (1, 2), (9999, 3)]:
            pieces = ac.frame_pieces(frames, cores)
            self.assertLessEqual(len(pieces), cores)
            self.assertEqual(pieces[0][0], 0)
            self.assertEqual(pieces[-1][1], frames)
            for (a, b), (c, _d) in zip(pieces, pieces[1:]):
                self.assertEqual(b, c)
            self.assertTrue(all(b > a for a, b in pieces))
        self.assertEqual(ac.frame_pieces(0, 2), [])

    def test_waits_after_an_empty_queue_then_stops(self):
        self.assertIsNone(ac.next_wait(0))
        self.assertEqual([ac.next_wait(i) for i in range(1, 4)], [30, 60, 120])
        self.assertIsNone(ac.next_wait(4))

    def test_no_job_starts_after_the_time_limit(self):
        self.assertTrue(ac.time_left(0, 10.9 * 3600))
        self.assertFalse(ac.time_left(0, 11 * 3600))
        self.assertLess(ac.MAX_HOURS, 12)

    def test_reason_and_summary(self):
        self.assertEqual(ac.reason(RuntimeError("node x failed:\nstack\n  The lesson has no text.  \n")), "The lesson has no text.")
        self.assertEqual(ac.summary_line([{"ok": True}, {"ok": True, "deferred": True}, {"ok": False}]),
                         "1 job done, 1 waiting for the free AI limit, 1 failed (the reason is on each job in the admin).")
        self.assertEqual(ac.summary_line([]), "0 jobs done.")


class VoiceCode(unittest.TestCase):
    def test_the_engines_voice_code_loads_without_modal_and_speak_is_a_plain_function(self):
        before = sys.modules.get("modal")
        tts = ac.load_studio_tts()
        self.assertTrue(callable(tts.speak))
        self.assertEqual(tts.speak.__name__, "speak")
        self.assertFalse(hasattr(tts.speak, "remote"))      # the real function, not a Modal handle
        self.assertAlmostEqual(tts.TARGET_CPS, 18.0)
        self.assertIs(sys.modules.get("modal"), before)       # the stand-in is not left behind


class FakeRunner(ac.ColabRunner):
    def __init__(self, jobs):
        super().__init__(env={"ACADEMY_ADMIN_BASE_URL": "https://example.invalid", "ACADEMY_SERVICE_API_KEY": "sk_test"}, cores=2, log=lambda *_: None)
        self.jobs, self.ran, self.claims = list(jobs), [], 0

    def claim(self):
        self.claims += 1
        return self.jobs.pop(0) if self.jobs else None

    def run_job(self, job):
        self.ran.append(job["id"])
        return {"job": job["id"], "ok": True}


class Run(unittest.TestCase):
    def test_takes_jobs_one_at_a_time_then_stops_after_three_empty_asks(self):
        r = FakeRunner([{"id": "a", "type": "lesson_script_write"}, {"id": "b", "type": "lesson_video_render"}])
        slept = []
        out = r.run(sleep=slept.append, clock=lambda: 0)
        self.assertEqual(r.ran, ["a", "b"])
        self.assertEqual(slept, [30, 60, 120])
        self.assertEqual(r.claims, 2 + 4)
        self.assertEqual(len(out), 2)

    def test_a_new_job_resets_the_empty_count(self):
        seq = [{"id": "a"}, None, {"id": "b"}]
        r = FakeRunner([])
        r.claim = lambda: seq.pop(0) if seq else None
        slept = []
        r.run(sleep=slept.append, clock=lambda: 0)
        self.assertEqual(r.ran, ["a", "b"])
        self.assertEqual(slept, [30, 30, 60, 120])

    def test_stops_at_the_time_limit(self):
        r = FakeRunner([{"id": str(i)} for i in range(10)])
        t = iter([0, 0, 5 * 3600, 12 * 3600, 12 * 3600])
        r.run(sleep=lambda _s: None, clock=lambda: next(t))
        self.assertEqual(r.ran, ["0", "1"])     # started at 0, a job at 0 and at 5 hours, none at 12 hours

    def test_refuses_to_start_without_keys(self):
        r = FakeRunner([])
        r.env = ac.runner_env({})
        with self.assertRaises(SystemExit):
            r.run(sleep=lambda _s: None, clock=lambda: 0)


class Jobs(unittest.TestCase):
    def test_a_job_colab_cannot_do_fails_with_a_reason_instead_of_hanging(self):
        calls = []
        r = ac.ColabRunner(env={"ACADEMY_ADMIN_BASE_URL": "https://x", "ACADEMY_SERVICE_API_KEY": "k"}, cores=2, log=lambda *_: None)
        r.node = lambda args, check=True: calls.append(args) or ""
        out = r.run_job({"id": "j1", "type": "course_from_prompt", "payload": {"draftId": "d1"}})
        self.assertFalse(out["ok"])
        self.assertIn("Move it to Modal", out["error"])
        self.assertIn(["src/cloud/video-edit.mjs", "draft-failed", "d1", out["error"]], calls)
        self.assertIn(["src/cloud/video-edit.mjs", "finish", "j1", "failed", out["error"]], calls)

    def test_a_deferred_script_is_not_marked_done(self):
        calls = []
        r = ac.ColabRunner(env={"ACADEMY_ADMIN_BASE_URL": "https://x", "ACADEMY_SERVICE_API_KEY": "k"}, cores=2, log=lambda *_: None)
        r.node = lambda args, check=True: (calls.append(args), '{"deferred": true}' if args[1] == "draft-script" else "")[1]
        out = r.run_job({"id": "j2", "type": "lesson_script_write", "payload": {"lessonId": "l", "draftId": "d"}})
        self.assertTrue(out["deferred"])
        self.assertFalse(any(a[1] == "finish" for a in calls))


if __name__ == "__main__":
    unittest.main()
