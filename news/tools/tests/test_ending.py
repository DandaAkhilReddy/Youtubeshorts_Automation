"""The end of a film: the outfit of the day, the cards with the accounts, the loop, the finished sentence behind the voice."""

import contextlib
import io
import os
import shutil
import unittest
import wave

import made_up  # first: it says where the other modules lie

import cut_words
import last_line
import order
import other_look
import outfit_of_day
import pauses
import story as st
import where

np = st.need_numpy()


def quiet(run, *args):
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        result = run(*args)
    return result, out.getvalue()


class Settings(unittest.TestCase):
    """Every test may change the settings; they come back afterwards."""

    def setUp(self):
        self.addCleanup(where.CONFIG.update, dict(where.CONFIG))
        for k in ("first_day", "look", "thanks"):
            self.addCleanup(where.CONFIG.pop, k, None)


class Outfits(Settings):
    def dress(self, name, ready):
        lines = os.path.join(where.PRESENTER, "outfits", name, "lines")
        for x in st.LANGUAGES:
            made_up.line(f"{lines}/{x}/thanks", "Thank you", pictures=100 if ready else 40)

    def test_one_a_day_and_an_unfinished_one_is_jumped_over(self):
        where.CONFIG["outfits"] = ["grey-coat", "red-scarf", "blue-hat"]
        self.assertEqual(
            outfit_of_day.outfit_of("2026-02-01"), "grey-coat", "without a first day the first one is the usual one"
        )
        where.CONFIG["first_day"] = "2026-01-31"
        for name, ready in (("grey-coat", True), ("red-scarf", False), ("blue-hat", True)):
            self.dress(name, ready)
        days = [outfit_of_day.outfit_of(f"2026-02-0{n}") for n in range(1, 5)]
        self.assertEqual(days, ["blue-hat", "grey-coat", "blue-hat", "grey-coat"])
        self.assertIn("40 of 100", outfit_of_day.faults("red-scarf")["en"])
        self.dress("red-scarf", True)
        days = [outfit_of_day.outfit_of("2026-01-31"), outfit_of_day.outfit_of("2026-02-01")]
        self.assertEqual(days, ["grey-coat", "red-scarf"])

    def test_a_refused_line_is_not_used(self):
        folder = os.path.join(made_up.WORK, "refused")
        made_up.line(folder + "/en/thanks", "Thank you", refused="the eyes are closed at the end")
        self.assertIn("eyes", st.line_fault(folder, "en", "thanks"))
        self.assertIn("not recorded", st.line_fault(folder, "te", "thanks"))

    def test_the_outfit_of_a_workshop(self):
        self.assertEqual(st.outfit_of(os.path.join(where.PRESENTER, "outfits", "red-scarf", "lines")), "red-scarf")
        self.assertIsNone(st.outfit_of(os.path.join(where.PRESENTER, "lines")))


OUTRO = "{end}Thank you {follow}for {sub}subscribing to {name}Test {last}Channel!"


