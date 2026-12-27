"""What a wide film (1920 x 1080) needs from the upright photographs, made once, as files: rooms out of focus, and things that
stand free in front of them.
  wide.py <data folder> <kit/plates/wide.json> [name ...]
writes <data>/public/wide/*.webp and <data>/wide.json, which render/lib.mjs lays beside photos.json as photographs of their own.

A room: "from" a photograph; "box" [x, y, w, h] of it (plate px, 16:9; it may reach past the edges, which are then stretched);
"cover" [[from x, y, w, h, to x, y]] lays one part over another first (the laptop goes away behind a second shelf); "blur" of the lens, "light".
A thing that stands: "body" a photograph with a `float` layer; "glass" [x, y, w, h] the size of its glass from now on, "rim" [left, top,
right, bottom] its body round it, "round" the corner radius, "lamp" the colour of the light on its left edge; "rooms": {name: where it
stands}. One "<body>@<name>" comes out for each room, and for every photograph in "for" (the same phone with a finger).
"""

import json
import os
import sys

import cv2
import numpy as np
from PIL import Image

cv2.setNumThreads(1)
D, spec, only = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3:]
P = json.load(open(f"{D}/photos.json"))
OUT = f"{D}/public/wide"
os.makedirs(OUT, exist_ok=True)
done = json.load(open(f"{D}/wide.json")) if os.path.exists(f"{D}/wide.json") else {}


def grown(file, box):
    """file and box (plate px) of the taller version, as video/plates.ts does it"""
    e = P["tall"].get(file)
    if not e:
        return file, box
    if e.get("dx"):
        return e["file"], [box[0] - e["dx"], box[1] - e["dy"], *e["size"]]
    k = box[2] / e["size"][0]
    return e["file"], [box[0], box[1] - e["dy"] * k, box[2], e["size"][1] * k]


def lens(im, r):
    """out of focus in linear light; a lamp is brighter than white, so it stays a disc"""
    lin = np.clip(im, 0, 1) ** 2.2
    lin = lin * (1 + 1.6 * np.clip((lin.min(2, keepdims=True) - 0.62) / 0.38, 0, 1))
    n = int(r) + 1
    yy, xx = np.mgrid[-n : n + 1, -n : n + 1]
    disc = np.clip(r + 0.5 - np.hypot(xx, yy), 0, 1).astype(np.float32)
    out = cv2.GaussianBlur(
        cv2.filter2D(lin, -1, disc / disc.sum(), borderType=cv2.BORDER_REFLECT), (0, 0), max(0.6, r * 0.2)
    )
    return np.clip(out, 0, 1) ** (1 / 2.2)


def stretch(im, side, more, strip=0.34):
    """`more` px more on one side with no seam: the outer `strip` of the picture spread over itself and the new part"""
    if side == "right":
        return stretch(im[:, ::-1], "left", more, strip)[:, ::-1]
    h, w = im.shape[:2]
    s = int(strip * w)
    n = more + s
    v = np.arange(n, dtype=np.float32) / n
    c = min(3.0, n / s - 1)  # the slope of the picture itself where it goes on into it, never backwards
    x = np.maximum.accumulate(np.clip(s * (v + c * (v**3 - v**2)), 0, s))
    rows = np.repeat(np.arange(h, dtype=np.float32)[:, None], n, 1)
    return np.concatenate(
        [cv2.remap(im, np.repeat(x[None], h, 0), rows, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE), im[:, s:]], 1
    )


def ramp(n, at0, at1):
    x = np.arange(n) + 0.5
    a = np.ones(n, np.float32)
    if at0:
        a *= np.clip(x / at0, 0, 1)
    if at1:
        a *= np.clip((n - x) / at1, 0, 1)
    return a * a * (3 - 2 * a)


def save(im, name, q):
    Image.fromarray(np.clip(im * 255 + 0.5, 0, 255).astype(np.uint8)).save(
        f"{OUT}/{name}.part", "WEBP", quality=q, method=4
    )
    # the same bytes are not written again: a new date alone would make finished pictures old
    same = (
        os.path.exists(f"{OUT}/{name}")
        and open(f"{OUT}/{name}", "rb").read() == open(f"{OUT}/{name}.part", "rb").read()
    )
    os.remove(f"{OUT}/{name}.part") if same else os.replace(f"{OUT}/{name}.part", f"{OUT}/{name}")
    return f"wide/{name}"


