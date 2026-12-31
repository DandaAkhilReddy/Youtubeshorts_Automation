"""same_spot.py: many real pictures of the SAME person, machine or word, always on the same spot and in the same size;
the world around it changes every four pictures. Then the chain stops on its word, and the last one lives and stays.

WHAT ONE SEES. The eyes stand still in the middle of the screen. Blue studio, white studio, burning red, dark:
everything around them jumps. Then it stops: one picture moves, a little too bright at first, and rests. The eyes are
still on the same spot when the head turns.
HOW MANY PICTURES. FOUR OR FIVE GOOD FACES ARE BETTER THAN EIGHT. The first one stands 12 to 16 pictures (under the
words before), the others 4 each (things 3), the whole chain 32 at most; different people who are counted ("six
cooks") 10 to 14 each, with a name strap. The last one begins on the first picture of its word and stands 45 or more.
WHICH PICTURES. Sharp ones: chain(...) refuses a picture that would be enlarged more than 2.1 times or does not fill
the screen. Both eyes free and open, no hair over a pupil. At least every second picture is bright or has a strong
colour: five dark ones one after the other are a hole.
HOW STRONG. Hard cuts, no blur, no fade, and NOTHING GROWS while the chain runs: the changing is the movement (only the
first picture, which stands longer, creeps .1 percent a picture). Both points of every picture lie on the same two
points of the screen, turned up to 19 degrees for that; how exact it looks depends on how exactly you read them (aim at
3 px of the screen). All faces have the same light (mean .19, factor .55 to 2.0), their colours stay different. After
the stop the camera goes with the eyes (follow_points) and grows .1 percent a picture.
IT NEEDS. For every picture two fixed points: both pupils, both ends of the word, both wheels. Read them by eye on an
enlarged picture with a grid: look(picture, a, b) shows them; an automatic finder was wrong in 5 of 10. Every picture
with its own source.
SORT FROM BRIGHT TO DARK (order(...) does it): then the light of the whole picture jumps once, not at every cut. More
than three flashes in a second are dangerous for people who are sensitive to light; flashes(...) counts them.
NEVER. People who only look alike or are in the same story by chance: the chain says "these belong together". A face
under 4 pictures. Directly before or after another fast place. The chain counts as ONE picture: it is the only fast place that
a calm film may have.
SOUND. relay_tick on every change except the last, bigline where it stops.

    import ground, same_spot as ss
    C = T.cache('faces', lambda: ss.chain([(picture, a, b), ...], T.size))
    L = T.cache('last', lambda: ground.Slow(ground.pictures(folder)))
    E = T.cache('eyes', lambda: ss.follow_points(L, a, b, 100))
    x = ss.same_spot(f, C, L, E, T.word('robot'), when=lambda t: 100 + .5 * t)

About .05 s a picture in the chain, .2 s after it. See it: npm run news -- vfx demo same_spot
"""

import math

import cv2
import numpy as np

import fx
from ground import FULL, LUM, SPLIT, SPLIT_OLD, Slow

# where both pupils stand: the whole face from the hair to the chin, chin above the captions
EYES = {
    SPLIT: ((430, 500), (650, 500)),
    SPLIT_OLD: ((440, 400), (640, 400)),
    FULL: ((420, 700), (660, 700)),
}


def on_spot(a, b, size=SPLIT, spot=None, turn=19):
    """The camera that puts the points a, b of a picture onto the two points `spot` of the screen; never turned more
    than `turn` degrees."""
    A, B = spot or EYES[size]
    a, b, A, B = (complex(*z) for z in (a, b, A, B))
    s = (B - A) / (b - a)
    t = math.degrees(np.angle(s))
    u = math.radians(min(max(t, -turn), turn))
    s = abs(s) * complex(math.cos(u), math.sin(u))
    c = (a + b) / 2 + (complex(size[0] / 2, size[1] / 2) - (A + B) / 2) / s
    return (c.real, c.imag, abs(s), math.degrees(u))


def misses(pic, cam, size):
    """How many px of the screen lie outside of the picture, at the worst corner (0: it fills the screen)"""
    a = cam[2] * complex(math.cos(math.radians(cam[3])), math.sin(math.radians(cam[3])))
    h, w = pic.shape[:2]
    z = [
        complex(cam[0], cam[1]) + complex(x - size[0] / 2, y - size[1] / 2) / a
        for x in (0, size[0])
        for y in (0, size[1])
    ]
    return max(0.0, max(max(-p.real, p.real - w, -p.imag, p.imag - h) for p in z) * cam[2])


