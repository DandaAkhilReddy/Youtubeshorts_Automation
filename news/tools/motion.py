"""motion.py: how calm is a finished film, or a finished effect? Free, some seconds a film.

  python3 news/tools/motion.py <film> <lang>             a finished film of yours
  python3 news/tools/motion.py <video.mp4> [...]         any video: a film, one piece, an effect

WHY. A film in which something new flies in every second leaves nobody the time to listen: the eye is busy, the voice becomes a
noise. On single stills this cannot be seen, and whoever made the film knows it by heart. So it is counted.

HOW. The picture is made 108 px wide and grey; of an upright film only the upper 60 percent count, the part of the story (below it the
presenter speaks). For every picture: by how much does it differ from the one before (0 to 255, the mean of all px)?
  change       the mean of the whole film; median: of the middle picture
  hard jumps   pictures that differ by more than 25: cuts, flashes, whips
  calm         percent of the time in which half a second changes by less than 2.5
It says CALM when the mean is under 7 and the median under 3.5. What we measured on one film of 78 seconds, made twice with the
same effects: the fast version 14.1 (median 8.6, 459 hard jumps, 8 percent calm), the slow one 6.3 (2.8, 86, 35 percent). Hard
jumps belong only to the cuts. A place that jumps for 5 pictures and more is named with its seconds: make it slower.

It is a question, not a grade: the sea or a crowd moves by itself. Needs ffmpeg and numpy."""

import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # also with "python3 -I"
import finish_lib as lib  # noqa: E402
import story as st  # noqa: E402
from finish_lib import FPS, Fault, main  # noqa: E402

WIDE = 108  # px of the small picture
JUMP, CALM = 25, 2.5
MEAN, MEDIAN = 7, 3.5
GAP, RUN = 6, 5  # jumps so close together are one place; a place of so many pictures is named


def changes(video):
    """How much every picture differs from the one before it."""
    import subprocess

    np = st.need_numpy()
    w, h = lib.size(video)
    high = round(WIDE * h / w)
    seen = round(high * 0.6) if high > 1.4 * WIDE else high
    # scaled first, and read piece by piece: a film in 4K never lies in the memory
    command = ["ffmpeg", "-v", "error", "-i", video, "-vf", f"fps={FPS},scale={WIDE}:{high},format=gray"]
    out, last = [], None
    with subprocess.Popen([*command, "-f", "rawvideo", "-"], stdout=subprocess.PIPE) as p:
        while data := p.stdout.read(WIDE * high):
            if len(data) < WIDE * high:
                break
            now = np.frombuffer(data, np.uint8).reshape(high, WIDE)[:seen].astype(np.int16)
            if last is not None:
                out.append(float(np.abs(now - last).mean()))
            last = now
    if p.returncode or len(out) < 20:
        raise Fault(f"{video} cannot be read, or is shorter than a second")
    return np.array(out)


def judge(d):
    """-> (is it calm, the numbers, [(first, last picture) of the places that jump for long])"""
    np = st.need_numpy()
    half = np.convolve(d, np.ones(15) / 15, "same")
    places = []
    for k in np.where(d > JUMP)[0]:
        if places and k - places[-1][1] <= GAP:
            places[-1][1] = int(k)
        else:
            places.append([int(k), int(k)])
    numbers = {
        "change": float(d.mean()),
        "median": float(np.median(d)),
        "jumps": int((d > JUMP).sum()),
        "calm": float((half < CALM).mean() * 100),
    }
    return (
        numbers["change"] < MEAN and numbers["median"] < MEDIAN,
        numbers,
        [(a, b) for a, b in places if b - a + 1 >= RUN],
    )


def tool(argv):
    if len(argv) == 2 and re.fullmatch(r"[a-z]{2}", argv[1]):
        f = lib.the_film(*argv)
        argv = [next((x for x in (f["small"], f["big"]) if os.path.exists(x)), None)]
        if not argv[0]:
            raise Fault(f"this film is not finished yet: {f['small']}")
    for video in argv:
        calm, n, places = judge(changes(video))
        print(
            f"{os.path.basename(video)}: change {n['change']:.1f} (median {n['median']:.1f}), {n['jumps']} hard jumps, calm "
            f"{n['calm']:.0f} percent of the time: {'CALM' if calm else 'LOOK: too fast'}"
        )
        if places:
            row = (f"{a / FPS:.1f}-{(b + 1) / FPS:.1f} s ({b - a + 1} pictures)" for a, b in places)
            print("  jumps for long at " + ", ".join(row))


if __name__ == "__main__":
    sys.dont_write_bytecode = True
    main(tool)
