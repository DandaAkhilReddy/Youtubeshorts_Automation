"""page.py: a real post or page as a thing in a dark room, and a real video that runs in it. For post_out.py,
page_turn.py and words_out.py; not a move by itself.

Slow       a real piece (its folder) at any time, slowed without a hop
take       cuts a take out of a film in its own pictures a second: the best material for Slow
Post       a real post with a hole where ITS OWN video runs; cut_post leaves only the spoken lines, field_of finds the
hole plane, warp, sweep     a sheet that may lean, with motion blur
room, mirrored, shade  a dark wall, a glossy table that mirrors the sheet, its soft shadow
"""

import functools
import glob
import math
import os
import shutil
import subprocess
import tempfile

import cv2
import numpy as np

import fx
import where

# above the presenter: in a film with "upper": 60, and in an older one. A program says T.size
FULL, SPLIT, SPLIT_OLD = (1080, 1920), (1080, 1214), (1080, 1000)
# white paper ends at 235 of 255: whiter, and a fifth of the picture is burnt while a page stands
PAPER = 0.83


def col(b, g, r):
    """A colour as linear BGR."""
    return np.float32([b, g, r])


# ------------------------------------------------------------------ a slowed real video that does not hop
def real_pictures(P):
    """P: small grey pictures. Many real pieces were made from 20, 24 or 25 pictures a second: every 3rd, 5th or 6th
    picture is a copy of the one before. Gives the numbers of the pictures that are NOT copies."""
    v = np.array([np.nan] + [float(cv2.absdiff(a, b).mean()) for a, b in zip(P, P[1:])])
    k = np.arange(len(P))
    for n in range(2, 8):
        for ph in range(n):
            c = (k % n == ph) & (k > 0)
            if c.sum() > 2 and np.percentile(v[c], 80) < 0.3 * np.median(v[~c & (k > 0)]):
                return [int(i) for i in k[~c]]
    return [int(i) for i in k]


def real_times(P):
    """P: small grey pictures without copies -> (the true time of each, mean step 1, and the length of the rhythm or
    0). A film that was made faster in the cutting room, or changed from one number of pictures a second to
    another, leaves pictures out: its steps are short, long, short, long, or 2, 4, 2, 1. At full speed nobody sees
    it; slowed down the whole place shakes. An even piece gets 0, 1, 2, 3 ..."""
    n = len(P)
    T = np.arange(n, dtype=np.float64)
    if n < 14:
        return T, 0
    D = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_FAST)
    l = np.log(
        np.array([np.percentile(np.linalg.norm(D.calc(a, b, None), axis=2), 60) for a, b in zip(P, P[1:])]) + 0.05
    )
    m = n - 1
    best = (0.0, 0, None)
    for k in range(2, 7):
        c, ok, sp = np.zeros(m), np.zeros(m), np.zeros(m)
        for j in range(m):
            a, b = max(0, j - 2 * k), min(m, j + 2 * k + 1)
            u = np.arange(a, b)
            x = l[a:b] - np.polyval(np.polyfit(u, l[a:b], 2), u)
            q = np.array([np.median(x[u % k == p]) for p in range(k)])
            ok[j] = 1 - np.abs(x - q[u % k]).mean() / max(np.abs(x).mean(), 1e-6)
            sp[j] = np.ptp(q)
            c[j] = math.exp(q[j % k]) / np.exp(q).mean()
        if np.median(ok) > max(0.4, best[0]) and np.median(sp) > 0.35:
            best = (float(np.median(ok)), k, 1 + (c - 1) * np.clip(ok / 0.3, 0, 1))
    if not best[1]:
        return T, 0
    T[1:] = np.cumsum(best[2])
    return T * (n - 1) / T[-1], best[1]


