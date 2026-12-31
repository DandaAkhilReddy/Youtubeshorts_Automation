"""Timing, closing, judging and the voice for the model's ear, with made-up measures. No network, no model."""

import shutil
import tempfile
import unittest

import made_up
import numpy as np

import common as C
import earvoice as E
import lipclose
import lipjudge
import mouth
import setlate
import sync as S


def measure(early, n=60, shut=True):
    """A made-up measure: the pictures are exactly the sound that comes "early" ms later. A b is heard at 1.0 s."""
    r = np.random.default_rng(3)
    steps = r.normal(0, 1, (2 * n + 60, 32)).astype(np.float32)
    a = np.stack([np.interp(np.arange(len(steps)) + 0.0, np.arange(len(steps)), steps[:, j]) for j in range(32)], 1)
    at = 20 + 2 * np.arange(n - 4) + early / 20
    v = np.stack([np.interp(at, np.arange(len(a)), a[:, j]) for j in range(32)], 1).astype(np.float32)
    m = np.full((n, 4), 0.2, np.float32)
    if shut:
        m[round((1.0 - early / 1000) * 25), 0] = 0.01
    loud = np.full(40 + 4 * n + 40, 70, np.float32)
    loud[136:142] = 40  # the short dip of the b, 0.96 to 1.02 s
    box = np.tile([540, 300, 150], (n, 1)).astype(np.float64)
    say, when, sure = np.array(['a', 'b']), np.float32([0.6, 1.0]), np.float32([0.9, 0.9])
    return dict(v=v, a=a, a4=a[20::2], box=box, m=m, say=say, when=when, sure=sure, loud=loud)


class Timing(unittest.TestCase):
    def test_how_early(self):
        for ms in (0, 40, 80, 120):
            self.assertAlmostEqual(S.fit(measure(ms))[0], ms, delta=4)

    def test_correction(self):
        self.assertEqual(setlate.correction(78, 6), -1.5)  # the usual clip: 1.5 pictures, and 18 ms of the film's own
        self.assertEqual(setlate.correction(100, 6), -2.0)
        self.assertEqual(setlate.correction(78, 2), C.LATE)  # not sure
        self.assertEqual(setlate.correction(300, 9), C.LATE)  # cannot be

    def test_verdict(self):
        G = C.read_json(lipjudge.SHIPPED)['limits']
        good = {'conf': 7, 'dist': 7.5, 'lips_first_ms': 3, 'close': [['m', 1, 0.02]], 'weak': []}
        self.assertEqual(lipjudge.verdict(good, G)[0], 'LIKE REAL')
        self.assertEqual(lipjudge.verdict({**good, 'dist': 8.7}, G)[0], 'GOOD')
        self.assertEqual(lipjudge.verdict({**good, 'close': [['m', 1, 0.2]]}, G)[0], 'NOT GOOD ENOUGH')
        self.assertIn('80 ms too early', lipjudge.verdict({**good, 'lips_first_ms': 80}, G)[1][0])

    def test_numbers(self):
        r = lipjudge.numbers(measure(80), late=-1.5)
        self.assertLess(abs(r['lips_first_ms']), 8)
        self.assertEqual(len(r['close']), 1)
        self.assertLess(r['close'][0][2], 0.02)

    def test_sound_features(self):
        self.assertEqual(S.mfcc(np.zeros(16000)).shape, (99, 13))


