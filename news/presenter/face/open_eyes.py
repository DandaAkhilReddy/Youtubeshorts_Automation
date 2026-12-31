"""open_eyes.py <folder of f-0000.webp ...> <from> <to> <source> [ramp 3]: opens the eyes in a few cut-out pictures.
open_eyes.py look <folder> [12]: are the eyes open in the first pictures that are seen (usual: from picture 12 on)? Changes
nothing; exit code 1 when they are closed in the very first one. works.py asks this for the first clip of every film.

When a clip begins in the middle of a blink, the open eyes of the picture <source>, a moment later, are laid over the
closed ones: both eyes with their lids, moved and turned with the head, the colour matched, with a soft edge.
WHEN YOU NEED IT. The model blinks in its first 5 pictures, always. A clip should therefore begin 12 pictures before it is
seen (news/tools/whole.py does that). This tool is for the clip that does not, most of all for the first picture of a
film: people see it as its cover.
The untouched pictures are kept in <folder>-eyes-before. Prints how open the eyes are before and after.
Needs numpy, opencv-python-headless, mediapipe. No graphics card.
"""

import json
import os
import shutil
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import common as C  # noqa: E402

import cv2  # noqa: E402
import numpy as np  # noqa: E402

FIXED = [33, 133, 362, 263, 168, 6, 197, 195]  # corners of the eyes and the nose: they do not move with the lids


def opened(P):
    d = lambda a, b: np.linalg.norm(P[a] - P[b])
    return round(float((d(159, 145) + d(386, 374)) / (d(33, 133) + d(362, 263))), 3)


CLOSED = 0.2  # under it an eye is half closed; open ones measured 0.25 to 0.4


def look(folder, first=12):
    """The opening of the eyes in twelve pictures from the first one that is seen."""
    face, o = C.Face(), []
    for n in C.cut_pictures(folder)[first : first + 12]:
        P = face.points(C.over_grey(cv2.imread(f'{folder}/{n}', cv2.IMREAD_UNCHANGED)))
        o.append(opened(P) if P is not None else 0)
    bad = bool(o) and o[0] < CLOSED
    print('eyes in the first pictures: ' + ' '.join(f'{x:.2f}' for x in o))
    if bad:
        after = next((first + i for i, x in enumerate(o) if x > 1.25 * CLOSED), None)
        print(
            'LOOK: the eyes are closed in the first picture of the film, and people see it as its cover'
            + (f': open_eyes.py {folder} {first} {after - 1} {after + 2}' if after else '')
        )
    return bad


def lay(target, source, T, S, much):
    """The eyes of source over those of target. T, S: their face points"""
    h, w = target.shape[:2]
    M, _ = cv2.estimateAffinePartial2D(S[FIXED], T[FIXED], method=cv2.LMEDS)
    moved = cv2.warpAffine(source, M, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    m, e = np.zeros((h, w), np.float32), np.linalg.norm(T[33] - T[263])
    for a, b in ((33, 133), (362, 263)):  # an ellipse round each eye: from just under the brow to the fold of the lid
        c, v = (T[a] + T[b]) / 2, T[b] - T[a]
        size = (float(np.linalg.norm(v) * 1.42), float(e * 0.25))
        turn = float(np.degrees(np.arctan2(v[1], v[0])))
        cv2.ellipse(m, ((float(c[0]), float(c[1] - 0.012 * e)), size, turn), 1, -1)
    ring = (cv2.dilate(m, None, iterations=int(e * 0.03)) - m) > 0
    m = cv2.GaussianBlur(m, (0, 0), e * 0.022)[..., None] * much
    a, b = target[..., :3].astype(np.float32), moved[..., :3].astype(np.float32)
    b = b + a[ring].mean(0) - b[ring].mean(0)
    new = target.copy()
    new[..., :3] = np.clip(a * (1 - m) + b * m, 0, 255).round().astype(np.uint8)
    return new


def main(folder, first, last, source, ramp=3):
    before = folder + '-eyes-before'
    if not os.path.isdir(before):
        shutil.copytree(folder, before)
    face, read = C.Face(), lambda i: cv2.imread(f'{before}/f-{i:04d}.webp', cv2.IMREAD_UNCHANGED)

    def points(im, i):
        P = face.points(C.over_grey(im))
        return P if P is not None else C.stop(f'no face in picture {i}')

    s = read(source)
    S = points(s, source)
    out = {'source': opened(S)}
    for i in range(first, last + 1):
        t = read(i)
        T, k = points(t, i), float(np.clip((last + 1 - i) / ramp, 0, 1))
        new = lay(t, s, T, S, k * k * (3 - 2 * k))
        out[i] = [opened(T), opened(points(new, i))]
        C.write_webp(f'{folder}/f-{i:04d}.webp', new)
    print(json.dumps(out))


if __name__ == '__main__':
    if len(sys.argv) in (3, 4) and sys.argv[1] == 'look':
        sys.exit(look(sys.argv[2].rstrip('/'), *map(int, sys.argv[3:])))
    if len(sys.argv) not in (5, 6):
        sys.exit(__doc__)
    main(sys.argv[1].rstrip('/'), *map(int, sys.argv[2:]))