def face_light(x, spot):
    """Mean light of what stands on the spot: from above the eyes to the mouth."""
    (ax, ay), (bx, by) = spot
    d = math.hypot(bx - ax, by - ay)
    u, v = (ax + bx) / 2, (ay + by) / 2
    return float(x[max(0, int(v - 0.7 * d)) : int(v + 1.2 * d), max(0, int(u - 0.8 * d)) : int(u + 0.8 * d)].mean())


def chain(faces, size=SPLIT, spot=None, light=0.19, turn=19, edge=6, large=2.1):
    """The pictures of the chain, made once: faces = [(8-bit picture, point a, point b), ...] in their order. Gives a
    list of finished 8-bit pictures of the size of the screen.
    edge: so many px may be missing at a corner (they are mirrored). large: so many times a picture may be enlarged
    (it stays sharp up to 2.1); more, and the picture is refused. What is enlarged gets a little of its crispness
    back."""
    spot = spot or EYES[size]
    C = []
    for i, (p, a, b) in enumerate(faces):
        # a white wall behind the face stays under burnt white
        c = on_spot(a, b, size, spot, turn)
        m = misses(p, c, size)
        assert m <= edge, 'picture %d of the chain does not fill the screen: %d px are missing' % (i, m)
        assert (
            c[2] <= large
        ), 'picture %d of the chain would be enlarged %.1f times: it is too small, take another one' % (i, c[2])
        x = fx.lin(fx.view(p, c, size))
        x = (
            np.clip(x + 0.38 * min(1, c[2] - 1) * (x - cv2.GaussianBlur(x, (0, 0), 0.8 * c[2])), 0, 1)
            if c[2] > 1.15
            else x
        )
        x = x * float(np.clip(light / max(face_light(x, spot), 1e-4), 0.55, 2.0))
        C.append(fx.out8(np.where(x > 0.55, 0.55 + 0.29 * (1 - np.exp(-np.maximum(x - 0.55, 0) / 0.29)), x)))
    return C


def order(C):
    """The numbers of the pictures from bright to dark."""
    return sorted(
        range(len(C)),
        key=lambda i: -float((fx.lin(cv2.resize(C[i], (64, 64), interpolation=cv2.INTER_AREA)) @ LUM).mean()),
    )


def flashes(C, last=None):
    """How many cuts of the chain are a flash (the mean light of the screen jumps by 10 percent of white or more, and
    the darker one is under 80): one is fine, three are forbidden."""
    l = [
        float((fx.lin(cv2.resize(p, (64, 64), interpolation=cv2.INTER_AREA)) @ LUM).mean())
        for p in C + ([last] if last is not None else [])
    ]
    return sum(abs(a - b) >= 0.10 and min(a, b) < 0.8 for a, b in zip(l, l[1:]))


def look(pic, a, b, wide=900):
    """To check two points by eye: the place round them, enlarged, with a grid every 10 px and a cross on each."""
    (ax, ay), (bx, by) = a, b
    d = math.hypot(bx - ax, by - ay) * 1.1
    x0, y0, x1, y1 = (
        int(max(0, (ax + bx) / 2 - d)),
        int(max(0, (ay + by) / 2 - d * 0.5)),
        int((ax + bx) / 2 + d),
        int((ay + by) / 2 + d * 0.5),
    )
    z = pic[y0:y1, x0:x1]
    s = wide / z.shape[1]
    z = cv2.resize(z, None, fx=s, fy=s, interpolation=cv2.INTER_CUBIC)
    for u in range(x0 - x0 % 10 + 10, x1, 10):
        cv2.line(z, (int((u - x0) * s), 0), (int((u - x0) * s), z.shape[0]), (90, 90, 90), 1)
    for v in range(y0 - y0 % 10 + 10, y1, 10):
        cv2.line(z, (0, int((v - y0) * s)), (z.shape[1], int((v - y0) * s)), (90, 90, 90), 1)
    for u, v in (a, b):
        cv2.drawMarker(z, (int((u - x0) * s), int((v - y0) * s)), (0, 255, 255), cv2.MARKER_CROSS, 26, 2, cv2.LINE_AA)
    return z


