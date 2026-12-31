"""The presenter's blocks and the orders of the clips, on a made-up recorded film. No network, no graphics card."""

import contextlib
import io
import math
import os
import unittest

import made_up
import order
import story as st
import where
import whole


def quiet(run, *args, **more):
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        result = run(*args, **more)
    return result, out.getvalue()


class Sums(unittest.TestCase):
    def test_a_piece_carries_87_pictures(self):
        self.assertEqual([whole.pieces(n) for n in (30, 87, 88, 174, 175)], [1, 1, 2, 2, 3])

    def test_a_clip_begins_before_its_block_and_the_rest_costs_nothing(self):
        for long in range(105, 256):
            a, b, k = whole.clip(300, 300 + long)
            self.assertEqual(a, 288)
            self.assertTrue(300 + long <= b <= 303 + long)
            self.assertEqual(k, whole.pieces(long + whole.HIDE))
            # the same sum as the graphics card's own: windows of 81 pictures at 25 a second that share 9, 8 silent first
            self.assertEqual(k, math.ceil(max(8 + math.ceil((b - a) * 25 / 30) - 9, 1) / 72))

    def test_the_place_in_the_recorded_voice(self):
        plan = {"moved": [{"at": 100, "by": 6}, {"at": 300, "by": -4}]}
        self.assertEqual([order.raw(plan, f) for f in (50, 200, 400)], [50, 194, 398])


