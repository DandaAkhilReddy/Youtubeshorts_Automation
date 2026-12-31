"""ground.py: the real ground of a moving video, as a place in metres, and a real video at any moment. For
number_stands.py, word_lies.py and same_spot.py; not a move by itself.

Slow     a real piece at the moment 12.5: copies are thrown out, the pictures in between are calculated, arms and legs
too Ground   follows the flat ground of a video once (about 4 s) and gives every point of it in metres
net      the proof: lines on the ground that must lie like tiles

HOW TO FIND THE FLOOR. key: a picture in the middle of the piece. horizon: the row in which two parallel lines of the
floor meet. lens: .55 to .65 of the width of the picture for a phone or a drone. high: how high the camera is held, in
metres (a person of known height tells it). Then draw net(...) over a few pictures and look: its squares have to lie on
the floor. The raw way of the ground is used, never a smoothed one: smoothed, the floor slides under what stands on it.
A video that cannot be followed is refused with its numbers. Take another one; do not bend the numbers.
"""

import functools
import glob
import math

import cv2
import numpy as np

import fx

# above the presenter: in a film with "upper": 60, and in an older one. A program says T.size
SPLIT, SPLIT_OLD, FULL = (1080, 1214), (1080, 1000), (1080, 1920)
LUM = np.float32([0.0722, 0.7152, 0.2126])


# ------------------------------------------------------------------ a real piece at any moment
def pictures(x, n=None, flag=cv2.IMREAD_COLOR):
    """The 8-bit pictures of a real piece: a folder with f-0000.webp ... (mattes: a-0000.png ...), or a list, which
    comes back as it is."""
    if not isinstance(x, str):
        return list(x)[:n]
    F = sorted(glob.glob(x + '/f-*.webp') or glob.glob(x + '/a-*.png'))
    assert F, 'no pictures in ' + x
    return [cv2.imread(p, flag) for p in F[:n]]


