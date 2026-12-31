"""number_stands.py: a solid number counts up on the REAL floor of a moving video and stays there, as if somebody had
built it.

WHAT ONE SEES. A real video runs, its camera moves. The room gets a little darker, a pool of light stays on the floor.
In it a thick coloured number comes up out of the floor, runs from small values to the true one, big steps first, and
stops on its word. The figure passes in front of it, the camera goes on, the number keeps its place on the ground.
WHICH VIDEO. This decides everything. A calm, clean room, ONE figure, a free floor, no crowd, no shelves, nothing
funny. A hall full of things makes the best number look cheap. The number has a COLOUR that the room does not have.
HOW MANY PICTURES. The room gets darker in 10 (on-27 to on-17), the number comes out of the floor in 5 and counts for
17 (value = end * (1 - (1 - t)^2)). On `on`, the first picture of its word, the true number stands, its unit comes with
it, a small thud. Then it stands 28 pictures or more. Never a longer run than 17: while it runs it shows wrong values.
A small line that says what was counted (fx.small) comes one picture after the landing.
HOW STRONG. Coloured number: the room at 80 percent of its light, the pool 92 (room=.80, pool=.92). White number: room
48, pool 66, else it cannot be read. The figure keeps all of its light (matte). Letters .60 m high = about 250 px,
thickness .14 m, turned 7 degrees. Its light at the landing +14 percent, gone in 8 pictures; thud 4 px.
IT NEEDS. A real video with 30 percent or more flat, free ground (Ground of ground.py follows it once and refuses a bad
one), and a figure that does not stand where the label is written (x 45 to 370, y 100 to 150). still=True for a camera
that nearly stands on a smooth floor, else the free camera (30 points or more).
WHAT PASSES IN FRONT OF THE NUMBER needs a matte: ground.dark_figure (a dark figure before a pale wall, no net) or
mattes.py.
THE SHADOW falls where the real shadows of that video fall: look at the feet and set cast=(metres to the right, metres
away from us, how dark) for one metre of height.
THE CAMERA. cam=function: it goes with the figure first and then makes room for the number. The number is glued to the
floor, so every movement of the camera shows that it really stands there. While it is read the camera creeps .09
percent a picture.
WHILE IT COUNTS IT HAS NO UNIT: "300 KG" on a still picture would be a false statement, a bare 300 is only a counter.
NEVER. A number that is not in proof.md. More than one in a film. So that it could be a real sign of that place: solid
letters, and the label says "our effects". Not on water, crowds, over cuts or fast swings. No digit where the captions
stand.
SOUND. count_tick on every second picture of the count, bigline and thud_small on `on`, then nothing.

    import ground, number_stands as ns
    G = T.cache('floor', lambda: ground.Ground(fx.REAL + '/04-hall-a', key=24, land=[(420, 380), ...], horizon=240,
                                               lens=900, high=1.0, mattes=ground.dark_figure))
    x = ns.number_stands(f, G, 400, 'KG', T.word('hundred'), foot=(500, 625), when=lambda f: 8 + .5 * f,
                         look=(700, 400), room=.80, pool=.92, cast=(.5, .14, .4), **ns.RED)

About 1 s a picture on one core with a figure in front of it, .5 s without. See it: npm run news -- vfx demo
number_stands
"""

import functools
import math

import cv2
import numpy as np

import fx
from ground import FULL, LUM, SPLIT, SPLIT_OLD, Ground, aim, apart, screen, warp  # noqa: F401

# a colour that hardly any room has: number_stands(..., **RED)
RED = dict(top=(70, 70, 245), low=(28, 18, 150))


# ------------------------------------------------------------------ the number
def count(f, on, run, end):
    """The value on picture f: big steps first, the true number stands on `on`."""
    return end if f >= on else end * (1 - (1 - fx.unit(f, on - run, on)) ** 2)


