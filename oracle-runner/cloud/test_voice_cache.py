import base64
import os
import pathlib
import re
import tempfile
import time
import unittest

import voice_cache as vc

HERE = pathlib.Path(__file__).resolve().parent
TTS = (HERE / "studio_tts.py").read_text(encoding="utf8")
REF = base64.b64encode(b"RIFF-reference-clip-bytes").decode()
WAV = b"RIFF" + b"\0" * 400


def item(text="Welcome to the first lesson of the course.", **kw):
    return {"id": "s1__0", "text": text, "exaggeration": 0.5, "cfg": 0.4, **kw}


def result(it, **kw):
    return {"id": it["id"], "wav": WAV, "sr": 24000, "pace": 18.0, "usual": 18.0, "tries": 1, "stretch": 1.0, "pace_heard": 18.0, "heard": 0.97, **kw}


class KeyTest(unittest.TestCase):
    refs = {"soomy": REF}

    def test_same_line_same_key_and_the_id_does_not_matter(self):
        a = vc.line_key(item(), self.refs)
        self.assertEqual(a, vc.line_key(item(), dict(self.refs)))
        self.assertEqual(a, vc.line_key({**item(), "id": "another-scene__7"}, self.refs))

    def test_any_change_is_a_different_key(self):
        base = vc.line_key(item(), self.refs)
        others = [
            vc.line_key(item("Welcome to the first lesson of the course!"), self.refs),          # one character
            vc.line_key(item(" Welcome to the first lesson of the course."), self.refs),         # exact text, even a space
            vc.line_key(item(exaggeration=0.56), self.refs),                                      # mood
            vc.line_key(item(cfg=0.5), self.refs),
            vc.line_key(item(), {"soomy": base64.b64encode(b"another clip").decode()}),            # another reference clip
            vc.line_key(item(), {}),                                                              # no reference clip
            vc.line_key(item(voice="lily"), {**self.refs, "lily": REF}),                          # another voice name
        ]
        self.assertEqual(len(set(others + [base])), len(others) + 1)

    def test_changing_the_generation_settings_or_code_version_is_a_different_key(self):
        base = vc.line_key(item(), self.refs)
        old_gen, old_ver = dict(vc.GENERATION), vc.CODE_VERSION
        try:
            for name, value in (("voice_speed", 1.3), ("temperature", 0.8), ("model", "other"), ("tempo_max", 1.3), ("target_cps", 19.5)):
                vc.GENERATION[name] = value
                self.assertNotEqual(base, vc.line_key(item(), self.refs), name)
                vc.GENERATION.update(old_gen)
            vc.CODE_VERSION = "tts-2"
            self.assertNotEqual(base, vc.line_key(item(), self.refs))
        finally:
            vc.GENERATION.update(old_gen)
            vc.CODE_VERSION = old_ver
        self.assertEqual(base, vc.line_key(item(), self.refs))


class GenerationUnchangedTest(unittest.TestCase):
    """The audio must not change: the numbers the key stands for are the numbers the voice step really runs with, and the code that makes a line is the code that was fingerprinted."""

    def const(self, name):
        return float(re.search(rf"^{name}\s*=\s*([0-9.]+)", TTS, re.M).group(1))

    def test_generation_settings_match_studio_tts(self):
        g = vc.GENERATION
        self.assertEqual(self.const("TEMPERATURE"), g["temperature"])
        self.assertEqual(self.const("ATTEMPTS"), g["attempts"])
        self.assertEqual(self.const("PACE_TOLERANCE"), g["pace_tolerance"])
        self.assertEqual(self.const("PRONOUNCE_MIN"), g["pronounce_min"])
        self.assertEqual(self.const("MIN_CHARS"), g["min_chars"])
        self.assertEqual(self.const("BASE_CPS"), g["base_cps"])
        self.assertEqual(self.const("VOICE_SPEED"), g["voice_speed"])
        self.assertEqual(round(g["base_cps"] * g["voice_speed"], 1), g["target_cps"])
        self.assertEqual(self.const("PAUSE_CAP"), g["pause_cap"])
        m = re.search(r"^TEMPO_MIN, TEMPO_MAX = ([0-9.]+), ([0-9.]+)", TTS, re.M)
        self.assertEqual((float(m.group(1)), float(m.group(2))), (g["tempo_min"], g["tempo_max"]))
        self.assertIn('it.get("exaggeration", 0.5)', TTS)
        self.assertIn('it.get("cfg", 0.4)', TTS)
        self.assertIn('pip_install("chatterbox-tts")', TTS)

    def test_the_code_that_makes_a_line_is_the_fingerprinted_code(self):
        self.assertEqual(vc.FINGERPRINT, vc.fingerprint(TTS),
                         "cloud/studio_tts.py changed in the code that decides how a line sounds. If lines made before must not be reused, bump voice_cache.CODE_VERSION; "
                         "in either case set FINGERPRINT to the new value.")

    def test_tuning_the_gpu_or_the_idle_window_does_not_touch_the_fingerprint(self):
        tuned = TTS.replace("gpu=[", "gpu=['A10G', ", 1).replace("scaledown_window=", "scaledown_window=1+", 1)
        self.assertNotEqual(tuned, TTS)
        self.assertEqual(vc.fingerprint(tuned), vc.fingerprint(TTS))
        self.assertEqual(vc.fingerprint(TTS), vc.fingerprint(TTS.replace("\n", "\r\n")), "line endings do not count")

    def test_a_change_inside_the_speaking_code_changes_the_fingerprint(self):
        self.assertNotEqual(vc.fingerprint(TTS.replace("temperature=TEMPERATURE", "temperature=0.9")), vc.fingerprint(TTS))
        self.assertNotEqual(vc.fingerprint(TTS.replace("VOICE_SPEED = 1.20", "VOICE_SPEED = 1.30")), vc.fingerprint(TTS))


class StoreTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = self.tmp.name

    def tearDown(self):
        self.tmp.cleanup()

    def test_store_then_lookup_returns_the_same_bytes(self):
        k = vc.line_key(item(), {"soomy": REF})
        self.assertIsNone(vc.lookup(self.root, k))
        self.assertTrue(vc.store(self.root, k, result(item())))
        hit = vc.lookup(self.root, k)
        self.assertEqual(hit["wav"], WAV)
        self.assertEqual((hit["sr"], hit["pace"], hit["heard"]), (24000, 18.0, 0.97))

    def test_a_damaged_or_half_written_entry_is_a_miss(self):
        k = vc.line_key(item(), {"soomy": REF})
        vc.store(self.root, k, result(item()))
        wav = pathlib.Path(self.root, k[:2], k + ".wav")
        wav.write_bytes(WAV[:100])                                  # cut short
        self.assertIsNone(vc.lookup(self.root, k))
        vc.store(self.root, k, result(item()))
        pathlib.Path(self.root, k[:2], k + ".json").write_text("{not json")
        self.assertIsNone(vc.lookup(self.root, k))
        k2 = vc.line_key(item("Another full sentence for the lesson."), {"soomy": REF})
        pathlib.Path(self.root, k2[:2]).mkdir(exist_ok=True)
        pathlib.Path(self.root, k2[:2], k2 + ".wav").write_bytes(WAV)  # audio without its meta file: never valid
        self.assertIsNone(vc.lookup(self.root, k2))

    def test_what_may_be_kept(self):
        it = item()
        self.assertTrue(vc.cacheable(it, result(it)))
        self.assertTrue(vc.cacheable(it, result(it, heard=None)), "no speech check available: kept")
        self.assertFalse(vc.cacheable(it, result(it, heard=0.5)), "a line that stayed badly heard gets a fresh try next time")
        self.assertFalse(vc.cacheable(item("Yes."), result(item("Yes."))), "very short lines borrow their pace from the batch")
        self.assertFalse(vc.cacheable(it, result(it, pace=0)))

    def test_cleanup_removes_the_oldest_first_and_stops_under_the_cap(self):
        now = 1_000_000_000.0
        keys = []
        for i in range(5):
            it = item(f"A distinct full sentence number {i} for the cache.")
            k = vc.line_key(it, {})
            keys.append(k)
            vc.store(self.root, k, result(it, wav=b"R" * 1000 + b"\0" * 100), now=now - (5 - i) * 86400)   # keys[0] is the oldest
        one = 1100 + len(pathlib.Path(self.root, keys[0][:2], keys[0] + ".json").read_bytes())
        out = vc.prune(self.root, max_bytes=3 * one + 10, max_age_days=90, now=now)
        self.assertEqual((out["kept"], out["removed"]), (3, 2))
        self.assertLessEqual(out["left_bytes"], 3 * one + 10)
        self.assertIsNone(vc.lookup(self.root, keys[0], now=now))
        self.assertIsNone(vc.lookup(self.root, keys[1], now=now))
        self.assertIsNotNone(vc.lookup(self.root, keys[4], now=now))

    def test_cleanup_removes_what_nobody_used_for_the_age_limit_and_a_hit_keeps_a_line_young(self):
        now = 2_000_000_000.0
        a, b = item("The old line that nobody speaks any more."), item("The old line that is used again every week.")
        ka, kb = vc.line_key(a, {}), vc.line_key(b, {})
        vc.store(self.root, ka, result(a), now=now - 100 * 86400)
        vc.store(self.root, kb, result(b), now=now - 100 * 86400)
        self.assertIsNotNone(vc.lookup(self.root, kb, now=now - 1 * 86400))        # used yesterday
        out = vc.prune(self.root, max_bytes=10**9, max_age_days=90, now=now)
        self.assertEqual(out["removed"], 1)
        self.assertIsNone(vc.lookup(self.root, ka))
        self.assertIsNotNone(vc.lookup(self.root, kb))
        self.assertEqual(vc.prune(self.root / "nope" if isinstance(self.root, pathlib.Path) else os.path.join(self.root, "nope"))["kept"], 0)