def real_pictures(I):
    """Many real pieces were made from 20, 24 or 25 pictures a second: every 3rd, 5th or 6th picture is a copy of the
    one before. Finds that rhythm and returns the numbers of the pictures that are NOT copies (a calm video has no
    such rhythm and stays whole)"""
    g = [cv2.cvtColor(cv2.resize(z, (480, 270), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY) for z in I]
    v = np.array([np.nan] + [float(cv2.absdiff(a, b).mean()) for a, b in zip(g, g[1:])])
    k = np.arange(len(I))
    for n in range(2, 8):
        for ph in range(n):
            c = (k % n == ph) & (k > 0)
            if c.sum() > 2 and np.percentile(v[c], 80) < 0.3 * np.median(v[~c & (k > 0)]):
                return [int(i) for i in k[~c]]
    return list(range(len(I)))


def halves(z):
    """Half the size."""
    return cv2.resize(z, (z.shape[1] // 2, z.shape[0] // 2), interpolation=cv2.INTER_AREA)


def _parts(m, least=200):
    """The separate parts of a mask, the largest first: (middle, direction, size, mask)."""
    n, l, s, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8))
    out = []
    for i in [i for i in range(1, n) if s[i, 4] >= least]:
        y, x = np.nonzero(l == i)
        p = np.stack([x, y], 1).astype(np.float64)
        out.append((p.mean(0), np.linalg.eigh(np.cov((p - p.mean(0)).T))[1][:, 1], len(p), l == i))
    return sorted(out, key=lambda q: -q[2])


def limbs(ma, mb, far=140):
    """An arm or a leg that jumps farther than it is broad: no measurement of movement finds it. Its two silhouettes
    (mattes 0..1) are laid on each other as one piece, moved and turned. -> [(its mask in a, its mask in b, the way
    from a to b, the way back), ...]"""
    h, w = ma.shape
    A, B = ma > 0.5, mb > 0.5
    on = lambda z: cv2.morphologyEx(z.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    P = np.stack(np.meshgrid(np.arange(w), np.arange(h)), -1).astype(np.float64)
    free = _parts(on(B & ~A))
    out = []
    ecc = lambda a, b, M, kind, n, e, k: cv2.findTransformECC(a, b, np.float32(M), kind, (3, n, e), k, 1)
    for mu, ax, n, ra in _parts(on(A & ~B))[:5]:
        c = [
            (np.linalg.norm(q[0] - mu) + 40 * abs(math.log(q[2] / n)), j)
            for j, q in enumerate(free)
            if 0.3 < q[2] / n < 3.3 and np.linalg.norm(q[0] - mu) < far
        ]
        if not c:
            continue
        j = min(c)[1]
        mv, bx, _, rb = free[j]
        t = math.atan2(bx[1], bx[0]) - math.atan2(ax[1], ax[0])
        t = (t + math.pi / 2) % math.pi - math.pi / 2
        y, x = np.nonzero(ra | rb)
        o = np.array([max(0, x.min() - 40), max(0, y.min() - 40)])
        e = (min(w, x.max() + 41), min(h, y.max() + 41))
        part = lambda z, s: cv2.GaussianBlur(z[o[1] : e[1], o[0] : e[0]], (0, 0), s)
        near = (
            part(
                cv2.dilate(rb.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (31, 31))).astype(
                    np.float32
                ),
                0.1,
            )
            > 0
        ).astype(np.uint8)
        best = (0, None)
        a5, b5, a2, b2 = part(ma, 5), part(mb, 5), part(ma, 1.6), part(mb, 1.6)
        for t0 in sorted(
            {round(z, 2) for z in ((t,) if abs(t) < 1.2 else ()) + (0.0, -0.35, 0.35, -0.7, 0.7, -1.05, 1.05)}
        ):
            R = np.array([[math.cos(t0), -math.sin(t0)], [math.sin(t0), math.cos(t0)]])
            try:
                _, M = ecc(
                    a5, b5, np.hstack([R, ((mv - o) - R @ (mu - o))[:, None]]), cv2.MOTION_EUCLIDEAN, 30, 1e-3, near
                )
                s, M = ecc(a2, b2, M, cv2.MOTION_EUCLIDEAN, 30, 1e-4, near)
            except cv2.error:
                continue
            if s > best[0]:
                best = (s, M.astype(np.float64))
        if best[0] < 0.78:
            continue
        try:
            s, M = ecc(a2, b2, best[1], cv2.MOTION_AFFINE, 60, 1e-4, near)
            z = np.linalg.svd(M[:, :2], compute_uv=False)
            if s > best[0] and 0.7 < z[1] and z[0] < 1.4:
                best = (s, M.astype(np.float64))
        except cv2.error:
            pass
        if best[0] < 0.85:
            continue
        free.pop(j)
        R = best[1][:, :2]
        v = best[1][:, 2] + o - R @ o
        out.append(
            (ra, rb, (P @ R.T + v - P).astype(np.float32), ((P - v) @ np.linalg.inv(R).T - P).astype(np.float32))
        )
    return out


def ways(a, b, ma=None, mb=None):
    """Where every px of picture a goes in picture b, and back; measured on half the size, in px of that size. With
    mattes also arms and legs that jump."""
    g = [cv2.cvtColor(halves(z), cv2.COLOR_BGR2GRAY) for z in (a, b)]
    D = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    F = [D.calc(g[0], g[1], None), D.calc(g[1], g[0], None)]
    if ma is None:
        return F
    h, w = g[0].shape
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    miss = lambda i, f, r: float(
        cv2.absdiff(
            g[i], cv2.remap(g[1 - i], x + f[..., 0], y + f[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        )[r].mean()
    )
    q = [halves(z).astype(np.float32) / 255 for z in (ma, mb)]
    if (np.abs(q[0] - q[1]) > 0.5).sum() < 200:
        return F
    for ra, rb, f, back in limbs(*q):
        for i, r, z in ((0, ra, f), (1, rb, back)):
            if miss(i, z, r) < 0.8 * miss(i, F[i], r):
                wide = lambda n: cv2.dilate(r.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (n, n)))
                k = np.clip(
                    cv2.GaussianBlur(
                        np.maximum(wide(21), wide(71) * (np.minimum(*q) < 0.5)).astype(np.float32), (0, 0), 3
                    ),
                    0,
                    1,
                )[..., None]
                F[i] = F[i] * (1 - k) + z * k
    return F


def carried(f, w, k):
    """Every px goes the part k of its way f and takes its way with it; w: how much it counts. -> (the way of what
    arrives at every px, how much arrives there); holes are closed from around them."""
    h, W = w.shape
    y, x = np.mgrid[0:h, 0:W].astype(np.float32)
    u, v = x + k * f[..., 0], y + k * f[..., 1]
    i, j = np.floor(u), np.floor(v)
    du, dv = u - i, v - j
    S, X, Y = (np.zeros(h * W) for _ in range(3))
    for a, b, q in ((0, 0, (1 - du) * (1 - dv)), (1, 0, du * (1 - dv)), (0, 1, (1 - du) * dv), (1, 1, du * dv)):
        p, r = (i + a).astype(np.int32), (j + b).astype(np.int32)
        ok = (p >= 0) & (r >= 0) & (p < W) & (r < h)
        n = (r * W + p)[ok]
        g = (q * w)[ok]
        S += np.bincount(n, g, h * W)
        X += np.bincount(n, g * f[..., 0][ok], h * W)
        Y += np.bincount(n, g * f[..., 1][ok], h * W)
    S = S.reshape(h, W).astype(np.float32)
    F = np.stack([X, Y], -1).reshape(h, W, 2).astype(np.float32)
    out = F / np.maximum(S, 1e-6)[..., None]
    ok = S > 0.02
    for s in (2, 5, 12):
        if ok.all():
            break
        a, b = cv2.GaussianBlur(F, (0, 0), s), cv2.GaussianBlur(S, (0, 0), s)
        n = ~ok & (b > 0.02)
        out[n] = (a / np.maximum(b, 1e-6)[..., None])[n]
        ok |= n
    out[~ok] = 0
    return out, S


def spread(z, w, sizes=(6, 20, 70)):
    """Values that are only known where w is 1, spread softly over the rest."""
    out = z * 0
    have = np.zeros(w.shape, np.float32)
    for s in sizes:
        a, b = fx.G(z * w[..., None], s), fx.G(w, s)
        k = np.clip(b * 4, 0, 1) * (1 - have)
        out += a / np.maximum(b, 1e-3)[..., None] * k[..., None]
        have += k
    return out + (z * w[..., None]).sum((0, 1)) / max(float(w.sum()), 1) * (1 - have)[..., None]


def apart(p, m):
    """An 8-bit picture and the 8-bit matte of its figure -> (the figure as a layer without the light of the wall in
    its soft edge, the wall with the figure softly closed), both float, 0..255."""
    q = halves(p).astype(np.float32)
    free = (cv2.dilate(halves(m), np.ones((7, 7), np.uint8)) < 12).astype(np.float32)
    up = lambda z: cv2.resize(z, (p.shape[1], p.shape[0]), interpolation=cv2.INTER_LINEAR)
    B = up(spread(q, free, (4, 12, 40)))
    a = m.astype(np.float32)[..., None] / 255
    I = p.astype(np.float32)
    k = up(cv2.GaussianBlur(cv2.erode(free, np.ones((3, 3), np.uint8)), (0, 0), 1.5))[..., None]
    return np.dstack([np.clip(np.minimum(I - (1 - a) * B, a * 270), 0, None), a[..., 0]]).astype(np.float32), (
        I * k + B * (1 - k)
    ).astype(np.float32)


def middle(a, b, F, q, near_px=22):
    """The picture between a and b at the part q of the way, without a matte: right for a camera that flies or a head
    that turns. Where both pictures show something different after all, the nearer real one stands."""
    h, w = a.shape[:2]
    up = lambda f: cv2.resize(cv2.GaussianBlur(f, (0, 0), 2), (w, h)) * 2
    ab, ba = up(F[0]), up(F[1])
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    W = lambda I, f, k, c=cv2.INTER_LINEAR: cv2.remap(
        I, x + f[..., 0] * k, y + f[..., 1] * k, c, borderMode=cv2.BORDER_REPLICATE
    )
    A, B = W(a, ba, q, cv2.INTER_CUBIC), W(b, ab, 1 - q, cv2.INTER_CUBIC)
    d = cv2.absdiff(A, B).max(2).astype(np.float32)
    r = np.maximum(
        np.clip((np.linalg.norm(ab + W(ba, ab, 1), axis=2) - 2) / 4, 0, 1) * np.clip((d - 8) / 16, 0, 1),
        np.clip((d - near_px) / 20, 0, 1),
    )
    X = cv2.addWeighted(A, 1 - q, B, q, 0)
    if r.max() < 0.5:
        return X
    k = max(3, w // 120) | 1
    r = cv2.GaussianBlur(
        cv2.dilate(r, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * k + 1, 2 * k + 1))), (0, 0), k * 0.6
    )[..., None]
    return np.clip(X * (1 - r) + (a if q <= 0.5 else b) * r + 0.5, 0, 255).astype(np.uint8)


def middle_figure(a, b, ma, mb, F, q, La, Lb):
    """The same with a figure that moves fast and has a matte: wall and figure are calculated apart and laid on each
    other again. The wall comes from the picture in which nothing stands before it, so no ghost of a leg stays on
    it; an arm that only one of the two pictures shows is there or not there, never half.
    La, Lb: apart(picture, matte). -> (picture, matte 0..1)"""
    h, w = a.shape[:2]
    H, W = F[0].shape[:2]
    y, x = np.mgrid[0:H, 0:W].astype(np.float32)
    s = [halves(z).astype(np.float32) for z in (a, b)]
    u = [halves(z).astype(np.float32) / 255 for z in (ma, mb)]
    R = lambda I, f: cv2.remap(I, x + f[..., 0], y + f[..., 1], cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    Y, X = np.mgrid[0:h, 0:w].astype(np.float32)
    up = lambda z: cv2.resize(z, (w, h), interpolation=cv2.INTER_LINEAR)
    T = lambda I, z, c=cv2.INTER_LINEAR: cv2.remap(I, X - z[..., 0], Y - z[..., 1], c, borderMode=cv2.BORDER_REPLICATE)
    fig, wall = [], []
    for i, (L, k) in enumerate(((La, q), (Lb, 1 - q))):
        f, g = F[i], F[1 - i]
        near = (q <= 0.5) == (i == 0)
        t = np.exp(
            -cv2.GaussianBlur(np.abs(s[i] - R(s[1 - i], f)).max(2), (0, 0), 1.2) / 24
            - np.linalg.norm(f + R(g, f), axis=2) / 8
        ).astype(np.float32)
        bare = (cv2.dilate(u[i], np.ones((5, 5), np.uint8)) < 0.04).astype(np.float32)
        z = up(spread(f, bare * (t > 0.5), (10, 40))) * 2 * k
        c, _ = carried(f, u[i] * t + 1e-4 * u[i] + 1e-9, k)
        c = up(cv2.GaussianBlur(c, (0, 0), 1.0)) * 2 * k
        there = np.clip(
            up(
                cv2.GaussianBlur(
                    cv2.morphologyEx(
                        np.minimum(carried(f, u[i], k)[1], 1),
                        cv2.MORPH_CLOSE,
                        cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13)),
                    ),
                    (0, 0),
                    0.8,
                )
            )
            * 1.25,
            0,
            1,
        )
        M = np.clip(T(L[0], c), 0, None)
        M = M * np.minimum(1, there / np.maximum(M[..., 3], 1e-3))[..., None]
        t = np.clip(T(up(cv2.GaussianBlur(t, (0, 0), 1.5)), c) * 1.35 - 0.2, 0, 1)
        fig.append((M, t * (1 - k) + (1 - t) * near))
        wall.append(
            (T(L[1], z, cv2.INTER_CUBIC), T(up(cv2.GaussianBlur(bare, (0, 0), 1.0)), z) * (1 - k) + 1e-4 * (1 + near))
        )
    (P, p), (Q, r) = wall
    k = (r / (p + r))[..., None]
    B = P * (1 - k) + Q * k
    (P, p), (Q, r) = fig
    S = P * p[..., None] + Q * r[..., None]
    m = np.minimum(np.maximum(S[..., 3], np.minimum(P[..., 3], Q[..., 3])), 1)
    S = S[..., :3] * (m / np.maximum(S[..., 3], 1e-4))[..., None]
    n, l, st, _ = cv2.connectedComponentsWithStats((m < 0.98).astype(np.uint8))
    real = np.maximum(ma, mb)
    holes = [i for i in range(1, n) if st[i, 4] < 1500 and real[l == i].mean() > 150]
    # small gaps inside the figure that neither of the two pictures has
    if holes:
        k = cv2.GaussianBlur(
            cv2.dilate(np.isin(l, holes).astype(np.uint8), np.ones((3, 3), np.uint8)).astype(np.float32), (0, 0), 0.8
        )[..., None]
        S = (
            S * (1 - k)
            + cv2.GaussianBlur(S, (0, 0), 4) / np.maximum(cv2.GaussianBlur(m, (0, 0), 4), 0.05)[..., None] * k
        )
        m = np.maximum(m, k[..., 0])
    return np.clip(S + B * (1 - m)[..., None] + 0.5, 0, 255).astype(np.uint8), m