class Slow:
    """A real piece (its folder) at any time t, counted in its own pictures; at(t) -> 8 bit. It runs as evenly as the
    place itself: copies are thrown out, uneven steps get their true time (real_times), the pictures in between are
    calculated. Where nothing can be calculated (a foot that is too fast, a hand before leaves) the NEARER REAL
    picture stands, moved along with the camera: nothing tears, straight lines stay straight.
    fix: a function that is laid on every picture as it is read (soft_heads). still: boxes (x, y, w, h) of letters
    that lie on the video and do not move with it. rhythm: 0 or the length of its uneven rhythm. Only a few
    pictures are kept in memory."""

    def __init__(s, folder, fix=None, still=()):
        F = sorted(glob.glob(folder + '/f-*.webp'))
        assert F, 'no pictures in ' + folder
        small = [
            cv2.resize(cv2.imread(q, cv2.IMREAD_REDUCED_GRAYSCALE_4), (480, 270), interpolation=cv2.INTER_AREA)
            for q in F
        ]
        K = real_pictures(small)
        s.F = [F[k] for k in K]
        T, s.rhythm = real_times([small[k] for k in K])
        s.T = K[0] + T * (K[-1] - K[0]) / max(1.0, T[-1])
        s.n = len(F)
        rd = lambda i: cv2.imread(s.F[i])
        s.pic = functools.lru_cache(4)((lambda i: fix(rd(i))) if fix else rd)
        s.flow = functools.lru_cache(2)(s._flow)
        h, w = s.pic(0).shape[:2]
        s.size = (w, h)
        m = np.zeros((h, w), np.float32)
        for a, b, c, d in still:
            cv2.rectangle(m, (a, b), (a + c, b + d), 1.0, -1)
        s.still = cv2.GaussianBlur(m, (0, 0), 6)[..., None] if still else None

    def _flow(s, i):
        """The way of every point from picture i to i + 1 and back, and the way of the camera alone (a hand, a foot is
        not in it)"""
        w, h = s.size
        g = [
            cv2.cvtColor(cv2.resize(s.pic(j), (w // 2, h // 2), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
            for j in (i, i + 1)
        ]
        D = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_FAST)
        f = [D.calc(g[0], g[1], None), D.calc(g[1], g[0], None)]

        # the plane of the place, found among the points that have structure; else a very soft field of the middle ways
        def far(v, k):
            e = cv2.GaussianBlur(k, (0, 0), 1.5)
            e = cv2.magnitude(cv2.Sobel(e, cv2.CV_32F, 1, 0), cv2.Sobel(e, cv2.CV_32F, 0, 1))[4::8, 4::8]
            y, x = np.nonzero(e > max(6.0, float(np.percentile(e, 70))))
            y, x = y * 8 + 4, x * 8 + 4
            if len(x) > 60:
                cv2.setRNGSeed(7)
                o = np.stack([x, y], 1).astype(np.float32) * 2
                M, m = cv2.findHomography(o, o + v[y, x] * 2, cv2.RANSAC, 2.0)
                if M is not None and m.mean() > 0.35:
                    Y, X = np.mgrid[0:h, 0:w].astype(np.float32)
                    M = (M / M[2, 2]).astype(np.float32)
                    z = M[2, 0] * X + M[2, 1] * Y + 1
                    return np.dstack(
                        [(M[0, 0] * X + M[0, 1] * Y + M[0, 2]) / z - X, (M[1, 0] * X + M[1, 1] * Y + M[1, 2]) / z - Y]
                    )
            v = cv2.resize(v, (w // 48, h // 48), interpolation=cv2.INTER_AREA)
            v = np.dstack([cv2.medianBlur(cv2.medianBlur(v[..., j].copy(), 5), 5) for j in (0, 1)])
            return cv2.resize(cv2.GaussianBlur(v, (0, 0), 2.5), (w, h), interpolation=cv2.INTER_LINEAR) * 2

        return [cv2.resize(cv2.GaussianBlur(v, (0, 0), 2), (w, h)) * 2 for v in f] + [far(v, k) for v, k in zip(f, g)]

    def at(s, t):
        t = min(max(t, s.T[0]), s.T[-1])
        i = min(max(int(np.searchsorted(s.T, t + 1e-6, 'right')) - 1, 0), len(s.F) - 2)
        q = float((t - s.T[i]) / (s.T[i + 1] - s.T[i]))
        if q < 0.04 or q > 0.96:
            return s.pic(i if q < 0.5 else i + 1)
        ab, ba, cab, cba = s.flow(i)
        w, h = s.size
        y, x = np.mgrid[0:h, 0:w].astype(np.float32)
        W = lambda I, fl, k: cv2.remap(
            I, x + fl[..., 0] * k, y + fl[..., 1] * k, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE
        )
        a, b = s.pic(i), s.pic(i + 1)
        A, B = W(a, ba, q), W(b, ab, 1 - q)
        # where the way there and the way back disagree, or both warped pictures show something else
        e = np.linalg.norm(ab + W(ba, ab, 1), axis=2)
        d = cv2.absdiff(A, B).max(2).astype(np.float32)
        c = np.maximum(np.clip((e - 2) / 4, 0, 1) * np.clip((d - 8) / 16, 0, 1), np.clip((d - 22) / 20, 0, 1))
        k = max(3, w // 120) | 1
        c = cv2.GaussianBlur(
            cv2.dilate(c, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * k + 1, 2 * k + 1))), (0, 0), k * 0.6
        )[..., None]
        # the standing place: both real pictures agree when they are moved with the camera alone; it takes only
        # that movement, so a window beside a moving man does not bend
        P, Q = W(a, cba, q), W(b, cab, 1 - q)
        g = cv2.dilate(cv2.GaussianBlur(cv2.absdiff(P, Q).max(2), (0, 0), 1.2), np.ones((13, 13), np.uint8)).astype(
            np.float32
        )
        g = cv2.GaussianBlur(1 - np.clip((g - 7) / 9, 0, 1), (0, 0), 7)[..., None]
        x = (cv2.addWeighted(A, 1 - q, B, q, 0) * (1 - c) + (P if q <= 0.5 else Q) * c) * (1 - g) + cv2.addWeighted(
            P, 1 - q, Q, q, 0
        ) * g
        x = x if s.still is None else x * (1 - s.still) + (a if q <= 0.5 else b) * s.still
        return np.clip(x + 0.5, 0, 255).astype(np.uint8)


def ramp(f, first, fast=0.8, slow=0.46, a=6, b=26):
    """Time in a real piece at picture f, for Slow.at: it runs `fast` (its own pictures in one of ours; .83 = real
    speed for 25 a second) until picture a, then brakes softly to `slow` until picture b. A blow needs its real
    speed: slowed at once, a fast foot changes only on every second picture."""
    u = fx.unit(f, a, b)
    return first + slow * f + (fast - slow) * (min(f, a) + (b - a) * (u - u**3 + u**4 / 2))


def take(clip, a, b, folder, wide=2160):
    """Cuts the uncut take from second a up to (without) second b of a film into a NEW folder of pictures, in the
    film's OWN pictures a second (no copies): the best material for Slow. Gives their number."""

    os.makedirs(where.FAST, exist_ok=True)
    q = tempfile.mkdtemp(dir=where.FAST)
    subprocess.run(
        [
            'nice',
            '-n',
            '12',
            'ffmpeg',
            '-v',
            'error',
            '-y',
            '-ss',
            str(a),
            '-t',
            str(b - a),
            '-i',
            clip,
            '-vf',
            f'scale={wide}:-2:flags=lanczos+accurate_rnd+full_chroma_int',
            '-fps_mode',
            'passthrough',
            q + '/%05d.png',
        ],
        check=True,
    )
    n = fx.write_row(folder, (cv2.imread(v) for v in sorted(glob.glob(q + '/*.png'))), 94)
    shutil.rmtree(q)
    return n


# ------------------------------------------------------------------ the post
def rounded(shape, x, y, w, h, r):
    """Mask of a rectangle with round corners, its edge 1 px soft."""
    v, u = np.mgrid[0 : shape[0], 0 : shape[1]].astype(np.float32)
    dx, dy = np.abs(u - x - w / 2) - (w / 2 - r), np.abs(v - y - h / 2) - (h / 2 - r)
    return np.clip(0.5 - (np.hypot(np.maximum(dx, 0), np.maximum(dy, 0)) + np.minimum(np.maximum(dx, dy), 0) - r), 0, 1)


def field_of(post, y0=0, y1=None):
    """(x, y, w, h) of the field in which the video stands in a real post, searched between the rows y0 and y1."""
    g = cv2.cvtColor(post, cv2.COLOR_BGR2GRAY)
    y1 = y1 or g.shape[0]
    ys = np.nonzero((g[y0:y1, 120:-120] < 205).mean(1) > 0.97)[0]
    a, b = y0 + ys[0], y0 + ys[-1]
    xs = np.nonzero((g[a + 60 : b - 60] < 235).mean(0) > 0.97)[0]
    return int(xs[0]), int(a), int(xs[-1] - xs[0] + 1), int(b - a + 1)


def cut_post(pic, rows, gap=56):
    """Only the head, the spoken lines, the video and the date of a real post: rows = [(y0, y1), ...] of the picture;
    a dashed line where something is left out."""
    d = np.full((gap, pic.shape[1], 3), 255, np.uint8)
    for u in range(50, pic.shape[1] - 50, 40):
        cv2.line(d, (u, 24), (u + 22, 24), (190, 184, 178), 3, cv2.LINE_AA)
    out = []
    for i, (a, b) in enumerate(rows):
        out += ([d] if i and rows[i - 1][1] != a else []) + [pic[a:b]]
    return np.vstack(out)


class Post:
    """A real post with a hole where ITS OWN video runs. pic: 8 bit, field: (x, y, w, h) of the video in it, vsize:
    (width, height) of the whole picture of the video."""

    def __init__(s, pic, field, vsize, r=30, corner=34):
        # one lamp from the upper left
        s.h, s.w = pic.shape[:2]
        s.f = field
        x, y, w, h = field
        s.mid = (x + w / 2, y + h / 2)
        s.v = vsize
        s.hole = rounded(pic.shape, x + 1, y + 1, w - 2, h - 2, r)
        s.card = rounded(pic.shape, 1, 1, s.w - 2, s.h - 2, corner)
        v, u = np.mgrid[0 : s.h, 0 : s.w].astype(np.float32)
        s.lamp = (1.0 - 0.17 * np.clip((u / s.w * 0.45 + v / s.h * 0.55), 0, 1) ** 1.3)[..., None]
        # px of the video -> px of the post
        s.page = fx.lin(pic) * PAPER * s.lamp
        q = max(w / vsize[0], h / vsize[1])
        s.q = q
        s.in_post = np.array([[q, 0, s.mid[0] - vsize[0] / 2 * q], [0, q, s.mid[1] - vsize[1] / 2 * q], [0, 0, 1.0]])

    def marked(s, f, marks, dim=0.16):
        """The page at picture f with the marker over its own words; marks: [(box in px of the page, first picture,
        last picture), ...]"""
        on = [m for m in marks if f >= m[1]]
        return (
            fx.lit_words(s.page, [m[0] for m in on], [0.16 + 0.84 * fx.unit(f, m[1], m[2]) for m in on], dim=dim)
            if on
            else s.page
        )


# ------------------------------------------------------------------ a sheet in the room, also a tilted one, with motion blur
def plane(cam, S, mid, lean=(0.0, 0.0), lens=1.6):
    """3 x 3 matrix px of a sheet -> px of the screen for a camera (cx, cy, s, turn) and a sheet that leans round its
    point `mid`: lean = (rx, ry) in degrees as in fx.sheet3d (rx > 0: its top goes away, ry > 0: its right side
    goes away)"""
    cx, cy, s = cam[:3]
    X, Y, Z = math.radians(lean[0]), math.radians(lean[1]), math.radians(cam[3] if len(cam) > 3 else 0)
    c, n = math.cos, math.sin
    R = (
        np.array([[c(Z), -n(Z), 0], [n(Z), c(Z), 0], [0, 0, 1]])
        @ np.array([[c(Y), 0, n(Y)], [0, 1, 0], [-n(Y), 0, c(Y)]])
        @ np.array([[1, 0, 0], [0, c(X), -n(X)], [0, n(X), c(X)]])
    )
    F = lens * max(S)
    C = complex(S[0] / 2, S[1] / 2) + s * complex(c(Z), n(Z)) * complex(mid[0] - cx, mid[1] - cy)
    H = (
        np.array(
            [
                [F * R[0, 0] + C.real * R[2, 0], F * R[0, 1] + C.real * R[2, 1], C.real * F],
                [F * R[1, 0] + C.imag * R[2, 0], F * R[1, 1] + C.imag * R[2, 1], C.imag * F],
                [R[2, 0], R[2, 1], F],
            ]
        )
        @ np.diag([s, s, 1.0])
        @ np.array([[1, 0, -mid[0]], [0, 1, -mid[1]], [0, 0, 1.0]])
    )
    return H / np.cbrt(np.linalg.det(H))


def on_screen(H, pts):
    """Points through a matrix."""
    return cv2.perspectiveTransform(np.float32([pts]), H)[0]


def _root(M):
    """The square root of a matrix: half of its way."""
    Y, Z = M, np.eye(3)
    for _ in range(14):
        Y, Z = (Y + np.linalg.inv(Z)) / 2, (Z + np.linalg.inv(Y)) / 2
    return Y


def warp(img, H, size, border=cv2.BORDER_CONSTANT, inter=cv2.INTER_CUBIC):
    """A sheet through a matrix; it is made small first when it stands far away (no flicker in small print)"""
    c = np.linalg.inv(H) @ np.array([size[0] / 2, size[1] / 2, 1.0])
    c = c[:2] / c[2]
    a = on_screen(H, [(c[0], c[1]), (c[0] + 10, c[1]), (c[0], c[1] + 10)])
    s = math.sqrt(abs(float(np.cross(np.append(a[1] - a[0], 0), np.append(a[2] - a[0], 0))[2]))) / 10
    m, k = fx._mip(img, s)
    G = H @ np.array([[k, 0, (k - 1) / 2], [0, k, (k - 1) / 2], [0, 0, 1.0]])
    return cv2.warpPerspective(m, G, size, flags=inter, borderMode=border)


def sweep(draw, at, f, S, shutter=0.5):
    """Picture f of a sheet that moves, WITH motion blur (as fx.camera, but the sheet may lean). at(t) -> matrix,
    draw(matrix, size) -> its premultiplied layer for one pose."""
    H0, H1 = at(f - shutter / 2), at(f + shutter / 2)
    M = H1 @ np.linalg.inv(H0)
    M = M / np.cbrt(np.linalg.det(M))
    c = [(0, 0), (S[0], 0), (S[0], S[1]), (0, S[1]), (S[0] / 2, S[1] / 2)]
    d = float(np.linalg.norm(on_screen(M, c) - np.float32(c), axis=1).max())
    if d < 1.2:
        return draw(at(f), S)
    k = min(8, max(1, math.ceil(math.log2(d / 1.5))))
    m = int(min(d, max(S) * 0.6)) + 4
    big = (S[0] + 2 * m, S[1] + 2 * m)
    O = np.array([[1, 0, m], [0, 1, m], [0, 0, 1.0]])
    x = draw(O @ H0, big)
    r = M
    for _ in range(k):
        r = _root(r)
    r = O @ r @ np.linalg.inv(O)
    for _ in range(k):
        x = cv2.addWeighted(
            x, 0.5, cv2.warpPerspective(x, r, big, flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE), 0.5, 0
        )
        r = r @ r
    return x[m : m + S[1], m : m + S[0]]


# ------------------------------------------------------------------ the dark room: wall, table, mirror
def room(S, foot, centre=(540, 600), glow=None, wall=(0.040, 0.0275, 0.0205), k=1.0):
    """An empty dark room (linear BGR): a wall that takes the light of one lamp, a dark glossy table whose far edge
    lies at the row `foot`. glow: small picture (linear) whose light falls on the wall. k: brightness."""
    q = 6
    w, h = S[0] // q, S[1] // q
    y, x = np.mgrid[0:h, 0:w].astype(np.float32) * q + q / 2
    pool = np.exp(-(((x - centre[0] + 120) / 760) ** 2) - ((y - centre[1] + 60) / 700) ** 2)
    W = col(*wall) * (0.22 + 0.95 * pool)[..., None]
    if glow is not None:
        W = W + glow
    t = np.clip((y - foot + 46) / 92, 0, 1)
    t = (t * t * (3 - 2 * t))[..., None]
    near = np.exp(-(((x - centre[0] + 60) / 700) ** 2) - ((y - foot) / 640) ** 2)[..., None]
    T = col(0.0125, 0.0092, 0.0073) * (0.62 + 1.25 * near)
    return cv2.resize((W * (1 - t) + T * t).astype(np.float32), S, interpolation=cv2.INTER_CUBIC) * k


def mirrored(x, draw, at, f, hgt, foot, S, strength=0.34, reach=560, k=1.0):
    """The glossy table: the sheet (draw, at(t) = its matrix, hgt = its height in its own px) seen again upside down
    under its foot, sharp at the foot, softer and weaker with the distance; what runs in the sheet runs in the
    mirror too."""
    q = 3
    size = (S[0] // q, S[1] // q)
    D = np.diag([1 / q, 1 / q, 1.0])
    M = np.array([[1, 0, 0], [0, -1, 2 * hgt + 14], [0, 0, 1.0]])
    m = np.clip(sweep(draw, lambda t: D @ at(t) @ M, f, size), 0, None)
    d = np.clip((np.arange(size[1], dtype=np.float32) * q - foot) / reach, 0, 1)
    a, b = (np.clip(v, 0, 1)[:, None, None] for v in (d * 4.5, d * 2.4 - 0.4))
    m = (fx.G(m, 0.9) * (1 - a) + fx.G(m, 3.4) * a) * (1 - b) + fx.G(m, 9) * b
    m = m * ((1 - d) ** 1.7 * strength * k)[:, None, None]
    m = cv2.resize(m, S, interpolation=cv2.INTER_LINEAR)
    return x * (1 - 0.35 * m[..., 3:4]) + m[..., :3]


def shade(x, H, w, h, soft=34, dark=0.6, dx=16, dy=26, k=1.0):
    """The soft shadow of a sheet on the wall behind it."""
    q = 4
    m = np.zeros((x.shape[0] // q, x.shape[1] // q), np.uint8)
    p = (on_screen(H, [(0, 0), (w, 0), (w, h), (0, h)]) + np.float32([dx, dy])) / q
    cv2.fillConvexPoly(m, np.round(np.clip(p, -4000, 4000) * 16).astype(np.int32), 255, cv2.LINE_AA, 4)
    m = cv2.GaussianBlur(m.astype(np.float32) / 255, (0, 0), soft / q)
    return x * (1 - cv2.resize(m, (x.shape[1], x.shape[0]), interpolation=cv2.INTER_LINEAR) * dark * k)[..., None]


def soft_heads(x, boxes, grow=10):
    """Heads of private people made soft: boxes (x0, y0, x1, y1) in px of the video, 8 bit in and out."""
    h, w = x.shape[:2]
    y = cv2.resize(
        cv2.GaussianBlur(cv2.resize(x, (w // 8, h // 8), interpolation=cv2.INTER_AREA), (0, 0), 3),
        (w, h),
        interpolation=cv2.INTER_CUBIC,
    )
    m = np.zeros((h, w), np.float32)
    for a, b, c, e in boxes:
        cv2.ellipse(m, ((a + c) // 2, (b + e) // 2), ((c - a) // 2 + grow, (e - b) // 2 + grow), 0, 0, 360, 1.0, -1)
    m = cv2.GaussianBlur(m, (0, 0), 8)[..., None]
    return np.clip(x * (1 - m) + y * m + 0.5, 0, 255).astype(np.uint8)


def lift(x, g):
    """More exposure for a dark video, linear: its shadows get g times the light, its whites stay, so nothing burns."""
    return x if g == 1 else x * g / (1 + (g - 1) * np.clip(x, 0, 1))
