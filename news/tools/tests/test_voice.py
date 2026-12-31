"""The voice: pauses, places in the sound, a lost take, the recorder with a voice service that is a fake, the subtitles.

No network and no credits. The recorder's test needs Node and the packages of the repository (npm install) and ffmpeg;
without them it is skipped.
"""

import contextlib
import copy
import io
import json
import os
import shutil
import subprocess
import sys
import unittest
import unittest.mock
import wave

import made_up
import pauses
import restore_take
import story as st
import voiceplace
import where

np = st.need_numpy()
RATE = 48000


def quiet(run, *args):
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        result = run(*args)
    return result, out.getvalue()


def spoken(times, seconds, noise=0):
    """A mono sound that is loud exactly where words are."""
    rng = np.random.default_rng(1)
    x = rng.normal(0, noise, int(seconds * RATE)) if noise else np.zeros(int(seconds * RATE))
    for a, b in times:
        i, j = int(a * RATE), int(b * RATE)
        x[i:j] = rng.normal(0, 4000, j - i)
    return x.reshape(-1, 1).astype(np.float32)


def save(path, x, rate=RATE):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with wave.open(path, "wb") as f:
        f.setparams((1, 2, rate, 0, "NONE", ""))
        f.writeframes(np.clip(x, -32768, 32767).round().astype("<i2").tobytes())


class Pauses(unittest.TestCase):
    def setUp(self):
        times = [(1.0, 1.4), (1.45, 1.9), (2.0, 2.5), (2.6, 3.0)]
        words = [{"text": w, "start": a, "end": b} for w, (a, b) in zip(["One", "two.", "Three", "four."], times)]
        self.scenes = [
            {"start": 1.0, "end": 1.9, "cueTimes": {"one": 1.0}, "words": words[:2]},
            {"start": 2.0, "end": 3.0, "cueTimes": {"three": 2.0, "four": 2.6}, "words": words[2:]},
        ]
        self.times = times

    def test_silence_comes_in_and_everything_moves_with_its_sound(self):
        scenes = copy.deepcopy(self.scenes)
        new, added, start, _ = pauses.set_pauses(spoken(self.times, 4), scenes, ["a", "b"], {"b": 14})
        self.assertEqual((start, added), (23, [("b", 11)]))
        self.assertAlmostEqual(scenes[0]["words"][0]["start"], 1 - 23 / 30)
        gap = scenes[1]["words"][0]["start"] - scenes[0]["words"][-1]["end"]
        self.assertAlmostEqual(gap * 30, 14, delta=0.6)
        self.assertAlmostEqual(scenes[1]["cueTimes"]["three"], scenes[1]["words"][0]["start"])
        self.assertEqual(len(new) % 1600, 0)
        # the sound is where the words say it is
        for s in scenes:
            for w in s["words"]:
                middle = int((w["start"] + w["end"]) / 2 * RATE)
                self.assertGreater(np.abs(new[middle - 500 : middle + 500]).mean(), 1000)
        middle = int((scenes[0]["end"] + gap / 2) * RATE)
        self.assertLess(np.abs(new[middle - 2000 : middle + 2000]).max(), 1)

    def test_nothing_is_put_into_loud_speech(self):
        loud = [(1.0, 1.9), (1.9, 3.0)]
        scenes = copy.deepcopy(self.scenes)
        scenes[0]["words"][-1]["end"] = scenes[1]["words"][0]["start"] = 1.95
        _, added, _, said = pauses.set_pauses(spoken(loud, 4), scenes, ["a", "b"], {"b": 14})
        self.assertEqual(added, [])
        self.assertIn("no quiet place", said[0])

    def test_how_much(self):
        say = lambda name, text: {"id": name, "narration": {"en": text}}
        scenes = [
            say("wow", "Look."),
            say("b", "It goes"),
            say("c", "on!"),
            say("question", '"Why?"'),
            say("outro", "Bye."),
        ]
        self.assertEqual(pauses.wanted(scenes), {"b": 14, "c": 0, "question": 15, "outro": 18})