class Film(unittest.TestCase):
    def setUp(self):
        self.slug = "film-" + self.id().split(".")[-1].replace("_", "-")
        self.story, _ = quiet(made_up.make, self.slug)
        self.folder = os.path.join(where.shop("w1"), "data", self.slug)
        self.film = {"film": self.slug, "scenes": st.read(os.path.join(self.story, "story.json"))["scenes"]}
        for s in self.film["scenes"]:
            s["shots"] = []
        st.write(os.path.join(self.folder, "film.json"), self.film)
        st.write(os.path.join(where.shop("w1"), "kit.local.json"), {"lines": os.path.join(made_up.WORK, "lines")})
        for lang, pace in (("en", 16.0), ("te", 14.0)):
            words = made_up.words_file(self.film["scenes"], lang, pace)
            st.write(os.path.join(self.folder, lang, "words.json"), words)

    def choose(self, **more):
        kept, said = quiet(whole.choose_film, "w1", self.slug, 40, **more)
        film = st.read(os.path.join(self.folder, "film.json"))
        return kept, said, film, [(s["id"], m) for s in film["scenes"] for m in s["moments"]]

    def frames(self, lang, moments):
        """(from, to) of every block, read again from the film: what the kit will see"""
        words = st.read(os.path.join(self.folder, lang, "words.json"))
        cues = {f'{s["id"]}.{k}': f - 2 for s in words["scenes"] for k, f in s["cues"].items()}
        at = lambda scene, x: (
            0 if x == "@start" else words["frames"] if x == "@end" else cues[x if "." in x else f"{scene}.{x}"]
        )
        return [(at(s, m["from"]), at(s, m["to"])) for s, m in moments], words["frames"]

    def test_the_limits_in_both_languages(self):
        kept, said, film, moments = self.choose()
        self.assertTrue(kept, said)
        self.assertEqual((film["version"], film["format"], film["share"]), (2, "news", 40))
        self.assertEqual((film["form"], film["upper"]), ("reel", 60))
        self.assertEqual([m["id"] for _, m in moments], [f"S{n + 1}" for n in range(len(moments))])
        for lang in ("en", "te"):
            blocks, end = self.frames(lang, moments)
            self.assertEqual((blocks[0][0], blocks[-1][1]), (0, end))
            share = 100 * sum(b - a for a, b in blocks) / end
            self.assertTrue(37.5 <= share <= 42.5, f"{lang} {share}")
            for n, (a, b) in enumerate(blocks[:-1]):
                low, high = whole.BLOCK if n else whole.FIRST_HIT
                self.assertTrue(low - 2 <= b - a <= high + 2, f"{lang} S{n + 1} {b - a}")
                gap = blocks[n + 1][0] - b
                self.assertTrue(gap == 0 and n == len(blocks) - 2 or whole.GAP[0] - 2 <= gap <= whole.GAP[1] + 2)

    def test_the_orders_and_the_last_sentence(self):
        _, _, _, moments = self.choose()
        blocks, end = self.frames("en", moments)
        orders = st.read(os.path.join(self.folder, "en", "early-moments.json"))["moments"]
        self.assertEqual(len(orders), len(blocks), "without a finished line the last sentence is a clip of its own")
        self.assertEqual(orders[0]["from"], -12)
        self.assertEqual(orders[-1]["to"], end)
        for o, (a, b) in zip(orders, blocks):
            self.assertEqual(o["from"], a - 12)
            self.assertEqual(o["frames"], o["to"] - o["from"])
            self.assertTrue(b <= o["to"] <= b + 3)

    def test_a_finished_line_costs_nothing(self):
        line = os.path.join(made_up.WORK, "lines", "en", "thanks", "line.json")
        os.makedirs(os.path.join(os.path.dirname(line), "cut"), exist_ok=True)
        st.write(line, {})
        self.addCleanup(os.remove, line)
        _, _, _, moments = self.choose()
        self.assertEqual(moments[-1][1]["line"], {"en": "thanks"})
        count = [len(st.read(os.path.join(self.folder, x, "early-moments.json"))["moments"]) for x in ("en", "te")]
        self.assertEqual(count, [len(moments) - 1, len(moments)])

    def test_a_wish_is_taken_and_a_film_with_shots_is_left_alone(self):
        faces = os.path.join(self.story, "faces.json")
        # without a wish nobody stands at "Almost everybody came."
        st.write(faces, [{"from": "part7.almost", "to": "part7.she", "weight": 3, "why": "the vote"}])
        _, said, film, moments = self.choose(look="A")
        self.assertIn(("part7", "almost", "part7.she"), [(s, m["from"], m["to"]) for s, m in moments], said)
        self.assertNotIn("form", film)
        self.assertNotIn("upper", film)
        film["scenes"][0]["shots"] = [{"at": "@start", "use": "clip"}]
        st.write(os.path.join(self.folder, "film.json"), film)
        with self.assertRaises(SystemExit):
            self.choose()

    def test_a_film_that_was_begun_half_and_half_stays_so(self):
        begun = {"scenes": [{"shots": [{"use": "clip"}]}], "form": "reel"}
        st.give_look(begun, "B")
        self.assertNotIn("upper", begun)
        begun["scenes"][0]["shots"] = []
        st.give_look(begun, "B")
        self.assertEqual(begun["upper"], 60)

    def test_the_limit_is_always_on_the_screen(self):
        faces = os.path.join(self.story, "faces.json")
        on = lambda moments: [(s, m["from"], m["to"]) for s, m in moments]
        limit = {"from": "part9.small", "to": "part9.still", "why": "the limit"}
        for kind in ("limit", "condition"):
            st.write(faces, [{**limit, kind: True}])
            _, said, _, moments = self.choose()
            self.assertIn("is spoken on the screen in S", said)
            blocks, _ = self.frames("en", moments)
            words = st.read(os.path.join(self.folder, "en", "words.json"))
            cues = next(s["cues"] for s in words["scenes"] if s["id"] == "part9")
            a, b = cues["small"] - 2, cues["still"] - 2
            self.assertTrue(any(x <= a and b <= y for x, y in blocks), on(moments))
        self.assertIn("does not name the sentence for THE LIMIT", said)

    def test_only_the_wishes(self):
        scenes = self.film["scenes"]
        first = lambda n: f'{scenes[n]["id"]}.{st.MARKER.findall(scenes[n]["narration"]["en"])[0]}'
        st.write(
            os.path.join(self.story, "faces.json"),
            [{"from": first(0), "to": first(1)}, {"from": first(6), "to": first(7)}, {"only": True}],
        )
        _, _, _, moments = self.choose()
        self.assertEqual([m["to"] for _, m in moments], [first(1), first(7), "@end"])


class Place(unittest.TestCase):
    def test_the_first_picture_of_a_clip_is_written(self):
        folder = os.path.join(made_up.WORK, "place", "en")
        st.write(folder + "/plan.json", {"moved": [{"at": 50, "by": 6}]})
        st.write(folder + "/host/host.json", {"S1": {"frames": 90}, "S2": {"frames": 60}, "S9": {"frames": 40}})
        orders = [{"id": "S1", "from": -12, "frames": 90}, {"id": "S2", "from": 200, "frames": 60}]
        st.write(folder + "/orders.json", {"moments": orders})
        self.assertEqual(order.place(folder + "/orders.json", folder + "/host"), {"S1": -12, "S2": 194, "S9": None})
        # an order that knows its place in the recorded voice: the film may have moved since then
        moments = [{"id": "S1", "from": -12, "frames": 90, "raw": -12}, {"id": "S2", "from": 200, "frames": 60, "raw": 188}]
        st.write(folder + "/orders.json", {"moments": moments})
        self.assertEqual(order.place(folder + "/orders.json", folder + "/host")["S2"], 188)
        orders[1]["frames"] = 61
        st.write(folder + "/orders.json", {"moments": orders})
        with self.assertRaises(SystemExit):
            order.place(folder + "/orders.json", folder + "/host")


if __name__ == "__main__":
    unittest.main()
