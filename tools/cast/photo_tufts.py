"""The photo doctor's head outline without its ragged tufts: the spikes the matte left on his jaw fur and ears.

Run (numpy, scipy and Pillow), from the repository's root, on the cleaned bust (after tools/cast/photo_clean.py):
  python -I tools/cast/photo_tufts.py [public/cast/photo]
then remake the shoulders and the body from it:
  python -I tools/cast/photo_shoulders.py

Over a photo a few spiky tufts stuck out of his head's outline (the lower tip of his right ear, the fur along his jaw):
thin wedges of fur the matting model cut ragged, which over the board's white did not show. Each is a part of the
silhouette (alpha over SEEN) that an opening with a disc of RADIUS px takes away and that is at least MIN_AREA px big
(finer wisps of fur stay). Within a few px of each, the outline is the opened one's, softened over a pixel or so: the
alpha only ever goes down, the colours are left as they are. Only the head (above COAT_FROM), and never in his face,
the mouth patches' box or the blink's (the script checks it), so every patch still lies on the pixels it was cut from.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import binary_dilation, binary_opening, gaussian_filter, label

FACE = (174, 440, 180, 431)  # pose.ts PICTURE.doctor.face
MOUTH = (274, 274 + 257, 180, 180 + 251)  # mouths.gen.ts MOUTH_PATCH
BLINK = (174, 174 + 92, 197, 197 + 200)  # mouths.gen.ts BLINK_PATCH
COAT_FROM = 430  # the bust's row where his coat starts: only the head above it is trimmed
RADIUS = 10  # px: a spike thinner than about twice this is a tuft
SEEN = 0.15  # alpha over which a pixel of fur shows over a dark photo
MIN_AREA = 40  # px: a smaller one is a wisp of fur, and stays
REACH = 6  # px round a tuft over which the outline is the opened one's
SOFT = 1.0  # px: how soft the new outline is


def disc(r: int) -> np.ndarray:
    y, x = np.ogrid[-r : r + 1, -r : r + 1]
    return x * x + y * y <= r * r


def trim(rgba: np.ndarray) -> tuple[np.ndarray, int]:
    h, w = rgba.shape[:2]
    keep = np.zeros((h, w), bool)
    for y0, y1, x0, x1 in (FACE, MOUTH, BLINK):
        keep[y0:y1, x0:x1] = True
    a = rgba[..., 3] / 255
    solid = a > SEEN
    opened = binary_opening(solid, structure=disc(RADIUS))
    spikes = solid & ~opened
    spikes[COAT_FROM:] = False
    labels, n = label(spikes)
    tufts = np.zeros_like(spikes)
    count = 0
    for i in range(1, n + 1):
        part = labels == i
        if part.sum() >= MIN_AREA and not (part & keep).any():
            tufts |= part
            count += 1
    zone = binary_dilation(tufts, structure=disc(REACH)) & ~keep
    zone[COAT_FROM:] = False
    target = np.clip(gaussian_filter(opened.astype(np.float64), SOFT) * 1.15 - 0.075, 0, 1)
    out = rgba.copy()
    out[..., 3] = np.where(zone, np.minimum(rgba[..., 3], 255 * target), rgba[..., 3])
    assert np.array_equal(out[keep], rgba[keep]), "the face, the mouth or the blink changed"
    return out, count


def main() -> None:
    folder = Path(sys.argv[1] if len(sys.argv) > 1 else "public/cast/photo")
    bust = folder / "doctor.webp"
    rgba = np.asarray(Image.open(bust).convert("RGBA")).astype(np.float64)
    out, count = trim(rgba)
    Image.fromarray(np.clip(np.rint(out), 0, 255).astype(np.uint8), "RGBA").save(bust, "WEBP", lossless=True, quality=100, method=6, exact=True)
    print(f"trimmed {count} tufts from {bust}")


if __name__ == "__main__":
    main()
