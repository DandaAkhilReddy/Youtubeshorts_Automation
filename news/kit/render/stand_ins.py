"""Stand-ins for the photographs of plates/library: simple, softly lit scenes drawn by code, with the screens, papers and layers exactly
where the entry of the photograph says they are. render/stand-ins.mjs calls it with a list of what is missing:

    stand_ins.py <public folder> < jobs.json

They are drawn at half size and enlarged (they are soft anyway), always the same for the same name. Needs Pillow and numpy.
"""

import json
import math
import os
import random
import sys
import zlib

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

HALF = 2
LOOKS = {  # wall above, wall below, table, light, things on the shelves
    "desk": ("#3a2d28", "#1f1a1c", "#6b4630", "#ffc98a", ["#c49a6c", "#a87c52", "#7f8b6a", "#d8c4a0", "#58717f"]),
    "night": ("#101d3a", "#0a1226", "#141c30", "#7fb0ff", ["#ffcf87", "#7fb0ff", "#ff9d6b", "#c9d6ff", "#58c4c0"]),
    "server": ("#0f1522", "#080b14", "#10141f", "#ffb458", ["#ffb458", "#6fd3ff", "#ffb458", "#ff8a4c", "#9be0a0"]),
    "hall": ("#1b1436", "#0c0a1c", "#17122c", "#b48cff", ["#b48cff", "#7f7bff", "#e2b3ff", "#6fd3ff", "#b48cff"]),
    "macro": ("#122033", "#080d18", "#0e1624", "#6fd3ff", ["#6fd3ff", "#ffcf87", "#9be0a0", "#6fd3ff", "#ffffff"]),
    "day": ("#8fb2c9", "#d9c9ae", "#a99474", "#fff3d6", ["#c49a6c", "#dfd2bb", "#8aa58a", "#b7a58a", "#6f8797"]),
}
WORDS = {
    "server": "server cage rack lock tangle snap port sources plug cable",
    "hall": "dc_ gpu model racks aisle hall_",
    "night": "night rain city tower taxi bus highway crowd street satellite",
    "macro": "chip board fiber switch usbc watch macro",
    "day": "parcel conveyor stamp door gift scarf waiter token queue hourglass typewriter envelope aisle",
}


def rgb(c):
    return tuple(int(c[i : i + 2], 16) for i in (1, 3, 5))


def look_of(name):
    for look, words in WORDS.items():
        if any(w in name for w in words.split()):
            return look
    return "desk"


def glow(im, x, y, r, colour, strength):
    """A soft light, added to the picture."""
    w, h = im.size
    yy, xx = np.mgrid[0:h, 0:w]
    k = np.exp(-(((xx - x) ** 2 + (yy - y) ** 2) / (2 * r * r)))[..., None] * strength
    a = np.asarray(im, np.float32)
    return Image.fromarray(np.clip(a + k * np.float32(rgb(colour)), 0, 255).astype(np.uint8))