@functools.lru_cache(96)
def glyph(text, px, font=fx.ANTON):
    """One digit or one unit as a mask px + 8 rows high whose LAST ROW IS THE FOOT; Telugu words whole, with their own
    font, standing on their lowest point."""
    from PIL import Image, ImageDraw, ImageFont

    te = any('\u0c00' <= c <= '\u0c7f' for c in text)
    f, probe = (fx.TELUGU, '\u0c2e') if te else (font, 'H')
    Q = 3
    b = ImageFont.truetype(f, 600).getbbox(probe, anchor='ls')
    t = ImageFont.truetype(f, max(8, round(600 * px * Q / -b[1])))
    l, a, r, d = t.getbbox(text, anchor='ls')
    foot = max(d, 0) if te or text == ',' else 0
    H = (px + 8) * Q if not te else max((px + 8) * Q, foot - a + 4 * Q)
    H += -H % Q
    W = r - l + 6 * Q
    W += -W % Q
    im = Image.new('L', (W, H), 0)
    ImageDraw.Draw(im).text((3 * Q - l, H - foot), text, font=t, fill=255, anchor='ls')
    return cv2.resize(np.asarray(im), (W // Q, H // Q), interpolation=cv2.INTER_AREA).astype(np.float32) / 255


def number_mask(value, end, unit='', sign='', px=300, show=True, places=0, font=fx.ANTON):
    """The number as a flat mask, its last row is the foot, and the column where its unit begins. Every digit gets the
    same width and stands at its last place, so nothing jumps sideways while it runs; the room for unit and sign is
    kept free from the beginning. places: digits after the point. show: unit and sign are there."""
    D = [glyph(c, px, font) for c in '0123456789']
    cell = max(d.shape[1] for d in D) + round(px * 0.035)
    word = lambda v: f'{v:,.{places}f}'
    last, now = word(end), word(value).rjust(len(word(end)))
    wide = lambda c: cell if c.isdigit() else glyph(c, px, font).shape[1] + round(px * 0.02)
    X = np.cumsum([0] + [wide(c) for c in last])
    u = glyph(unit, px // 2, font) if unit else None
    g = glyph(sign, px, font) if sign else None
    x0 = g.shape[1] + round(px * 0.05) if sign else 0
    w = x0 + int(X[-1]) + (round(px * 0.05) + u.shape[1] if unit else 0)
    H = max([px + 8] + [z.shape[0] for z in (u, g) if z is not None])
    O = np.zeros((H, w), np.float32)

    def put(m, x):
        h, q = m.shape
        O[H - h :, x : x + q] = np.maximum(O[H - h :, x : x + q], m[:, : w - x])

    for i, c in enumerate(now):
        if c != ' ':
            m = glyph(c, px, font)
            put(m, x0 + int(X[i]) + (X[i + 1] - X[i] - m.shape[1]) // 2)
    if show and unit:
        put(u, w - u.shape[1])
    if show and sign:
        put(g, 0)
    return O, (w - u.shape[1] - 2 if unit else w)


def solid(m, top=(255, 255, 255), low=(250, 210, 172), light=(-0.36, -0.93), bevel=0.014):
    """The mask of flat letters -> (face, side): the lit front as a premultiplied layer, and the light of the wall
    that runs back from every edge: a side that looks up is bright (the lamps hang above), one that looks left is
    half bright, right and under dark. top, low: BGR 8 bit, the front from above to below."""
    h, w = m.shape
    y = (np.arange(h, dtype=np.float32) / h)[:, None, None]
    col = fx.lin(np.uint8([[top]])) * (1 - y) + fx.lin(np.uint8([[low]])) * y
    bv = max(2.0, h * bevel)
    d = cv2.distanceTransform((np.pad(m, 1) > 0.5).astype(np.uint8), cv2.DIST_L2, 5)[1:-1, 1:-1]
    z = cv2.GaussianBlur(np.sqrt(np.clip(1 - (1 - np.clip(d / bv, 0, 1)) ** 2, 0, 1)) * bv, (0, 0), 1.0)
    gx, gy = cv2.Sobel(z, cv2.CV_32F, 1, 0, scale=0.125), cv2.Sobel(z, cv2.CV_32F, 0, 1, scale=0.125)
    nz = 1 / np.sqrt(gx * gx + gy * gy + 1)
    lx, ly = light
    edge = np.clip(1 + 0.55 * (-gx * lx - gy * ly) * nz - 0.35 * (1 - nz), 0.45, 1.5)
    foot = 1 - 0.34 * np.exp(-(1 - y[..., 0]) * h / (0.075 * h))
    face = np.dstack([np.clip(col * 0.96 * (edge * foot)[..., None], 0, 1.25) * m[..., None], m]).astype(np.float32)
    p = np.pad(m, 8, mode='constant')
    p[-8:] = p[-9]
    b = cv2.GaussianBlur(p, (0, 0), 2.2)
    gx, gy = cv2.Sobel(b, cv2.CV_32F, 1, 0)[8:-8, 8:-8], cv2.Sobel(b, cv2.CV_32F, 0, 1)[8:-8, 8:-8]
    l = np.maximum(np.hypot(gx, gy), 1e-5)
    nx, ny = -gx / l, -gy / l
    up, side, under = np.clip(-ny, 0, 1), np.clip(-nx, 0, 1), np.clip(ny, 0, 1)
    s = 0.10 + 0.82 * up**1.4 + 0.13 * side - 0.05 * under
    tint = fx.lin(np.uint8([[low]])) * 0.55 + fx.lin(np.uint8([[top]])) * 0.45
    return face, (tint * s[..., None]).astype(np.float32)


def stand(
    x,
    floor,
    m,
    A,
    turn,
    tall,
    cam,
    size,
    up=1.0,
    deep=0.14,
    split=None,
    light=1.0,
    tint=0.12,
    gloss=0.07,
    top=(255, 255, 255),
    low=(250, 210, 172),
    cast=(0.42, -0.40, 0.58),
    veil=None,
):
    """The flat letters m (their last row is the foot) stand as a solid body on the ground of the linear picture x.
    Gives (picture, the four corners of the front on the screen).
    A: (X, Z) of their left front foot. turn: degrees (+ = the right end goes away). tall: height of the whole mask
    in metres. up: 0..1, how far they have come out of the floor. split: the column of m from which on the letters
    are only half as thick (the small unit stays readable). light: strength of their light. tint: how much of the
    floor's colour they take. gloss: how much the floor mirrors them (0 = rough).
    cast: where their shadow falls for every metre of height (metres to the right, metres away from us, how dark):
    look where the real shadows of the video fall. veil: what else lies as a shadow on them, 0..1 for every px of
    the screen."""
    face, side = solid(m, top, low)
    H = m.shape[0]
    if up < 1:
        r = max(6, round(H * up))
        m, face, side, tall = m[:r], face[:r], side[:r], tall * r / H
    d = np.array([math.cos(math.radians(turn)), math.sin(math.radians(turn))])
    b = np.array([-d[1], d[0]])
    wide = tall * m.shape[1] / m.shape[0]
    A = np.array(A, float)
    P = lambda u, v, Y=0.0: floor.at(*(A + d * u + b * v), Y)
    S = lambda *q: screen(q, cam, size)
    g = lambda v: S(P(0, v), P(wide, v), P(wide, v, tall), P(0, v, tall))
    k = float(np.linalg.norm(g(0)[3] - g(0)[0])) / 300 * (1 / max(up, 0.2) if up < 1 else 1)
    e = 0.022
    split = split or m.shape[1]
    # 1 the floor: black where it touches, two soft rings, a soft shadow under what hangs over the ground, and one
    # towards us to the right (the lamps hang behind it on the left): sharper at the foot, softer with the distance
    n = max(3, H // 45)
    touch = m[-n:].max(0)
    low_row = m.shape[0] - 1 - np.argmax(m[::-1] > 0.5, axis=0)
    hang = np.where(m.max(0) > 0.5, np.exp(-(m.shape[0] - 1 - low_row) / (0.20 * H)), 0).astype(np.float32)
    pad = 40
    strip = lambda v: np.repeat(np.pad(v, pad)[None], 48, 0).astype(np.float32)
    a0 = wide * pad / m.shape[1]
    on = lambda v, z0, z1: np.clip(
        warp(strip(v), S(P(-a0, z0), P(wide + a0, z0), P(wide + a0, z1), P(-a0, z1)), size), 0, 1
    )
    fp, hp = on(touch, -e, deep + e), on(hang, 0, deep)
    ring = lambda z, r: (lambda y: np.clip(y / max(float(y.max()), 1e-3), 0, 1))(fx.G(z, r * k))
    full = lambda z, r: np.clip(fx.G(z, r * k), 0, 1)
    cx, cz, dim = cast
    up_ = np.linspace(1, 0, m.shape[0], dtype=np.float32)[:, None]
    thick = (0.0,) if abs(cz) > 0.2 else (0.0, 0.33 * deep, 0.67 * deep, deep)
    lay = lambda T: np.max(
        [
            warp(T, S(P(0, v), P(wide, v), P(wide + cx * tall, v + cz * tall), P(cx * tall, v + cz * tall)), size)
            for v in thick
        ],
        axis=0,
    )
    cast = np.clip(
        fx.G(lay(m * (1 - up_) * (1 - 0.55 * up_)), 5 * k) + fx.G(lay(m * up_ * (1 - 0.55 * up_)), 16 * k), 0, 1
    )
    shade = (
        (1 - 0.82 * full(fp, 2.8))
        * (1 - 0.78 * ring(fp, 10))
        * (1 - 0.34 * ring(hp, 18))
        * (1 - 0.58 * ring(hp, 40))
        * (1 - dim * cast)
    )
    y = x * shade[..., None]
    near = np.clip(fx.G(hp, 46 * k), 0, 1)
    hue = (x * near[..., None]).sum((0, 1)) / max(float(near.sum()), 1e-3)
    hue = hue / max(float(hue.max()), 1e-4)
    # 2 the floor mirrors it a little, softer and weaker with the distance
    if gloss:
        r = warp(face[::-1], S(P(0, 0, -tall * 0.9), P(wide, 0, -tall * 0.9), P(wide, 0), P(0, 0)), size)
        z = warp(
            (np.linspace(1, 0, 64, dtype=np.float32) ** 2.2)[:, None].repeat(8, 1),
            S(P(-0.2, 0, -tall * 0.9), P(wide + 0.2, 0, -tall * 0.9), P(wide + 0.2, 0), P(-0.2, 0)),
            size,
        )[..., None]
        r = fx.G(r, 3.0 * k) * z + fx.G(r, 11 * k) * (1 - z) * z
        y = y + r[..., :3] * gloss * light * hue * (1 - 0.8 * full(fp, 3))[..., None]
    # 3 its body, from the back to the front, one layer every 1.2 px
    q0, q1 = g(deep), g(0)
    n = int(np.clip(np.ceil(np.abs(q1 - q0).max() / 1.2), 4, 110))
    z = np.vstack([q0, q1])
    x0, y0 = max(0, int(z[:, 0].min()) - 6), max(0, int(z[:, 1].min()) - 6)
    box = (max(8, min(size[0], int(z[:, 0].max()) + 7) - x0), max(8, min(size[1], int(z[:, 1].max()) + 7) - y0))
    L = np.dstack([side * m[..., None], m]).astype(np.float32)
    B = L.copy()
    B[:, split:] = 0
    C = np.zeros((box[1], box[0], 4), np.float32)
    o = np.float32([x0, y0])
    for j in range(n):
        t = j / n
        w = np.clip(warp(L if t >= 0.5 else B, g(deep * (1 - t)) - o, box), 0, 1)
        w[..., :3] *= 0.80 + 0.20 * t
        C = C * (1 - w[..., 3:4]) + w
    F = warp(face, q1 - o, box)
    F[..., :3] *= light
    C[..., :3] *= light
    C = C * (1 - np.clip(F[..., 3:4], 0, 1)) + F
    C = cv2.GaussianBlur(C, (0, 0), 0.75)
    C[..., :3] *= ((1 - tint) + tint * hue) * (
        1 if veil is None else (1 - veil[y0 : y0 + box[1], x0 : x0 + box[0]])[..., None]
    )
    r = y[y0 : y0 + box[1], x0 : x0 + box[0]]
    y[y0 : y0 + box[1], x0 : x0 + box[0]] = r * (1 - C[..., 3:4]) + C[..., :3]
    return y, q1


def margins(info, size=SPLIT):
    """'' or what is wrong with the places in `info`: letters stay between x 45 and 1035, above y 975 in split and above
    y 1150 in full; in the older split of 1000 px between x 75 and 1005 and above y 860."""
    q = np.vstack(info)
    a, b, c, e = q[:, 0].min(), q[:, 0].max(), q[:, 1].min(), q[:, 1].max()
    L, R, T, B = {SPLIT: (45, 1035, 175, 975), SPLIT_OLD: (75, 1005, 175, 860)}.get(tuple(size), (45, 1035, 175, 1150))
    return ' '.join(
        t
        for t, bad in (
            ('x %d is left of %d' % (a, L), a < L),
            ('x %d is right of %d' % (b, R), b > R),
            ('y %d is above %d' % (c, T), c < T),
            ('y %d is below %d' % (e, B), e > B),
        )
        if bad
    )


def number_stands(
    f,
    ground,
    end,
    unit,
    on,
    foot,
    when=lambda f: f,
    look=None,
    size=SPLIT,
    zoom=1.0,
    tall=0.60,
    wide=None,
    turn=7.0,
    run=17,
    sign='',
    places=0,
    room=0.48,
    pool=0.66,
    deepen=0.20,
    dark=10,
    deep=0.14,
    gloss=0.07,
    hit=0.14,
    thud=4.0,
    top=(255, 255, 255),
    low=(250, 210, 172),
    cast=(0.42, -0.40, 0.58),
    touch=0.34,
    cam=None,
    info=None,
):
    """Picture f, linear light.
    ground: Ground. end: the true number (proof.md). unit: behind it, half as high ('KG'), sign: before it ('$');
    both come with the landing. on: first picture of its word. foot: px of the key picture on which its left front
    foot stands. places: digits after the point.
    when(f): the moment of the video, in its own pictures (slowed: lambda f: 3.5 + .5 * f; never faster than 1).
    look: px of the key picture that stays in the middle of the screen, zoom: 1 = the picture just fills the
    screen. Or cam: a function (f, floor of this moment) -> (cx, cy, scale, 0) for a camera that goes with the
    figure and then makes room.
    tall: height of the digits in metres (.60 for two digits, .40 for five). wide: at most so many metres wide: a
    longer unit (Telugu) then makes the whole number lower, so one program serves both languages. turn: + = its
    right end goes away. run: pictures of the count.
    room, pool: light of the room and of the floor round the number. deepen: the darkened room gets more contrast,
    so that it does not look grey (0 = no). dark: pictures in which the room gets darker. hit: extra light at the
    landing. thud: px that the picture jumps there.
    top, low: colour of the letters above and at the foot, BGR 8 bit (white to pale blue like the titles; low (244,
    224, 206) is nearly white and looks most like a real thing). cast: where their shadow falls (stand). touch: how
    dark the figure's own shadow is on the letters when it passes in front of them.
    info: a list that gets the four corners of the front on the screen: draw every 5th picture once and ask
    margins(info, size)."""
    pic, a, fl = ground.at(when(f))
    c = cam(f, fl) if cam else aim(fl, look, size, zoom)
    c = (c[0], c[1] - fx.shake(f, on, (0, thud))[1] / c[2], c[2], 0.0)
    I = fx.lin(fx.view(pic, c, size))
    k = fx.ease(fx.unit(f, on - run - dark, on - run))
    A = fl.ground(*foot)
    m, sp = number_mask(
        int(count(f, on, run, end) * 10**places + 0.5) / 10 ** places if places else int(count(f, on, run, end) + 0.5),
        end,
        unit,
        sign,
        300,
        f >= on,
        places,
    )
    ta = tall * m.shape[0] / 308
    ta = min(ta, wide * m.shape[0] / m.shape[1]) if wide else ta
    broad = ta * m.shape[1] / m.shape[0]
    if k <= 0:
        return I
    # the room without the figure; where nobody stands, it is the real picture itself
    z = np.clip(fx.view(a, c, size), 0, 1)[..., None] if a is not None else None
    W = (
        I
        if z is None
        else fx.lin(
            fx.view(np.clip(apart(pic, (a * 255 + 0.5).astype(np.uint8))[1] + 0.5, 0, 255).astype(np.uint8), c, size)
        )
    )
    W = I if z is None else I + (W - I) * np.clip(cv2.GaussianBlur(z[..., 0], (0, 0), 1.2) * 12, 0, 1)[..., None]
    d = np.array([math.cos(math.radians(turn)), math.sin(math.radians(turn))])
    M = A + d * broad * 0.5 + np.array([d[1], -d[0]]) * 0.10
    X, Z = fl.plane(c, size)
    r = np.hypot(X - M[0], (Z - M[1]) * 0.92)
    p = np.where(Z > 0, np.exp(-((r / (0.62 * broad + 0.55)) ** 2.4)), 0).astype(np.float32)
    p = cv2.resize(cv2.GaussianBlur(p, (0, 0), 2), (size[0] + 8, size[1] + 8), interpolation=cv2.INTER_LINEAR)[
        : size[1], : size[0]
    ]
    g = 1 - k * (1 - (room + (pool - room) * p))
    x = W * (g * (np.clip(W @ LUM, 0.004, 1) / 0.30) ** (deepen * k))[..., None]
    veil = (
        touch * fx.G(cv2.warpAffine(z[..., 0], np.float32([[1, 0, 16 * np.sign(cast[0])], [0, 1, 10]]), size), 15)
        if z is not None and touch
        else None
    )
    if f > on - run:
        x, q = stand(
            x,
            fl,
            m,
            A,
            turn,
            ta,
            c,
            size,
            fx.ease(fx.unit(f, on - run, on - run + 5), 'out'),
            deep * min(1, ta / 0.55),
            sp,
            1 + hit * 0.80 ** (f - on) if f >= on else 1.0,
            gloss=gloss,
            top=top,
            low=low,
            cast=cast,
            veil=veil,
        )
        info is not None and info.append(q)
    # the figure keeps its light and walks in front; the light of the old wall is taken out of its soft edge
    if z is not None:
        x = x * (1 - z) + np.clip(np.minimum(I - (1 - z) * W, z * 1.2), 0, None)
    return x