class Slow:
    """A real piece at any moment t, counted in its own pictures (12.5 = between two): copies are thrown out, the
    pictures in between are calculated from the movement, the matte and the ground with them. at(t) -> (8-bit
    picture, matte 0..1 or None, H or None). The same t always gives the same picture, whatever was asked before.
    first: the number of the first picture in the list.
    GIVE A MATTE when arms or legs move fast: only then they stay whole (middle_figure, .55 s for a picture of 1316
    x 740; without a matte .2 s)."""

    def __init__(s, pics, mattes=None, H=None, first=0):
        K = real_pictures(pics)
        s.I = [pics[k] for k in K]
        s.m = [mattes[k] for k in K] if mattes is not None else None
        s.H = [H[k] for k in K] if H is not None else None
        s.a = first + K[0]
        s.step = (K[-1] - K[0]) / max(1, len(K) - 1)
        s.copies = len(pics) - len(K)
        s.flow = functools.lru_cache(2)(lambda i: ways(s.I[i], s.I[i + 1], *(s.m[i : i + 2] if s.m else ())))
        s.parts = functools.lru_cache(3)(lambda i: apart(s.I[i], s.m[i]))

    def at(s, t):
        u = min(max((t - s.a) / s.step, 0), len(s.I) - 1)
        i = min(int(u + 1e-6), max(len(s.I) - 2, 0))
        q = u - i
        if q < 0.04 or q > 0.96 or len(s.I) < 2:
            j = i + (q > 0.5)
            x, m = s.I[j], s.m[j].astype(np.float32) / 255 if s.m else None
        elif s.m:
            x, m = middle_figure(s.I[i], s.I[i + 1], s.m[i], s.m[i + 1], s.flow(i), q, s.parts(i), s.parts(i + 1))
        else:
            x, m = middle(s.I[i], s.I[i + 1], s.flow(i), q), None
        if s.H is None:
            return x, m, None
        h, w = x.shape[:2]
        c = np.float32([[[0, h * 0.4]], [[w, h * 0.4]], [[w, h]], [[0, h]]])
        a, b = (cv2.perspectiveTransform(c, s.H[j])[:, 0] for j in (i, min(i + 1, len(s.H) - 1)))
        return x, m, cv2.getPerspectiveTransform(c[:, 0], (a * (1 - q) + b * q).astype(np.float32))