class Film(unittest.TestCase):
    """Sixty up, forty the presenter: they come up from below, and the measure goes with them."""

    def faces_that_move(self, tops):
        real, S.faces = S.faces, lambda img, long: np.array([[300.0, tops[int(img[0, 0, 0])], 500.0, tops[int(img[0, 0, 0])] + 240, 0.99]])
        self.addCleanup(setattr, S, 'faces', real)
        f = np.zeros((len(tops), 4, 4, 3), np.uint8)
        f[:, 0, 0, 0] = np.arange(len(tops))
        return f

    def test_the_crop_follows_the_rise(self):
        lift = [round(760 * max(0, 1 - (i * 1.2 + 4) / 12) ** 5) for i in range(60)]  # Layouts.tsx: Person, from picture 3 on
        f = self.faces_that_move([200 + v for v in lift])
        still = np.abs(S.boxes(f)[:, 1] - (np.array(lift) + 320)).max()
        self.assertGreater(still, 40)  # looked at every 24th picture: far beside the mouth
        with_them = np.abs(S.boxes(f, moves=(10, 6))[:, 1] - (np.array(lift) + 320)).max()
        self.assertLess(with_them, 1)

    def test_what_is_measured(self):
        moments = [
            dict(id='S1', **{'from': 0, 'to': 150}, sink=True),
            dict(id='S2', **{'from': 300, 'to': 420}, rise=True, sink=True),
        ]
        d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, d)
        C.write_json(f'{d}/plan.json', dict(upper=60, frames=600, moments=moments))
        real, S.probe = S.probe, lambda film: (2160, 3840)
        self.addCleanup(setattr, S, 'probe', real)
        one, two = lipjudge.moments('film.mp4', f'{d}/plan.json')
        self.assertEqual((one[1] * 30, round(one[2] * 30), one[4]), (0, 147, (0, 6)))
        self.assertEqual((round(two[1] * 30), round(two[2] * 30), two[4]), (303, 114, (10, 6)))
        self.assertEqual(two[3], [408, 2200, 1344, 1624])  # nothing of the story's picture above them

    def test_the_voice_track_has_to_lie_under_the_film(self):
        r = np.random.default_rng(5)
        voice = (np.convolve(r.normal(0, 1, S.SR * 6), np.ones(4) / 4, 'same') * 3000).astype(np.int16)
        boom = (np.sin(np.arange(len(voice)) * 2 * np.pi * 60 / S.SR) * 9000).astype(np.int16)  # an effect under the voice
        late = np.concatenate([np.zeros(S.SR // 10, np.int16), voice])[: len(voice)]
        real, S.sound = S.sound, {'voice': voice, 'film': voice + boom, 'late': late}.get
        self.addCleanup(setattr, S, 'sound', real)
        ms, alike = S.same_clock('film', 'voice')
        self.assertAlmostEqual(ms, 0, delta=1)
        self.assertGreater(alike, 0.9)
        self.assertAlmostEqual(S.same_clock('late', 'voice')[0], 100, delta=1)


class Closing(unittest.TestCase):
    def test_which_sound(self):
        self.assertEqual(lipclose.missed(measure(80))[0], [])
        # half open, 0.03: real videos have that too, but in the smaller picture of the film it is seen
        half = measure(80)
        half['m'][half['m'] == np.float32(0.01)] = 0.03
        self.assertEqual(len(lipclose.missed(half)[0]), 1)
        found, own = lipclose.missed(measure(80, shut=False))
        self.assertAlmostEqual(own, 80, delta=4)
        ((p, t, opening, middle, _),) = found
        self.assertEqual((p, round(t, 2), round(opening, 1)), ('b', 1.0, 0.2))
        self.assertAlmostEqual(middle, 990, delta=20)  # in the dip of the loudness, not where the sound was heard
        self.assertEqual(lipclose.how(middle, found), 1)
        self.assertEqual(lipclose.how(middle + 200, found), 0)

    def face(self):
        """A drawn face: skin, a dark open mouth, and the points that belong to it."""
        P = np.zeros((478, 2), np.float32)
        P[468], P[473], P[33], P[263] = (240, 200), (360, 200), (215, 200), (385, 200)
        P[2], P[152], P[61], P[291] = (300, 280), (300, 430), (250, 330), (350, 330)
        x = np.linspace(250, 350, 11)
        lift = 14 * np.sin(np.linspace(0, np.pi, 11))
        P[C.UPPER_LIP], P[C.LOWER_LIP] = np.stack([x, 330 - lift], 1), np.stack([x, 330 + lift], 1)
        P[13], P[14] = (300, 316), (300, 344)
        im = np.full((600, 600, 3), 150, np.uint8)
        yy, xx = np.mgrid[0:600, 0:600]
        half = 14 * np.sin(np.clip((xx - 250) / 100, 0, 1) * np.pi)
        im[(np.abs(yy - 330) < half) & (xx > 250) & (xx < 350)] = 5
        return im, P

    def test_the_lips_meet(self):
        im, P = self.face()
        dark = lambda a: int((a[..., 0] < 60).sum())
        self.assertGreater(dark(im), 1500)
        self.assertLess(dark(lipclose.close(im, P, 1.0)), 0.05 * dark(im))
        half = dark(lipclose.close(im, P, 0.5))
        self.assertTrue(0.3 * dark(im) < half < 0.7 * dark(im), half)
        self.assertTrue(np.array_equal(lipclose.close(im, P, 1.0)[:150], im[:150]))  # eyes and brow are not touched

    def test_softer(self):
        im, P = self.face()
        new = mouth.closer(im, P, 14.0)  # 28 px open, the lower lip goes up by 14
        dark = (new[:, 300, 0] < 60).sum() / (im[:, 300, 0] < 60).sum()
        self.assertAlmostEqual(dark, 0.5, delta=0.12)
        self.assertTrue(np.array_equal(new[:150], im[:150]))


class Ear(unittest.TestCase):
    def test_strong(self):
        x, b = made_up.voice(2), made_up.voice(1, seed=5)
        y = E.strong(x, 1.0, 1.05, 1.1, b)
        self.assertEqual(len(y), len(x))
        self.assertTrue(np.array_equal(y[:48000], x[:48000]) and np.array_equal(y[52800:], x[52800:]))
        self.assertFalse(np.allclose(y[50400:52800], x[50400:52800]))
        with self.assertRaises(SystemExit):
            E.strong(x, 1.2, 1.05, 1.1, b)

    def test_word_over_word(self):
        x, c = made_up.voice(2), made_up.voice(2, seed=7)
        y = E.over(x, c, [0.5, 0.6, 0.8], [1.0, 1.2, 1.3])
        self.assertTrue(np.array_equal(y[:23000], x[:23000]) and np.allclose(y[39000:], x[39000:]))
        loud = lambda s: float(np.sqrt((s[24000:38400] ** 2).mean()))
        self.assertAlmostEqual(loud(y) / loud(x), 1, delta=0.35)

    def test_hum(self):
        t = np.arange(96000) / 48000
        x = 0.001 * np.random.default_rng(0).normal(0, 1, 96000)
        x[48000:52800] += 0.2 * np.sin(2 * np.pi * 150 * t[:4800])
        h = E.hum(x, 0.5, 1.5)
        self.assertAlmostEqual(len(h) / 48000, 0.1, delta=0.02)
        self.assertEqual(len(E.longer(h, 9600)), 9600)
        y = E.begin_closed(E.silence(made_up.voice(1)), h, 0.5)
        self.assertGreater(E.db(y[round(0.40 * 48000) : round(0.47 * 48000)]), -30)


def tearDownModule():
    shutil.rmtree(made_up.WORK, ignore_errors=True)


if __name__ == '__main__':
    unittest.main()
