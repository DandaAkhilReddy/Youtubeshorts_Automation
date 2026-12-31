"""The pictures of the example film, drawn by code: what would be real videos and photographs in a film of yours.

    draw.py material <folder>                      sun.mp4, orbit.mp4, ways.mp4, dark.mp4
    draw.py presenter <plan.json> <words.json> <folder of the moments> [<moments that stay as they are>]

All of them are upright, 1080 x 1920, because every picture of a film fills the screen. What matters in them stands between y 480
and 1200: over it stand label and title, under it the caption.

"presenter" draws a friendly figure whose mouth follows the times of the words. It lies in the film exactly as a real cut-out does
(news/presenter/ makes those from your own portrait): one folder for each moment with f-0000.webp, f-0001.webp ..., one picture for
every frame of the film at 30 a second, transparent round the person, and a host.json that says how many there are and how large.
Needs Pillow, numpy and ffmpeg."""

import json
import math
import os
import re
import subprocess
import sys
from functools import lru_cache
from multiprocessing import get_context

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

FPS = 30
# ---------------------------------------------------------------- the material

# the land of the Earth in a few corners each: longitude, latitude
LAND = [
    [
        (-17, 15),
        (-10, 30),
        (-5, 36),
        (10, 37),
        (20, 32),
        (32, 31),
        (37, 20),
        (43, 11),
        (51, 12),
        (42, -2),
        (40, -15),
        (35, -24),
        (27, -34),
        (18, -34),
        (12, -18),
        (13, -5),
        (9, 4),
        (-8, 4),
    ],
    [
        (-9, 37),
        (-9, 43),
        (-2, 44),
        (-4, 48),
        (3, 51),
        (9, 54),
        (12, 55),
        (20, 55),
        (24, 59),
        (30, 60),
        (22, 65),
        (14, 60),
        (5, 59),
        (12, 66),
        (25, 71),
        (45, 67),
        (70, 73),
        (105, 77),
        (140, 73),
        (180, 68),
        (162, 60),
        (156, 51),
        (142, 58),
        (135, 54),
        (140, 48),
        (128, 40),
        (126, 35),
        (121, 39),
        (121, 30),
        (110, 20),
        (107, 11),
        (103, 2),
        (98, 9),
        (97, 17),
        (90, 22),
        (80, 15),
        (77, 8),
        (72, 20),
        (62, 25),
        (56, 27),
        (57, 18),
        (44, 12),
        (35, 30),
        (36, 36),
        (27, 37),
        (23, 37),
        (19, 42),
        (12, 45),
        (18, 40),
        (15, 38),
        (8, 44),
        (0, 39),
    ],
    [
        (-165, 60),
        (-165, 68),
        (-140, 70),
        (-115, 69),
        (-95, 72),
        (-82, 69),
        (-94, 59),
        (-82, 53),
        (-78, 62),
        (-65, 59),
        (-56, 52),
        (-66, 45),
        (-75, 37),
        (-81, 31),
        (-80, 25),
        (-84, 30),
        (-97, 27),
        (-95, 18),
        (-87, 21),
        (-83, 10),
        (-95, 16),
        (-106, 22),
        (-114, 30),
        (-124, 40),
        (-124, 48),
        (-135, 58),
        (-152, 59),
    ],
    [
        (-78, 8),
        (-62, 10),
        (-50, 0),
        (-35, -7),
        (-40, -22),
        (-55, -34),
        (-65, -42),
        (-70, -54),
        (-74, -45),
        (-71, -20),
        (-81, -5),
    ],
    [
        (114, -22),
        (122, -17),
        (131, -12),
        (136, -15),
        (142, -11),
        (153, -27),
        (148, -38),
        (138, -34),
        (130, -32),
        (116, -35),
    ],
    [(-50, 60), (-43, 60), (-22, 70), (-20, 81), (-60, 82), (-68, 76), (-54, 70)],
    [(-180, -78), (-100, -73), (-60, -65), (0, -70), (60, -67), (120, -67), (180, -72), (180, -90), (-180, -90)],
    [(95, 5), (106, -6), (115, -8), (118, 1), (109, 2), (104, -2)],
    [(131, -1), (141, -3), (150, -10), (140, -8)],
    [(130, 32), (136, 35), (141, 42), (141, 36), (135, 33)],
    [(-5, 50), (1, 52), (-3, 58), (-6, 55)],
    [(44, -25), (47, -25), (50, -15), (44, -17)],
]


