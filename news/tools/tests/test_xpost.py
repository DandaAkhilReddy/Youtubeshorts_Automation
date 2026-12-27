"""Posts of X: which address is one, and how a video is cut into pieces. No network."""

import os
import shutil
import subprocess
import unittest

import made_up
import xpost


class Addresses(unittest.TestCase):
    def test_a_post(self):
        for text in (
            "https://x.com/someone/status/123?s=20",
            "twitter.com/someone/status/123/video/1",
            "<https://x.com/someone/status/123>",
        ):
            self.assertEqual(xpost.which(text), ("123", "someone"))
        self.assertEqual(xpost.which("https://x.com/i/status/123"), ("123", None))

    def test_what_is_no_post(self):
        for text, word in (
            ("https://x.com/someone", "a profile"),
            ("https://x.com/search?q=robot", "a search"),
            ("https://example.com/status/1", "not an address of X"),
        ):
            with self.assertRaises(xpost.Stop) as e:
                xpost.which(text)
            self.assertIn(word, str(e.exception))
            self.assertEqual(e.exception.code, 3)


@unittest.skipUnless(shutil.which("ffmpeg"), "needs ffmpeg")
class Video(unittest.TestCase):
    def test_lively_pieces_without_black_and_standing_pictures(self):
        f = os.path.join(made_up.WORK, "video.mp4")
        # 2 s black, 4 s that move, 3 s that stand still
        graph = "color=black:s=320x180:r=25:d=2[a];testsrc2=s=320x180:r=25:d=4[b];color=gray:s=320x180:r=25:d=3[c];[a][b][c]concat=n=3"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-filter_complex", graph, "-pix_fmt", "yuv420p", f], check=True)
        good = xpost.cuts(f, 9.0)
        self.assertTrue(good)
        for x in good:
            self.assertTrue(1.9 <= x["from"] and x["to"] <= 6.2 and 1.4 <= x["to"] - x["from"] <= 3.01, x)
        out = os.path.join(made_up.WORK, "sheet.jpg")
        self.assertIsNone(xpost.sheet(f, [320, 180], 9.0, good, out))
        self.assertGreater(os.path.getsize(out), 5000)


if __name__ == "__main__":
    unittest.main()
