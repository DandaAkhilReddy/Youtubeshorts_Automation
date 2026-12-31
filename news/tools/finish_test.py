"""finish_test.py: the tests of the finish_*.py tools. Free, no network, no presenter, no kit: small films are made from
ffmpeg's own test pictures in a temporary folder. About a minute on a slow computer.

  python3 news/tools/finish_test.py            (or with one name: finish_test.py Joining.test_swap)

Needs: ffmpeg, Pillow. Tests that need more (rapidocr) are skipped, and say so."""

import importlib.util
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
import unittest.mock

TMP = tempfile.mkdtemp(prefix="finish-test-")
os.environ["NEWS_WORK"] = os.path.join(TMP, "work")
os.environ["NEWS_FAST"] = os.path.join(TMP, "fast")
sys.dont_write_bytecode = True

import finish_check  # noqa: E402
import finish_deliver  # noqa: E402
import finish_ending  # noqa: E402
import finish_film  # noqa: E402
import finish_lib as lib  # noqa: E402
import finish_measure  # noqa: E402
import finish_read_words  # noqa: E402
import finish_repair  # noqa: E402
import finish_sheets  # noqa: E402
import finish_small  # noqa: E402
import finish_subtitles  # noqa: E402
import finish_watch  # noqa: E402
import where  # noqa: E402
from finish_lib import Fault  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
CODE = lib.SMALL_CODE[:3] + ["ultrafast"] + lib.SMALL_CODE[4:]  # the same shape, only quicker
# The marks of the colours, as a drawn piece carries them: since ffmpeg 8 the options in CODE alone lose two of the four.
MARKS = "setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709"


def have(package):
    return importlib.util.find_spec(package) is not None


def at(*parts):
    return os.path.join(TMP, *parts)


def piece(name, frames, hue=0, size="108x192", source="testsrc2"):
    """A piece as the kit makes it: its own file, beginning with a key picture."""
    out = at(name + ".mp4")
    picture = f"{source}=size={size}:rate=30,hue=h={hue},scale=out_color_matrix=bt709:out_range=limited,format=yuv420p"
    lib.ffmpeg("-f", "lavfi", "-i", f"{picture},{MARKS}", "-frames:v", frames, *CODE, out)
    return out


def seen(video):
    """A fingerprint of what is seen. (The coded bytes of a piece get a second copy of its header when it is joined.)"""
    return lib.run("ffmpeg", "-v", "error", "-i", video, "-map", "0:v:0", "-f", "md5", "-").strip()


def tone(name, seconds, volume="-14.0"):
    """A sound of about -14 LUFS: a tone in stereo."""
    out = at(name + ".wav")
    lib.ffmpeg(
        *("-f", "lavfi", "-i", f"sine=frequency=997:sample_rate=48000:duration={seconds}"),
        *("-af", f"loudnorm=I={volume}:TP=-2:LRA=5,aresample=48000,aformat=channel_layouts=stereo", out),
    )
    return out


def film(name="film", lengths=(40, 25, 70), size="108x192"):
    """A small finished film: pieces of these lengths, joined with a sound."""
    parts = [piece(f"{name}-{i}", n, 40 * i, size) for i, n in enumerate(lengths)]
    out = at(name + ".mp4")
    lib.join(parts, out, tone(name + "-tone", sum(lengths) / 30 + 0.3), sum(lengths) / 30)
    return out, parts


def small_plan(lengths=(40, 25, 70)):
    shots, a = [], 0
    for i, n in enumerate(lengths):
        shots.append({"id": f"s{i}.1", "scene": f"s{i}", "from": a, "to": a + n, "acts": []})
        a += n
    cards = [
        {"from": 0, "to": 20, "text": "Four robots", "tokens": []},
        {"from": 20, "to": 40, "text": "wash dishes.", "tokens": []},
        {"from": 65, "to": 135, "text": "Would you eat there?", "tokens": []},
    ]
    words = [{"text": "Would", "start": 0.1, "end": 0.4}]
    moments = [{"id": "M1", "from": 65, "to": 135, "says": "Would you eat there?", "words": words, "shots": ["s2.1"]}]
    more = {"rooms": [{"from": 0, "to": a, "room": "desk"}], "sounds": [], "hushes": [], "voice": "voice.wav"}
    return {"film": "test", "lang": "en", "frames": a, "shots": shots, "cards": cards, "moments": moments, **more}