class End(Settings):
    def film(self, *shots, start=2.0, speed=1):
        first = {
            "at": "@start",
            "use": "clip",
            "plate": "toy.01",
            "from": start,
            "speed": speed,
            "fill": True,
            "title": "HIT",
        }
        return {
            "scenes": [
                {"id": "wow", "narration": {}, "shots": [first]},
                {"id": "outro", "narration": {"en": OUTRO, "te": OUTRO}, "shots": list(shots)},
            ]
        }

    def words(self, **frames):
        return {
            x: {"frames": n, "scenes": [{"id": "outro", "cues": {"end": 930, "name": 970, "last": 1000}}]}
            for x, n in frames.items()
        }

    def test_the_cards_in_the_order_of_the_settings(self):
        film = self.film()
        self.assertTrue(last_line.put_cards(film))
        (card,) = film["scenes"][-1]["shots"]
        self.assertEqual([a["on"] for a in card["accounts"]], ["YouTube", "Instagram"])
        self.assertEqual(card["accounts"][0]["name"], {"en": "test", "te": "testte"})
        self.assertEqual([(d["at"], d.get("n")) for d in card["do"]], [("follow", 1), ("sub", 2), ("name", None)])
        self.assertFalse(last_line.put_cards(film), "a second time nothing changes")
        self.assertFalse(st.directed({"scenes": film["scenes"][1:]}))
        where.CONFIG["accounts"] = [{"on": x, "name": "test"} for x in ("LinkedIn", "YouTube", "Instagram", "More")]
        self.assertTrue(last_line.put_cards(film))
        self.assertEqual(len(film["scenes"][-1]["shots"][0]["accounts"]), 3)

    def test_the_older_settings_still_count(self):
        where.CONFIG["accounts"] = {"linkedin": "yourname", "instagram": "yourname"}
        self.assertEqual([a["on"] for a in st.accounts("en")], ["LinkedIn", "Instagram"])
        old = self.film()
        old["scenes"][-1]["narration"] = {"en": "{sub}Subscribe to Test Channel."}
        self.assertFalse(last_line.put_cards(old))
        self.assertEqual(st.ending_line(old)["en"], "subscribe")
        self.assertEqual(st.ending_marker(old["scenes"]), "sub")
        self.assertEqual(st.ending_line(self.film())["en"], "thanks")

    def test_a_picture_of_your_own_is_not_covered(self):
        film = self.film({"at": "@start", "use": "picture", "plate": "toy.02"})
        self.assertFalse(last_line.put_cards(film))

    def test_the_loop_ends_where_the_film_begins(self):
        film = self.film(start={"en": 2.0, "te": 3.0}, speed=0.5)
        last_line.put_cards(film)
        said = last_line.loop(film, self.words(en=1050, te=1054))
        self.assertIn("the loop is made", said[0])
        last = film["scenes"][-1]["shots"][-1]
        self.assertEqual((last["at"], last["after"], last["plate"]), ("last", 14, "toy.01"))
        self.assertNotIn("title", last)
        # 36 and 40 pictures at half speed: 0.6 and 0.667 seconds of the piece
        self.assertEqual(last["from"], {"en": 1.4, "te": 2.333})
        self.assertEqual(
            last_line.loop(film, self.words(en=1050, te=1054))[0].split(":")[0], "the loop runs into picture 0"
        )

    def test_a_short_end_begins_its_loop_earlier(self):
        film = self.film()
        last_line.put_cards(film)
        last_line.loop(film, self.words(en=1036))
        self.assertEqual(film["scenes"][-1]["shots"][-1]["after"], 8)

    def test_a_slow_voice_gets_its_loop_at_the_name(self):
        film = self.film(start=3.0)
        last_line.put_cards(film)
        words = self.words(te=1060)
        words["te"]["scenes"][0]["cues"]["end"] = 870  # 130 pictures before {last}
        last_line.loop(film, words)
        last = film["scenes"][-1]["shots"][-1]
        self.assertEqual((last["at"], last["after"]), ("name", 14))
        self.assertAlmostEqual(last["from"], 3 - 76 / 30, places=3)

    def test_a_first_shot_without_room_before_it(self):
        film = self.film(start=0.2)
        last_line.put_cards(film)
        self.assertIn("no loop", last_line.loop(film, self.words(en=1050))[0])
        self.assertEqual(len(film["scenes"][-1]["shots"]), 1)


class Voice(Settings):
    def test_the_finished_sentence_lies_behind_the_voice(self):
        folder, _ = quiet(made_up.make, "behind")
        story = st.read(folder + "/story.json")
        self.assertIsNone(last_line.ready_voice("en", story))
        made_up.line(
            os.path.join(where.PRESENTER, "lines", "en", "thanks"), "Thank you for subscribing to Test Channel!"
        )
        self.assertTrue(last_line.ready_voice("en", story))
        d = os.path.join(where.VOICES, "behind", "cut-en")
        words = [{"text": "Hello?", "start": 0.2, "end": 1.0}]
        scenes = [{"start": 0.2, "end": 1.0, "cueTimes": {"a": 0.2}, "words": words}]
        st.write(d + "/timing.json", {"frames": 40, "timing": {"scenes": scenes}})
        st.write(d + "/script.json", {"scenes": story["scenes"][:1]})
        with wave.open(d + "/voice.wav", "wb") as f:
            f.setparams((1, 2, 48000, 0, "NONE", ""))
            f.writeframes(bytes(40 * 3200))
        for _ in range(2):  # the second time nothing changes
            quiet(last_line.take, "behind", "en", folder)
        timing = st.read(d + "/timing.json")
        self.assertEqual(timing["frames"], 45 + 100)  # word end 30, 18 of silence, 3 of them before the first sound
        last = timing["timing"]["scenes"][-1]
        self.assertAlmostEqual(last["cueTimes"]["end"], 45 / 30 + 0.1)
        self.assertAlmostEqual(last["cueTimes"]["last"], 45 / 30 + 1.9)
        with wave.open(d + "/voice.wav") as f:
            sound = np.frombuffer(f.readframes(f.getnframes()), "<i2")
        self.assertEqual(len(sound), 145 * 1600)
        self.assertEqual((sound[44 * 1600], sound[45 * 1600]), (0, 500))


    def test_other_pauses_keep_the_finished_sentence(self):
        """pauses.py begins again from the recording, which has no last sentence"""
        folder, _ = quiet(made_up.make, "again")
        story = st.read(folder + "/story.json")
        mine = os.path.join(where.PRESENTER, "lines", "en", "thanks")
        made_up.line(mine, "Thank you for subscribing to Test Channel!")
        self.addCleanup(shutil.rmtree, mine)
        d = os.path.join(where.VOICES, "again", "en")
        words = [{"text": "Hello?", "start": 0.3, "end": 1.0}]
        scenes = [{"start": 0.3, "end": 1.0, "cueTimes": {}, "words": words}]
        st.write(d + "/timing.json", {"frames": 60, "timing": {"scenes": scenes}})
        st.write(d + "/script.json", {"scenes": story["scenes"][:1]})
        with wave.open(d + "/voice.wav", "wb") as f:
            f.setparams((1, 2, 48000, 0, "NONE", ""))
            f.writeframes(bytes(60 * 3200))
        for more in ([], ["--want", '{"question": 20}']):
            quiet(pauses.main, ["again", "en", *more])
            cut = os.path.join(where.VOICES, "again", "cut-en")
            self.assertEqual([s["id"] for s in st.read(cut + "/script.json")["scenes"]], ["wow", "outro"])
            self.assertEqual(st.read(cut + "/timing.json")["timing"]["scenes"][-1]["words"][0]["text"], "Thank")


