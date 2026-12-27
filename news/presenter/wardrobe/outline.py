"""outline.py: where the person ends and the wall begins, in a portrait of 1024 x 1536 px. Library for outfit.py.

  head_line()   the line under chin and ears: above it the head, below it neck and clothes
  head()        the outline of face and hair
  body()        the outline of the clothes, with the gaps between arm and body
MODNet says roughly where the person is (github.com/ZHKKKe/MODNet, Apache-2.0). Exactly where an edge lies says the colour
against the wall. That is why the wall must be plain, light and differ from hair and clothes.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import common as C  # noqa: E402

import cv2  # noqa: E402
import numpy as np  # noqa: E402

cv2.setNumThreads(2)
LUM = np.float32([0.299, 0.587, 0.114])
G = lambda z, s: cv2.GaussianBlur(z, (0, 0), s)
round_ = lambda n: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n))
_net = []


def person(a, short=1024):
    """a: H x W x 3, RGB, float -> H x W, 0 .. 1"""
    if not _net:
        import onnxruntime as ort

        o = ort.SessionOptions()
        o.intra_op_num_threads = 2
        _net.append(ort.InferenceSession(C.model('modnet.onnx'), o, providers=['CPUExecutionProvider']))
    h, w = a.shape[:2]
    s = short / min(h, w)
    size = (round(w * s / 32) * 32, round(h * s / 32) * 32)
    x = cv2.resize(a, size, interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC) / 127.5 - 1
    m = _net[0].run(None, {_net[0].get_inputs()[0].name: x.transpose(2, 0, 1)[None].astype(np.float32)})[0][0, 0]
    return cv2.resize(m, (w, h), interpolation=cv2.INTER_CUBIC).clip(0, 1)


def wall_behind(a, far, plain):
    """The wall everywhere, carried over from the places "far" from the person."""
    near = G(far, 60)
    w = np.stack([G(a[..., c] * far, 60) for c in range(3)], -1) / np.maximum(near, 1e-4)[..., None]
    return np.where((near > 2e-3)[..., None], w, plain).astype(np.float32)


def head_line(P, w):
    """P: face points -> for every column the row under the head. A beard reaches lower than the chin, so there is room.
    Hair that falls on the shoulders is cut by this line: such a portrait needs its own photograph for every outfit."""
    e, chin = np.linalg.norm(P[468] - P[473]), P[152][1]
    jaw = [172, 136, 150, 149, 176, 148, 152, 377, 400, 378, 379, 365, 397]
    line = [(P[234][0], chin - 0.61 * e), *[(P[i][0], P[i][1] + 0.17 * e) for i in jaw], (P[454][0], chin - 0.61 * e)]
    line = [(0, chin - 1.05 * e), (P[234][0] - 0.55 * e, chin - 0.73 * e), *line]
    line += [(P[454][0] + 0.45 * e, chin - 0.73 * e), (w - 1, chin - 1.05 * e)]
    line.sort()
    return np.interp(np.arange(w), [p[0] for p in line], [p[1] for p in line]).astype(np.float32)


def above(line, shape):
    """1 over the line, 0 under it, soft over 10 rows."""
    return np.clip((line[None, :] - np.arange(shape[0], dtype=np.float32)[:, None]) / 10 + 0.5, 0, 1)


def head(a):
    """Near dark hair the darkness itself is the outline: single hairs instead of a helmet."""
    m = person(a, 768)
    far = (cv2.dilate(m, round_(41)) < 0.05).astype(np.float32)
    wall = wall_behind(a, far, np.median(a[far > 0.5], 0))
    core, lum, lw = cv2.erode(m, round_(25)) > 0.95, a @ LUM, wall @ LUM
    near = cv2.dilate((m > 0.5).astype(np.float32), round_(61)) > 0
    dark = np.clip((lw - 10 - lum) / np.maximum(lw - 60, 30), 0, 1)
    hairy = G(((lum < 60) & (m > 0.6)).astype(np.float32), 22) > 0.18
    other = np.maximum(dark, (m > 0.97) * m * (np.abs(a - wall).max(-1) > 26))
    al = np.where(core, 1, np.where(hairy & near, other, m))
    return np.clip((np.where(near, al, 0) - 0.03) / 0.94, 0, 1).astype(np.float32)


def body(a):
    """-> the outline of the clothes, and the picture (dark cloth laid over the last bits of wall where a gap closes)"""
    h, w = a.shape[:2]
    m, rows = person(a), np.mgrid[0:h, 0:w][0]
    # the wall around the person: everything that hangs together with the upper part of the picture
    _, parts = cv2.connectedComponents((m < 0.5).astype(np.uint8), connectivity=4)
    top = parts[:640].reshape(-1)
    outside = np.isin(parts, np.unique(top[top > 0]))
    far = ((cv2.dilate(m, round_(31)) < 0.03) & outside).astype(np.float32)
    wall = wall_behind(a, far, np.median(a[700:760, 10:90].reshape(-1, 3), 0))
    like_wall = np.abs(G(a, 1) - wall).max(-1) < 22
    solid, lum = (m >= 0.5).astype(np.uint8), a @ np.float32([0.3, 0.59, 0.11])
    # a bright grey slit in dark cloth is wall seen between arm and body, even where MODNet missed it
    slit = (lum > 118) & (np.abs(a[..., 0] - a[..., 2]) < 26) & (G(lum, 14) < 125) & (G(lum, 45) < 110)
    hole = cv2.morphologyEx((((m < 0.8) & like_wall | slit) & ~outside).astype(np.uint8), cv2.MORPH_CLOSE, round_(5))
    hole = G(np.pad(hole, ((0, 20), (0, 0)), 'edge').astype(np.float32), 1.5)[:h] > 0.5
    n, parts, box, _ = cv2.connectedComponentsWithStats((hole & ~outside).astype(np.uint8))
    solid[~outside] = 1
    for j in range(1, n):
        x, y, bw, bh, size = box[j]
        in_the_middle = 280 < x + bw / 2 < w - 280  # there it is a light shirt, not the wall
        if bh >= 16 and size >= 60 and y + bh > 1200 and y > 1000 and not in_the_middle:
            solid[parts == j] = 0
            print(f'  wall between arm and body: x {x}..{x + bw}, y {y}..{y + bh}')
    inside = cv2.erode(solid, round_(15)).astype(np.float32)
    cloth = np.stack([G(a[..., c] * inside, 9) for c in range(3)], -1) / np.maximum(G(inside, 9), 1e-4)[..., None]
    near = cv2.dilate(solid, round_(9)) - cv2.erode(solid, round_(9))
    v = cloth - wall
    d = (v**2).sum(-1)
    al = np.clip(((a - wall) * v).sum(-1) / np.maximum(d, 1), 0, 1)
    al = np.where((near > 0) & (G(inside, 9) > 1e-3) & (d > 500), al, solid)
    sure = (cv2.erode(solid, round_(5)) > 0) & ~cv2.dilate(hole.astype(np.uint8), round_(5)).astype(bool)
    al = np.where(sure, np.maximum(al, np.abs(a - wall).max(-1) > 12), al)
    al = np.clip((G(al.astype(np.float32), 0.8) - 0.06) / 0.88, 0, 1)
    if (
        near.any() and np.median(d[near > 0]) < 5000
    ):  # light cloth on the light wall: the colour alone leaves a ragged edge
        al = np.clip((G(al.astype(np.float32), 2.2) - 0.5) * 2 + 0.5, 0, 1)
    al = np.where(cv2.dilate(solid, round_(9)) > 0, al, 0).astype(np.float32)
    bit = cv2.dilate((slit & (al > 0.03) & (rows > 1200)).astype(np.uint8), round_(7))
    bit = bit * (np.abs(np.arange(w) - w / 2) > w / 2 - 280)
    if bit.any():
        dark, b = cv2.erode(G(a, 1), round_(31)), np.clip(G(bit.astype(np.float32), 1), 0, 1)[..., None]
        a = a * (1 - b) + dark * b
    return al, a