def room(name, o):
    e = P["plates"][o["from"]]
    file, box = grown(e["photo"], [0, 0, *e["size"]])
    im = np.asarray(Image.open(f"{D}/public/{file}").convert("RGB")).astype(np.float32) / 255
    k = im.shape[1] / box[2]
    q = lambda v: int(round(v * k))
    for x, y, w, h, tx, ty in o.get("cover", []):
        part = im[q(y - box[1]) : q(y - box[1] + h), q(x) : q(x + w)].copy()
        X, Y = q(tx), q(ty - box[1])
        m = (
            ramp(part.shape[0], 40, 40)[:, None]
            * ramp(part.shape[1], 40 if tx > 0 else 0, 40 if tx + w < box[2] else 0)[None]
        )[..., None]
        im[Y : Y + part.shape[0], X : X + part.shape[1]] = (
            im[Y : Y + part.shape[0], X : X + part.shape[1]] * (1 - m) + part * m
        )
    x, y, w, h = o["box"]
    for side, more in (("left", max(0, -x)), ("right", max(0, x + w - e["size"][0]))):
        if more:
            im = stretch(im, side, int(more * k))
    x0 = max(0, x)
    im = im[int((y - box[1]) * k) : int((y - box[1] + h) * k), int(x0 * k) : int((x0 + w) * k)]
    im = lens(
        cv2.resize(im, (1920, 1080), interpolation=cv2.INTER_AREA if im.shape[1] > 1920 else cv2.INTER_CUBIC), o["blur"]
    )
    im = cv2.resize(im * o.get("light", 1), (1152, 648), interpolation=cv2.INTER_AREA)
    im = im + np.random.default_rng(7).uniform(-1.2, 1.2, im.shape).astype(np.float32) / 255  # no bands in the dark
    done.setdefault("rooms", {})[name] = save(im, f"{name}.webp", 90)
    print(name, "room")


def body(name, o):
    fl = P["plates"][o["body"]]["float"]
    lay, sc = fl["layer"], fl["screen"]
    a = np.asarray(Image.open(f"{D}/public/{lay['file']}").convert("RGBA"))
    src = np.float32([[x - lay["box"][0], y - lay["box"][1]] for x, y in sc["quad"]])
    x, y, w, h = o["glass"]
    l, t, r_, b = o["rim"]
    kk, g = 1.34, 12  # px of the file per plate px; the air round the body
    W0, H0 = int((w + l + r_ + 2 * g) * kk), int((h + t + b + 2 * g) * kk)
    x0, y0 = (l + g) * kk, (t + g) * kk
    M = cv2.getPerspectiveTransform(
        src, np.float32([[x0, y0], [x0 + w * kk, y0], [x0 + w * kk, y0 + h * kk], [x0, y0 + h * kk]])
    )
    pre = a.astype(np.float32) / 255
    pre[..., :3] *= pre[..., 3:]
    out = cv2.warpPerspective(pre, M, (W0, H0), flags=cv2.INTER_CUBIC)
    yy, xx = np.mgrid[0:H0, 0:W0].astype(np.float32)
    r = o["round"] * kk
    gx, gy = np.abs(xx + 0.5 - W0 / 2) - (W0 / 2 - g * kk - r), np.abs(yy + 0.5 - H0 / 2) - (H0 / 2 - g * kk - r)
    d = np.hypot(np.maximum(gx, 0), np.maximum(gy, 0)) + np.minimum(np.maximum(gx, gy), 0) - r
    cut = np.clip(out * np.clip(0.5 - d / 1.4, 0, 1)[..., None], 0, 1)
    size = P["plates"][o["body"]]["size"]
    for where, st in o["rooms"].items():
        out = cut.copy()
        # the lamp finds the edge that looks at it
        rim = np.exp(-(((d + 3.2) / 2.2) ** 2)) * out[..., 3]
        lamp = np.clip(1 - xx / W0 * 1.6, 0, 1) * np.clip(1.1 - np.abs(yy / H0 - 0.34) * 1.3, 0, 1)
        out[..., :3] += (rim * lamp)[..., None] * np.float32(st["lamp"]) * 0.75
        out[..., :3] = np.clip(out[..., :3] / np.maximum(out[..., 3:], 1e-3), 0, 1)
        f = save(out, f"{name}-{where}.webp", 95)
        wide = {
            "room": f"wide/{st['room']}.webp",
            "box": [0, 0, *size],
            "stand": [x - l, y - t, w + l + r_, h + t + b],
            "body": [x - l - g, y - t - g, W0 / kk, H0 / kk],
            "ground": bool(st.get("ground")),
        }
        for plate in o["for"]:
            canvas = P["plates"][plate]["screens"]["main"]["canvas"]
            done.setdefault("stands", {})[f"{plate}@{where}"] = {
                "photo": f,
                "fg": f,
                "crops": {},
                "wide": wide,
                "screens": {
                    "main": {
                        "quad": [[x, y], [x + w, y], [x + w, y + h], [x, y + h]],
                        "canvas": canvas,
                        "shade": None,
                        "glare": None,
                    }
                },
            }
    print(name, "stands in", ", ".join(o["rooms"]))


for name, o in spec.items():
    if not name.startswith("_") and (not only or name in only):
        (room if "from" in o else body)(name, o)
json.dump(done, open(f"{D}/wide.json", "w"), indent=1)
