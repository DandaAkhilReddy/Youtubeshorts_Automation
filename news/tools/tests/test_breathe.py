"""Longer pauses in a made-up recorded voice: what grows, what stays, and that every paid clip stays on its word. No network."""

import contextlib
import io
import os
import unittest
from unittest import mock

import made_up  # first: it says where the other modules lie

import begin_film
import breathe
import order
import story as st
import where
import whole

np = st.need_numpy()


def quiet(run, *args, **more):
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        result = run(*args, **more)
    return result, out.getvalue()


def film(name, texts, blocks=(), spare=3, gap=10, long=9, small=1, line=None):
    """Words of `long` pictures, `gap` pictures after one that ends a sentence, `small` after the others; a tone while somebody speaks.
    blocks: [(first word, first word behind it)] with clips of `spare` pictures more; line: the first word of a finished sentence."""
    folder = os.path.join(where.shop("w1"), "data", name)
    st.write(folder + "/film.json", {"film": name, "scenes": [{"id": "a"}]})
    at, words, cues = 4, [], {}
    for i, t in enumerate(texts):
        words.append({"i": i, "scene": "a", "w": i, "text": t, "start": at / 30, "end": (at + long) / 30, "frame": at})
        cues[f"m{i}"] = at
        at += long + (gap if t[-1] in ".!?:" else small)
    voice = np.zeros((at + 10) * 1600)
    for w in words:
        a, b = int(w["start"] * 48000), int(w["end"] * 48000)
        voice[a:b] = 6000 * np.sin(np.arange(b - a) * 0.06)
    breathe.write_voice(place(folder) + "/voice.wav", voice.reshape(-1, 1))
    data = {"frames": at + 10, "seconds": (at + 10) / 30, "words": words}
    data["scenes"] = [{"id": "a", "firstWord": 0, "lastWord": len(words) - 1, "cues": cues}]
    if line is not None:
        begins = words[line]["frame"] - 2
        data["lines"] = [{"name": "en/thanks", "moment": "S9", "at": begins, "frames": at + 10 - begins}]
    st.write(folder + "/en/words.json", data)
    if blocks:
        rows = [(f"S{k}", words[a]["frame"] - 2, words[b]["frame"] - 2) for k, (a, b) in enumerate(blocks)]
        moments = [{"id": k, "from": a, "to": b, "frames": b - a} for k, a, b in rows]
        st.write(folder + "/en/plan.json", {"moments": moments})
        host = {k: {"clip": a - 12, "frames": b - a + 12 + spare} for k, a, b in rows}
        st.write(folder + "/en/host/host.json", host)
    films = where.films()
    films[name] = {"name": name, "home": "w1"}
    st.write(where.FILMS, films)
    return folder


def place(folder):
    os.makedirs(folder + "/en", exist_ok=True)
    return folder + "/en"


def read(folder):
    return st.read(folder + "/en/words.json"), breathe.read_voice(folder + "/en/voice.wav")[:, 0]


gaps = lambda words: [round((b["start"] - a["end"]) * 30) for a, b in zip(words["words"], words["words"][1:])]


