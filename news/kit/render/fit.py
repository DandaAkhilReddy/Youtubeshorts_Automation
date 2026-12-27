"""The presenter in a room instead of in front of a film: every picture of a moment gets the room's light.
  fit.py <pictures> <out> <frames> <settings as JSON>
settings: {"wide": width of the pictures it writes, "lamp": "left" | "right", "warm": 1, "sharp": 0.35}
The side of the lamp gets a warm edge (it follows the outline, inside the person: no halo) and warmer light, the other side
the cooler light of a window; low down it gets darker. Writes f-0000.webp ... and head.json: where the hair begins, over all
pictures, in shares of the picture's width and height."""

import json
import sys
from multiprocessing import Pool
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

LAMP = np.array([1.0, 0.52, 0.2], np.float32)


def fit(job):
    src, to, o = job
    cv2.setNumThreads(1)
    im = np.asarray(Image.open(src).convert("RGBA")).astype(np.float32) / 255
    a0 = im[..., 3]
    rows = np.where((a0 > 0.25).sum(1) > 8)[0]
    top = float(rows[0]) / a0.shape[0]
    band = np.where(a0[rows[0] + round(a0.shape[0] * 0.14)] > 0.5)[0]
    mid = float(band[0] + band[-1]) / 2 / a0.shape[1]
    if o["lamp"] == "right":
        im = im[:, ::-1]
    W = o["wide"]
    H = round(im.shape[0] * W / im.shape[1])
    # colours are enlarged with their cover, so that nothing comes in from behind the outline
    pre = np.dstack([im[..., :3] * im[..., 3:], im[..., 3]])
    pre = np.clip(
        cv2.resize(pre, (W, H), interpolation=cv2.INTER_LANCZOS4 if W > im.shape[1] else cv2.INTER_AREA), 0, 1
    )
    a = pre[..., 3]
    rgb = pre[..., :3] / np.maximum(a, 1e-3)[..., None]
    soft = cv2.GaussianBlur(pre, (0, 0), W / 900)
    rgb = (
        rgb
        + o["sharp"]
        * (rgb - soft[..., :3] / np.maximum(soft[..., 3], 1e-3)[..., None])
        * np.clip((a - 0.8) * 5, 0, 1)[..., None]
    )
    lin = np.clip(rgb, 0, 1) ** 2.2
    x = np.linspace(0, 1, W, dtype=np.float32)[None, :, None]
    y = np.linspace(0, 1, H, dtype=np.float32)[:, None, None]
    side = np.clip((x - 0.12) / 0.66, 0, 1)
    side = side * side * (3 - 2 * side)
    warm = o["warm"]
    lampside = np.array([1 + 0.12 * warm, 1.0, 1 - 0.16 * warm], np.float32)
    window = np.array([0.88, 0.93, 0.98], np.float32)
    lin = lin * (lampside * (1 - side) + window * side) * (1 - 0.42 * np.clip((y - 0.42) / 0.58, 0, 1))
    # the edge that faces the lamp: covered here, but not a little further towards it
    s = W / 1000
    move = lambda d: cv2.GaussianBlur(
        cv2.warpAffine(a, np.float32([[1, 0, d], [0, 1, d * 0.55]]), (W, H), borderMode=cv2.BORDER_REPLICATE),
        (0, 0),
        d * 0.45,
    )
    rim = a * np.clip(1 - move(15 * s), 0, 1) ** 1.4 + 0.35 * a * np.clip(1 - move(46 * s), 0, 1) ** 1.5
    rim *= np.clip(1.25 - 0.9 * x[..., 0], 0, 1) * np.clip(1.1 - 0.5 * y[..., 0], 0, 1)
    # on hair and cloth it follows what is there: strands and seams stay
    luma = lin @ np.array([0.3, 0.59, 0.11], np.float32)
    grain = np.clip(luma / np.maximum(cv2.GaussianBlur(luma, (0, 0), 5 * s), 4e-3), 0.4, 1.8)
    lin = lin + (rim * grain * (0.012 + 0.95 * np.maximum(luma, 0) ** 0.62))[..., None] * LAMP * 0.72 * warm
    out = np.dstack([np.clip(lin, 0, 1) ** (1 / 2.2), a])
    out[a < 0.004] = 0
    if o["lamp"] == "right":
        out = out[:, ::-1]
    Image.fromarray((out * 255 + 0.5).astype(np.uint8), "RGBA").save(to, quality=93, method=2)
    return top, mid


if __name__ == "__main__":
    src, out, n, o = Path(sys.argv[1]), Path(sys.argv[2]), int(sys.argv[3]), json.loads(sys.argv[4])
    out.mkdir(parents=True, exist_ok=True)
    with Pool(2) as pool:
        got = pool.map(fit, [(src / f"f-{k:04}.webp", out / f"f-{k:04}.webp", o) for k in range(n)], chunksize=4)
    (out / "head.json").write_text(
        json.dumps({"top": min(t for t, _ in got), "mid": float(np.median([m for _, m in got]))})
    )