def dark_figure(x, least=3000, wall=0.16, stop=None):
    """The 8-bit matte of a dark figure before a pale wall, without a net: how much light of the wall every px takes
    away, so the soft edge of a fast leg is right too. Skin counts by its red. Only pieces of `least` px and more.
    wall: linear light over which a px is wall. stop: nothing right of this column (dark things that stand there)."""
    f = cv2.GaussianBlur(fx.lin(x), (0, 0), 1.0)
    L = fx.lin(x) @ LUM
    w = cv2.erode((f @ LUM > wall).astype(np.float32), np.ones((9, 9), np.uint8))
    B = np.maximum(fx.G(L * w, 46) / np.maximum(fx.G(w, 46), 0.02), 0.02)
    a = np.clip((np.clip(1 - L / B, 0, 1) - 0.10) / 0.85, 0, 1)
    a = np.maximum(
        a,
        np.clip((f[..., 2] / np.maximum(f.sum(2), 1e-3) - 0.375) * 16, 0, 1)
        * np.clip((0.62 - f[..., 1] / B) / 0.2, 0, 1),
    )
    if stop:
        a[:, stop:] = 0
    n, l, s, _ = cv2.connectedComponentsWithStats((a > 0.35).astype(np.uint8))
    k = np.isin(l, [i for i in range(1, n) if s[i, 4] >= least]).astype(np.uint8)
    k = cv2.GaussianBlur(
        cv2.dilate(k, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (27, 27))).astype(np.float32), (0, 0), 3
    )
    return (a * np.clip(k * 1.6 - 0.3, 0, 1) * 255 + 0.5).astype(np.uint8)