def follow_points(row, a, b, start, end=None, calm=1.6):
    """The way of two points of a face through a real video (ground.Slow): the face around them is followed (about 100
    small marks, from picture to picture), its way is made a little calm (calm: in real pictures), so the camera
    that goes with it does not shiver. a, b: the points at the moment start. -> a function moment t -> (a, b), for
    same_spot(points=...)."""
    u = lambda t: min(max((t - row.a) / row.step, 0), len(row.I) - 1)
    i0 = int(round(u(start)))
    i1 = len(row.I) - 1 if end is None else min(len(row.I) - 1, int(math.ceil(u(end))) + 1)
    g = [cv2.cvtColor(row.I[i], cv2.COLOR_BGR2GRAY) for i in range(i0, i1 + 1)]
    d = math.hypot(b[0] - a[0], b[1] - a[1])
    m = np.zeros(g[0].shape, np.uint8)
    cv2.ellipse(
        m,
        (int((a[0] + b[0]) / 2), int((a[1] + b[1]) / 2 + 0.25 * d)),
        (int(0.95 * d), int(0.8 * d)),
        0,
        0,
        360,
        255,
        -1,
    )
    p = cv2.goodFeaturesToTrack(g[0], 160, 0.006, max(4, int(d / 24)), mask=m)
    p0 = p.copy()
    ok = np.ones(len(p), bool)
    W = [np.float64([[1, 0, 0], [0, 1, 0]])]
    o = dict(winSize=(25, 25), maxLevel=3)
    for x, y in zip(g, g[1:]):
        q, s, _ = cv2.calcOpticalFlowPyrLK(x, y, p, None, **o)
        r, s2, _ = cv2.calcOpticalFlowPyrLK(y, x, q, None, **o)
        ok &= (s[:, 0] == 1) & (s2[:, 0] == 1) & (np.linalg.norm((r - p)[:, 0], axis=1) < 0.8)
        p = q
        assert ok.sum() >= 12, 'the face is lost after %d real pictures' % len(W)
        W.append(cv2.estimateAffinePartial2D(p0[ok], p[ok], method=cv2.RANSAC, ransacReprojThreshold=1.5)[0])
    P = np.array([[M[:, :2] @ np.array(z) + M[:, 2] for z in (a, b)] for M in W])
    n = len(P)
    k = np.exp(-0.5 * ((np.arange(n)[:, None] - np.arange(n)[None]) / calm) ** 2) if calm else np.eye(n)
    X = np.stack([np.ones(n), np.arange(n)], 1)
    out = np.empty_like(P)
    # a small straight line through its neighbours: calm, and never late
    for i in range(n):
        w = k[i][:, None] * X
        out[i] = (np.array([1.0, i]) @ np.linalg.lstsq(w.T @ X, w.T @ P.reshape(n, 4), rcond=None)[0]).reshape(2, 2)

    def at(t):
        v = min(max(u(t) - i0, 0), n - 1)
        i = min(int(v), max(n - 2, 0))
        q = v - i
        z = out[i] * (1 - q) + out[min(i + 1, n - 1)] * q
        return tuple(z[0]), tuple(z[1])

    return at


def same_spot(
    f, C, last, points, on, when=lambda t: t, each=4, size=SPLIT, spot=None, light=1.0, bright=0.25, grow=0.001, turn=19
):
    """Picture f, linear light.
    C: chain(...). on: first picture of the word on which it stops: the chain fills the pictures before it (the
    first one stands longer if there are more, and the chain begins later in itself if there are fewer). last:
    ground.Slow (a running real video, slowed without a hop) or one 8-bit picture.
    points: its two points at the moment it begins, or follow_points(...): then the camera goes with them and they
    stay on the spot until the end. when(t): its moment t pictures after the stop. light: factor for it. bright: so
    much too bright at first. grow: its growth a picture."""
    spot = spot or EYES[size]
    mx, my = (spot[0][0] + spot[1][0]) / 2, (spot[0][1] + spot[1][1]) / 2
    if f < on:
        # the first picture stands from 0 on
        i = max(0, len(C) - 1 - (on - 1 - f) // each)
        n = f - (on - each * len(C)) if i else f
        if i or on - each * (len(C) - 1) < 2 * each:
            return fx.lin(C[i])
        g = 1 + grow * n
        return fx.lin(fx.view(C[0], (mx + (size[0] / 2 - mx) / g, my + (size[1] / 2 - my) / g, g, 0.0), size))
    t = f - on
    go = points if callable(points) else (lambda t: points)
    c = on_spot(*go(when(0)), size, spot, turn)
    a, b = go(when(t))
    g = (1 + grow) ** t
    u = complex(size[0] / 2 - mx, size[1] / 2 - my) / (
        c[2] * g * complex(math.cos(math.radians(c[3])), math.sin(math.radians(c[3])))
    )
    c = ((a[0] + b[0]) / 2 + u.real, (a[1] + b[1]) / 2 + u.imag, c[2] * g, c[3])
    p = last.at(when(t))[0] if isinstance(last, Slow) else last
    return fx.lin(fx.view(p, c, size)) * light * (1 + bright * 0.9**t)
