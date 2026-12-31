"""How calm a film is: a slow push, a film that stands, one that flashes. Needs ffmpeg; no network."""

import os
import shutil
import subprocess
import unittest

import made_up  # first: it says where the other modules lie

import motion


@unittest.skipUnless(shutil.which("ffmpeg"), "needs ffmpeg")
class Calm(unittest.TestCase):
    def measure(self, name, graph):
        """108 x 192, 3 seconds; what moves lies in the upper 60 percent unless the graph says otherwise."""
        file = os.path.join(made_up.WORK, name + ".mp4")
        more = ["-frames:v", "90", "-pix_fmt", "yuv420p", file]
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-filter_complex", graph, *more], check=True)
        return motion.judge(motion.changes(file))

    def test_calm_and_hectic(self):
        calm, n, places = self.measure("still", "color=c=0x406080:s=108x192:r=30")
        self.assertEqual((calm, n["jumps"], places), (True, 0, []))
        self.assertGreater(n["calm"], 99)
        # black and white in turn, every second picture
        flash = "color=c=black:s=108x192:r=30,geq=lum='if(mod(floor(N/2),2),235,16)':cb=128:cr=128"
        calm, n, places = self.measure("flash", flash)
        self.assertFalse(calm)
        self.assertGreater(n["jumps"], 40)
        self.assertEqual(len(places), 1)

    def test_only_the_part_of_the_story_counts(self):
        below = "color=c=black:s=108x192:r=30,geq=lum='if(gt(Y,120)*mod(floor(N/2),2),235,16)':cb=128:cr=128"
        calm, n, _ = self.measure("below", below)
        self.assertEqual((calm, n["jumps"]), (True, 0))


if __name__ == "__main__":
    unittest.main()