class Cutting(Settings):
    def test_a_sentence_goes_and_everything_behind_it_moves(self):
        folder, _ = quiet(made_up.make, "cutting")
        scenes = st.read(folder + "/story.json")["scenes"]
        first = {s["id"]: st.MARKER.findall(s["narration"]["en"]) for s in scenes}
        for s in scenes:
            s["shots"] = [
                {"at": k if n else "@start", "use": "clip", "plate": f"toy.{k}"} for n, k in enumerate(first[s["id"]])
            ]
            s["moments"] = []
        # "Nobody told it to do that." goes; one block ends there, one begins there
        scenes[0]["moments"] = [{"id": "S1", "from": "@start", "to": "part2.nobody"}]
        scenes[1]["moments"] = [{"id": "S2", "from": "nobody", "to": "part2.robot"}]
        music = {"parts": [{"from": "part2.nobody", "to": "@end"}]}
        home = os.path.join(where.shop("w1"), "data", "cutting")
        st.write(home + "/film.json", {"film": "cutting", "scenes": scenes, "music": music})
        films = where.films()
        films["cutting"]["home"] = "w1"
        st.write(where.FILMS, films)
        was = {}
        for lang, pace in (("en", 16.0), ("te", 14.0)):
            words = made_up.words_file(scenes, lang, pace)
            sound = np.zeros(words["frames"] * 1600)
            for w in words["words"]:
                i, j = int(w["start"] * 48000), int(w["end"] * 48000)
                sound[i:j] = np.random.default_rng(i).normal(0, 3000, j - i)
            st.write(f"{home}/{lang}/words.json", words)
            cut_words.write_voice(f"{home}/{lang}/voice.wav", sound)
            was[lang] = words, sound.astype("<i2")
        quiet(cut_words.main, ["cutting", "part2.nobody-started", "--check"])
        self.assertFalse(os.path.exists(home + "/before-cut"))
        said = quiet(cut_words.main, ["cutting", "part2.nobody-started"])[1]
        self.assertIn('out "Nobody told it to do that."', said)
        film = st.read(home + "/film.json")
        self.assertNotIn("Nobody", film["scenes"][1]["narration"]["en"])
        self.assertEqual(film["scenes"][0]["moments"][0]["to"], "part2.started")
        self.assertEqual(film["scenes"][1]["moments"], [])
        self.assertEqual(film["music"]["parts"][0]["from"], "part2.started")
        self.assertNotIn("nobody", [x["at"] for x in film["scenes"][1]["shots"]])
        for lang, (words, sound) in was.items():
            now, voice = st.read(f"{home}/{lang}/words.json"), cut_words.read_voice(f"{home}/{lang}/voice.wav")
            n = words["frames"] - now["frames"]
            self.assertEqual((now["moved"][0]["by"], len(voice)), (-n, len(sound) - n * 1600))
            a, b = now["scenes"][1]["cues"]["started"], words["scenes"][1]["cues"]["started"]
            self.assertEqual(a, b - n)
            # the sound behind the cut is the same, sample for sample, and a clip finds its place in the recorded voice again
            self.assertTrue(np.array_equal(voice[a * 1600 :], sound[b * 1600 :]))
            self.assertEqual(order.raw(now, a + 30), b + 30)
            self.assertEqual([w["text"] for w in now["words"][:3]], [w["text"] for w in words["words"][:3]])
        with self.assertRaises(SystemExit):
            quiet(cut_words.main, ["cutting", "part3.here"])  # the state before the first cut is never lost

    def test_a_block_that_reaches_over_the_cut_ends_there(self):
        """its clip goes on without a stop: it would speak the sentence that is gone"""
        say = {x: "{a}One. {b}Two. {c}Three. {d}Four." for x in ("en", "te")}

        def end(cut="s.b-c", begin="a", to="d", more=""):
            film = {
                "scenes": [
                    {"id": "s", "narration": dict(say), "moments": [{"id": "S1", "from": begin, "to": to}]},
                    {"id": "t", "narration": {x: "{e}Five. " + more for x in say}},
                    {"id": "u", "narration": {x: "Thank you." for x in say}},
                ]
            }
            scene, _, marks = cut.partition(".")
            first, _, until = marks.partition("-")
            new = cut_words.out_of_film(film, [(scene, first, until or None)], ["en", "te"])[0]
            return [m["to"] for m in new["scenes"][0]["moments"]]

        self.assertEqual(end(), ["s.c"])
        self.assertEqual(end(to="@end"), ["s.c"])
        self.assertEqual(end(to="s.d"), ["s.c"])
        self.assertEqual(end(to="t.e"), ["s.c"])
        self.assertEqual(end("s.c-d"), ["s.d"])  # the cut lies at its end: the same place under its full name
        self.assertEqual(end(begin="c"), ["d"])  # behind the cut nothing changes
        self.assertEqual(end("s.c-d", to="b"), ["b"])  # and nothing before it
        self.assertEqual(end(to="b"), ["s.c"])
        self.assertEqual(end(begin="b"), [])
        self.assertEqual(end("s.a-b", begin="@start"), ["d"])  # the first sentence goes: the clip begins later
        self.assertEqual(end(to={"en": "@end", "te": "b"}), [{"en": "s.c", "te": "s.c"}])
        self.assertEqual(end("s.c-d", to={"en": "@end", "te": "b"}), [{"en": "s.d", "te": "b"}])
        # the first picture of the next scene, also of one without a marker
        self.assertEqual(end(to="t.@start"), ["s.c"])
        self.assertEqual(end(begin="c", to="t.@start"), ["t.@start"])
        self.assertEqual(end(begin="c", to="u.@start"), ["u.@start"])
        self.assertEqual(end("t.e-f", begin="c", to="t.@start", more="{f}Six."), ["t.@start"])
        self.assertEqual(end("t.e", begin="c", to="t.@start"), ["u.@start"])  # the whole scene goes
        # the other language says it in another order: there the block ends before the cut
        say["te"] = "{a}One. {d}Four. {b}Two. {c}Three."
        self.assertEqual(end(), [{"en": "s.c", "te": "d"}])


