"""The room behind the presenter in the layouts "split" and "alone": one of our photographs, out of focus, once as a picture file.
  behind.py <photograph> <out.webp> <settings as JSON>
settings: {"box": [x, y, w, h] of the photograph's px, "size": [w, h] of the file, "blur": radius of the lens in px of the file,
"light": 0.7, "glow": 0.5 and "shine": [x, y, reach] (how much its lamp shines, and where it is), "cover": [[from x, y, w, h, to x, y, mirrored?], ...]}: a part of the photograph laid over another, before the blur (a
laptop behind a chest goes away under one more shelf). The blur is a lens's (an even disc, in linear light), so lamps become
soft discs and do not turn grey."""

import json
import sys

import cv2
import numpy as np
from PIL import Image

src, to, o = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
cv2.setNumThreads(1)
im = np.asarray(Image.open(src).convert("RGB")).astype(np.float32) / 255
for fx, fy, w, h, tx, ty, *mirror in o.get("cover", []):
    part = im[fy : fy + h, fx : fx + w].copy()
    if mirror and mirror[0]:
        part = part[:, ::-1]
    h, w = min(part.shape[0], im.shape[0] - ty), min(part.shape[1], im.shape[1] - tx)
    edge = 40
    ramp = lambda n, a, b: np.clip(
        np.minimum((np.arange(n) + 1) / edge if a else np.ones(n), (n - np.arange(n)) / edge if b else np.ones(n)), 0, 1
    )
    m = (ramp(h, True, True)[:, None] * ramp(w, tx > 0, tx + w < im.shape[1])[None])[..., None].astype(np.float32)
    im[ty : ty + h, tx : tx + w] = im[ty : ty + h, tx : tx + w] * (1 - m) + part[:h, :w] * m
W, H = o["size"]
x, y, w, h = o["box"]
pad = round(o["blur"] * 1.5)
k = W / w
m = np.array([[k, 0, pad - x * k], [0, H / h, pad - y * H / h]], np.float32)
im = cv2.warpAffine(
    im,
    m,
    (W + 2 * pad, H + 2 * pad),
    flags=cv2.INTER_AREA if k < 1 else cv2.INTER_CUBIC,
    borderMode=cv2.BORDER_REPLICATE,
)
lin = np.clip(im, 0, 1) ** 2.2
# a lamp that burns white in the photograph is far brighter than white: it shines through the blur, in its own warm colour
if o.get("glow"):
    hot = np.clip((lin.min(2) - 0.62) / 0.3, 0, 1)
    if "shine" in o:  # only near the lamp [x, y, reach]: a window is white too
        at, reach = (np.array(o["shine"][:2]) - [x, y]) * k + pad, o["shine"][2] * k
        yy, xx = np.mgrid[0 : lin.shape[0], 0 : lin.shape[1]]
        hot *= np.hypot(xx - at[0], yy - at[1]) < reach
    lin = lin + hot[..., None].astype(np.float32) * np.array([1.9, 1.1, 0.42], np.float32) * o["glow"]
r = o["blur"]
yy, xx = np.mgrid[-int(r) - 1 : int(r) + 2, -int(r) - 1 : int(r) + 2]
disc = np.clip(r + 0.5 - np.hypot(xx, yy), 0, 1).astype(np.float32)
lin = cv2.filter2D(lin, -1, disc / disc.sum(), borderType=cv2.BORDER_REFLECT)
lin = cv2.GaussianBlur(lin, (0, 0), r * 0.22)[pad : pad + H, pad : pad + W] * o.get("light", 0.7)
rng = np.random.default_rng(7)  # a grain of noise, or the soft slopes show steps
out = np.clip(lin, 0, 1) ** (1 / 2.2) * 255 + rng.uniform(-0.8, 0.8, lin.shape)
Image.fromarray(np.clip(out + 0.5, 0, 255).astype(np.uint8)).save(to, quality=94, method=4)
