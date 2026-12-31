"""made_up.py: pictures that this program draws itself, so that the example, the moves and the tests need nobody's material.

A robot that washes plates, its kitchen, a shelf full of plates, a post and a page that say "example", a hall with a floor, a coast
from above. Everything comes from numbers: the same call gives the same picture. In your films real videos, photographs and
posts stand in their place."""

import functools
import math

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

import fx

LAYER = (1400, 2800)  # the robot is drawn once, large; its eyes, its glass and the top of its head in px of that layer
EYES = ((560, 700), (840, 700))
GLASS = (400, 520, 600, 400)
HEAD = (700, 440)


def colour(b, g, r):
    return fx.lin(np.uint8([[[b, g, r]]]))[0, 0]


def noise(w, h, size, seed):
    """Soft spots of `size` px, 0..1."""
    r = np.random.default_rng(seed).random((h // size + 3, w // size + 3)).astype(np.float32)
    return np.clip(cv2.resize(r, (w, h), interpolation=cv2.INTER_CUBIC), 0, 1)


def shape(size, draw):
    """A mask with soft edges: draw(picture, k) draws in white, k times as large."""
    m = np.zeros((size[1] * 2, size[0] * 2), np.uint8)
    draw(m, 2)
    return cv2.resize(m, size, interpolation=cv2.INTER_AREA).astype(np.float32) / 255


def box(size, x, y, w, h, r):
    """The mask of a rectangle with round corners."""

    def draw(m, k):
        a, b, c, d, q = (int(v * k) for v in (x, y, x + w, y + h, r))
        cv2.rectangle(m, (a + q, b), (c - q, d), 255, -1)
        cv2.rectangle(m, (a, b + q), (c, d - q), 255, -1)
        for u, v in ((a + q, b + q), (c - q, b + q), (a + q, d - q), (c - q, d - q)):
            cv2.circle(m, (u, v), q, 255, -1)

    return shape(size, draw)


def body(m, top, low, bevel):
    """A mask as a round, lit thing: a premultiplied layer. top, low: its colour above and below, bevel: px of its round edge."""
    d = cv2.distanceTransform((m > 0.5).astype(np.uint8), cv2.DIST_L2, 5)
    high = cv2.GaussianBlur(np.sqrt(np.clip(1 - (1 - np.clip(d / bevel, 0, 1)) ** 2, 0, 1)) * bevel, (0, 0), 2)
    gx, gy = cv2.Sobel(high, cv2.CV_32F, 1, 0, scale=0.125), cv2.Sobel(high, cv2.CV_32F, 0, 1, scale=0.125)
    n = 1 / np.sqrt(gx * gx + gy * gy + 1)
    light = np.clip((gx * n * 0.45 + gy * n * 0.75 + n * 0.5) / 0.5, 0.25, 2.2)[..., None]
    y = np.linspace(0, 1, m.shape[0], dtype=np.float32)[:, None, None]
    face = colour(*top) * (1 - y) + colour(*low) * y
    return np.dstack([np.clip(face * light, 0, 1.1) * m[..., None], m]).astype(np.float32)


@functools.lru_cache(4)
def robot(closed=False):
    """The robot on nothing: a premultiplied layer of LAYER px. closed: it blinks. Its two antennae are thin wires, a good
    test for every cut-out."""
    s, steel, dark = LAYER, ((204, 198, 192), (146, 136, 128)), ((70, 62, 58), (34, 30, 28))
    wires = shape(
        s,
        lambda m, k: [
            cv2.polylines(m, [np.int32([(p[0] * k, p[1] * k) for p in way])], False, 255, 7 * k, cv2.LINE_AA)
            for way in (
                [(700 - side * (60 + 90 * t + 60 * t * t), 470 - 330 * t) for t in np.linspace(0, 1, 24)]
                for side in (1, -1)
            )
        ],
    )
    out = body(wires, *dark, 3)
    balls = shape(s, lambda m, k: [cv2.circle(m, (x * k, 135 * k), 30 * k, 255, -1) for x in (490, 910)])
    parts = [
        (balls, (60, 150, 255), (30, 90, 220), 26),
        (box(s, 600, 960, 200, 240, 40), *dark, 40),
        (box(s, 180, 1130, 1040, 1900, 190), *steel, 90),
        (box(s, 330, 1230, 740, 1800, 60), (150, 120, 30), (110, 84, 16), 24),
        (box(s, 250, 620, 90, 220, 44), *dark, 30),
        (box(s, 1060, 620, 90, 220, 44), *dark, 30),
        (box(s, 310, HEAD[1], 780, 570, 170), *steel, 80),
        (box(s, *GLASS, 130), (40, 30, 26), (20, 14, 12), 14),
    ]
    for m, top, low, bevel in parts:
        out = fx.over_(out, body(m, top, low, bevel))
    if closed:
        eyes = shape(
            s, lambda m, k: [cv2.line(m, ((x - 60) * k, y * k), ((x + 60) * k, y * k), 255, 14 * k) for x, y in EYES]
        )
    else:
        eyes = shape(s, lambda m, k: [cv2.circle(m, (x * k, y * k), 62 * k, 255, -1) for x, y in EYES])
    mouth = shape(
        s, lambda m, k: cv2.ellipse(m, (700 * k, 790 * k), (90 * k, 50 * k), 0, 20, 160, 255, 12 * k, cv2.LINE_AA)
    )
    lit = np.maximum(eyes, mouth)
    glow = np.clip(lit + fx.G(lit, 26) * 0.35, 0, 1) * out[..., 3]
    out[..., :3] += glow[..., None] * colour(255, 225, 150) * 0.95
    return out


def robot_at(size, x, y, k, turn=0.0, closed=False):
    """The robot on an empty screen: the middle between its eyes stands at x, y, k: its size, turn: degrees."""
    a = k * complex(math.cos(math.radians(turn)), math.sin(math.radians(turn)))
    p = complex(x, y) - a * complex((EYES[0][0] + EYES[1][0]) / 2, EYES[0][1])
    return fx.place(robot(closed), size, p.real, p.imag, k, turn)


def eyes_at(x, y, k, turn=0.0):
    """Where its two eyes are then."""
    c, s = math.cos(math.radians(turn)), math.sin(math.radians(turn))
    d = (EYES[1][0] - EYES[0][0]) / 2 * k
    return (x - d * c, y - d * s), (x + d * c, y + d * s)


PERIOD = 96  # pictures after which the robot moves the same way again: so a loop closes


def nod(f):
    """How the robot moves in its video at picture f: (to the side px, down px, degrees, does it blink)."""
    a = 2 * math.pi * f / PERIOD
    return 16 * math.sin(a), 7 * math.sin(2 * a), 2.2 * math.sin(a + 0.6), 26 <= f % PERIOD < 30


def wall(size, tint=(150, 118, 92), light=(0.5, 0.34)):
    """A kitchen wall of tiles with a pool of light, linear."""
    w, h = size
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    t = max(60, w // 9)
    row = np.floor(y / t)
    u, v = (x + (row % 2) * t) % (2 * t), y % t
    joint = np.clip(np.minimum(np.minimum(u, 2 * t - u), np.minimum(v, t - v)) / (t * 0.03), 0, 1)
    shade = np.random.default_rng(3).random((int(h // t) + 2, int(w // t) + 4)).astype(np.float32)
    tile = shade[row.astype(int), ((x + (row % 2) * t) // (2 * t)).astype(int)]
    pool = np.exp(-(((x / w - light[0]) / 0.62) ** 2) - ((y / h - light[1]) / 0.5) ** 2)
    k = (0.35 + 0.65 * joint) * (0.86 + 0.2 * tile) * (0.22 + 1.0 * pool)
    return (colour(*tint) * k[..., None]).astype(np.float32)


def robot_film(size, n, x, y, k, tint=(150, 118, 92), first=0):
    """A "video" of the robot: n times (8-bit picture, 8-bit matte)."""
    ground = wall(size, tint)
    for f in range(first, first + n):
        dx, dy, turn, closed = nod(f)
        figure = robot_at(size, x + dx, y + dy, k, turn, closed)
        shadow = fx.G(cv2.warpAffine(figure[..., 3], np.float32([[1, 0, 26 * k], [0, 1, 40 * k]]), size), 40 * k)
        picture = fx.over(ground * (1 - 0.45 * shadow[..., None]), figure)
        yield fx.out8(picture), (np.clip(figure[..., 3], 0, 1) * 255 + 0.5).astype(np.uint8)


@functools.lru_cache(2)
def plate(d):
    """A white plate of d px from the front: a premultiplied layer."""
    y, x = np.mgrid[0:d, 0:d].astype(np.float32) - d / 2 + 0.5
    r = np.hypot(x, y) / (d / 2)
    rim = np.clip((r - 0.62) / 0.05, 0, 1) - np.clip((r - 0.70) / 0.05, 0, 1)
    k = 0.72 + 0.16 * (-x - y) / d * np.clip(r * 1.6, 0, 1) - 0.28 * rim * (x + y) / d + 0.05 * rim
    k *= 1 - 0.5 * np.clip((r - 0.93) / 0.07, 0, 1)
    m = np.clip((1 - r) * d / 2 + 0.5, 0, 1)
    ring = np.clip(1 - np.abs(r - 0.83) / 0.03, 0, 1)[..., None]
    face = k[..., None] * (1 - ring * (1 - colour(225, 150, 70)))
    return np.dstack([face * m[..., None], m]).astype(np.float32)


def shelf_places(size=(1350, 2400), columns=5, rows=9):
    """[(x, y, radius), ...] of its plates, row by row."""
    w, h = size
    d = int(w / columns * 0.84)
    return [((c + 0.5) * w / columns, (r + 0.5) * h / rows, d / 2) for r in range(rows) for c in range(columns)]


def shelf(size=(1350, 2400)):
    """A shelf full of plates, 8 bit."""
    w, h = size
    places = shelf_places(size)
    out = (colour(74, 52, 38) * (0.35 + 0.5 * noise(w, h, 240, 5)[..., None])).astype(np.float32)
    y = np.arange(h, dtype=np.float32)
    for foot in sorted({py + r for _, py, r in places}):
        board = np.clip(1 - np.abs(y - (foot + 14)) / 14, 0, 1)[:, None, None]
        out = out * (1 - board) + colour(96, 140, 190) * board * 0.5
    for px, py, r in places:
        d = int(2 * r)
        a, b = round(px - r), round(py - r)
        around = (slice(max(0, b - 40), min(h, b + d + 60)), slice(max(0, a - 40), min(w, a + d + 60)))
        part = out[around]
        layer = fx.place(plate(d), (part.shape[1], part.shape[0]), a - around[1].start, b - around[0].start)
        shadow = fx.G(np.roll(layer[..., 3], (18, 12), (0, 1)), 14)[..., None]
        out[around] = fx.over(part * (1 - 0.6 * shadow), layer)
    return fx.out8(out)


# ------------------------------------------------------------------ paper
def text(picture, words, x, y, px, ink=(30, 24, 20), font=None):
    """Writes a line onto an 8-bit picture, its foot at y. -> the box (x, y, w, h) of every word"""
    f = ImageFont.truetype(font or fx.ARCHIVO, px)
    page = Image.fromarray(picture[..., ::-1])
    draw, boxes = ImageDraw.Draw(page), []
    for w in words.split(' '):
        draw.text((x, y), w, font=f, fill=ink[::-1], anchor='ls')
        wide = f.getlength(w)
        boxes.append((round(x) - 6, round(y - px * 0.9), round(wide) + 12, round(px * 1.2)))
        x += wide + px * 0.3
    picture[:] = np.asarray(page)[..., ::-1]
    return boxes


def post(still):
    """A made-up post with a video in it. still: the 8-bit picture that stands in its field. -> (page, field of the video,
    rows for page.cut_post, the box of the word "plates" on the cut page)"""
    w, x = 1600, 60
    high = round((w - 2 * x) * still.shape[0] / still.shape[1])
    top = 420
    page = np.full((top + high + 170, w, 3), 255, np.uint8)
    cv2.circle(page, (x + 60, 100), 58, (150, 120, 30), -1, cv2.LINE_AA)
    text(page, 'Your Name', x + 150, 92, 50)
    text(page, '@yourchannel   made-up post, only an example', x + 150, 148, 34, (130, 120, 110))
    text(page, 'A line that nobody speaks, so the film leaves it out.', x, 262, 44)
    spoken = text(page, 'Our robot washed 400 plates today.', x, 366, 60)
    page[top : top + high, x : w - x] = cv2.resize(still, (w - 2 * x, high), interpolation=cv2.INTER_AREA)
    text(page, '10:14   31 January 2026   example', x, top + high + 90, 38, (130, 120, 110))
    rows = [(0, 190), (300, 400), (top - 14, top + high + 14), (top + high + 14, page.shape[0])]
    # where the rows lie after page.cut_post: a dashed line of 56 px stands for every gap
    line, field = 190 + 56, 190 + 56 + 100 + 56 + 14
    b = spoken[4]
    return page, (x, field, w - 2 * x, high), rows, (b[0], b[1] - 300 + line, b[2], b[3])


def article():
    """A page of a made-up newspaper: (the whole page, the cut page with only the spoken lines, the boxes of its three words)"""
    page = np.full((2200, 1700, 3), 255, np.uint8)
    text(page, 'THE EXAMPLE', 90, 190, 120)
    text(page, 'A made-up page. Nothing here is news.', 90, 270, 44, (120, 110, 100))
    for k in range(26):
        text(page, 'words of an example page that nobody has to read at all', 90, 380 + 68 * k, 46, (70, 64, 60))
    cut = np.full((620, 1700, 3), 255, np.uint8)
    a = text(cut, 'It washed plates, cups', 90, 190, 116)
    b = text(cut, 'and one very large pan.', 90, 400, 116)
    for u in range(92, 1610, 64):
        cv2.line(cut, (u, 520), (u + 34, 520), (178, 166, 160), 7, cv2.LINE_AA)
    return page, cut, (a[2], a[3], b[4])


# ------------------------------------------------------------------ ground
def hall_film(n, size=(1316, 740)):
    """A "video" of a pale hall: the camera turns slowly to the right, a dark robot rolls through. n 8-bit pictures."""
    w, h = 2000, 1000
    horizon, foot = 380, 470
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    depth = 330 / np.maximum(y - horizon, 1)
    along, across = depth * 2.2, (x - w / 2) / 900 * depth * 2.2
    spots = cv2.GaussianBlur(noise(1200, 1200, 9, 2), (0, 0), 1.2) * 0.5 + noise(1200, 1200, 60, 4) * 0.5
    floor = cv2.remap(spots, (across * 90 + 600) % 1190, (along * 90) % 1190, cv2.INTER_LINEAR)
    lines = np.minimum(np.abs((along * 1.0) % 1 - 0.5), np.abs((across * 1.0) % 1 - 0.5)) < 0.012
    k = 0.30 + 0.30 * floor - 0.12 * lines * (y > foot)
    back = 0.62 + 0.06 * noise(w, h, 200, 8) - 0.16 * (np.abs((x - 140) % 420 - 210) < 3)
    k = np.where(y > foot, k, back)
    k = np.where(np.abs(y - foot) < 5, 0.32, k)
    place = (np.float32([1.02, 1.0, 0.97]) * k[..., None]).astype(np.float32)
    place = cv2.GaussianBlur(place, (0, 0), 1.0)
    for f in range(n):
        scene = place.copy()
        cx = 300 + 26.0 * f
        wheel = 780 + 3 * math.sin(f / 3)

        def draw(m, q, cx=cx, wheel=wheel):
            cv2.ellipse(m, (int(cx * q), int(540 * q)), (int(62 * q), int(120 * q)), 0, 0, 360, 255, -1, cv2.LINE_AA)
            cv2.circle(m, (int(cx * q), int(388 * q)), int(56 * q), 255, -1, cv2.LINE_AA)
            cv2.rectangle(m, (int((cx - 14) * q), int(640 * q)), (int((cx + 14) * q), int(wheel * q)), 255, -1)
            cv2.circle(m, (int(cx * q), int(wheel * q)), int(40 * q), 255, -1, cv2.LINE_AA)

        m = shape((w, h), draw)[..., None]
        ring = shape(
            (w, h),
            lambda z, q, cx=cx: cv2.ellipse(z, (int((cx + 30) * q), int(818 * q)), (150, 34), 0, 0, 360, 255, -1),
        )
        scene = scene * (1 - 0.35 * cv2.GaussianBlur(ring, (0, 0), 9)[..., None])
        scene = scene * (1 - m) + np.float32([0.020, 0.016, 0.014]) * m
        t = f / max(1, n - 1)
        # a camera on a tripod that turns: exactly a homography
        lens, a = 900.0, math.radians(-5 + 9 * t)
        turn = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
        old, new = np.array([[lens, 0, w / 2], [0, lens, 500], [0, 0, 1]]), np.array(
            [[lens, 0, size[0] / 2], [0, lens, 360], [0, 0, 1]]
        )
        yield fx.finish(
            cv2.warpPerspective(scene, new @ turn @ np.linalg.inv(old), size, flags=cv2.INTER_CUBIC), f, 1.0
        )


def coast_film(n, size=(1280, 720)):
    """A "video" from an aircraft along a coast: land on the left, the sea with running waves on the right. n 8-bit pictures."""
    w = h = 2400
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    shore = 900 + 70 * np.sin(y / 210) + 34 * np.sin(y / 67 + 1)
    soil = noise(w, h, 18, 11) * 0.45 + noise(w, h, 70, 12) * 0.35 + noise(w, h, 8, 13) * 0.2
    green = colour(48, 104, 84) * (0.35 + 1.1 * soil[..., None]) + colour(70, 110, 150) * (soil[..., None] > 0.62) * 0.5
    away = x - shore
    sand = np.clip(1 - np.abs(away + 26) / 30, 0, 1)[..., None]
    land = green * (1 - sand) + colour(150, 200, 225) * sand
    long, short = noise(w, h, 26, 21), noise(w, h, 9, 22)
    for f in range(n):
        wave = np.roll(long, 2 * f, 1) * 0.6 + np.roll(short, 3 * f, 0) * 0.4
        sea = colour(150, 104, 30) * (0.35 + 0.75 * wave[..., None])
        swing = 34 + 16 * math.sin(f / 9)
        foam = np.clip(1 - np.abs(away - swing * (0.6 + 0.8 * long)) / 16, 0, 1)[..., None] * np.clip(
            short[..., None] * 2 - 0.3, 0, 1
        )
        sea = sea * (1 - foam) + colour(240, 240, 238) * foam
        scene = np.where(away[..., None] > 0, sea, land).astype(np.float32)
        near, far = 2250 - 5.0 * f, 700 - 5.0 * f
        src = np.float32([(300, far), (2100, far), (1650, near), (650, near)])
        dst = np.float32([(0, 60), (size[0], 60), (size[0], size[1]), (0, size[1])])
        out = cv2.warpPerspective(scene, cv2.getPerspectiveTransform(src, dst), size, flags=cv2.INTER_AREA)
        haze = np.exp(-np.arange(size[1], dtype=np.float32) / 130)[:, None, None]
        yield fx.finish(out * (1 - 0.7 * haze) + colour(215, 190, 160) * 0.7 * haze, f, 1.0)