# ------------------------------------------------------------------ the ground
def follow(pic, n, key, mask, ransac=1.0, points=900):
    """The ground of a real moving video. pic(i): grey picture i, mask: uint8, only FLAT ground in the key picture.
    Gives H (a list of 3 x 3: px of the key picture -> px of picture i) and a report {i: (mean error px, share of
    the points that agree, how many points)}.
    Every picture is warped BACK into the key picture and only the small rest is measured, twice: straight from the
    key to a far picture fails."""
    cl = cv2.createCLAHE(3.0, (8, 8))
    A = cl.apply(pic(key))
    h_, w_ = A.shape
    p = cv2.goodFeaturesToTrack(A, points, 0.002, 7, mask=mask)
    H = {key: np.eye(3)}
    E = {key: (0.0, 1.0, len(p))}
    o = dict(winSize=(31, 31))

    def lk(a, b, lev):
        q, s, _ = cv2.calcOpticalFlowPyrLK(a, b, p, None, maxLevel=lev, **o)
        r, s2, _ = cv2.calcOpticalFlowPyrLK(b, a, q, None, maxLevel=lev, **o)
        return q, (s[:, 0] == 1) & (s2[:, 0] == 1) & (np.linalg.norm((r - p)[:, 0], axis=1) < 0.7)

    for way in (1, -1):
        h = np.eye(3)
        v = np.eye(3)
        for i in range(key + way, n if way > 0 else -1, way):
            g = v @ h
            b = cl.apply(pic(i))
            r = None
            for step in (3, 1):
                q, ok = lk(A, cv2.warpPerspective(b, np.linalg.inv(g), (w_, h_)), step)
                e = cv2.perspectiveTransform(p, g)[:, 0]
                ok &= (e[:, 0] > 8) & (e[:, 1] > 8) & (e[:, 0] < w_ - 8) & (e[:, 1] < h_ - 8)
                if ok.sum() < 12:
                    r = None
                    break
                r, inl = cv2.findHomography(p[ok], q[ok], cv2.RANSAC, ransac)
                if r is None:
                    break
                g = g @ r
            H[i] = g / g[2, 2]
            if r is None:
                E[i] = ('LOST', 0.0, int(ok.sum()))
                continue
            err = np.linalg.norm((cv2.perspectiveTransform(p[ok], r) - q[ok])[inl[:, 0] == 1][:, 0], axis=1).mean()
            v = g @ np.linalg.inv(h)
            v /= v[2, 2]
            h = H[i]
            E[i] = (round(float(err), 2), round(float(inl.mean()), 2), int(ok.sum()))
    return [H[i] for i in range(n)], E


