"""The plush's arms as layers that turn at its shoulders, and its body with the hands taken off.

Run (numpy, scipy and Pillow):
  python -I tools/cast/plush_arms.py <public/cast/photo> [--sheet=out.png]

Reads plush.webp (the plush as it sits, arms in its lap) and writes, at the same size so that one placement serves all
three: plush-body.webp, the plush with its two cream mitts filled with the shaggy fur round them (the fur of its arms
stays: on a shaggy toy it reads as the fur of its sides); plush-arm-L.webp and plush-arm-R.webp, each arm cut out
along its fur with its mitt, feathered. Drawn unturned over the body they give back plush.webp. Prints the shoulders
the design turns them about, and the mitts' middles.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter

ARMS = {
    "L": [(150, 262), (236, 250), (262, 330), (272, 438), (314, 478), (308, 528), (252, 542), (194, 532), (186, 470), (150, 402), (134, 330)],
    "R": [(420, 255), (492, 268), (502, 350), (474, 430), (454, 468), (448, 532), (396, 544), (362, 512), (378, 456), (404, 380), (410, 300)],
}
SHOULDER = {"L": (196, 282), "R": (452, 282)}
MITTS = {"L": ((254, 496), (64, 48)), "R": ((408, 497), (48, 48))}


def mask_of(poly, size, blur):
    m = Image.new("L", size, 0)
    ImageDraw.Draw(m).polygon(poly, fill=255)
    return gaussian_filter(np.asarray(m).astype(np.float64) / 255.0, blur)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    sheet = next((a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith("--sheet=")), None)
    pub = Path(args[0])
    src = np.asarray(Image.open(pub / "plush.webp").convert("RGBA")).astype(np.float64)
    H, W, _ = src.shape
    body = src.copy()
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float64)
    for side, ((cx, cy), (rx, ry)) in MITTS.items():
        # Fur from above the mitt (its arm), carried down over it and blended in.
        r = ((xx - cx) / (rx * 1.15)) ** 2 + ((yy - cy) / (ry * 1.2)) ** 2
        m = np.clip((1.25 - r) / 0.35, 0, 1)
        shift = int(ry * 2.1)
        donor = np.roll(src, shift, axis=0)
        # Darken the donor a little: the fill sits in the lap's shade.
        donor[..., :3] *= 0.92
        body = body * (1 - m[..., None]) + donor * m[..., None]
    Image.fromarray(np.clip(body, 0, 255).astype(np.uint8)).save(pub / "plush-body.webp", quality=90, method=6)
    out = {"shoulder": {}, "mitt": {}}
    for side, poly in ARMS.items():
        m = mask_of(poly, (W, H), 2.2)
        arm = src.copy()
        arm[..., 3] = src[..., 3] * m
        Image.fromarray(np.clip(arm, 0, 255).astype(np.uint8)).save(pub / f"plush-arm-{side}.webp", quality=90, method=6)
        xs = [p[0] for p in poly]
        ys = [p[1] for p in poly]
        out["shoulder"][side] = {"x": SHOULDER[side][0], "y": SHOULDER[side][1]}
        out["mitt"][side] = {"x": MITTS[side][0][0], "y": MITTS[side][0][1]}
        out.setdefault("box", {})[side] = [min(xs), min(ys), max(xs), max(ys)]
    print(json.dumps(out))
    if sheet:
        bg = Image.new("RGBA", (W * 3, H), (240, 244, 248, 255))
        bg.alpha_composite(Image.open(pub / "plush.webp").convert("RGBA"), (0, 0))
        bg.alpha_composite(Image.open(pub / "plush-body.webp").convert("RGBA"), (W, 0))
        up = Image.open(pub / "plush-body.webp").convert("RGBA")
        canvas = up.copy()
        for side, ang in (("L", -150), ("R", 150)):
            a = Image.open(pub / f"plush-arm-{side}.webp").convert("RGBA")
            # PIL turns counter-clockwise for a positive angle.
            canvas.alpha_composite(a.rotate(ang, center=SHOULDER[side], resample=Image.BICUBIC))
        bg.alpha_composite(canvas, (2 * W, 0))
        bg.save(sheet)


if __name__ == "__main__":
    main()