def land(w=1440, h=720):
    im = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(im)
    for p in LAND:
        d.polygon([((x + 180) / 360 * w, (90 - y) / 180 * h) for x, y in p], fill=255)
    im = (
        im.filter(ImageFilter.GaussianBlur(5))
        .point(lambda v: 255 if v > 120 else 0)
        .filter(ImageFilter.GaussianBlur(1.2))
    )
    return np.asarray(im, np.float32) / 255


def video(to, size, frames, draw):
    """Writes a film out of the pictures that draw(k) gives, one after the other."""
    p = subprocess.Popen(
        [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "rgb24",
            "-s",
            f"{size[0]}x{size[1]}",
            "-r",
            str(FPS),
            "-i",
            "-",
            "-c:v",
            "libx264",
            "-crf",
            "14",
            "-preset",
            "fast",
            "-pix_fmt",
            "yuv420p",
            to,
        ],
        stdin=subprocess.PIPE,
    )
    for k in range(frames):
        p.stdin.write(np.asarray(draw(k).convert("RGB")).tobytes())
    p.stdin.close()
    if p.wait():
        raise SystemExit(f"ffmpeg could not write {to}")


def sky(w, h, seed, stars):
    """A dark blue night with stars, out of a fixed seed: the same picture every time."""
    r = np.random.default_rng(seed)
    y = np.linspace(0, 1, h)[:, None, None]
    a = np.float32([9, 14, 38]) * (1 - y) + np.float32([22, 30, 74]) * y
    a = np.broadcast_to(a, (h, w, 3)).copy()
    for _ in range(stars):
        x, yy, v = r.integers(2, w - 2), r.integers(2, h - 2), r.uniform(40, 200)
        a[yy, x] += v
        if v > 150:
            a[yy - 1 : yy + 2, x - 1 : x + 2] += v * 0.35
    return np.clip(a, 0, 255)


