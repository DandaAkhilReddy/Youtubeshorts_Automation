"""python test_sounds.py   the 28 recorded sounds: from whom they are, a licence that is not CC0, a file that changed, archives, and the mix
with and without them. No network: pages and packs are made up here."""

import contextlib
import hashlib
import io
import json
import os
import re
import shutil
import sys
import tempfile
import unittest
import zipfile
from unittest import mock

import numpy as np
from scipy.io import wavfile

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.environ["NEWS_WORK"] = tempfile.mkdtemp(prefix="news-sounds-")  # never the sounds of your own films
sys.path[:0] = [HERE, os.path.join(HERE, "..")]
import fetch  # noqa: E402
import layers  # noqa: E402
import mix  # noqa: E402
import recipes  # noqa: E402
import recorded  # noqa: E402

PAGE = (
    '<div class="field field-name-field-art-licenses">{}</div><div class="field field-name-collect">Collections</div>'
)
CC0, BY = "<div class='license-name'>CC0</div>", "<div class='license-name'>CC-BY 3.0</div>"
ADDRESS = "https://opengameart.org/sites/default/files/plates.zip"


def quietly(call, *args):
    with contextlib.redirect_stdout(io.StringIO()) as said:
        result = call(*args)
    return result, said.getvalue()


def a_zip():
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as z:
        z.writestr("Plates/clink.wav", b"a clink")
        z.writestr("Plates/__MACOSX/other.wav", b"something else")
        z.writestr("../outside.wav", b"never")
    return data.getvalue()


def pack(data):
    file = dict(address=ADDRESS, bytes=len(data), sha256=hashlib.sha256(data).hexdigest(), take={"clink": "clink.wav"})
    return dict(page="https://opengameart.org/content/plates", author="Your Name", licence="CC0", files=[file])


class Packs(unittest.TestCase):
    def test_only_the_public_domain_and_everybody_is_named(self):
        with open(os.path.join(HERE, "CREDITS.md"), encoding="utf-8") as f:
            credits = f.read()
        names = []
        for name, p in fetch.packs().items():
            self.assertEqual(p["licence"], "CC0", name)
            self.assertTrue(p["page"].startswith("https://opengameart.org/content/"), name)
            self.assertIn(f"| {p['author']} | {p['page']} |", credits)
            for file in p["files"]:
                self.assertRegex(file["sha256"], "^[0-9a-f]{64}$")
                names += [file["take"]] if isinstance(file["take"], str) else file["take"]
        self.assertEqual(len(names), len(set(names)))
        # every recording that a recipe asks for is in a pack, and none is fetched for nothing
        with open(os.path.join(HERE, "recipes.py"), encoding="utf-8") as f:
            asked = set(re.findall(r'"([a-z0-9_]+)"', f.read()))
        self.assertEqual([n for n in names if n not in asked], [])

    def test_every_sound_has_a_name_a_recipe_and_a_stand_in(self):
        with open(os.path.join(HERE, "..", "names.json"), encoding="utf-8") as f:
            said = [k for k, v in json.load(f).items() if v.startswith("RECORDED")]
        self.assertEqual(said, list(recipes.SOUNDS))
        self.assertEqual(said, list(recorded.STAND_IN))
        self.assertEqual(len(said), 28)

    def test_the_licence_is_read_on_the_page(self):
        self.assertEqual(fetch.licences(PAGE.format(CC0)), ["CC0"])
        self.assertEqual(fetch.licences(PAGE.format(BY + CC0)), ["CC-BY 3.0", "CC0"])
        self.assertEqual(fetch.licences("<p>CC0 is written somewhere</p>"), [])

    def test_a_pack_is_taken_once_and_only_as_it_was_known(self):
        data = a_zip()
        asked = []

        def load(answer, file=data):
            def get(address):
                asked.append(address)
                return answer.encode() if "/content/" in address else file

            return get

        with mock.patch.object(fetch.time, "sleep"):
            for page in (BY, CC0 + BY, ""):
                with mock.patch.object(fetch, "load", load(PAGE.format(page))):
                    with self.assertRaisesRegex(fetch.Fault, "not taken"):
                        fetch.fetch("plates", pack(data))
            self.assertNotIn(ADDRESS, asked, "nothing is fetched before the licence is known")
            with mock.patch.object(fetch, "load", load(PAGE.format(CC0), data + b"!")):
                with self.assertRaisesRegex(fetch.Fault, "another file now"):
                    fetch.fetch("plates", pack(data))
            self.assertFalse(os.path.exists(fetch.home("plates", pack(data)["files"][0])))
            with mock.patch.object(fetch, "load", load(PAGE.format(CC0))):
                self.assertIn("fetched", fetch.fetch("plates", pack(data)))
            asked.clear()
            with mock.patch.object(fetch, "load", load("")):
                self.assertEqual(fetch.fetch("plates", pack(data)), "is here")
            self.assertEqual(asked, [])

    def test_no_other_place_is_asked(self):
        for address in ("https://example.com/plates.zip", "https://opengameart.org.example.com/x", "file:///etc/hosts"):
            with self.assertRaises(fetch.Fault):
                fetch.load(address)

    def test_an_archive_gives_only_what_is_asked_for(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, "plates.zip")
            with open(path, "wb") as f:
                f.write(a_zip())
            inside = os.path.join(folder, "in")
            os.mkdir(inside)
            got = fetch.unpack(path, ["clink.wav", "gone.wav"], inside)
            self.assertEqual(list(got), ["clink.wav"])
            self.assertEqual(os.listdir(inside), [os.path.basename(got["clink.wav"])])
            self.assertEqual(sorted(os.listdir(folder)), ["in", "plates.zip"])


