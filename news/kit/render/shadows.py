"""The soft shadow of every picture of one of the presenter's moments:
  shadows.py <pictures> <out> <frames> <canvas width> <canvas height>
  shadows.py basics <public>         what every film needs: the grey stand-in figure and its shadow, eight pictures of film grain
A shadow is the person's outline over the whole phone screen at 1/8 size, blurred there (32 px on the film) and set 14 px
lower; the browser enlarges it, so the film needs no blur of its own. Place and size as in core/zones.ts (PRESENTER)."""

import sys
from multiprocessing import Pool
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

W, H, K, DOWN, DARK = 1080, 1920, 8, 14, 0.52
PK, PX, PY = 0.75, 130, 1015


def shadow(alpha, to):
    pad = 24  # past the edges the person goes on, so the shadow does not thin out there
    a = alpha.resize((W // K, H // K), Image.BOX)
    big = Image.new("L", (W // K + 2 * pad, H // K + 2 * pad))
    big.paste(a.crop((0, a.height - 1, a.width, a.height)).resize((a.width, pad)), (pad, pad + a.height))
    big.paste(a, (pad, pad + DOWN // K))
    left, right = a.crop((0, 0, 1, a.height)).resize((pad, a.height)), a.crop(
        (a.width - 1, 0, a.width, a.height)
    ).resize((pad, a.height))
    big.paste(left, (0, pad + DOWN // K))
    big.paste(right, (pad + a.width, pad + DOWN // K))
    s = (
        big.filter(ImageFilter.GaussianBlur(32 / K))
        .crop((pad, pad, pad + a.width, pad + a.height))
        .point(lambda v: round(v * DARK))
    )
    im = Image.new("RGBA", s.size, (2, 3, 7, 0))
    im.putalpha(s)
    im.save(to, lossless=True)


def grain(out):
    """Film grain: grey noise, eight pictures in turn, laid over every frame. It also hides the steps in dark slopes of light."""
    out.mkdir(parents=True, exist_ok=True)
    for k in range(8):
        a = np.random.default_rng(100 + k).normal(128, 24, (960, 540))
        a = np.clip(np.round(a / 8) * 8, 0, 255).astype(np.uint8)  # few steps: the file is a third as large
        Image.fromarray(a).save(out / f"grain{k}.png")


def head(a):
    """Where the hair begins and where the head's middle is: shares of the picture's height and width (as fit.py measures them)."""
    a = np.asarray(a)
    top = np.where((a > 64).sum(1) > 8)[0][0]
    band = np.where(a[min(len(a) - 1, top + round(a.shape[1] * 0.15))] > 127)[0]
    return float(top) / a.shape[0], float(band[0] + band[-1]) / 2 / a.shape[1]


def one(job):
    src, to, cw, ch = job
    a = Image.open(src).convert("RGBA").getchannel("A")
    whole = Image.new("L", (W, H))
    whole.paste(a.resize((round(cw * PK), round(ch * PK)), Image.LANCZOS), (round(PX), round(PY)))
    shadow(whole, to)
    return a


def drawn(job):
    one(job)


if __name__ == "__main__":
    if sys.argv[1] == "basics":
        public = Path(sys.argv[2])
        grain(public / "gen")
        out = public / "presenter"
        out.mkdir(parents=True, exist_ok=True)
        a = Image.new("L", (W * 2, H * 2))
        d = ImageDraw.Draw(a)
        d.ellipse([2 * v for v in (285, 730, 755, 1275)], fill=255)
        d.polygon(
            [
                2 * v
                for v in (
                    400,
                    1200,
                    640,
                    1200,
                    700,
                    1330,
                    1000,
                    1440,
                    1080,
                    1520,
                    1080,
                    1920,
                    0,
                    1920,
                    0,
                    1500,
                    70,
                    1440,
                    340,
                    1330,
                )
            ],
            fill=255,
        )
        a = a.filter(ImageFilter.GaussianBlur(6)).point(lambda v: 255 if v > 127 else 0).resize((W, H), Image.LANCZOS)
        whole = Image.new("L", (W, H))
        whole.paste(
            a.crop((0, 700, W, H)).resize((round(1080 * PK), round(1220 * PK)), Image.LANCZOS), (round(PX), round(PY))
        )
        f = Image.new("RGBA", (W, H), (112, 116, 124, 0))
        f.putalpha(whole)
        f.save(out / "figure.webp", quality=90)
        shadow(whole, out / "figure-shadow.webp")
    else:
        src, out, n, cw, ch = Path(sys.argv[1]), Path(sys.argv[2]), *map(int, sys.argv[3:6])
        out.mkdir(parents=True, exist_ok=True)
        with Pool(2) as pool:
            pool.map(drawn, [(src / f"f-{k:04}.webp", out / f"s-{k:04}.webp", cw, ch) for k in range(n)], chunksize=8)
