"""mouth.py: makes a mouth smaller in cut-out pictures. No new face is made: the pixels that are there are moved.

  python3 mouth.py soften <folder of f-0000.webp ...>
      closes the mouth a little in the few pictures where it opens very wide. make.py cut does it by itself. The opening
      above "knee" keeps only the part "keep" of what is over it (character.json, "soften"; sizes are divided by the
      distance of the eyes). Below the knee nothing is touched.
  python3 mouth.py calm <folder> <from> <to> [open 0.55] [wide 0.92] [ramp 3]
      by hand, when both rows of teeth are bared for a moment: "open" is the part of the opening that stays, "wide" the
      part of the width, "ramp" the pictures of a soft beginning and end. The untouched pictures are kept in <folder>-before.

HOW. Lower lip, chin and beard go up together, what is inside the mouth is pressed together by the same factor, and the
neck takes up the rest, so that no edge can be seen. Every other pixel stays exactly as it was.
Prints one line of JSON: picture -> opening before and after. Needs numpy, opencv-python-headless, mediapipe.
"""

import json
import os
import shutil
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import common as C  # noqa: E402

import cv2  # noqa: E402
import numpy as np  # noqa: E402

smooth = lambda t: (lambda c: c * c * (3 - 2 * c))(np.clip(t, 0, 1))


def opening(P):
    """How far the lips are apart, in parts of the distance of the eyes."""
    return float(np.linalg.norm(P[13] - P[14]) / np.linalg.norm(P[468] - P[473]))


def closer(im, P, up, wide=1.0):
    """im: a picture, P: its face points, up: so many px the lower lip goes up, wide: the part of the width that stays"""
    e = np.linalg.norm(P[468] - P[473])
    # everything is computed in the face's own directions: x along the eyes, y down, 0 between the lips
    x = P[263] - P[33]
    x = x / np.linalg.norm(x)
    y, c = np.float32([-x[1], x[0]]), (P[13] + P[14]) / 2
    own = lambda r: np.stack([(r - c) @ x, (r - c) @ y], -1)
    upper, lower, chin = own(P[C.UPPER_LIP]), own(P[C.LOWER_LIP]), own(P[152])[1]
    corners = own(P[[61, 291]])
    half, middle = abs(corners[:, 0]).mean(), corners[:, 1].mean()
    R = int(1.7 * e)
    Y, X = np.arange(-R, int(3.2 * e)), np.arange(-R, R + 1)
    top = np.interp(X, upper[:, 0], upper[:, 1])
    low = np.maximum(np.interp(X, lower[:, 0], lower[:, 1]), top)
    gap = low - top
    much = cv2.GaussianBlur((gap / max(gap.max(), 1))[None].astype(np.float32), (0, 0), e * 0.03)[0]
    jaw = np.where(abs(X) < 1.15 * e, np.cos(np.clip(X / (1.15 * e), -1, 1) * np.pi / 2) ** 2, 0)
    down = np.zeros((len(Y), len(X)), np.float32)
    for j in range(len(X)):
        a, b = top[j], max(low[j], top[j] + 1)
        inside = np.clip((Y - a) / (b - a), 0, 1) * much[j]
        to_chin, below = smooth((Y - b) / max(chin * 0.8 - b, 1)), smooth((Y - chin) / (1.3 * e))
        shift = (inside * (1 - to_chin) + jaw[j] * to_chin) * (1 - below) * up * np.where(Y < a, 0, 1)
        down[:, j] = np.interp(Y, Y - shift, Y) - Y  # where a pixel comes from
    down = cv2.GaussianBlur(down, (0, 0), 1.2)
    gx, gy = np.meshgrid(X.astype(np.float32), Y.astype(np.float32))
    far = 1 - smooth((abs(gx) - half) / (1.55 * e - half))
    side = gx * (1 / wide - 1) * far * np.exp(-(((gy - middle) / (0.42 * e)) ** 2))
    h, w = im.shape[:2]
    gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
    r, v = (gx - c[0]) * x[0] + (gy - c[1]) * x[1], (gx - c[0]) * y[0] + (gy - c[1]) * y[1]
    at = lambda f: cv2.remap(
        f.astype(np.float32), (r + R).astype(np.float32), (v + R).astype(np.float32), cv2.INTER_LINEAR, borderValue=0
    )
    mx, my = at(side), at(down)
    new = cv2.remap(
        im,
        gx + mx * x[0] + my * y[0],
        gy + mx * x[1] + my * y[1],
        cv2.INTER_CUBIC,
        borderMode=cv2.BORDER_REPLICATE,
    )
    same = (abs(mx) < 0.05) & (abs(my) < 0.05)
    new[same] = im[same]
    return new


def soften(folder):
    s, face, done = C.character()['soften'], C.Face(video=True), {}
    for i, f in enumerate(C.cut_pictures(folder)):
        im = cv2.imread(f'{folder}/{f}', cv2.IMREAD_UNCHANGED)
        P = face.points(C.over_grey(im), i * 33)
        if P is None or opening(P) <= s['knee']:
            continue
        o, e = opening(P), np.linalg.norm(P[468] - P[473])
        less = (o - s['knee']) * (1 - s['keep'])
        C.write_webp(f'{folder}/{f}', closer(im, P, less * e))
        done[f[2:-5]] = [round(o, 3), round(o - less, 3)]
    return done


def calm(folder, a, b, stay=0.55, wide=0.92, ramp=3.0):
    before, done = folder + '-before', {}
    if not os.path.isdir(before):
        shutil.copytree(folder, before)
    face = C.Face(video=True)
    for i, f in enumerate(C.cut_pictures(before)):
        im = cv2.imread(f'{before}/{f}', cv2.IMREAD_UNCHANGED)
        P = face.points(C.over_grey(im), i * 33)
        k = float(smooth((i - (a - ramp)) / ramp) * smooth(((b + ramp) - i) / ramp))
        if k <= 0 or P is None:
            shutil.copyfile(f'{before}/{f}', f'{folder}/{f}')
            continue
        o, e = opening(P), np.linalg.norm(P[468] - P[473])
        C.write_webp(f'{folder}/{f}', closer(im, P, o * (1 - stay) * k * e, 1 - (1 - wide) * k))
        done[f[2:-5]] = [round(o, 3), round(o * (1 - (1 - stay) * k), 3)]
    return done


if __name__ == '__main__':
    a = sys.argv[1:]
    if a[:1] == ['soften'] and len(a) == 2:
        print(json.dumps(soften(a[1].rstrip('/'))))
    elif a[:1] == ['calm'] and 4 <= len(a) <= 7:
        print(json.dumps(calm(a[1].rstrip('/'), int(a[2]), int(a[3]), *map(float, a[4:]))))
    else:
        sys.exit(__doc__)