class Sounds(unittest.TestCase):
    """The whole way with recordings that are made up: noise with a blow at its beginning."""

    @classmethod
    def setUpClass(cls):
        class Made(fetch.Recordings):
            def __call__(self, name):
                if self.of[name][0] == "impact":
                    raise fetch.Fault("impact: not fetched")
                self.used.append(name)
                r = np.random.default_rng(len(name))
                t = np.arange(4 * layers.SR)[:, None] / layers.SR
                return r.standard_normal((len(t), 2)) * (0.1 + np.exp(-t / 0.4))

        wanted = ("swish", "door_knock", "stone_hit", "riser_big")
        less = {k: v for k, v in recipes.SOUNDS.items() if k in wanted}
        with mock.patch.object(fetch, "Recordings", Made), mock.patch.object(recipes, "SOUNDS", less):
            cls.code, cls.said = quietly(fetch.make)
        recorded._known = None

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(WORK, ignore_errors=True)

    def test_a_pack_that_is_gone_leaves_only_its_sounds_out(self):
        self.assertEqual(self.code, 1)
        self.assertIn("LEFT OUT stone_hit: impact: not fetched", self.said)
        self.assertEqual(list(recorded.samples()), ["riser_big", "door_knock", "swish"])

    def test_what_is_written(self):
        for name, e in recorded.samples().items():
            self.assertEqual(e["licence"], "CC0 1.0 (public domain)")
            self.assertTrue(e["author"] and e["address"] and e["recordings"], name)
            sr, x = wavfile.read(os.path.join(recorded.FOLDER, e["file"]))
            self.assertEqual((sr, x.dtype, x.ndim), (48000, np.int16, 2))
            self.assertLessEqual(np.abs(x.astype(int)).max(), 32768 * 10 ** (-3 / 20))
            self.assertTrue(0 <= e["anchor"] < len(x) / sr, name)
        self.assertEqual(len(recorded.samples()["swish"]["more"]), 1)
        self.assertGreater(recorded.samples()["riser_big"]["anchor"], 1)

    def test_heard_again_it_is_another_take_and_until_ends_it(self):
        first, how, anchor = recorded.recording("swish", 0)
        self.assertEqual(how, {"bus": "move", "room": -20, "hall": None})
        self.assertFalse(np.array_equal(first, recorded.recording("swish", 1)[0]))
        self.assertNotEqual(len(first), len(recorded.recording("swish", 2)[0]))
        self.assertTrue(np.array_equal(first, recorded.recording("swish", 0)[0]))
        short, _, _ = recorded.recording("door_knock", 0, 0.1)
        self.assertEqual(len(short), mix.ns(recorded.samples()["door_knock"]["anchor"] + 0.1))

    def test_a_file_that_was_changed_is_named(self):
        e = recorded.samples()["door_knock"]
        with self.assertRaisesRegex(SystemExit, "sounds make"):
            recorded._load({**e, "sum": "0" * 64})
        with self.assertRaisesRegex(SystemExit, "is not there"):
            recorded._load({**e, "file": "gone.wav"})

    def plan(self, *names):
        sounds = [dict(frame=60, sound=n, db=-12, shot=f"a.{k}", why="") for k, n in enumerate(names)]
        return dict(frames=150, rooms=[dict(room="desk", **{"from": 0, "to": 150})], sounds=sounds)

    def test_the_mix_puts_the_loudest_moment_on_the_picture(self):
        for name in ("riser_big", "door_knock"):
            desk, log = mix.lay(self.plan(name), 150 * 1600)
            self.assertTrue(log[0]["recorded"])
            self.assertEqual(desk.lent, {})
            x = np.abs(desk.bus[recorded.samples()[name]["bus"]]).max(axis=1)
            self.assertAlmostEqual(np.flatnonzero(x > 0)[0] / 48000, 2 - recorded.samples()[name]["anchor"], delta=0.01)

    def test_without_them_a_calculated_sound_stands_in(self):
        with mock.patch.object(recorded, "_known", {}):
            desk, log = mix.lay(self.plan("riser_big", "thunder", "pop"), 150 * 1600)
            _, said = quietly(mix.names)
        self.assertEqual(desk.lent, {"riser_big": "riser", "thunder": "impact"})
        self.assertEqual([e.get("standIn") for e in log], ["riser", "impact", None])
        self.assertIn("sounds can be played", said)
        # it rises for 1.5 s and ends on the picture
        x = np.abs(desk.bus["move"]).max(axis=1)
        self.assertAlmostEqual(np.flatnonzero(x > 0)[0] / 48000, 0.5, delta=0.05)


if __name__ == "__main__":
    unittest.main()