class Joining(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.film, cls.parts = film()

    def test_join_and_split(self):
        self.assertEqual(lib.packets(self.film), 135)
        again = lib.split(self.film, [40, 65], at("again"))
        self.assertEqual([lib.packets(x) for x in again], [40, 25, 70])
        self.assertEqual([seen(x) for x in again], [seen(x) for x in self.parts])

    def test_the_pictures_keep_their_distance(self):
        # also across the joins, and joined a second time: 512 of the 15360 parts of a second
        parts = [piece(f"step-{n}", n) for n in (67, 128, 119)]
        lib.join(parts, at("steps.mp4"))
        lib.join(lib.split(at("steps.mp4"), [67, 195], at("steps")), at("steps-again.mp4"))
        for name in ("steps.mp4", "steps-again.mp4"):
            times = sorted(int(x.strip(",")) for x in lib.probe(at(name), "packet=pts").split())
            self.assertEqual({b - a for a, b in zip(times, times[1:])}, {512}, name)

    def test_no_cut_inside_a_piece(self):
        with self.assertRaisesRegex(Fault, "no piece begins there"):
            lib.split(self.film, [50], at("wrong"))

    def test_other_coding_is_refused(self):
        with self.assertRaisesRegex(Fault, "coded in 2 ways"):
            lib.join([self.parts[0], piece("larger", 10, size="216x384")], at("no.mp4"))
        self.assertFalse(os.path.exists(at("no.mp4")))

    def test_swap(self):
        new = piece("new", 25, 200)
        finish_repair.swap([self.film, at("swapped.mp4"), f"40-65={new}"])
        parts = lib.split(at("swapped.mp4"), [40, 65], at("swapped"))
        self.assertEqual(seen(parts[1]), seen(new))
        self.assertEqual(seen(parts[2]), seen(self.parts[2]))
        # and once more: a film that was repaired can be repaired again
        finish_repair.swap([at("swapped.mp4"), at("twice.mp4"), f"40-65={self.parts[1]}"])
        self.assertEqual(seen(at("twice.mp4")), seen(self.film))
        sound = [
            lib.run("ffmpeg", "-v", "error", "-i", x, "-vn", "-c", "copy", "-f", "md5", "-")
            for x in (self.film, at("swapped.mp4"))
        ]
        self.assertEqual(*sound)

    def test_swap_of_another_length_is_refused(self):
        with self.assertRaisesRegex(Fault, "everything behind it would move"):
            lib.replace_pieces(self.film, {(40, 65): [piece("short", 24)]}, at("no.mp4"))
        with self.assertRaisesRegex(Fault, "another sound"):
            lib.replace_pieces(self.film, {(65, 135): [piece("end", 50)]}, at("no.mp4"))

    def test_longer_ending(self):
        end = [piece("end-1", 60, 90), piece("end-2", 30, 120)]
        n, same = lib.replace_pieces(self.film, {(65, 135): end}, at("ending.mp4"), sound=tone("whole", 155 / 30))
        self.assertEqual((n, same, lib.packets(at("ending.mp4"))), (155, 65, 155))
        self.assertEqual(finish_check.check(at("ending.mp4"), 155, (108, 192), say=lambda x: None), [])

    def test_no_name_breaks_the_list(self):
        odd = at("it's a piece.mp4")
        shutil.copyfile(self.parts[0], odd)
        self.assertEqual(lib.join([odd, odd], at("odd.mp4")), 80)


class Checking(unittest.TestCase):
    def faults(self, video, *args, **more):
        self.said = []
        return finish_check.check(video, *args, **more, say=self.said.append)

    def test_a_good_film(self):
        good, _ = film("good")
        self.assertEqual(self.faults(good, 135, (108, 192)), [], self.said if hasattr(self, "said") else "")

    def test_length_and_size(self):
        good, _ = film("good2")
        text = " ".join(self.faults(good, 136, (1080, 1920)))
        self.assertIn("135 pictures (want 136)", text)
        self.assertIn("size 108x192", text)

    def test_dark_and_still(self):
        # an animated piece, 20 black pictures, 60 pictures that do not move
        dark, still = at("dark.mp4"), at("still.mp4")
        for colour, frames, out in (("black", 20, dark), ("orange", 60, still)):
            picture = f"color=c={colour}:size=108x192:rate=30,{MARKS}"
            lib.ffmpeg("-f", "lavfi", "-i", picture, "-frames:v", frames, *CODE, out)
        parts, out = [piece("moving", 40), dark, still], at("bad.mp4")
        lib.join(parts, out, tone("bad", 4.2), 4)
        text = " ".join(self.faults(out, 120, (108, 192)))
        self.assertRegex(text, r"dark places: 4\d-5\d")
        self.assertRegex(text, r"stands still: 6\d-1(19|2\d)")
        self.assertEqual(
            self.faults(out, 120, (108, 192), [(38, 62)], [(58, 121)]), [], "somebody looked at these places"
        )

    def test_a_range_squeezed_twice(self):
        # finished pictures taken for full range: black and white both turn grey. As large as a real film, with a white and a
        # black bar like a caption
        picture = "testsrc2=size=1080x1920:rate=30,drawbox=x=100:y=1400:w=800:h=160:color=white:t=fill,"
        picture += "drawbox=x=100:y=1600:w=800:h=160:color=black:t=fill,"
        picture += "scale=out_color_matrix=bt709:out_range=limited,format=yuv420p,"
        squeeze = "lutyuv=y=16+val*219/255:u=128+(val-128)*224/255:v=128+(val-128)*224/255,"
        for name, more in (("full", ""), ("flat", squeeze)):
            lib.ffmpeg("-f", "lavfi", "-i", picture + more + MARKS, "-frames:v", 45, *CODE, at(name + ".mp4"))
            lib.join([at(name + ".mp4")], at(name + "-film.mp4"), tone(name, 1.7), 1.5)
        self.assertEqual(self.faults(at("full-film.mp4"), 45, (1080, 1920)), [])
        said = self.faults(at("flat-film.mp4"), 45, (1080, 1920))
        self.assertEqual(len(said), 1, said)
        self.assertRegex(said[0], r"black and white: from (2[5-9]|3\d) to 21\d ")

    def test_loudness(self):
        parts, _ = piece("p", 90), 0
        lib.join([parts], at("soft.mp4"), tone("soft", 3.2, "-25"), 3)
        self.assertIn("loudness", " ".join(self.faults(at("soft.mp4"), 90, (108, 192))))
        lib.join([parts], at("mute.mp4"))
        self.assertIn("no sound", " ".join(self.faults(at("mute.mp4"), 90, (108, 192))))
        self.assertEqual(self.faults(at("mute.mp4"), 90, (108, 192), silent_ok=True), [])

    def test_a_broken_picture(self):
        good, _ = film("broken")
        with open(good, "r+b") as f:
            data = f.read()
            middle = data.index(b"mdat") + len(data) // 3
            f.seek(middle)
            f.write(b"\xff\x00\x55" * 400)
        self.assertIn("every picture decoded: ", " ".join(self.faults(good, 135, (108, 192))))


class Looking(unittest.TestCase):
    def test_sheets_and_watch(self):
        from PIL import Image

        video, _ = film("look")
        sheets = finish_sheets.whole(video, at("sheets"), "look", 30)
        self.assertEqual(len(sheets), 1)
        with Image.open(sheets[0]) as sheet:
            self.assertGreater(sheet.width, 1500)
        finish_watch.watch(video, small_plan(), at("watch"))
        with open(at("watch", "watch.txt"), encoding="utf-8") as t:
            listed = t.read()
        self.assertIn("wash dishes.", listed)
        self.assertTrue(os.path.exists(at("watch", "01.jpg")))

    def test_grab_gives_the_right_pictures(self):
        # every picture carries its number in eight stripes, white for 1 and black for 0
        out = at("numbers.mp4")
        picture = "color=black:size=64x64:rate=30,format=yuv420p,"
        picture += "geq=lum='if(bitand(N,pow(2,floor(X/8))),235,16)':cb=128:cr=128"
        lib.ffmpeg("-f", "lavfi", "-i", picture, "-frames:v", 90, *CODE, out)
        want = [0, 7, 8, 9, 50, 89]
        row = 32 * 64 * 3
        for n, data in lib.grab(out, want, 64, 64):
            stripes = [data[row + (8 * i + 4) * 3] for i in range(8)]
            self.assertTrue(all(v < 40 or v > 215 for v in stripes), stripes)
            self.assertEqual(sum((v > 127) << i for i, v in enumerate(stripes)), n)
            want = want[1:]
        self.assertEqual(want, [])

    def test_many_pictures(self):
        video, _ = film("many", (600,))
        self.assertEqual(len(list(lib.grab(video, range(0, 600, 2), 32, 32))), 300)


class Words(unittest.TestCase):
    def test_near_words(self):
        plain = finish_read_words.plain
        self.assertTrue(finish_read_words.holds(plain("Subscribe to 0ld Channel!"), plain("Old Channel")))
        self.assertTrue(finish_read_words.holds(plain("the oldchannei page"), plain("Old Channel")))
        self.assertFalse(finish_read_words.holds(plain("a cold chance"), plain("Old Channel")))
        self.assertFalse(finish_read_words.holds(plain("acne"), plain("acme")))

    @unittest.skipUnless(have("rapidocr_onnxruntime") and have("PIL"), "rapidocr-onnxruntime is not installed")
    def test_reads_a_film(self):
        from PIL import Image, ImageDraw

        for i, text in enumerate(("Hello there", "Old Channel")):
            page = Image.new("RGB", (540, 960), (30, 60, 120))
            ImageDraw.Draw(page).text((40, 400), text, font=lib.letters("", 70), fill="white")
            page.save(at(f"w{i}.png"))
            source = ("-loop", 1, "-framerate", 30, "-i", at(f"w{i}.png"), "-vf", MARKS)
            lib.ffmpeg(*source, "-frames:v", 40, *CODE, at(f"w{i}.mp4"))
        lib.join([at("w0.mp4"), at("w1.mp4")], at("words.mp4"))
        hits = finish_read_words.read(at("words.mp4"), [20, 60], ["Old Channel"])
        self.assertEqual([h[0] for h in hits], [60])


class Subtitles(unittest.TestCase):
    story = {
        "scenes": [
            {"narration": {"en": "{a}4 robots [excited] {b}wash dishes."}},
            {"narration": {"en": "{c}Would you eat there?"}},
        ]
    }

    def test_whole_text(self):
        plan = small_plan()
        said = finish_subtitles.spoken(self.story, "en", {"4 robots": "Four robots"})
        lines, large = finish_subtitles.lines_of(plan, said)
        self.assertEqual([x[2] for x in lines], ["Four robots", "wash dishes.", "Would you eat there?"])
        self.assertEqual(large, 0)

    def test_large_line_comes_from_the_story(self):
        plan = small_plan()
        plan["cards"].pop()
        plan["moments"][0]["big"] = {"rows": [[{"text": "eat there?", "frame": 80}]]}
        said = finish_subtitles.spoken(self.story, "en", {"4 robots": "Four robots"})
        lines, large = finish_subtitles.lines_of(plan, said)
        self.assertEqual((lines[-1][2], lines[-1][1], large), ("Would you eat there?", 135, 1))

    def test_a_wrong_caption_is_named(self):
        with self.assertRaisesRegex(Fault, "four"):
            finish_subtitles.lines_of(small_plan(), finish_subtitles.spoken(self.story, "en", {}))

    def test_stamp(self):
        self.assertEqual(finish_subtitles.stamp(30 * 3661 + 15), "01:01:01,500")


class Repairing(unittest.TestCase):
    def test_touched(self):
        old, new = small_plan(), small_plan()
        new["cards"][1] = {**new["cards"][1], "text": "wash plates."}
        new["sounds"] = [{"frame": 3, "sound": "pop"}]
        pieces = [{"id": f"0{i}", "from": s["from"], "to": s["to"]} for i, s in enumerate(old["shots"])]
        hit, whole, sound = finish_repair.touched(old, new, pieces)
        self.assertEqual((list(hit), whole, sound), (["00"], [], ["sounds"]))


class Ending(unittest.TestCase):
    def test_plan(self):
        p = small_plan()
        p["music"] = {"bpm": 100, "parts": [{"from": 0, "to": 126, "beats": 7, "leave": "stop"}]}
        e = small_plan((50,))
        e["cards"], e["moments"] = [
            {"from": 5, "to": 50, "text": "Follow me.", "tokens": [{"text": "Follow", "frame": 6}]}
        ], []
        self.assertEqual(finish_ending.seam(p, {}), (65, 65))
        q = finish_ending.new_plan(p, e, 65)
        self.assertEqual((q["frames"], q["shots"][-1]["from"], q["shots"][-1]["to"]), (115, 65, 115))
        self.assertEqual((q["cards"][-1]["from"], q["cards"][-1]["tokens"][0]["frame"]), (70, 71))
        self.assertEqual((q["rooms"][-1]["to"], q["music"]["parts"][0]["to"]), (115, 90))
        self.assertEqual(p["cards"][-1]["to"], 135, "the old plan is not touched")

    def test_something_across_the_seam(self):
        p = small_plan()
        p["cards"][1]["to"] = 70
        with self.assertRaisesRegex(Fault, "across the seam"):
            finish_ending.seam(p, {})


class Delivering(unittest.TestCase):
    """A whole delivery: a 4K film stands in WORK, is made small, delivered, checked, broken, checked again."""

    def test_delivery(self):
        data = os.path.join(os.environ["NEWS_WORK"], "w1", "data", "test")
        story = os.path.join(os.environ["NEWS_WORK"], "days", "2026-01-31", "test")
        f = os.path.join(data, "en")
        book = {"test": {"name": "1 Robots Wash Dishes", "date": "2026-01-31", "home": "w1"}}
        lib.write_json(os.path.join(os.environ["NEWS_WORK"], "films.json"), book)
        lib.write_json(os.path.join(f, "plan.json"), small_plan())
        lib.write_json(os.path.join(data, "film.json"), {"film": "test", "captions": {"en": {"write": {"4": "Four"}}}})
        lib.write_json(os.path.join(story, "story.json"), Subtitles.story)
        big, _ = film("big", size="2160x3840")
        os.makedirs(os.path.join(f, "out"))
        shutil.move(big, os.path.join(f, "out", "test-en-uhd.mp4"))
        place = lib.the_film("test", "en")
        finish_small.make(place)  # no kit here: from the whole film
        self.assertEqual(lib.size(place["small"]), (1080, 1920))
        self.assertTrue(finish_deliver.deliver("test", "en", None), "text and cover are missing")
        os.makedirs(os.path.join(story, "posting"))
        with open(os.path.join(story, "posting", "1 Robots Wash Dishes - en - text for posting.md"), "w") as t:
            t.write("Title: Robots\nLength 0:59, made with care for everybody who hates dishes\n")
        with open(os.path.join(story, "posting", "en.jpg"), "wb") as t:
            t.write(b"\xff\xd8" + bytes(100))
        self.assertFalse(finish_deliver.deliver("test", "en", None))
        # a program writes over the finished copy: it is not delivered
        lib.seal(place)
        self.assertFalse(finish_deliver.deliver("test", "en", None))
        with open(place["small"], "ab") as t:
            t.write(b"x")
        with self.assertRaisesRegex(Fault, "not the film that was checked"):
            finish_deliver.deliver("test", "en", None)
        with open(place["small"], "r+b") as t:
            t.truncate(os.path.getsize(place["small"]) - 1)
        out = os.path.join(os.environ["NEWS_WORK"], "finished", "2026-01-31", "en")
        self.assertEqual(len(os.listdir(out)), 6)
        with open(os.path.join(out, "1 Robots Wash Dishes - text for posting.md")) as t:
            self.assertIn("Length 0:04", t.read())
        self.assertFalse(finish_deliver.check(["2026-01-31"]))
        with open(os.path.join(out, "1 Robots Wash Dishes.srt"), "a") as t:
            t.write("x")
        os.remove(os.path.join(out, "1 Robots Wash Dishes.mp4"))
        self.assertTrue(finish_deliver.check(["2026-01-31"]))


class Joined(unittest.TestCase):
    def test_a_new_piece_makes_the_joined_film_old(self):
        files = {x: at(f"joined-{x}") for x in ("film", "plan", "a", "b")}
        for n, x in enumerate(("plan", "a", "b", "film")):
            with open(files[x], "w"):
                os.utime(files[x], (1000 + n, 1000 + n))
        listed = [{"there": True, "file": files["a"]}, {"there": True, "file": files["b"]}]
        right = lambda row: finish_film.up_to_date(files["film"], files["plan"], row)
        self.assertTrue(right(listed))
        self.assertFalse(right([listed[0], {"there": False, "file": None}]), "one piece has to be drawn anew")
        self.assertTrue(right([{"there": False, "file": None}] * 2), "the pieces were cleared, the film stays")
        os.utime(files["b"], (2000, 2000))
        self.assertFalse(right(listed), "drawn after the film was joined")
        os.utime(files["film"], (3000, 3000))
        self.assertTrue(right(listed))


class Measuring(unittest.TestCase):
    """The ten checks: a made-up film in its plan, first as it should be, then with faults."""

    def film(self, change=lambda shots, plan: None):
        S = lambda i, a, b, use, plate, **extra: {
            **{
                "id": i,
                "scene": i.split(".")[0],
                "from": a,
                "to": b,
                "use": use,
                "plate": plate,
                "words": "",
                "acts": [],
            },
            "extra": {"label": "Real video", **extra},
        }
        cards = [{"on": "YouTube", "name": "yourchannel"}, {"on": "Instagram", "name": "yourname"}]
        cards.append({"on": "LinkedIn", "name": "yourname"})
        shots = [S("wow.1", 0, 70, "clip", "toy.a", title="KITCHEN DAYS ARE OVER!", **{"from": 2})]
        shots += [S("wow.2", 70, 150, "clip", "toy.b", title="JANUARY 31", note="Ada Example shows it")]
        shots += [S("post.1", 150, 230, "post", "toy.p", label="Real post")]
        shots += [S(f"story.{n}", 150 + 80 * n, 230 + 80 * n, "clip", f"toy.{n}") for n in range(1, 20)]
        shots += [S("whatif.1", 1750, 1830, "clip", "toy.new", title="WOULD YOU LET IT?")]
        shots += [S("outro.1", 1830, 1930, "follow", "desk", accounts=cards, title="FOLLOW + SUBSCRIBE")]
        shots[-1]["acts"] = [{"act": x} for x in ("tap", "tap", "tap", "mark")]
        shots += [S("outro.2", 1930, 1966, "clip", "toy.a", **{"from": 0.8})]
        block = {"id": "S1", "from": 0, "to": 1966, "line": "en/thanks", "says": "Thank you."}
        plan = {"frames": 1966, "shots": shots, "moments": [block], "cards": []}
        change(shots, plan)
        folder = os.path.join(os.environ["NEWS_WORK"], "w1", "data", "toy")
        story = os.path.join(os.environ["NEWS_WORK"], "days", "2026-01-31", "toy")
        books = os.path.join(os.environ["NEWS_WORK"], "films.json")
        lib.write_json(books, {"toy": {"name": "toy", "date": "2026-01-31", "home": "w1"}})
        real = {"real": {"is": "clip", "frames": 300, "fps": 30}}
        names = {s["plate"] for s in shots}
        lib.write_json(folder + "/../photos.json", {"plates": {x: real for x in names}})
        lib.write_json(folder + "/en/plan.json", plan)
        said = "Your kitchen days are over! Ada Example's robot has already washed four hundred plates! Would you let it near yours?"
        words = [{"text": w, "start": 0.2 + 0.32 * n, "end": 0.5 + 0.32 * n} for n, w in enumerate(said.split())]
        lib.write_json(
            folder + "/en/words.json", {"words": words, "scenes": [{"id": "wow", "cues": {"a": 6, "b": 60}}]}
        )
        lib.write_json(story + "/story.json", {"scenes": []})
        faces = [{"from": "wow.a", "to": "wow.b", "limit": True}, {"nocondition": "it is true as it stands"}]
        lib.write_json(story + "/faces.json", faces)
        piece = lambda x: {"id": x.split(".")[1], "kind": "clip", "file": f"material/{x}/clip.mp4", "from": 0}
        lib.write_json(story + "/material.json", [piece(x) for x in names if "." in x])
        with unittest.mock.patch.dict(where.CONFIG, {"accounts": cards}):
            lines, rows = finish_measure.measure(lib.the_film("toy", "en"))
        self.assertEqual(len(rows), len(shots) + 2)
        return [x for x in lines if x.startswith("LOOK")]

    def test_a_good_film_has_only_its_effects_missing(self):
        self.assertEqual(self.film(), ["LOOK: no effects are laid in yet"])

    def slow(self, more=lambda shots, plan: None, mix=(18.1, 10.2, [0, 60]), old=False):
        """The same film in the way of today: calm pictures, the presenter on 40 percent of the screen, its mix measured.
        old: begun before that, with the older mix."""

        def change(shots, plan):
            plan.update(form="reel", upper=60)
            for s in [s for s in shots if s["scene"] == "story"][1::2]:
                shots[shots.index(s) - 1]["to"] = s["to"]
                shots.remove(s)
            more(shots, plan)

        folder = os.path.join(os.environ["NEWS_WORK"], "w1", "data", "toy", "en")
        lead = {"median": mix[0], "lowest5percent": mix[1]}
        lib.write_json(
            folder + "/mix.json", {"report": {"voiceLeadDb": lead}, "sounds": [{"frame": x} for x in mix[2]]}
        )
        try:
            return self.film(more if old else change)
        finally:
            os.remove(folder + "/mix.json")

    def test_a_calm_film(self):
        long = lambda s, n: s.update(to=s["from"] + n)
        # story.1 has 160 pictures: over 5 seconds for a video, fine for an effect
        said = self.slow()
        self.assertEqual(len([x for x in said if x.startswith("LOOK: over 5 s (an effect 7): story.1 5.3 s")]), 1, said)
        self.assertFalse([x for x in said if "places in" in x or "too loud" in x or "two sounds" in x])

        def faults(shots, plan):
            by = {s["id"]: s for s in shots}
            by["story.1"].update(plate="toy.vfx-one-en", extra={"label": "Real photo, our effects"})
            by["story.3"].update(use="post", plate="toy.q")
            by["story.5"].update(use="post", plate="toy.r")
            long(by["wow.2"], 50)

        said = "\n".join(self.slow(faults, (12.0, 4.5, [0, 20])))
        self.assertNotIn("story.1 5.3 s", said)
        for part in (
            "under 2 s: wow.2 1.7 s",
            "story.3 and story.5 are two pages in a row",
            "45 to 60 seconds of effects",
            "too loud: the voice stands 12 dB over",
            "two sounds within 0.95 s, at 0.7 s",
        ):
            self.assertIn(part, said)

    def test_an_older_film_is_not_held_to_the_new_mix(self):
        self.assertEqual(self.slow(mix=(10.4, 5.1, [0, 20]), old=True), ["LOOK: no effects are laid in yet"])

    def test_faults(self):
        def change(shots, plan):
            shots[0]["extra"]["title"] = "WILL YOUR KITCHEN DAYS END SOON?"
            shots[2]["use"] = "clip"
            shots[5]["extra"]["from"] = 9
            shots[6]["extra"]["label"] = "Our drawing"
            shots[-3]["plate"] = "toy.b"
            shots[-3]["extra"]["title"] = "Which topic next?"
            shots.pop()

        said = "\n".join(self.film(change))
        for part in (
            "more than 5 words",
            "has to tell",
            "no real post",
            "runs out and stands still",
            "whatif.1, after the question, was seen before: wow.2",
            "older ending (the next topic)",
            "the loop is missing",
        ):
            self.assertIn(part, said)


class Calling(unittest.TestCase):
    def test_every_tool_explains_itself(self):
        for name in sorted(os.listdir(HERE)):
            if name.startswith("finish_") and name.endswith(".py") and name not in ("finish_lib.py", "finish_test.py"):
                r = subprocess.run([sys.executable, os.path.join(HERE, name), "--help"], capture_output=True, text=True)
                self.assertEqual(r.returncode, 0, name + r.stderr)
                self.assertTrue(r.stdout.startswith(name), name)
                r = subprocess.run(
                    [sys.executable, os.path.join(HERE, name), "no-film", "en"], capture_output=True, text=True
                )
                self.assertNotIn("Traceback", r.stderr, name)
                self.assertNotEqual(r.returncode, 0, name)


def tearDownModule():
    shutil.rmtree(TMP, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