def follow_marks(pics, key, land, mattes=None, n=24, r=(30, 20), reach=12, least=0.86):
    """The ground under a camera that nearly stands (tripod, slow swing), when it is smooth and has few marks: the n
    strongest marks (scratches, stains) are looked for in every picture as small pictures of 60 x 40 px, exact to a
    part of a px; from all of them together shift, turn and size. Gives H and a report like follow (.2 s for 50
    pictures). On a smooth studio floor .25 px of error are left where follow() shivers by 5 px."""
    h, w = pics[0].shape[:2]
    E = [cv2.GaussianBlur(cv2.cvtColor(z, cv2.COLOR_BGR2GRAY), (0, 0), 1.1).astype(np.float32) for z in pics]
    rx, ry = r
    A = E[key]
    gx, gy = cv2.Sobel(A, cv2.CV_32F, 1, 0), cv2.Sobel(A, cv2.CV_32F, 0, 1)
    taken = lambda m: cv2.dilate((m > 12).astype(np.uint8), np.ones((9, 9), np.uint8))
    m = np.zeros((h, w), np.uint8)
    cv2.fillPoly(m, [np.int32(land)], 1)
    box = lambda z: cv2.boxFilter(z, -1, (2 * rx, 2 * ry), borderType=cv2.BORDER_CONSTANT)
    ok = box((m if mattes is None else m * (1 - taken(mattes[key]))).astype(np.float32)) > 0.999
    ok[:ry] = ok[h - ry :] = 0
    ok[:, :rx] = ok[:, w - rx :] = 0
    a, c, d = box(gx * gx), box(gy * gy), box(gx * gy)
    s = np.where(ok, (a + c) / 2 - np.sqrt(((a - c) / 2) ** 2 + d * d), 0)
    P = []
    peak = lambda a, b, c: (
        0.0 if abs(a - 2 * b + c) < 1e-9 else float(np.clip(0.5 * (a - c) / (a - 2 * b + c), -0.5, 0.5))
    )
    while len(P) < n and s.max() > 0:
        y, x = np.unravel_index(int(np.argmax(s)), s.shape)
        P.append((float(x), float(y)))
        s[max(0, y - ry) : y + ry, max(0, x - rx) : x + rx] = 0
    H = {key: np.eye(3)}
    rep = {key: (0.0, 1.0, len(P))}
    for way in (1, -1):
        g = np.eye(3)
        for i in range(key + way, len(pics) if way > 0 else -1, way):
            bad = taken(mattes[i]) if mattes is not None else np.zeros((h, w), np.uint8)
            p, q = [], []
            for x, y in P:
                e = g @ np.array([x, y, 1.0])
                X, Y = int(round(e[0])) - rx - reach, int(round(e[1])) - ry - reach
                x0, y0, x1, y1 = max(0, X), max(0, Y), min(w, X + 2 * (rx + reach)), min(h, Y + 2 * (ry + reach))
                if (
                    x1 - x0 < 2 * rx + 4
                    or y1 - y0 < 2 * ry + 4
                    or bad[max(0, Y + reach) : Y + reach + 2 * ry, max(0, X + reach) : X + reach + 2 * rx].mean() > 0.02
                ):
                    continue
                z = cv2.matchTemplate(
                    E[i][y0:y1, x0:x1], A[int(y) - ry : int(y) + ry, int(x) - rx : int(x) + rx], cv2.TM_CCOEFF_NORMED
                )
                _, c, _, (u, k) = cv2.minMaxLoc(z)
                if c >= least and 0 < u < z.shape[1] - 1 and 0 < k < z.shape[0] - 1:
                    p.append((x, y))
                    q.append(
                        (
                            x0 + u + rx + peak(z[k, u - 1], z[k, u], z[k, u + 1]),
                            y0 + k + ry + peak(z[k - 1, u], z[k, u], z[k + 1, u]),
                        )
                    )
            if len(p) < 4:
                H[i] = g
                rep[i] = ('LOST', 0.0, len(p))
                continue
            p, q = np.float32(p), np.float32(q)
            d = np.median(q - p, axis=0)
            keep = np.linalg.norm(q - p - d, axis=1) < 5
            M, inl = (
                cv2.estimateAffinePartial2D(p[keep], q[keep], method=cv2.RANSAC, ransacReprojThreshold=1.2)
                if keep.sum() >= 4
                else (None, None)
            )
            if M is None or inl.sum() < 4 or abs(M[0, 0] - 1) > 0.05 or abs(M[1, 0]) > 0.05:
                M = np.float64([[1, 0, d[0]], [0, 1, d[1]]])
                inl = np.ones((int(keep.sum()), 1), np.uint8)
            g = np.vstack([M, [0, 0, 1]])
            H[i] = g
            rep[i] = (
                round(float(np.median(np.linalg.norm(cv2.transform(p[None], M)[0] - q, axis=1))), 2),
                round(float(inl.sum()) / len(p), 2),
                int(inl.sum()),
            )
    return [H[i] for i in range(len(pics))], rep


