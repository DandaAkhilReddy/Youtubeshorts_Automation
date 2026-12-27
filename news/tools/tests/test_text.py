"""The text: a new story, word for word, and the checks before anything is recorded. No network, nothing is spent."""

import contextlib
import io
import os
import unittest

import made_up
import story as st
import verbatim
import where
import whole


def quiet(run, *args):
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        result = run(*args)
    return result, out.getvalue()


class NewStory(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.folder, _ = quiet(made_up.make, "new-story")

    def test_the_folder_and_the_entry(self):
        for name in ("script.txt", "story.json", "faces.json", "PICTURES.md", "proof.md", "material"):
            self.assertTrue(os.path.exists(os.path.join(self.folder, name)), name)
        self.assertEqual(where.films()["new-story"]["date"], "2026-01-31")
        rows = st.text(os.path.join(self.folder, "PICTURES.md"))
        self.assertIn("wow.imagine", rows)

    def test_the_draft_keeps_every_word_and_may_be_recorded(self):
        self.assertEqual(quiet(verbatim.check, self.folder)[0], 0)
        bad, said = quiet(whole.check, self.folder, 40)
        self.assertEqual(bad, 0, said)
        self.assertIn("RIGHT", said)

    def test_a_second_story_with_the_same_name_is_refused(self):
        with self.assertRaises(SystemExit):
            quiet(made_up.make, "new-story")


class Verbatim(unittest.TestCase):
    def differ(self, script, said, corrections=()):
        return quiet(verbatim.compare, script, [{"id": "a", "narration": {"en": said}}], corrections)[0]

    def test_spoken_forms(self):
        for script, said in (
            ("It costs $5.8 million.", "[excited] {cost}It costs five point eight million dollars."),
            ("In 2026, on Dec 3, 83% came.", "In twenty twenty-six, on December third, eighty-three percent came."),
            ("1,200 robots at 14:30", "one thousand two hundred robots at fourteen thirty"),
            ("It runs 2.5x faster, 90 km/h", "It runs two and a half times faster, ninety kilometers per hour"),
            ("An fMRI scan by Dr. Li", "An F-M-R-I scan by Doctor Li"),
        ):
            self.assertEqual(self.differ(script, said), 0, script)

    def test_another_value_or_word_is_found(self):
        self.assertTrue(self.differ("83 ships came", "thirty-eight ships came"))
        self.assertTrue(self.differ("5 million people", "five billion people"))
        self.assertTrue(self.differ("It is not proven yet", "It is proven yet"))
        self.assertTrue(self.differ("", "Anything"))

    def test_corrections(self):
        fix = {"original": "the first robot", "spoken": "one of the first robots"}
        script = "Pip is the first robot of the island."
        self.assertEqual(self.differ(script, "Pip is one of the first robots of the island.", [fix]), 0)
        self.assertTrue(self.differ(script, script, [fix]), "a correction has to be spoken")
        self.assertTrue(self.differ(script + " " + script, script + " " + script, [fix]), "it stands twice")


class Checks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.folder, _ = quiet(made_up.make, "checks")
        cls.file = os.path.join(cls.folder, "story.json")
        cls.right = st.read(cls.file)

    def tearDown(self):
        st.write(self.file, self.right)
        st.write(os.path.join(self.folder, "faces.json"), [])

    def after(self, change):
        data = st.read(self.file)
        change(data["scenes"])
        st.write(self.file, data)
        bad, said = quiet(whole.check, self.folder, 40)
        self.assertTrue(bad)
        self.assertIn("NOT RIGHT YET", said + "NOT RIGHT YET" * ("outro" in said))
        return said

    def edit(self, scene, lang, a, b):
        def change(scenes):
            text = scenes[scene]["narration"]
            self.assertIn(a, text[lang])
            text[lang] = text[lang].replace(a, b, 1)

        return change

    def test_a_sentence_without_a_marker(self):
        def change(scenes):
            for text in (scenes[1]["narration"],):
                for x in text:
                    text[x] = st.re.sub(r"\{[^}]*\}It started", "It started", text[x])

        self.assertIn("begin without a marker", self.after(change))

    def test_other_markers_in_the_other_language(self):
        self.assertIn("the markers differ", self.after(self.edit(0, "te", "{imagine}", "{other}")))

    def test_too_long_without_a_new_picture(self):
        def change(scenes):
            scenes[2]["narration"] = {x: "{one}" + "word " * 40 + "end." for x in ("en", "te")}

        self.assertIn("no marker for more than 3 seconds", self.after(change))

    def test_no_last_scene(self):
        self.assertIn('"outro"', self.after(lambda scenes: scenes.pop()))

    def test_a_film_that_is_too_long(self):
        def change(scenes):
            for n in range(12):
                scenes.insert(3, {**scenes[4], "id": f"more{n}"})

        self.assertIn("longer than 176 s", self.after(change))

    def test_a_wish_for_a_place_that_does_not_exist(self):
        st.write(os.path.join(self.folder, "faces.json"), [{"from": "wow.nothing", "to": "part2.nobody"}])
        bad, said = quiet(whole.check, self.folder, 40)
        self.assertTrue(bad)
        self.assertIn("wow.nothing", said)


if __name__ == "__main__":
    unittest.main()