class Places(unittest.TestCase):
    def test_a_clip_is_found_also_before_the_beginning(self):
        film = os.path.join(made_up.WORK, "sound", "film.wav")
        save(film, spoken([(0.1, 1.2), (1.4, 2.8), (3.0, 4.9)], 5, noise=3))
        for first, count in ((-12, 60), (45, 50)):
            clip = os.path.join(made_up.WORK, "sound", "clip.wav")
            x = np.frombuffer(voiceplace.part(film, first, count), "<i2").astype(np.float64)
            self.assertEqual(len(x), count * 1600)
            save(clip, x[: len(x) // 3 * 3].reshape(-1, 3).mean(1), 16000)  # the graphics card hears 16,000 a second
            self.assertEqual(voiceplace.place(clip, film), first)
        save(clip, np.random.default_rng(9).normal(0, 4000, 32000), 16000)
        with self.assertRaises(SystemExit):
            voiceplace.place(clip, film)


class LostTake(unittest.TestCase):
    def test_only_exactly_the_same_text_comes_back(self):
        note = os.path.join(restore_take.OPEN, "abc.json")
        request = {"text": "Hi you.", "voiceId": "v1", "language": "en"}
        st.write(note, request)
        letters = list("Hi you.")
        item = {
            "alignments": {
                "alignment": {
                    "characters": letters,
                    "character_start_times_seconds": [n / 10 for n in range(7)],
                    "character_end_times_seconds": [0.1] * 7,
                }
            }
        }
        items = [{"history_item_id": "x", "voice_id": "v1", "text": "Hi me."}]

        def get(path):
            if path.startswith("history?"):
                return json.dumps({"history": items})
            return b"sound" if path.endswith("/audio") else json.dumps(item)

        self.assertFalse(quiet(restore_take.restore, "abc", get)[0])
        self.assertTrue(os.path.exists(note), "the note stays until somebody decides")
        items.append({"history_item_id": "y", "voice_id": "v1", "text": "Hi you."})
        self.assertTrue(quiet(restore_take.restore, "abc", get)[0])
        self.assertFalse(os.path.exists(note))
        a = st.read(os.path.join(restore_take.TAKES, "abc", "alignment.json"))
        self.assertEqual("".join(a["characters"]), "Hi you.")
        self.assertAlmostEqual(a["ends"][-1], 0.7)


HERE = os.path.dirname(os.path.abspath(__file__))
TSX = os.path.join(where.ROOT, "node_modules", ".bin", "tsx")


@unittest.skipUnless(
    os.path.exists(TSX) and shutil.which("node") and shutil.which("ffmpeg"), "needs npm install, ffmpeg"
)
class Recorder(unittest.TestCase):
    def test_a_text_is_paid_once_and_a_broken_line_is_remembered(self):
        folder, _ = quiet(made_up.make, "recorder")
        done = subprocess.run(
            [TSX, os.path.join(HERE, "fake_recorder.mts"), folder], cwd=where.ROOT, capture_output=True, text=True
        )
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        result = json.loads(done.stdout.strip().split("\n")[-1])
        self.assertEqual(result["sent"], 2, "one that broke, one that worked")
        self.assertEqual(result["open"], [])
        self.assertIn("restore_take.py", result["refused"])
        quiet(pauses.main, ["recorder", "en"])
        cut = os.path.join(where.VOICES, "recorder", "cut-en")
        timing = st.read(os.path.join(cut, "timing.json"))
        words = [w["text"] for s in timing["timing"]["scenes"] for w in s["words"]]
        self.assertEqual(words[:3], ["Your", "lighthouse", "knows"])
        with wave.open(os.path.join(cut, "voice.wav")) as f:
            self.assertEqual(f.getnframes(), timing["frames"] * 1600)


@unittest.skipUnless(
    os.path.exists(TSX) and shutil.which("node") and shutil.which("ffmpeg"), "needs npm install, ffmpeg"
)
class TrialVoice(unittest.TestCase):
    """record --pretend: the whole way before anything is paid, and then the real voice in its place."""

    def tool(self, name, *args, code=0):
        # the test looks at both languages, whatever news/config.json says
        start = (
            "import sys; sys.path.insert(0, sys.argv.pop(1)); import story, where; "
            "story.LANGUAGES = where.LANGUAGES = ['en', 'te']; story.LEAD = 'en'; "
            f"import {name}; sys.exit({name}.main(sys.argv[1:]))"
        )
        done = subprocess.run(
            [sys.executable, "-B", "-c", start, os.path.dirname(HERE), *args], capture_output=True, text=True
        )
        self.assertEqual(done.returncode, code, done.stdout + done.stderr)
        return done.stdout + done.stderr

    def test_a_film_begins_with_it_and_goes_on_with_the_real_one(self):
        import new_workshop

        # two paragraphs shorter: a film of 92 seconds has no room for longer pauses
        short = [x for x in made_up.SCRIPT.split("\n\n") if not x.startswith(("The first captain", "Now 83"))]
        with unittest.mock.patch.object(made_up, "SCRIPT", "\n\n".join(short)):
            folder, _ = quiet(made_up.make, "trial")
        quiet(new_workshop.make, "w1")
        self.assertIn("record 2026-01-31/trial --pretend", self.tool("begin_film", "w1", "trial", code=1))
        # English has its finished last sentence already: it is not recorded with the story, but laid behind the voice
        mine = os.path.join(where.PRESENTER, "lines", "en", "thanks")
        made_up.line(mine, "Thank you for subscribing to Test Channel!")
        self.addCleanup(shutil.rmtree, mine)
        self.assertIn("lies behind the voice", self.tool("record", folder, "--pretend"))
        last = lambda x: st.read(os.path.join(where.VOICES, "trial", x, "script.json"))["scenes"][-1]["id"]
        self.assertEqual([last(x) for x in ("en", "cut-en", "te", "cut-te")], ["whatif", "outro", "outro", "outro"])
        raw = os.path.join(where.VOICES, "trial", "en", "timing.json")
        self.assertTrue(st.read(raw)["pretend"])
        self.assertTrue(os.listdir(os.path.join(where.WORK, "takes-pretend")))
        self.assertFalse(os.path.exists(os.path.join(where.WORK, "takes", "trial")))
        said = self.tool("begin_film", "w1", "trial")
        self.assertIn("no clip is ordered", said)
        film, note = (os.path.join(where.shop("w1"), "data", "trial", x) for x in ("film.json", "pretend.json"))
        self.assertEqual(st.read(note), ["en", "te"])
        data = st.read(film)
        self.assertEqual(data["music"]["parts"][-1]["mood"], "soft")
        outro = data["scenes"][-1]
        self.assertEqual(outro["moments"][0]["line"], {"en": "thanks"})
        self.assertEqual([x["use"] for x in outro["shots"]], ["follow"])
        words = st.read(os.path.join(os.path.dirname(film), "en", "words.json"))
        self.assertEqual(words["frames"], words["lines"][0]["at"] + 100)
        # longer pauses, before the blocks were chosen; the voice is as long as its words say
        self.assertTrue(words["breath"])
        size = os.path.getsize(os.path.join(os.path.dirname(film), "en", "voice.wav"))
        self.assertAlmostEqual(size / 3200, words["frames"], delta=1)
        self.assertEqual((data["form"], data["upper"]), ("reel", 60))
        # directed, with a block that got a style of its own
        data["scenes"][0]["shots"] = [{"at": "@start", "use": "picture", "plate": "desk", "about": "mine"}]
        first = data["scenes"][0]["moments"][0]
        first["room"] = "my-room"
        st.write(film, data)
        # the real recording: other times, and the mark of the trial voice is gone
        for x in ("en", "te"):
            for y in (x, "cut-" + x):
                path = os.path.join(where.VOICES, "trial", y, "timing.json")
                timing = st.read(path)
                timing.pop("pretend")
                st.write(path, timing)
        said = self.tool("begin_film", "w1", "trial", "--anyway")
        self.assertIn("has its real voice now", said)
        self.assertFalse(os.path.exists(note))
        after = st.read(film)["scenes"][0]
        self.assertEqual(after["shots"][0]["about"], "mine")
        self.assertEqual((after["moments"][0]["to"], after["moments"][0]["room"]), (first["to"], "my-room"))
        # from now on the trial voice may not come over it
        self.assertIn("holds a real recording", self.tool("record", folder, "--pretend", "--anyway", code=1))


class Subtitles(unittest.TestCase):
    def test_the_words_of_a_big_line_come_in(self):
        import finish_subtitles as fs

        story = {
            "scenes": [{"id": "a", "narration": {"en": "{a}Four hundred robots wash. [excited] {b}Nobody helps!"}}]
        }
        said = fs.spoken(story, "en", {"four hundred": "400"})
        plan = {
            "frames": 120,
            "cards": [{"from": 5, "to": 60, "text": "400 robots wash."}],
            "moments": [{"from": 60, "to": 120, "big": {"rows": [[{"frame": 66}, {"frame": 80}]]}}],
        }
        lines = fs.lines_of(plan, said)
        lines = lines[0] if isinstance(lines, tuple) else lines
        text = " ".join(x if isinstance(x, str) else " ".join(x) for _, _, x in lines)
        self.assertEqual(text, "400 robots wash. Nobody helps!")
        plan["cards"][0]["text"] = "500 robots wash."
        with self.assertRaises(fs.Fault):
            fs.lines_of(plan, said)


if __name__ == "__main__":
    unittest.main()