class OtherLook(Settings):
    def test_a_film_of_the_older_look_goes_into_a_new_workshop(self):
        a, b = (os.path.join(where.shop(x), "data") for x in ("old", "new"))
        block = {"id": "S1", "from": "@start", "to": "@end", "style": "alone", "big": {"en": ["HELLO"]}}
        scene = {"id": "wow", "narration": {"en": "{a}Hello!", "te": "{a}Hello!"}, "moments": [block]}
        st.write(a + "/look/film.json", {"film": "look", "scenes": [scene]})
        st.write(a + "/look/en/plan.json", {"moments": [{"id": "S1", "from": 0, "to": 80}]})
        st.write(a + "/look/en/out/film.json", {})
        st.write(a + "/public/real/look/index.json", {"look.01": {"size": [1, 1]}})
        st.write(a + "/photos.json", {"plates": {"look.01": {}, "other.01": {}, "map-1": {"map": True}}})
        os.makedirs(b)
        st.write(where.FILMS, {**where.films(), "look": {"home": "old", "date": "2026-01-31"}})
        said = quiet(other_look.go, "look", "new")[1]
        film = st.read(b + "/look/film.json")
        self.assertEqual(film["upper"], 60)
        self.assertEqual((film["form"], film["scenes"][0]["moments"][0]["style"]), ("reel", "split"))
        self.assertNotIn("big", film["scenes"][0]["moments"][0])
        self.assertIn("S1 (en, 2.7 s)", said)
        if shutil.which("node") and os.path.isdir(os.path.join(where.ROOT, "node_modules", "remotion")):
            plates = st.read(b + "/photos.json")["plates"]
            self.assertTrue({"look.01", "map-1", "desk"} <= set(plates))
            self.assertNotIn("other.01", plates)
        self.assertTrue(os.path.exists(b + "/public/real/look/index.json"))
        self.assertFalse(os.path.exists(b + "/look/en/out"))
        self.assertEqual(where.films()["look"]["home"], "new")
        self.assertNotIn("form", st.read(a + "/look/film.json"), "the older film is not touched")


if __name__ == "__main__":
    unittest.main()