class OrchestrationTest(unittest.TestCase):
    """speak_with_cache with a fake GPU: counts what is really sent to be spoken."""
    refs = {"soomy": REF}

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = self.tmp.name
        self.calls = []

    def tearDown(self):
        self.tmp.cleanup()

    def gpu(self, todo):
        self.calls.append([x["text"] for x in todo])
        return [[result(x, wav=WAV + x["text"].encode()) for x in todo]]

    def lines(self, *texts):
        return [{"id": f"s{i}__0", "text": t, "exaggeration": 0.5, "cfg": 0.4} for i, t in enumerate(texts)]

    def test_same_text_hits_and_nothing_is_sent_to_the_gpu(self):
        items = self.lines("The first sentence of this lesson.", "The second sentence of this lesson.", "Yes.")
        first = vc.speak_with_cache(items, self.refs, self.gpu, self.root)
        self.assertEqual((first["cached"], first["spoken"], first["stored"]), (0, 3, 2))   # "Yes." is too short to keep
        again = vc.speak_with_cache(items, self.refs, self.gpu, self.root)
        self.assertEqual((again["cached"], again["spoken"]), (2, 1))
        self.assertEqual(self.calls[-1], ["Yes."])
        for i in ("s0__0", "s1__0"):
            self.assertEqual(again["results"][i]["wav"], first["results"][i]["wav"], "the same audio, byte for byte")
        self.assertEqual(set(again["results"]), {"s0__0", "s1__0", "s2__0"})

    def test_a_small_revision_speaks_only_the_changed_line(self):
        a = self.lines("The first sentence of this lesson.", "The second sentence of this lesson.", "The third sentence of this lesson.")
        vc.speak_with_cache(a, self.refs, self.gpu, self.root)
        b = self.lines("The first sentence of this lesson.", "The second sentence, now reworded, of this lesson.", "The third sentence of this lesson.")
        out = vc.speak_with_cache(b, self.refs, self.gpu, self.root)
        self.assertEqual((out["cached"], out["spoken"]), (2, 1))
        self.assertEqual(self.calls[-1], ["The second sentence, now reworded, of this lesson."])

    def test_a_new_reference_clip_or_setting_misses_every_line(self):
        items = self.lines("The first sentence of this lesson.", "The second sentence of this lesson.")
        vc.speak_with_cache(items, self.refs, self.gpu, self.root)
        out = vc.speak_with_cache(items, {"soomy": base64.b64encode(b"a new clip").decode()}, self.gpu, self.root)
        self.assertEqual((out["cached"], out["spoken"]), (0, 2))
        old = vc.GENERATION["voice_speed"]
        try:
            vc.GENERATION["voice_speed"] = 1.3
            out = vc.speak_with_cache(items, self.refs, self.gpu, self.root)
            self.assertEqual(out["cached"], 0)
        finally:
            vc.GENERATION["voice_speed"] = old

    def test_off_switch_and_a_missing_volume_speak_everything_and_store_nothing(self):
        items = self.lines("The first sentence of this lesson.")
        vc.speak_with_cache(items, self.refs, self.gpu, self.root)
        off = vc.speak_with_cache(items, self.refs, self.gpu, self.root, use_cache=False)
        self.assertEqual((off["cached"], off["spoken"], off["stored"]), (0, 1, 0))
        gone = vc.speak_with_cache(items, self.refs, self.gpu, os.path.join(self.root, "not-mounted"))
        self.assertEqual((gone["cached"], gone["spoken"]), (0, 1))
        none = vc.speak_with_cache(items, self.refs, self.gpu, None)
        self.assertEqual(none["spoken"], 1)
        self.assertEqual(self.calls, [["The first sentence of this lesson."]] * 4)

    def test_enabled(self):
        self.assertTrue(vc.enabled({}, None))
        for v in ("off", "OFF", "0", "false", "No"):
            self.assertFalse(vc.enabled({"ACADEMY_VOICE_CACHE": v}, None), v)
        self.assertTrue(vc.enabled({"ACADEMY_VOICE_CACHE": "on"}, {}))
        self.assertFalse(vc.enabled({}, {"voiceCache": False}))
        self.assertTrue(vc.enabled({}, {"voiceCache": True}))

    def test_a_line_that_is_all_cached_needs_no_gpu_call_at_all(self):
        items = self.lines("The first sentence of this lesson.")
        vc.speak_with_cache(items, self.refs, self.gpu, self.root)
        n = len(self.calls)
        out = vc.speak_with_cache(items, self.refs, self.gpu, self.root)
        self.assertEqual(len(self.calls), n)
        self.assertEqual(out["batches"], [])


if __name__ == "__main__":
    unittest.main()
