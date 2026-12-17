"""The photo doctor's lab-coat sleeves: the arm photographs' fleece sleeves repainted as white cotton, hands untouched.

Run (numpy, scipy and Pillow), in two steps around a masked SDXL img2img (the recipe is "sleeves" in
tools/cast/photo_arms.json: prompt, negative, seeds, steps, guidance, strength):
  python -I tools/cast/photo_sleeves.py mask <photo_arms.json> <photos> <work>
      writes <work>/<id>.png (the photograph, the img2img's init) and <work>/<id>-mask.png (white = repaint) for each
      photograph the arm pieces are cut from
  python -I tools/cast/photo_sleeves.py merge <photo_arms.json> <photos> <work> <generated> <out>
      writes <out>/<id>.png: the photograph with the generated picture (<generated>/<id>-<tag>.png) only inside the mask,
      and its matte <out>/<id>.matte.png (rembg's isnet-general-use, U2NET_HOME set as for photo_arms.py); photo_arms.py
      then cuts the pieces from <out> (--photos=<out>)

The mask is the sleeve: inside the piece's keep outline (widened), the fleece (light, unsaturated, not warm), filled and
widened a little; warm skin and the hand are cut out of it, so the hand, its fingers and the furred wrist are the
photograph's own pixels. The img2img works on the whole photograph and keeps the latent outside the mask.

White cotton on the pale backdrop leaves the matting model unsure: inside the sleeve its matte is made firm (what it
gives over 0.25 stretched to whole by 0.75) and joined with the first photograph's matte well inside the mask (where
the fleece sleeve was, the new one is too), so no backdrop shows through a sleeve.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import binary_dilation, binary_erosion, binary_fill_holes, binary_opening, gaussian_filter

PIECES = ("upper", "fore", "point")


def photos_of(spec):
    out = {}
    for name in PIECES:
        out.setdefault(Path(spec[name]["src"]).stem, []).append(name)
    return out


def matte(photos: Path, pid: str) -> np.ndarray:
    return np.asarray(Image.open(photos / f"{pid}.matte.png")).astype(np.float64) / 255


def sleeve_mask(spec, rgb, alpha, names):
    h, w = rgb.shape[:2]
    mx, mn = rgb.max(-1), rgb.min(-1)
    sat = (mx - mn) / np.maximum(mx, 1)
    warm = (rgb[..., 0] - rgb[..., 2]) / np.maximum(rgb[..., 0], 1)
    fl = (rgb.mean(-1) > 150) & (sat < 0.2) & (warm < 0.07) & (alpha > 0.5)
    fl = binary_fill_holes(binary_opening(fl, iterations=2))
    keep = Image.new("L", (w, h), 0)
    for n in names:
        ImageDraw.Draw(keep).polygon([tuple(p) for p in spec[n]["keep"]], fill=255)
    keep = binary_dilation(np.asarray(keep) > 0, iterations=30)
    skin = (warm > 0.1) & (alpha > 0.5)
    m = binary_dilation(fl & keep, iterations=5) & ~binary_dilation(skin & ~binary_dilation(fl, iterations=2), iterations=3)
    m = binary_fill_holes(binary_dilation(m, iterations=4)) & binary_fill_holes(m | binary_dilation(m, iterations=4) & keep)
    return gaussian_filter(binary_fill_holes(m).astype(np.float64), 2)


def main():
    step, spec_path, photos, work = sys.argv[1], Path(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4])
    spec = json.loads(spec_path.read_text())
    work.mkdir(parents=True, exist_ok=True)
    for pid, names in photos_of(spec).items():
        rgb = np.asarray(Image.open(photos / f"{pid}.png").convert("RGB")).astype(np.float64)
        if step == "mask":
            m = sleeve_mask(spec, rgb, matte(photos, pid), names)
            Image.fromarray(rgb.astype(np.uint8)).save(work / f"{pid}.png")
            Image.fromarray((m * 255).astype(np.uint8)).save(work / f"{pid}-mask.png")
        elif step == "merge":
            gen, out = Path(sys.argv[5]), Path(sys.argv[6])
            out.mkdir(parents=True, exist_ok=True)
            tag = spec["sleeves"]["tag"]
            g = np.asarray(Image.open(gen / f"{pid}-{tag}.png").convert("RGB")).astype(np.float64)
            m = np.asarray(Image.open(work / f"{pid}-mask.png").convert("L")).astype(np.float64)[..., None] / 255
            merged = Image.fromarray((rgb * (1 - m) + g * m).round().clip(0, 255).astype(np.uint8))
            merged.save(out / f"{pid}.png")
            from rembg import new_session, remove

            a = np.asarray(remove(merged, session=new_session("isnet-general-use"), only_mask=True, post_process_mask=False)).astype(np.float64) / 255
            inside = m[..., 0]
            firm = np.clip((a - 0.25) / 0.5, 0, 1)
            old = matte(photos, pid) * binary_erosion(inside > 0.5, iterations=6)
            a = np.maximum(a * (1 - inside) + np.maximum(a, firm) * inside, old)
            Image.fromarray((a * 255).round().astype(np.uint8)).save(out / f"{pid}.matte.png")
        else:
            raise SystemExit("mask or merge")
        print(step, pid, names)


if __name__ == "__main__":
    main()
