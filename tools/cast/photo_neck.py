"""The photo doctor's neck sides: a fur edge, not a see-through haze, where his cheek fur meets the background above the
coat's shoulders.

Run (numpy, scipy and Pillow), from the repository's root:
  python -I tools/cast/photo_neck.py <bust.webp> <out.webp>

The lab-coat portrait's cut-out left two wide wedges of partly see-through white (alpha about 30 to 200) between his
cheek fur and the coat's shoulders, on both sides of his neck, where the matting model was unsure of pale fur on the
pale backdrop: drawn, they read as a ghostly ruff with the background showing through. Here, in the rows of the neck
(ROWS) and outside the middle of the face (MIDDLE), the bust's outline is taken where its alpha passes THRESHOLD,
closed, filled and smoothed. Inside it the bust is whole (pixels well inside that were already all but whole, alpha
>= SOLID, keep their alpha, so the face, the chin and the coat are unchanged), across it the alpha falls off over
FEATHER px each way, and outside it only a fringe of the old alpha is kept, fading out over HALO px, so the edge stays
soft like fur rather than cut. Only the alpha changes, never a colour. Then run tools/cast/mouths.py with --bust (its
patches take the bust's alpha) and tools/cast/photo_shoulders.py.
"""
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import binary_closing, binary_fill_holes, distance_transform_edt, gaussian_filter

# The neck's rows in the bust (whole between, tapering off over RAMP rows at each end).
ROWS = (255, 455)
RAMP = 10
# The columns left alone: the middle of the face, the chin and the collar.
MIDDLE = (250, 350)
THRESHOLD = 150
FEATHER = 2.5
HALO = 8.0
SOLID = 235


def smooth(t: np.ndarray) -> np.ndarray:
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def firm(rgba: np.ndarray) -> np.ndarray:
    a = rgba[..., 3].astype(np.float64)
    h, w = a.shape
    yy, xx = np.mgrid[0:h, 0:w]
    inside = gaussian_filter(binary_fill_holes(binary_closing(a >= THRESHOLD, iterations=6)).astype(np.float64), 4) > 0.5
    sd = np.where(inside, distance_transform_edt(inside), -distance_transform_edt(~inside))
    edge = 255 * smooth((sd + FEATHER) / (2 * FEATHER))
    fringe = 0.8 * a * smooth(1 + sd / HALO)
    target = np.where((sd > FEATHER) & (a >= SOLID), a, np.maximum(edge, np.minimum(fringe, a)))
    zone = np.clip(np.minimum((yy - ROWS[0]) / RAMP, (ROWS[1] - yy) / RAMP), 0, 1) * ((xx < MIDDLE[0]) | (xx >= MIDDLE[1]))
    out = rgba.copy()
    out[..., 3] = (a * (1 - zone) + target * zone).round().clip(0, 255).astype(np.uint8)
    return out


def main():
    src, dst = sys.argv[1], sys.argv[2]
    rgba = np.asarray(Image.open(src).convert("RGBA"))
    out = firm(rgba)
    assert (out[..., :3] == rgba[..., :3]).all()
    Image.fromarray(out).save(dst, lossless=True, quality=100, method=6, exact=True)
    back = np.asarray(Image.open(dst).convert("RGBA"))
    assert (back == out).all(), "not written losslessly"
    count = lambda x: int(((x[..., 3] >= 20) & (x[..., 3] <= 200))[260:450].sum())
    print(f"{dst}: partly see-through pixels in rows 260-450: {count(rgba)} -> {count(out)}")


if __name__ == "__main__":
    main()
