"""Can the small lines be read? Made-up pictures and a made-up film in a folder of their own, no network."""

import json
import os
import shutil
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_film  # noqa: E402  first: it makes the folder that the programs work in
import fx  # noqa: E402
import reading  # noqa: E402
import run  # noqa: E402

np = reading.np
SIZE = (1080, 1214)


def tearDownModule():
    shutil.rmtree(test_film.HOME, ignore_errors=True)


def lines(**stretches):
    """{line: {picture: strength}}: full light from a to b, with a fade of 10 pictures on both sides."""
    o = {}
    for name, (a, b) in stretches.items():
        o[name] = {str(f): 220 * max(0, min(1, (f - a + 10) / 10, (b + 10 - f) / 10)) for f in range(a - 9, b + 10)}
    return o


class Strength(unittest.TestCase):
    """What the painter measures in a finished picture."""

    def setUp(self):
        fx.SEEN.clear()
        self.wall = np.full((SIZE[1], SIZE[0], 3), 0.05, np.float32)
        self.layer = fx.small('no answer until 30 December', 36)[0]

    def seen(self, x):
        """The strength of the last line that was put on the screen, in the picture x."""
        text, *at = fx.SEEN[-1]
        return text, reading.strength(fx.finish(x, 0, 0.65), *at)

    def test_a_line_in_full_light_is_strong_and_a_fading_one_weak(self):
        text, full = self.seen(fx.put(self.wall, self.layer, 90, 700))
        self.assertEqual(text, 'no answer until 30 December')
        self.assertGreater(full, 150)
        weak = self.seen(fx.put(self.wall, self.layer, 90, 700, 0.1))[1]
        self.assertGreater(weak, 10)
        self.assertLess(weak, reading.FULL * full)

    def test_a_line_that_is_covered_is_not_seen(self):
        x = fx.put(self.wall, self.layer, 90, 700)
        x[600:900] = 0.05
        self.assertLess(self.seen(x)[1], 5)

    def test_dark_letters_on_a_light_page(self):
        layer = fx.small('page of the ministry', 36, (30, 30, 30), shadow=0)[0]
        self.assertGreater(self.seen(fx.put(np.full_like(self.wall, 0.8), layer, 90.4, 700.7))[1], 100)

    def test_only_what_stands_on_the_screen_is_a_line(self):
        fx.strap('YOUR NAME', 'runs Example Robotics')  # its two lines are parts of a sign
        fx.place(fx.small('x', 30)[0].copy(), SIZE, 0, 0)  # a copy is another picture
        self.assertEqual(fx.SEEN, [])


class Stretches(unittest.TestCase):
    """How long is long enough?"""

    def test_the_longest_stretch_in_full_light_counts(self):
        found = {text: (a, b) for text, a, b in reading.stretches(lines(short=(91, 94), long=(60, 110)), 170)}
        self.assertEqual(found, {'short': (90, 95), 'long': (59, 111)})  # 90 percent of the light is full light

    def test_too_short_is_said(self):
        rows, short = reading.said(lines(short=(91, 94), long=(60, 110)), 170, 'proof te')
        self.assertEqual(short, 1)
        self.assertIn('proof te "short": in full light on pictures 90 to 95, that is 6: TOO SHORT TO READ', rows[0])
        self.assertTrue(rows[1].endswith('that is 53: right'))

    def test_a_line_at_the_edge_of_the_shot_is_asked_about(self):
        rows, short = reading.said({'on': {str(f): 220 for f in range(150, 170)}}, 170, 'proof te')
        self.assertEqual(short, 0)
        self.assertIn('does it stand in the neighbour too?', rows[0])

    def test_a_line_that_is_never_seen_is_not_judged(self):
        self.assertEqual(reading.said({'under a stone': {str(f): 8 for f in range(170)}}, 170, 'proof te'), ([], 0))

    def test_pictures_that_were_kept_keep_their_numbers(self):
        folder = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, folder)
        path = os.path.join(folder, 'proof-te.read.json')
        with open(path, 'w', encoding='utf-8') as f:
            json.dump({'a': {'0': 200, '1': 200, '2': 200}, 'b': {'2': 90, '9': 90}}, f)
        for n, new in ((1, {}), (2, {'c': 100})):  # only these two were painted again
            with open(os.path.join(folder, f'{n:04d}.read'), 'w', encoding='utf-8') as f:
                json.dump(new, f)
        self.assertEqual(reading.gather(folder, path, 5), {'a': {'0': 200}, 'c': {'2': 100}})
        self.assertEqual(reading.read(path), {'a': {'0': 200}, 'c': {'2': 100}})


class Drawn(test_film.Toy):
    """The whole way: a film whose effect shows a line for a moment, and another one for all of it."""

    NAME = 'lines'
    TEXT = """import fx, numpy as np
def picture(f, T):
    x = np.full((T.size[1], T.size[0], 3), .05, np.float32)
    x = fx.put(x, T.cache('on', lambda: fx.small('all the time', 36)[0]), 90, 300)
    return fx.put(x, T.cache('date', lambda: fx.small('until 30 December', 36)[0]), 90, 700, 1.0 if 12 <= f < 18 else 0.0)
"""

    def test_draw_and_read_say_which_line_is_too_short(self):
        said = test_film.quiet(run.main, ['draw', 'lines', 'bar', 'en', '--again'])[1]
        self.assertIn('bar en "until 30 December": in full light on pictures 12 to 17, that is 6: TOO SHORT', said)
        self.assertIn('bar en "all the time": in full light on pictures 0 to 39', said)
        code, again = test_film.quiet(run.main, ['read', 'lines'])
        self.assertEqual(code, 1)
        self.assertIn('TOO SHORT TO READ', again)
        self.assertEqual(test_film.quiet(run.main, ['read', 'lines', 'te']), (0, ''))

    def test_a_piece_from_before_is_not_called_right(self):
        path = self.film.piece('bar', 'en') + '.read.json'
        os.rename(path, path + '.away')
        try:
            code, said = test_film.quiet(run.main, ['read', 'lines'])
        finally:
            os.rename(path + '.away', path)
        self.assertEqual(code, 0)
        self.assertIn('drawn before this was measured', said)


if __name__ == '__main__':
    unittest.main()