def room(name, w, h):
    """The scene without its things: wall, shelves or racks or lights, a table in front, a lamp at the upper left."""
    rnd = random.Random(zlib.crc32(name.encode()))
    kind = look_of(name)
    above, below, table, light, things = LOOKS[kind]
    t = np.linspace(0, 1, h)[:, None, None]
    im = np.broadcast_to(np.float32(rgb(above)) * (1 - t) + np.float32(rgb(below)) * t, (h, w, 3)).astype(np.uint8)
    im = Image.fromarray(im)
    d = ImageDraw.Draw(im)
    floor = round(h * 0.66)
    if kind == "night":
        for _ in range(26):
            x, top = rnd.randrange(-20, w), round(h * rnd.uniform(0.18, 0.55))
            wide = rnd.randrange(w // 14, w // 6)
            shade = rnd.uniform(0.5, 1.0)
            d.rectangle([x, top, x + wide, floor], fill=tuple(round(v * shade) for v in rgb("#16223f")))
            for wy in range(top + 14, floor - 10, 26):
                for wx in range(x + 10, x + wide - 10, 20):
                    if rnd.random() < 0.3:
                        d.rectangle([wx, wy, wx + 8, wy + 12], fill=rgb(rnd.choice(things)))
        im = im.filter(ImageFilter.GaussianBlur(w / 240))
    elif kind in ("server", "hall"):
        n = 5
        for i in range(n):
            x0, x1 = round(w * i / n) + 6, round(w * (i + 1) / n) - 6
            d.rectangle([x0, -4, x1, floor + 60], fill=tuple(round(v * 0.75) for v in rgb(above)))
            for y in range(10, floor + 50, 30):
                d.rectangle([x0 + 8, y, x1 - 8, y + 21], fill=tuple(round(v * 1.35) for v in rgb(above)))
                for k in range(4):
                    if rnd.random() < 0.55:
                        lx = x0 + 18 + k * 13
                        d.ellipse([lx, y + 8, lx + 6, y + 14], fill=rgb(rnd.choice(things)))
        im = im.filter(ImageFilter.GaussianBlur(w / 420))
    elif kind == "macro":
        for _ in range(90):
            x, y, r = rnd.randrange(w), rnd.randrange(h), rnd.randrange(4, w // 14)
            c = tuple(round(v * 0.35) for v in rgb(rnd.choice(things)))
            d.ellipse([x - r, y - r, x + r, y + r], fill=c)
        im = im.filter(ImageFilter.GaussianBlur(w / 90))
    else:
        # shelves with boxes, books and plants
        for y in range(round(h * 0.09), floor - 30, round(h * 0.115)):
            x = -10
            while x < w:
                wide, high = rnd.randrange(w // 22, w // 7), round(h * rnd.uniform(0.045, 0.092))
                if rnd.random() < 0.8:
                    c = rgb(rnd.choice(things))
                    k = rnd.uniform(0.45, 0.8) if kind == "desk" else rnd.uniform(0.75, 1.0)
                    if rnd.random() < 0.09:  # a plant in its pot
                        pot, leaf = high * 0.34, tuple(round(v * k) for v in rgb("#5d8a5a"))
                        d.rectangle([x + high * 0.3, y - pot, x + high * 0.7, y], fill=c)
                        for turn, far in ((-0.9, 0.55), (-0.45, 0.8), (0, 0.9), (0.45, 0.8), (0.9, 0.55)):
                            mx, my = x + high * (0.5 + 0.5 * math.sin(turn)), y - pot - high * far * 0.6
                            d.ellipse([mx - high * 0.1, my - high * 0.3, mx + high * 0.1, my + high * 0.28], fill=leaf)
                    else:
                        d.rectangle([x, y - high, x + wide, y], fill=tuple(round(v * k) for v in c))
                        d.rectangle(
                            [x + wide * 0.3, y - high, x + wide * 0.36, y], fill=tuple(round(v * k * 0.8) for v in c)
                        )
                x += wide + rnd.randrange(3, w // 26)
            d.rectangle([-4, y, w + 4, y + 9], fill=tuple(round(v * 0.75) for v in rgb(table)))
        im = im.filter(ImageFilter.GaussianBlur(w / 300))
    d = ImageDraw.Draw(im)
    # the table: lighter at its edge, darker to the front
    for i, y in enumerate(range(floor, h)):
        k = 1.12 - 0.6 * i / max(1, h - floor)
        d.line([0, y, w, y], fill=tuple(min(255, round(v * k)) for v in rgb(table)))
    im = glow(im, w * 0.09, h * 0.19, w * 0.30, light, 0.5 if kind in ("desk", "day") else 0.25)
    if kind == "desk":
        im = glow(im, w * 0.09, h * 0.17, w * 0.045, "#fff0d0", 0.75)
    return im


def grown(quad, by):
    """The corners of a thing moved outwards by so many px."""
    cx, cy = sum(p[0] for p in quad) / 4, sum(p[1] for p in quad) / 4
    out = []
    for x, y in quad:
        n = math.hypot(x - cx, y - cy) or 1
        out.append((x + (x - cx) / n * by * 1.3, y + (y - cy) / n * by * 1.3))
    return out


def shadow(im, poly, blur, dark):
    m = Image.new("L", im.size, 0)
    ImageDraw.Draw(m).polygon([(x, y + blur * 0.6) for x, y in poly], fill=round(255 * dark))
    return Image.composite(Image.new("RGB", im.size, (4, 5, 9)), im, m.filter(ImageFilter.GaussianBlur(blur)))


def device(im, quad):
    """A telephone, a laptop or a monitor round a screen."""
    wide = math.dist(quad[0], quad[1])
    high = math.dist(quad[0], quad[3])
    edge = max(5, 0.035 * min(wide, high))
    body = grown(quad, edge)
    im = shadow(im, grown(quad, edge * 1.6), edge * 1.5, 0.6)
    d = ImageDraw.Draw(im)
    if wide > high * 1.1 and quad[3][1] + 0.09 * wide < im.size[1]:  # the keyboard, seen from the front
        (x0, y0), (x1, y1) = body[3], body[2]
        front = [(x0, y0), (x1, y1), (x1 + wide * 0.07, y1 + wide * 0.17), (x0 - wide * 0.07, y0 + wide * 0.17)]
        im = shadow(im, front, edge * 1.4, 0.5)
        d = ImageDraw.Draw(im)
        d.polygon(front, fill=(122, 126, 134))
        for r in range(4):
            a, b = (r + 0.5) / 6, (r + 1.15) / 6
            for c in range(13):
                u0, u1 = 0.06 + c * 0.068, 0.06 + c * 0.068 + 0.056
                at = lambda u, v: (
                    (x0 - wide * 0.07 * v) + u * ((x1 + wide * 0.07 * v) - (x0 - wide * 0.07 * v)),
                    y0 + (y1 - y0) * u + wide * 0.17 * v,
                )
                d.polygon([at(u0, a), at(u1, a), at(u1, b), at(u0, b)], fill=(34, 36, 42))
    d.polygon(body, fill=(18, 19, 23))
    d.line([*body, body[0]], fill=(94, 98, 108), width=2, joint="curve")
    # a lit screen: where it is only seen out of focus, behind the presenter, black would be a hole
    d.polygon(quad, fill=(52, 84, 138))
    return im


def scene(job, w, h, dy=0):
    """The whole photograph at half size; `dy`: so many px more at the top (the taller print)."""
    im = room(job["name"], w, h)
    move = lambda q: [(x / HALF, (y + dy) / HALF) for x, y in q]
    s = job.get("subject")
    if s and not job["screens"] and not job["paper"]:  # where the thing or the person is: a lighter form
        x, y, a, b = s[0] / HALF, (s[1] + dy) / HALF, s[2] / HALF, s[3] / HALF
        im = shadow(im, [(x, y), (x + a, y), (x + a, y + b), (x, y + b)], a * 0.08, 0.45)
        m = Image.new("L", im.size, 0)
        ImageDraw.Draw(m).rounded_rectangle([x, y, x + a, y + b], radius=min(a, b) * 0.3, fill=150)
        im = Image.composite(
            Image.new("RGB", im.size, rgb(LOOKS[look_of(job["name"])][3])),
            im,
            m.filter(ImageFilter.GaussianBlur(a * 0.05)),
        )
    for q in job["paper"]:
        if len(q) == 4 and all(isinstance(p, list) and len(p) == 2 for p in q):
            p = move(q)
            im = shadow(im, p, 7, 0.5)
            ImageDraw.Draw(im).polygon(grown(p, 3), fill=(238, 232, 218))
    for q in job["screens"]:
        im = device(im, move(q))
    return im


def cut_out(piece, box, blend):
    """A layer that moves: a hand is a finger, anything else a soft block. A shadow is empty (multiplied, it changes nothing)."""
    w, h = max(2, round(box[2] / HALF)), max(2, round(box[3] / HALF))
    if blend == "multiply":
        return Image.new("RGB", (w, h), (255, 255, 255))
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if "hand" in piece or "thumb" in piece or "pose" in piece:
        left = "left" in piece
        r = min(w, h) * 0.13
        a, b = ((w - r, r) if left else (r, r)), ((w * 0.1, h * 1.05) if left else (w * 0.9, h * 1.05))
        for k in range(60):
            t = k / 59
            x, y, q = a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, r * (1 + 1.5 * t * t)
            d.ellipse([x - q, y - q, x + q, y + q], fill=(206, 154, 120, 255))
        d.ellipse([a[0] - r * 0.55, a[1] - r * 0.75, a[0] + r * 0.55, a[1] + r * 0.35], fill=(236, 200, 176, 255))
    else:
        d.rounded_rectangle(
            [1, 1, w - 2, h - 2],
            radius=min(w, h) * 0.12,
            fill=(150, 128, 98, 255),
            outline=(206, 186, 150, 255),
            width=2,
        )
    return im


def main():
    public = sys.argv[1]
    for job in json.load(sys.stdin):
        w, h = job["size"]
        whole, dy = None, 0
        for part in job["parts"]:
            tall = part.get("tall")
            size = tall["size"] if tall else (w, h)
            if part["is"] in ("photo", "front"):
                # the taller print is the same scene with more wall above: the photograph is a part of it
                if whole is None:
                    high, dy = (job["tall"]["size"][1], job["tall"].get("dy", 0)) if job.get("tall") else (h, 0)
                    whole = scene(job, round(w / HALF), round(high / HALF), dy).resize((w, high), Image.BICUBIC)
                im = whole if tall else whole.crop((0, dy, w, dy + h))
                if part["is"] == "front":  # the photograph with its screens cut out; the live screen shows through
                    a = Image.new("L", im.size, 255)
                    for q in job["screens"]:
                        ImageDraw.Draw(a).polygon([(x, y + (dy if tall else 0)) for x, y in q], fill=0)
                    im = im.convert("RGBA")
                    im.putalpha(a)
            elif part["is"] == "room":
                im = room(part["file"], w // HALF, h // HALF).resize((w, h), Image.BICUBIC)
            elif part["is"] == "layer":
                x, y, bw, bh = part["box"]
                im = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
                d = ImageDraw.Draw(im)
                d.rounded_rectangle(
                    [0, 0, bw - 1, bh - 1],
                    radius=bw * 0.12,
                    fill=(18, 19, 23, 255),
                    outline=(94, 98, 108, 255),
                    width=4,
                )
                hole = Image.new("L", im.size, 0)
                ImageDraw.Draw(hole).polygon([(px - x, py - y) for px, py in part["quad"]], fill=255)
                im.putalpha(ImageChops.subtract(im.getchannel("A"), hole))
            else:
                if part.get("piece") in (
                    "bare",
                    "keys",
                    "pose_b",
                    "pose_mid",
                    "open",
                    "in",
                    "behind_near",
                ) and part.get("box"):
                    x, y, bw, bh = part["box"]  # the same photograph without the thing: here nothing is there anyway
                    im = whole.crop((0, dy, w, dy + h)) if whole else scene(job, w // HALF, h // HALF).resize((w, h))
                    im = im.crop((x, y, x + bw, y + bh))
                else:
                    im = cut_out(part.get("piece", ""), part["box"], part.get("blend"))
                size = tall["size"] if tall else part["box"][2:]
                im = im.resize((round(size[0]), round(size[1])), Image.BICUBIC)
            to = os.path.join(public, part["file"])
            os.makedirs(os.path.dirname(to), exist_ok=True)
            half_done = f"{to}.{os.getpid()}.webp"
            im.save(half_done, quality=84, method=2)
            os.replace(half_done, to)


if __name__ == "__main__":
    main()