class Breathe(unittest.TestCase):
    def go(self, *args):
        return quiet(breathe.main, list(args))[1]

    def test_the_pauses_grow_and_no_word_changes(self):
        folder = film("pauses", ["Hello", "you.", "It", "works:", "yes!"])
        before, was = read(folder)
        self.go("pauses", "en")
        now, voice = read(folder)
        self.assertEqual(gaps(now), [1, 24, 1, 16])
        self.assertEqual((now["frames"] - before["frames"], len(voice)), (20, now["frames"] * 1600))
        self.assertEqual([x["by"] for x in now["moved"]], [14, 6])
        self.assertEqual(now["scenes"][0]["cues"], {f"m{w['i']}": w["frame"] for w in now["words"]})
        for a, b in zip(before["words"], now["words"]):
            i, j = (int(x["start"] * 48000 + 300) for x in (a, b))
            self.assertTrue(np.array_equal(was[i : i + 13800], voice[j : j + 13800]), a["text"])
            # and every word finds its place in the recorded voice again
            self.assertEqual(order.raw(now, b["frame"] - 2), a["frame"] - 2)
        self.assertEqual(st.read(folder + "/before-breath/en/words.json"), before)

    def test_only_once_and_check_writes_nothing(self):
        folder = film("once", ["One.", "Two.", "Three."])
        first = st.text(folder + "/en/words.json")
        self.assertIn("nothing was written", self.go("once", "--check"))
        self.assertEqual(first, st.text(folder + "/en/words.json"))
        self.go("once")
        second = st.text(folder + "/en/words.json")
        self.assertNotEqual(first, second)
        self.assertIn("breathes already", self.go("once"))
        self.assertEqual(second, st.text(folder + "/en/words.json"))

    def test_a_pause_inside_a_paid_block_stays(self):
        folder = film("paid", ["One.", "Two.", "Three.", "Four.", "Five."], blocks=[(1, 3)])
        before = st.read(folder + "/en/plan.json")["moments"][0]
        said = self.go("paid")
        self.assertIn("inside a block of the presenter", said)
        now, _ = read(folder)
        # before the block free, inside untouched, at its end the 3 spare pictures of the clip, behind it free
        self.assertEqual(gaps(now), [24, 10, 13, 24])
        # "moved" keeps the clip on its words: its first picture in the film is the same one of the recorded voice
        self.assertEqual(order.raw(now, now["words"][1]["frame"] - 2), before["from"])
        long = now["words"][3]["frame"] - now["words"][1]["frame"]
        self.assertLessEqual(long, st.read(folder + "/en/host/host.json")["S0"]["frames"] - 12)

    def test_blocks_without_a_clip_are_left_alone(self):
        folder = film("ordered", ["One.", "Two.", "Three."])
        st.write(folder + "/en/early-moments.json", {"moments": []})
        with self.assertRaises(SystemExit) as stopped:
            self.go("ordered")
        self.assertIn("no clip is laid in", str(stopped.exception))

    def test_a_clip_ordered_after_the_pauses_grew_stands_on_its_word(self):
        # a clip begins whole.HIDE before its block, here inside the pause that was laid in: that place is not in the recorded voice
        portrait = os.path.join(where.PRESENTER, "portrait.png")
        os.makedirs(where.PRESENTER, exist_ok=True)
        with open(portrait, "wb"):
            pass
        self.addCleanup(os.remove, portrait)
        for gap in range(8, 16):
            folder = film(f"new{gap}", ["One.", "Two.", "Three.", "Four."], gap=gap)
            self.go(f"new{gap}")
            now, _ = read(folder)
            a, b = now["words"][1]["frame"] - 2, now["words"][3]["frame"] - 2
            first, last, _ = whole.clip(a, b)
            st.write(
                folder + "/en/early-moments.json", {"moments": [{"id": "S1", "from": first, "frames": last - first}]}
            )
            st.write(folder + "/en/plan.json", now)
            host = place(folder) + "/host"
            st.write(host + "/host.json", {"S1": {"frames": last - first}})
            works = os.path.join(where.CLIPS, "breath")
            with mock.patch.object(begin_film, "MAKE", "/nowhere"):
                quiet(begin_film.order, folder, works, f"new{gap}", "en", None)
            laid = quiet(order.place, f"{works}/new{gap}en.orders.json", host)[0]
            # the picture of the clip that the kit shows first (render/host.mjs: offset)
            self.assertEqual(order.raw(now, a) - laid["S1"], whole.HIDE, f"a recorded pause of {gap}")

    def test_a_film_never_gets_longer_than_most(self):
        folder = film("most", ["Word."] * 20)
        most = round(read(folder)[0]["seconds"] + 4, 2)
        self.assertIn("would become longer", self.go("most", "--most", str(most)))
        self.assertLessEqual(read(folder)[0]["seconds"], most)
        folder = film("full", ["Word."] * 20)
        before = read(folder)[0]
        self.assertIn("stay as they were recorded", self.go("full", "--most", "10"))
        self.assertEqual(read(folder)[0]["frames"], before["frames"])

    def test_a_list_and_a_loud_place(self):
        folder = film("list", ["Plates,", "cups,", "forks.", "Done."], small=3)
        self.go("list", "--comma", "a.m1=6", "a.m2=5")
        self.assertEqual(gaps(read(folder)[0])[:2], [9, 8])
        folder = film("loud", ["One.", "Two."])
        noise = np.random.default_rng(1).normal(0, 3000, (read(folder)[0]["frames"] * 1600, 1))
        breathe.write_voice(folder + "/en/voice.wav", noise)
        self.assertIn("no silence there", self.go("loud"))
        self.assertEqual(gaps(read(folder)[0]), [10])

    def test_the_finished_last_sentence_moves_as_a_whole(self):
        folder = film("line", ["One.", "Two.", "Thanks.", "Bye."], line=2)
        before, was = read(folder)
        a = before["lines"][0]
        self.assertIn("inside the finished last sentence", self.go("line"))
        now, voice = read(folder)
        b = now["lines"][0]
        self.assertEqual(gaps(now), [24, 24, 10])
        self.assertEqual(b["at"] - a["at"], now["words"][2]["frame"] - before["words"][2]["frame"])
        end = lambda x: (x["at"] + x["frames"]) * 1600
        self.assertTrue(np.array_equal(was[a["at"] * 1600 + 300 : end(a)], voice[b["at"] * 1600 + 300 : end(b)]))
        # the words come from the recording once more: exactly the same pauses again
        st.write(folder + "/en/words.json", {**before, "scenes": [{**before["scenes"][0], "firstWord": 2}]})
        breathe.write_voice(folder + "/en/voice.wav", was.reshape(-1, 1))
        breathe.again(folder, "en", now["breath"])
        anew, sound = read(folder)
        self.assertEqual((anew["words"], anew["lines"]), (now["words"], now["lines"]))
        self.assertTrue(np.array_equal(sound, voice))


if __name__ == "__main__":
    unittest.main()
