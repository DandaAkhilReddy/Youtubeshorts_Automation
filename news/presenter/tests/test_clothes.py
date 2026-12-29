"""The colours of the clothes below the clip, with made-up pictures. No network, no model."""

import unittest

import made_up  # noqa: F401  (finds the programs of the presenter)
import numpy as np

import cutout


def dressed(jacket, shirt, height, left):
    """A dark jacket with a light shirt in its middle, a little noise like cloth."""
    r = np.random.default_rng(5)
    p = np.zeros((height, cutout.w0 + 2 * left, 3), np.float32) + np.float32(jacket)
    middle = left + cutout.w0 // 2
    p[:, middle - 90 : middle + 90] = shirt
    return np.clip(p + r.normal(0, 1.5, p.shape), 0, 255).astype(np.float32)


class Clothes(unittest.TestCase):
    def test_a_white_shirt_stays_white_beside_a_dark_jacket(self):
        low = dressed((37, 45, 68), (240, 238, 236), cutout.H + 60, cutout.PAD)
        clip = dressed((32, 43, 66), (241, 240, 237), cutout.h0, 0).astype(np.uint8)
        full = np.ones(low.shape[:2], np.float32)
        got = cutout.same_colours(low, full, clip, np.full(clip.shape[:2], 255, np.uint8))
        middle = cutout.PAD + cutout.w0 // 2
        shirt = np.median(got[900:1200, middle - 60 : middle + 60].reshape(-1, 3), 0)
        jacket = np.median(got[900:1200, cutout.PAD + 100 : cutout.PAD + 300].reshape(-1, 3), 0)
        self.assertLess(abs((shirt[2] - shirt[0]) - (237 - 241)), 3, shirt)  # one factor for all: 25 and more
        self.assertLess(np.abs(jacket - (32, 43, 66)).max(), 2, jacket)

    def test_nothing_in_common_is_said(self):
        low = dressed((37, 45, 68), (240, 238, 236), cutout.H + 60, cutout.PAD)
        clip = low[: cutout.h0, cutout.PAD : cutout.PAD + cutout.w0].astype(np.uint8)
        with self.assertRaises(SystemExit):
            cutout.same_colours(low, np.ones(low.shape[:2], np.float32), clip, np.zeros(clip.shape[:2], np.uint8))


if __name__ == '__main__':
    unittest.main()