def orbit(to):
    """The Earth, and a point of light that runs seven and a half times round it."""
    size, middle, frames, R, half = (1080, 1920), (540, 800), 150, 330, 340
    map_ = land()
    # the ball is worked out only where it is: a square round the middle
    box = (middle[0] - half, middle[1] - half, middle[0] + half, middle[1] + half)
    yy, xx = ((np.mgrid[0 : 2 * half, 0 : 2 * half] - half) / R).astype(np.float32)
    rr = xx**2 + yy**2
    inside = np.clip((1 - np.sqrt(rr)) * R + 0.5, 0, 1)
    z = np.sqrt(np.clip(1 - rr, 0, 1))
    tilt = math.radians(20)
    lat = np.degrees(np.arcsin(np.clip(z * math.sin(tilt) - yy * math.cos(tilt), -1, 1)))
    lon = np.degrees(np.arctan2(xx, yy * math.sin(tilt) + z * math.cos(tilt)))
    sun = (0.16 + 1.02 * np.clip(-0.55 * xx - 0.45 * yy + 0.72 * z, 0, 1))[..., None]
    row = ((90 - lat) / 180 * map_.shape[0]).astype(int).clip(0, map_.shape[0] - 1)
    dry = 0.7 * np.clip(1 - np.abs(np.abs(lat) - 23) / 13, 0, 1)[..., None]
    ice = np.clip((np.abs(lat) - 66) / 8, 0, 1)[..., None]
    blue = np.float32([86, 158, 255])
    ground = np.float32([72, 156, 88]) * (1 - dry) + np.float32([224, 186, 112]) * dry
    air = blue * (1 - z[..., None]) ** 2.4 * 0.55
    mask = Image.fromarray(np.uint8(inside * 255))
    # the night behind it, with a halo of air
    gy, gx = np.mgrid[0 : size[1], 0 : size[0]].astype(np.float32)
    far = np.hypot(gx - middle[0], gy - middle[1]) / R
    halo = (np.exp(-np.clip(far - 1, 0, None) / 0.075) * (far > 0.98))[..., None]
    night = Image.fromarray(np.uint8(np.clip(sky(*size, 3, 560) + blue * halo * 0.62, 0, 255)))
    hidden = Image.new("L", size)
    hidden.paste(mask, box[:2])
    black = Image.new("RGB", size)

    def draw(k):
        col = ((lon + 258 + k * 0.5) / 360 * map_.shape[1]).astype(int) % map_.shape[1]
        m = map_[row, col][..., None]
        ball = np.float32([24, 92, 190]) * (1 - m) + ground * m
        ball = (ball * (1 - ice) + np.float32([236, 244, 252]) * ice) * sun + air
        im = night.copy()
        im.paste(Image.fromarray(np.uint8(np.clip(ball, 0, 255))), box[:2], mask)
        # the light: a point with a tail on a slanted ring; it goes behind the ball and comes back in front of it
        turn = 2 * math.pi * 7.5 * min(k, 120) / 120
        behind, front = Image.new("RGB", im.size), Image.new("RGB", im.size)
        db, df = ImageDraw.Draw(behind), ImageDraw.Draw(front)
        for i in range(210, -1, -1):
            q = turn - i * 0.0113
            x, y = math.cos(q) * R * 1.32, math.sin(q) * R * 0.42
            px, py = middle[0] + x * 0.94 - y * 0.34, middle[1] + y * 0.94 + x * 0.34
            v = (1 - i / 211) ** 1.6
            r = 4 + 10 * v
            on = df if math.sin(q) > 0 else db
            on.ellipse([px - r, py - r, px + r, py + r], fill=(round(255 * v), round(214 * v), round(110 * v)))
            if i == 0:
                on.ellipse([px - 13, py - 13, px + 13, py + 13], fill=(255, 250, 226))
        for layer in (Image.composite(black, behind, hidden), front):
            glow = layer.resize((size[0] // 4, size[1] // 4)).filter(ImageFilter.GaussianBlur(5)).resize(im.size)
            im = ImageChops.screen(ImageChops.screen(im, ImageChops.add(glow, glow, 1.4)), layer)
        return im

    video(to, size, frames, draw)


def soft(im, xy, r, colour, blur):
    """A round light with a soft edge."""
    m = Image.new("L", im.size)
    ImageDraw.Draw(m).ellipse([xy[0] - r, xy[1] - r, xy[0] + r, xy[1] + r], fill=255)
    im.paste(Image.new("RGB", im.size, colour), (0, 0), m.filter(ImageFilter.GaussianBlur(blur)))


def ways(to):
    """Two ways at one scale: 1.3 seconds of light to the Moon are two px high, 499 seconds to the Sun are 640."""
    w, h, frames, foot, high = 1080, 1920, 150, 1190, 640
    moon, sun = 300, 740  # where the two bars stand
    base = Image.fromarray(sky(w, h, 5, 500).astype(np.uint8))
    for r, c, blur in ((190, (255, 176, 74), 60), (132, (255, 226, 150), 14), (112, (255, 247, 218), 4)):
        soft(base, (sun, foot - high - 60), r, c, blur)
    d = ImageDraw.Draw(base)
    for y in range(foot - 64, foot - high, -64):  # a tenth of the way to the Sun each
        d.line([(moon - 120, y), (sun + 150, y)], fill=(38, 50, 96), width=2)
    d.rounded_rectangle([110, foot, 970, foot + 8], 4, fill=(150, 170, 226))
    d.rectangle([moon - 34, foot - 2, moon + 34, foot], fill=(255, 206, 92))
    soft(base, (moon, foot - 78), 62, (206, 214, 232), 2)
    for x, y, r in ((-20, -14, 13), (18, 10, 17), (-10, 26, 8), (24, -24, 7)):
        soft(base, (moon + x, foot - 78 + y), r, (176, 186, 208), 1.5)

    def draw(k):
        t = 1 - (1 - min(1, max(0, (k - 6) / 54))) ** 3
        top = foot - max(2, t * high)
        glow = Image.new("RGB", (w // 4, h // 4))
        ImageDraw.Draw(glow).rectangle([(sun - 36) // 4, top // 4, (sun + 36) // 4, foot // 4], fill=(200, 120, 30))
        im = ImageChops.screen(base, glow.filter(ImageFilter.GaussianBlur(6)).resize((w, h)))
        g = ImageDraw.Draw(im)
        g.rounded_rectangle([sun - 34, top, sun + 34, foot], min(20, (foot - top) / 2), fill=(255, 206, 92))
        g.rounded_rectangle([sun - 34, top, sun - 16, foot], min(9, (foot - top) / 2), fill=(255, 230, 156))
        return im

    video(to, (w, h), frames, draw)


def hills(w, h):
    """Four rows of hills and the trees on the nearest one -> [(outline 0 to 1, colour)], the trees last. The same ones every time."""
    rng, x, y = np.random.default_rng(4), np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32)[:, None]
    rows = []
    for top, c in ((1150, (196, 118, 124)), (1240, (132, 82, 118)), (1340, (74, 58, 104)), (1480, (34, 36, 72))):
        p = rng.uniform(0, 6, 4)
        line = top + 62 * np.sin(x / 190 + p[0]) + 32 * np.sin(x / 84 + p[1]) + 10 * np.sin(x / 34 + p[2])
        rows.append((np.clip(y - line[None], 0, 1)[..., None], np.float32(c)))
    trees = Image.new("L", (w, h))
    d = ImageDraw.Draw(trees)
    for _ in range(40):
        tx, ty, s = rng.uniform(0, w), rng.uniform(1530, 1860), rng.uniform(26, 64)
        for k in range(3):
            half = s * (0.5 - k * 0.1)
            d.polygon(
                [(tx - half, ty - s * k / 2), (tx + half, ty - s * k / 2), (tx, ty - s * (0.9 + 0.5 * k))], fill=255
            )
    rows.append((np.asarray(trees, np.float32)[..., None] / 255, np.float32([22, 24, 52])))
    return rows


def sun(to, goes_out=False):
    """The Sun over the hills, its rays turn slowly. goes_out: the same place, but its light dies and the stars come."""
    w, h, frames, at, R = 1080, 1920, 180, (540, 880), 190
    # sky, glow and rays are soft: half the size is enough, and four times quicker
    y, x = np.mgrid[0:h:2, 0:w:2].astype(np.float32)
    v = (y / h)[..., None]
    day = np.float32([44, 84, 170]) * (1 - v) + np.float32([255, 172, 104]) * v
    night = np.asarray(Image.fromarray(np.uint8(sky(w, h, 9, 900))).resize((w // 2, h // 2), Image.LANCZOS), np.float32)
    far = np.hypot(x - at[0], y - at[1])[..., None]
    angle = np.arctan2(y - at[1], x - at[0])[..., None]
    glow, reach = np.exp(-far / 260), np.exp(-far / 620) * 0.34
    # the ball itself, in full size, only where it is; a few soft stains wander across it
    half = R + 40
    by, bx = np.mgrid[-half:half, -half:half].astype(np.float32)
    near = np.hypot(bx, by)[..., None]
    disc = Image.fromarray(np.uint8(np.clip((R - near[..., 0]) / 2 + 0.5, 0, 1) * 255))
    rim = np.exp(-np.abs(near - R + 6) / 7)
    rng = np.random.default_rng(2)
    spots = [(rng.uniform(-0.8, 0.8), rng.uniform(-0.6, 0.6), rng.uniform(16, 34)) for _ in range(4)]
    # the hills by day and by night, and where they are
    fy, fx = np.mgrid[0:h, 0:w].astype(np.float32)
    warm = np.exp(-np.hypot(fx - at[0], fy - at[1]) / 520)[..., None] * np.float32([255, 190, 120]) * 0.5
    bright, dim, where_ = (
        np.zeros((h, w, 3), np.float32),
        np.zeros((h, w, 3), np.float32),
        np.zeros((h, w, 1), np.float32),
    )
    for n, (m, c) in enumerate(hills(w, h)):
        bright = bright * (1 - m) + (c + warm * (1 - n * 0.2)) * m
        dim = dim * (1 - m) + c * 0.16 * m
        where_ = np.maximum(where_, m)
    bright, dim = (Image.fromarray(np.uint8(np.clip(a, 0, 255))) for a in (bright, dim))
    ground = Image.fromarray(np.uint8(where_[..., 0] * 255))

    def draw(k):
        u = min(1, max(0, (k - 18) / 46)) if goes_out else 0
        light = 1 - u * u * (3 - 2 * u)
        rays = 0.5 + 0.5 * np.cos(angle * 16 + k * 0.02)
        a = night * (1 - light) + day * light + np.float32([255, 214, 140]) * (glow * 0.95 + rays * reach) * light
        im = Image.fromarray(np.uint8(np.clip(a, 0, 255))).resize((w, h), Image.BICUBIC)
        ball = np.float32([255, 246, 208]) * light + np.float32([30, 14, 22]) * (1 - light)
        ball = ball + np.float32([255, 96, 40]) * rim * 0.75 * (1 - light)  # what is left: a thin red edge
        for sx, sy, s in spots:
            px = (((sx + k / 420 + 1) % 2) - 1) * R
            stain = np.exp(-((bx - px) ** 2 + (by - sy * R) ** 2) / s**2)[..., None]
            ball = ball - np.float32([10, 36, 62]) * stain * light
        im.paste(Image.fromarray(np.uint8(np.clip(ball, 0, 255))), (at[0] - half, at[1] - half), disc)
        im.paste(Image.blend(dim, bright, light), (0, 0), ground)
        return im

    video(to, (w, h), frames, draw)


# ---------------------------------------------------------------- the presenter

# the canvas of a real cut-out: 1200 x 1290, the hair a little under its upper edge, the eyes about 300 px below the hair, the
# shoulders out to both sides. The kit places it by these measures (core/zones.ts, PLACE and EYES), so a drawn figure keeps them too
SIZE = (1200, 1290)
BIG = 1.75  # drawn larger, then made smaller: soft edges
SKIN, SHADE, HAIR, CLOTH, FOLD, LINE = "#f0b48c", "#d9946c", "#8a3f2b", "#7d55c7", "#6340a6", "#4a2c2a"


def syllables(text):
    """How often the mouth opens in a word: once for every group of vowels (Latin), for every letter that is not joined (Telugu)."""
    n = len(re.findall(r"[aeiouy]+", text.lower())) + len(re.findall(r"[\u0C05-\u0C39](?!\u0C4D)", text))
    return max(1, n)


def mouths(words, frames):
    """For every frame of the film: how far the mouth is open (0 to 1), and how round it is (o, u) or wide (e, i)."""
    out = np.zeros((frames, 2))
    for w in words:
        a, b = w["start"] * FPS, max(w["end"] * FPS, w["start"] * FPS + 3)
        n = syllables(w["text"])
        round_ = (
            1.0 if re.search(r"[ouw]|[\u0C09\u0C0A\u0C12-\u0C14\u0C41\u0C42\u0C4A-\u0C4C]", w["text"].lower()) else 0.0
        )
        for f in range(max(0, int(a)), min(frames, int(b) + 1)):
            u = (f + 0.5 - a) / (b - a)
            if 0 <= u <= 1:
                out[f] = (abs(math.sin(math.pi * u * n)) ** 0.7 * (0.75 + 0.25 * math.cos(n + u * 5)), round_)
    return out


def shoulders():
    """The outline of the pullover: from the neck in a soft curve out to both sides and down."""
    right = [
        (0.462 + 0.13 + 0.315 * t, 0.580 + 0.20 * (1 - math.cos(t * math.pi / 2)) ** 1.15 + 0.055 * t)
        for t in np.linspace(0, 1, 40)
    ]
    right += [(0.912, 0.93), (0.918, 1.32)]
    return right + [(0.924 - x, y) for x, y in reversed(right)]


@lru_cache(None)
def body():
    """The pullover: it stands still. Every number here is a share of the picture's width, so the whole can be made larger."""
    W, H = round(SIZE[0] * BIG), round(SIZE[1] * BIG)
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    p = lambda x, y: (x * W, y * W)
    d.polygon([p(*q) for q in shoulders()], fill=CLOTH)
    for x, to in ((0.115, 0.135), (0.812, 0.792)):
        d.line([*p(x, 0.86), *p(to + (to - x) * 1.1, 1.32)], fill=FOLD, width=round(0.007 * W))
    d.arc([*p(0.335, 0.52), *p(0.589, 0.70)], 8, 172, fill=FOLD, width=round(0.03 * W))
    return im


@lru_cache(64)
def head(open_, round_, blink):
    """The head with one mouth and one pair of eyes, on nothing."""
    W, H = round(SIZE[0] * BIG), round(SIZE[1] * BIG)
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    p = lambda x, y: (x * W, y * W)
    oval = lambda x, y, rx, ry, c: d.ellipse([*p(x - rx, y - ry), *p(x + rx, y + ry)], fill=c)
    cx, y = 0.462, 0
    # hair behind: down to the chin at both sides
    oval(cx, 0.262 + y, 0.200, 0.192, HAIR)
    d.rounded_rectangle([*p(cx - 0.212, 0.250 + y), *p(cx + 0.212, 0.520 + y)], radius=0.085 * W, fill=HAIR)
    d.rounded_rectangle([*p(0.392, 0.45), *p(0.532, 0.67)], radius=0.06 * W, fill=SHADE)
    # ears, face
    for s in (-1, 1):
        oval(cx + s * 0.176, 0.345 + y, 0.030, 0.042, SHADE)
        oval(cx + s * 0.172, 0.343 + y, 0.024, 0.034, SKIN)
    oval(cx, 0.318 + y, 0.170, 0.205, SKIN)
    oval(cx, 0.372 + y, 0.150, 0.168, SKIN)
    # hair in front: a soft fringe to one side
    fringe = Image.new("L", im.size)
    f = ImageDraw.Draw(fringe)
    f.ellipse([*p(cx - 0.192, 0.075 + y), *p(cx + 0.192, 0.44 + y)], fill=255)
    f.ellipse([*p(cx - 0.215, 0.205 + y), *p(cx + 0.150, 0.60 + y)], fill=0)
    f.ellipse([*p(cx - 0.02, 0.238 + y), *p(cx + 0.262, 0.58 + y)], fill=0)
    im.paste(Image.new("RGBA", im.size, HAIR), (0, 0), fringe)
    d = ImageDraw.Draw(im)
    # cheeks, brows, eyes
    for s in (-1, 1):
        ex, ey = cx + s * 0.072, 0.330 + y
        cheek = Image.new("L", im.size)
        ImageDraw.Draw(cheek).ellipse(
            [*p(cx + s * 0.105 - 0.034, 0.385 + y), *p(cx + s * 0.105 + 0.034, 0.435 + y)], fill=70
        )
        im.paste(Image.new("RGBA", im.size, "#e0705a"), (0, 0), cheek)
        up = 0.012 * open_
        d.arc(
            [*p(ex - 0.040, 0.256 + y - up), *p(ex + 0.040, 0.306 + y - up)],
            205,
            335,
            fill=HAIR,
            width=round(0.011 * W),
        )
        if blink > 0.7:
            d.arc([*p(ex - 0.030, ey - 0.012), *p(ex + 0.030, ey + 0.020)], 10, 170, fill=LINE, width=round(0.007 * W))
        else:
            tall = 0.030 * (1 - blink)
            oval(ex, ey, 0.030, tall, "#ffffff")
            oval(ex + 0.002, ey + 0.002, 0.0165, min(tall, 0.0175), "#3b2a24")
            oval(ex + 0.008, ey - 0.006, 0.0055, min(tall, 0.0055), "#ffffff")
        # glasses: thin and round
        d.ellipse([*p(ex - 0.053, ey - 0.050), *p(ex + 0.053, ey + 0.054)], outline=LINE, width=round(0.006 * W))
    d.line([*p(cx - 0.020, 0.326 + y), *p(cx + 0.020, 0.326 + y)], fill=LINE, width=round(0.006 * W))
    d.arc([*p(cx - 0.020, 0.372 + y), *p(cx + 0.020, 0.400 + y)], 20, 160, fill=SHADE, width=round(0.007 * W))
    # the mouth: closed it smiles; open it shows teeth and tongue
    mx, my = cx, 0.452 + y
    if open_ < 0.12:
        d.arc(
            [*p(mx - 0.052, my - 0.040), *p(mx + 0.052, my + 0.018)], 22, 158, fill="#8c3f3a", width=round(0.0085 * W)
        )
    else:
        rx, ry = 0.050 - 0.020 * round_, 0.007 + 0.030 * open_
        m = Image.new("L", im.size)
        ImageDraw.Draw(m).ellipse([*p(mx - rx, my - ry * 0.8), *p(mx + rx, my + ry * 1.2)], fill=255)
        inner = Image.new("RGBA", im.size, "#5b1d22")
        n = ImageDraw.Draw(inner)
        n.rectangle([*p(mx - rx, my - ry), *p(mx + rx, my - ry * 0.8 + 0.011)], fill="#fbf6ee")
        n.ellipse([*p(mx - rx * 0.6, my + ry * 0.45), *p(mx + rx * 0.6, my + ry * 2.2)], fill="#d9655f")
        im.paste(inner, (0, 0), m)
        ImageDraw.Draw(im).ellipse(
            [*p(mx - rx, my - ry * 0.8), *p(mx + rx, my + ry * 1.2)], outline="#8c3f3a", width=round(0.005 * W)
        )
    return im


@lru_cache(1)
def lamp():
    """One soft light from the upper left, so that the figure is no flat sticker."""
    across, down = np.linspace(1.08, 0.82, SIZE[0], dtype=np.float32), np.linspace(
        1.03, 0.90, SIZE[1], dtype=np.float32
    )
    return (across[None] * down[:, None])[..., None]


def person(open_, round_, blink, nod, lean):
    """One picture: the head a little up or down, left or right, on the body."""
    im = body().copy()
    moved = ImageChops.offset(head(open_, round_, blink), round(lean * im.width), round(nod * im.width))
    im.alpha_composite(moved)
    a = np.asarray(im.resize(SIZE, Image.LANCZOS), np.float32).copy()
    a[..., :3] *= lamp()
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def one(job):
    to, state = job
    person(*state).save(to, "WEBP", quality=90, method=3)


def presenter(plan_file, words_file, folder, *stay):
    """Drawn "on twos" as in cartoons: a new picture every second frame. Real clips have a new one five times out of six.
    The moments named in `stay` hold real clips: their pictures and their entries in host.json are not touched."""
    plan, words = json.load(open(plan_file)), json.load(open(words_file))["words"]
    mouth = mouths(words, plan["frames"])
    jobs, links, hosts, listed = [], [], {}, os.path.join(folder, "host.json")
    if stay and os.path.exists(listed):
        hosts = {k: v for k, v in json.load(open(listed)).items() if k in stay}
    moments = [m for m in plan["moments"] if m["id"] not in stay]
    if not moments:
        sys.exit("no moment of the presenter is left to draw")
    print(f"drawing {len(moments)} moments of the presenter, about a minute for 300 pictures ...", flush=True)
    for m in moments:
        d = os.path.join(folder, m["id"])
        os.makedirs(d, exist_ok=True)
        for old in os.listdir(d):
            os.remove(os.path.join(d, old))
        for k in range(m["frames"]):
            f = m["from"] + k
            to = os.path.join(d, f"f-{k:04}.webp")
            if k % 2:
                links.append((os.path.join(d, f"f-{k - 1:04}.webp"), to))
                continue
            t = f / FPS
            shut = (t + 1.4) % 2.7  # a blink every 2.7 seconds
            blink = 1.0 if shut < 0.10 else 0.5 if shut < 0.17 else 0.0
            nod = 0.004 * math.sin(t * 2.3) + 0.006 * mouth[f][0]
            jobs.append((to, (round(float(mouth[f][0]), 1), float(mouth[f][1]), blink, nod, 0.006 * math.sin(t * 1.3))))
        hosts[m["id"]] = {"frames": m["frames"], "version": 1, "canvas": list(SIZE)}
    with get_context("fork").Pool(2) as pool:
        for n, _ in enumerate(pool.imap(one, jobs, chunksize=4), 1):
            if n % 50 == 0:
                print(f"{n} of {len(jobs)} pictures", flush=True)
    for a, b in links:
        os.link(a, b)
    with open(os.path.join(folder, "host.json"), "w") as f:
        json.dump(hosts, f, indent=1)
    print(f"{len(jobs)} pictures of the presenter: {folder}")


if __name__ == "__main__":
    what, *rest = sys.argv[1:] or [""]
    if what == "material":
        os.makedirs(rest[0], exist_ok=True)
        sun(os.path.join(rest[0], "sun.mp4"))
        orbit(os.path.join(rest[0], "orbit.mp4"))
        ways(os.path.join(rest[0], "ways.mp4"))
        sun(os.path.join(rest[0], "dark.mp4"), goes_out=True)
    elif what == "presenter":
        presenter(*rest)
    else:
        sys.exit(__doc__)
