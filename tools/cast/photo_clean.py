"""The photo doctor's cut-outs made clean for photo backgrounds: no pale fringe, no see-through seams, a soft bottom.

Run (numpy, scipy and Pillow), from the repository's root:
  python -I tools/cast/photo_clean.py [public/cast/photo]
then trim the ragged tufts of fur from his head's outline, and remake the shoulders and the body from the cleaned bust:
  python -I tools/cast/photo_tufts.py
  python -I tools/cast/photo_shoulders.py

Over the board's white the doctor's cut-outs looked whole; over a photo three faults showed, and this fixes each:

  a pale halo round the fur of his head and ears (and a light rim on his sleeves): the matting model left the
      studio backdrop's light mixed into the partly clear edge pixels. Every edge pixel (partly clear, or within
      EDGE px of the clear background) takes its colour from the nearest pixel well inside the picture (opaque and at
      least CORE px in), and the edge's alpha is choked a little (CHOKE, then a quarter of a pixel's erosion), so no
      backdrop light is left to glow.
  a grey smudge under his chin and see-through seams in his coat: partly clear pixels inside the silhouette (the
      seam lines where his neck was joined to the coat) are made opaque wherever they are FILL px or more inside it,
      and below his shoulders (COAT_FROM) the coat is whole cloth but for its outline: the wide partly clear veils at
      its sides, which let the background show through as a grey smudge beside his chin and down his side, are gone.
  a hard straight cut at the bottom of his coat: the coat now fades out with a smooth step from FADE_FROM to the last
      row (about 60 px on screen at his size), and over SIDE_FADE px at the picture's left and right edges, where the
      coat ran out of the photograph.

His face never changes: the face box (PICTURE.doctor.face in src/video/cast/photo/pose.ts), the mouth patches' box and
the blink's (mouths.gen.ts) are left exactly as they were, so every mouth patch and the blink still lie on the pixels
they were cut from (the script checks it). The arms (arm-upper/fore/point-L/R.webp) get the same edge cleaning; the
right ones are the left ones turned over, so they stay so. Pictures are written lossless.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import binary_erosion, binary_fill_holes, distance_transform_edt, gaussian_filter, minimum_filter

# The bust's boxes that never change, as [first row, row after the last, leftmost column, column after the rightmost].
FACE = (174, 440, 180, 431)  # pose.ts PICTURE.doctor.face
MOUTH = (274, 274 + 257, 180, 180 + 251)  # mouths.gen.ts MOUTH_PATCH
BLINK = (174, 174 + 92, 197, 197 + 200)  # mouths.gen.ts BLINK_PATCH

EDGE = 3.0  # px from the clear background over which an edge pixel's colour is the inside's
CORE = 4.0  # px in from the clear background a pixel has to be to lend its colour to the edge
CHOKE = 0.12  # alpha below this share is dropped, the rest stretched back to 0..1
FILL = 3  # px inside the silhouette from which a partly clear pixel is made opaque
COAT_FROM = 430  # the bust's row below which his coat is whole cloth (his shoulders and down)
FADE_FROM = 610  # the bust's row where his coat starts to fade out
OLD_FADE_FROM = 664  # the row the bust's old, short fade started at: below it the coat is taken as it was there
SIDE_FADE = 10  # px over which the coat fades at the picture's left and right edges


def load(path: Path) -> np.ndarray:
    return np.asarray(Image.open(path).convert("RGBA")).astype(np.float64)


def save(path: Path, rgba: np.ndarray) -> None:
    Image.fromarray(np.clip(np.rint(rgba), 0, 255).astype(np.uint8), "RGBA").save(path, "WEBP", lossless=True, quality=100, method=6, exact=True)


def boxes_mask(shape: tuple[int, int], boxes) -> np.ndarray:
    mask = np.zeros(shape, bool)
    for y0, y1, x0, x1 in boxes:
        mask[y0:y1, x0:x1] = True
    return mask


def smoothstep(t: np.ndarray) -> np.ndarray:
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def clean_edges(rgba: np.ndarray, keep: np.ndarray, fill: bool) -> np.ndarray:
    """The edge pixels' colours from the inside, the edge choked, and (with `fill`) the silhouette's inside made whole."""
    out = rgba.copy()
    a0 = rgba[..., 3] / 255
    a = a0
    if fill:
        solid = binary_fill_holes(a > 0.5)
        # Outside the picture counts as inside the silhouette: the coat runs off its left, right and bottom edges.
        inner = binary_erosion(solid, iterations=FILL, border_value=1)
        # Below his shoulders the coat is cloth, never see-through: whatever of it the matte left partly clear (the
        # veils at its sides where it ran off the photograph) is whole, but for its outline's last EDGE px.
        rows = np.arange(a.shape[0])[:, None]
        coat = (rows >= COAT_FROM) & (a > 0.1) & (distance_transform_edt(a > 0.1) >= EDGE)
        a = np.where(inner & ~keep, 1.0, a)
        # Its new outline smoothed, so it is a soft edge a pixel or two wide, never a staircase.
        a = np.where(keep, a, np.maximum(a, np.clip(gaussian_filter(coat.astype(np.float64), 1.3) * 1.6 - 0.3, 0, 1)))
    clear = a < 0.05
    out_dist = distance_transform_edt(~clear)
    core = (a >= 0.98) & (out_dist >= CORE)
    _, (iy, ix) = distance_transform_edt(~core, return_indices=True)
    inside = rgba[iy, ix, :3]
    # All of the inside's colour on partly clear pixels and within EDGE px of the background; less further in.
    w = np.where(a0 < 0.98, 1.0, np.clip((EDGE + 1.5 - out_dist) / 1.5, 0, 1))
    w = np.where(clear | keep, 0.0, w)
    out[..., :3] = rgba[..., :3] * (1 - w[..., None]) + inside * w[..., None]
    choked = np.clip((a - CHOKE) / (1 - CHOKE), 0, 1)
    choked = 0.75 * choked + 0.25 * minimum_filter(choked, size=3)
    out[..., 3] = np.where(keep, rgba[..., 3], 255 * choked)
    return out


def clean_bust(rgba: np.ndarray) -> np.ndarray:
    h, w = rgba.shape[:2]
    keep = boxes_mask((h, w), [FACE, MOUTH, BLINK])
    base = rgba.copy()
    # The old fade, undone: below its first row each column of the coat is as opaque as it was there.
    a = base[..., 3]
    a[OLD_FADE_FROM:] = np.maximum(a[OLD_FADE_FROM:], np.where(a[OLD_FADE_FROM] > 230, a[OLD_FADE_FROM], 0)[None, :])
    out = clean_edges(base, keep, fill=True)
    rows = np.arange(h, dtype=np.float64)[:, None]
    cols = np.arange(w, dtype=np.float64)[None, :]
    fade = 1 - smoothstep((rows - FADE_FROM) / (h - 1 - FADE_FROM))
    sides = smoothstep(cols / SIDE_FADE) * smoothstep((w - 1 - cols) / SIDE_FADE)
    # The sides fade only where the coat ran off the photograph, below his shoulders.
    sides = np.where(rows >= 540, sides, 1.0)
    out[..., 3] = np.where(keep, rgba[..., 3], out[..., 3] * fade * sides)
    assert np.array_equal(out[keep], rgba[keep]), "the face, the mouth or the blink changed"
    return out


def main() -> None:
    folder = Path(sys.argv[1] if len(sys.argv) > 1 else "public/cast/photo")
    bust = folder / "doctor.webp"
    save(bust, clean_bust(load(bust)))
    print(f"cleaned {bust}")
    for piece in ("upper", "fore", "point"):
        left = folder / f"arm-{piece}-L.webp"
        rgba = load(left)
        cleaned = clean_edges(rgba, np.zeros(rgba.shape[:2], bool), fill=False)
        save(left, cleaned)
        save(folder / f"arm-{piece}-R.webp", cleaned[:, ::-1])
        print(f"cleaned {left} and its right")
    # What pose.ts says of the bust, measured again: its ink (alpha over 40), band by band.
    a = load(bust)[..., 3]
    ink = a > 40
    rows = np.nonzero(ink.any(axis=1))[0]
    y0, y1 = int(rows[0]), int(rows[-1]) + 1
    bands = []
    for top in range(y0, y1, 40):
        bottom = min(top + 40, y1)
        cols = np.nonzero(ink[top:bottom].any(axis=0))[0]
        if cols.size:
            bands.append([top, bottom, int(cols[0]), int(cols[-1]) + 1])
    cols = np.nonzero(ink.any(axis=0))[0]
    print(f"ink: {{x0: {int(cols[0])}, x1: {int(cols[-1]) + 1}, y0: {y0}, y1: {y1}}}")
    print("outline: " + ", ".join(str(b) for b in bands))


if __name__ == "__main__":
    main()