class Floor:
    """The ground as a real place in metres, at ONE moment (H). X to the right, Z away from the camera, Y up; 0, 0
    lies under the camera of the key picture. horizon: the row of the key picture in which the floor would end,
    lens: focal length in px, high: height of the camera in metres."""

    def __init__(s, w, h, horizon, lens, high, H=None):
        s.w, s.h, s.f, s.c, s.y, s.hc, s.t = (
            w,
            h,
            float(lens),
            (w / 2, h / 2),
            float(horizon),
            float(high),
            math.atan2(h / 2 - horizon, lens),
        )
        s.H = np.eye(3) if H is None else H

    def now(s, H):
        """The same ground at another moment."""
        return Floor(s.w, s.h, s.y, s.f, s.hc, H)

    def ground(s, x, y):
        """Px of the key picture -> (X, Z) in metres; also with arrays (above the horizon: Z < 0)."""
        a, b = (x - s.c[0]) / s.f, (y - s.c[1]) / s.f
        dy, dz = b * math.cos(s.t) + math.sin(s.t), math.cos(s.t) - b * math.sin(s.t)
        dy = np.where(np.abs(dy) < 1e-6, 1e-6, dy)
        return np.array([a * s.hc / dy, dz * s.hc / dy])

    def key(s, X, Z, Y=0.0):
        """A point of the place -> its px in the key picture."""
        a = s.hc - Y
        yc, zc = a * math.cos(s.t) - Z * math.sin(s.t), a * math.sin(s.t) + Z * math.cos(s.t)
        return np.array([s.c[0] + s.f * X / zc, s.c[1] + s.f * yc / zc])

    def carry(s, p):
        return cv2.perspectiveTransform(np.float32([[p]]), s.H)[0, 0]

    def at(s, X, Z, Y=0.0):
        """A point of the place -> its px in the picture of this moment. Y: what stands on the ground stands across
        the horizon of this moment."""
        a = s.key(X, Z)
        q = s.carry(a)
        if not Y:
            return q
        k = np.linalg.norm(s.carry((a[0] + 8, a[1])) - s.carry((a[0] - 8, a[1]))) / 16
        l = np.linalg.inv(s.H).T @ np.array([0, 1, -s.y])
        n = l[:2] / np.linalg.norm(l[:2])
        n = n if n[1] > 0 else -n
        o = s.key(X, Z, Y) - a
        return q + (np.array([n[1], -n[0]]) * o[0] + n * o[1]) * k

    def plane(s, cam, size, step=8):
        """(X, Z) in metres of every step-th px of the screen (for light that lies on the floor); above the horizon Z
        is negative."""
        v, u = np.mgrid[0 : size[1] // step + 1, 0 : size[0] // step + 1].astype(np.float32) * step
        p = np.stack([(u - size[0] / 2) / cam[2] + cam[0], (v - size[1] / 2) / cam[2] + cam[1]], -1)
        k = cv2.perspectiveTransform(p, np.linalg.inv(s.H))
        return s.ground(k[..., 0], k[..., 1])


class Ground:
    """A real moving video and its flat ground, followed once (about 4 s): keep it with T.cache. at(t) -> (8-bit
    picture, matte or None, Floor) at the moment t, counted in the pictures of the piece, also between two
    pictures.
    pics: a folder or a list of 8-bit pictures (blur strangers BEFORE you give them). key: number of the key
    picture. land: a polygon in its px, only flat free ground (no people, no walls, nothing that stands). horizon,
    lens, high: see Floor. mattes: a folder or a list of 8-bit alphas of what walks in front, or a function picture
    -> alpha (dark_figure); they are also kept out of the measurement.
    shrink: 2 = the measurement works on half the size (for 1920 px and more). n: only the first n pictures are
    read (one of 1920 x 1080 costs 6 MB). ransac: 1.0 for a room, 1.5 for a land with hills and houses.
    still=True: the camera (nearly) stands: follow_marks measures instead of follow; right for smooth floors with
    few marks, 8 of them are enough.
    report: {picture: (mean error px, share of points that agree, points)}. good: (first, last) picture that may be
    used. A moment outside is refused."""

    def __init__(
        s, pics, key, land, horizon, lens, high, mattes=None, n=None, shrink=1, ransac=1.0, need=None, still=False
    ):
        I = pictures(pics, n)
        M = (
            [mattes(z) for z in I]
            if callable(mattes)
            else pictures(mattes, len(I), cv2.IMREAD_GRAYSCALE) if mattes is not None else None
        )
        need = need or (8 if still else 30)
        assert M is None or len(M) == len(I), 'mattes are not complete: %d of %d' % (len(M), len(I))
        h, w = I[0].shape[:2]
        m = np.zeros((h, w), np.uint8)
        cv2.fillPoly(m, [np.int32(land)], 255)
        q = lambda z: z if shrink == 1 else cv2.resize(z, (w // shrink, h // shrink), interpolation=cv2.INTER_AREA)
        if M is not None:
            m[cv2.dilate(M[key], np.ones((25, 25), np.uint8)) > 20] = 0
        if still:
            H, s.report = follow_marks(I, key, land, M)
        else:
            H, s.report = follow(
                lambda i: cv2.cvtColor(q(I[i]), cv2.COLOR_BGR2GRAY),
                len(I),
                key,
                (q(m) > 200).astype(np.uint8) * 255,
                ransac,
            )
            D = np.diag([w / (w // shrink), h / (h // shrink), 1.0])
            H = [D @ x @ np.linalg.inv(D) for x in H]
        bad = [i for i, e in s.report.items() if e[0] == 'LOST' or e[2] < need]
        a, b = max([i + 1 for i in bad if i < key] + [0]), min([i - 1 for i in bad if i > key] + [len(I) - 1])
        s.good = (a, b)
        assert b - a >= 12, 'this ground cannot be followed: %s' % s.report
        s.key, s.w, s.h = key, w, h
        s.row = Slow(I[a : b + 1], M and M[a : b + 1], H[a : b + 1], a)
        s.floor = Floor(w, h, horizon, lens, high)

    def at(s, t):
        assert (
            s.good[0] - 0.51 <= t <= s.good[1] + 0.51
        ), 'the ground is only known from picture %d to %d, not at %.1f' % (*s.good, t)
        x, m, H = s.row.at(t)
        return x, m, s.floor.now(H)


def screen(q, cam, size):
    """Points of the picture -> px of the screen."""
    return (np.float32(q) - np.float32(cam[:2])) * cam[2] + np.float32([size[0] / 2, size[1] / 2])


def aim(floor, look, size, zoom=1.0):
    """The camera that keeps the point `look` of the key picture in the middle, as far as the picture reaches. An axis
    in which the picture is less than 5 percent larger than the screen stands still: a way that ends after three px
    would look like a hiccup."""
    w, h = floor.w, floor.h
    s = max(size[0] / w, size[1] / h) * zoom
    p = floor.carry(look) if look is not None else (w / 2, h / 2)
    one = lambda v, full, half: min(max(float(v), half), full - half) if full - 2 * half > 0.05 * full else full / 2
    return (one(p[0], w, size[0] / 2 / s), one(p[1], h, size[1] / 2 / s), s, 0.0)


def warp(T, q, size, flag=cv2.INTER_LINEAR):
    """A flat texture into the four corners q of the screen: left foot, right foot, right top, left top."""
    h, w = T.shape[:2]
    return np.clip(
        cv2.warpPerspective(
            T,
            cv2.getPerspectiveTransform(np.float32([[0, h - 1], [w - 1, h - 1], [w - 1, 0], [0, 0]]), np.float32(q)),
            size,
            flags=flag,
        ),
        0,
        None,
    )


def net(x, floor, cam, size, every=0.5, X=(-3, 4), Z=(1.2, 7), colour=(0, 1, 1)):
    """The proof before anything stands: a net of lines on the ground, `every` metres. Its squares lie like tiles and
    do not slide, or horizon, lens or land are wrong."""
    for a in np.arange(X[0], X[1] + 1e-6, every):
        p, q = (screen(floor.at(a, z), cam, size) for z in Z)
        cv2.line(x, tuple(int(v) for v in p), tuple(int(v) for v in q), colour, 1, cv2.LINE_AA)
    for b in np.arange(Z[0], Z[1] + 1e-6, every):
        p, q = (screen(floor.at(a, b), cam, size) for a in X)
        cv2.line(x, tuple(int(v) for v in p), tuple(int(v) for v in q), colour, 1, cv2.LINE_AA)
    return x
