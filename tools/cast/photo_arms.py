"""The photo doctor's arms, cut from generated photographs of the same baby macaque, in white lab-coat sleeves.

Run (numpy, scipy, Pillow and rembg, with U2NET_HOME at the folder holding the isnet-general-use matte model):
  python -I tools/cast/photo_arms.py <spec.json> <portrait-cut.png> <public/cast/photo> <src/video/cast/photo/arms.gen.ts> [--photos=<dir>] [--sheet=out.png]

The pictures in the repository were made from tools/cast/photo_arms.json, with --photos at the folder of the generated
photographs it names (local SDXL base 1.0 int8, OpenVINO, 896 x 1152, 22 steps, guidance 6, Euler: B3 seed 2273
"... cheering with both hands raised high above its head, open palms facing the camera ...", B4 seed 2274 "... waving
hello with one hand raised high, open palm facing the camera ...", B5 seed 2275 "... pointing to the side with one arm
and index finger ..."; the prompts in full are in that file), their fleece sleeves then repainted as the lab coat's
white cotton by a masked img2img, the hands kept (tools/cast/photo_sleeves.py, the recipe under "sleeves" in that file):
--photos is the folder of those repainted photographs.

<spec.json> names, for each picture, the generated photograph it is cut from and where in it:
  {"upper": {"src": "...png", "keep": [[x, y], ...], "from": [x, y], "to": [x, y], "scale": s, ...},
   "fore":  {"src": ..., "keep": ..., "from": elbow, "to": fingertips, "palm": [x, y], "scale": s, ...},
   "point": {...the same, for the pointing hand}}
`keep` is the outline (in the photograph's pixels) of what belongs to the piece: the photograph's matte is cut down to it,
softly. `from` is the joint the piece turns about (the shoulder for the upper sleeve, the elbow for a forearm), `to`
the direction it hangs in (the elbow; the fingertips), `scale` the photograph's pixels to the bust's. A piece may also
carry `flip` (the photograph's arm is the other side's: turned over first), `coat` and `skin` (per-channel gains on top
of the colour match), `leather` ({"rgb": [r, g, b], "strength": s, "contrast": c}: the bare palm and fingers laid
over with a macaque's dark grey-brown skin, their own shading kept), and `fade` (rows at its joint end over which it fades in, so it meets the coat or the upper arm
without an edge).

<portrait-cut.png> is the doctor's own cut-out portrait (the 896 x 1152 picture doctor.webp is made from: the lab coat's,
tools/cast/mouths.py). Each piece's sleeve (light, unsaturated pixels: "fleece" below; in a repainted sleeve, by the
mask photo_sleeves.py leaves next to the photograph, its shaded cotton too) is matched to the coat's in it (mean and
spread, channel by channel, on the fleece's light, unsaturated pixels), its fur and skin brought to the portrait's fur, and its light laid again from the upper left. The edges are
un-mixed from the photograph's backdrop and softened.

Writes arm-<piece>-L.webp, each hanging straight down from its joint (at `joint`, the top middle), and arm-<piece>-R.webp,
its pixels turned over (the design never mirrors a picture), and the measures pose.ts needs (ARM) into arms.gen.ts.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import binary_dilation, gaussian_filter

PAD = 6  # px of room round a piece's ink
# How far (px of the photograph) round a repainted sleeve its shaded cotton is still taken for cotton, not fur: the
# folds where it meets the rest of the coat.
SLEEVE_REACH = 24


def matte(src: Path) -> np.ndarray:
    """The photograph's foreground matte, 0..1 (rembg's isnet-general-use), cached next to it."""
    cache = src.with_suffix(".matte.png")
    if cache.exists():
        return np.asarray(Image.open(cache)).astype(np.float64) / 255
    from rembg import new_session, remove

    m = remove(Image.open(src).convert("RGB"), session=new_session("isnet-general-use"), only_mask=True, post_process_mask=False)
    m.save(cache)
    return np.asarray(m).astype(np.float64) / 255


def unmix(rgb: np.ndarray, alpha: np.ndarray) -> np.ndarray:
    """Takes the backdrop's colour out of semi-transparent edge pixels, so no grey or white halo is left."""
    bg = np.median(rgb[alpha < 0.05], axis=0) if (alpha < 0.05).any() else np.array([235.0, 235, 235])
    a = np.clip(alpha, 0.02, 1)[..., None]
    return np.clip(np.where(alpha[..., None] > 0.02, (rgb - (1 - a) * bg) / a, rgb), 0, 255)


def fleece_mask(rgb: np.ndarray) -> np.ndarray:
    """0..1: how much a pixel is the coat's fleece (light and little saturated), not fur or skin."""
    mx, mn = rgb.max(-1), rgb.min(-1)
    light = (rgb.mean(-1) - 150) / 40
    sat = (mx - mn) / np.maximum(mx, 1)
    return np.clip(light, 0, 1) * np.clip((0.32 - sat) / 0.12, 0, 1)


def cotton_mask(rgb: np.ndarray) -> np.ndarray:
    """0..1: how much a pixel inside a repainted sleeve is its cotton, lit or in shade: little saturated, not dark."""
    mx, mn = rgb.max(-1), rgb.min(-1)
    sat = (mx - mn) / np.maximum(mx, 1)
    return np.clip((rgb.mean(-1) - 60) / 40, 0, 1) * np.clip((0.32 - sat) / 0.12, 0, 1)


def stats(rgb: np.ndarray, w: np.ndarray):
    w = w / max(w.sum(), 1e-9)
    mean = (rgb * w[..., None]).sum((0, 1))
    std = np.sqrt((((rgb - mean) ** 2) * w[..., None]).sum((0, 1)))
    return mean, std


def portrait_targets(cut: Path):
    """The portrait's coat and fur: their mean colours and spreads."""
    im = np.asarray(Image.open(cut).convert("RGBA")).astype(np.float64)
    rgb, a = im[..., :3], im[..., 3] / 255
    solid = (a > 0.9).astype(np.float64)
    coat = fleece_mask(rgb) * solid
    coat[:700] = 0  # below his chin only
    fur = (1 - fleece_mask(rgb)) * solid * (rgb.mean(-1) < 150)
    fur[:120] = 0
    fur[640:] = 0  # the head's fur and the cheeks', not the stethoscope
    return stats(rgb, coat), stats(rgb, fur)


def match(rgb, weight, src_stats, dst_stats, gain, strength=1.0):
    (ms, ss), (md, sd) = src_stats, dst_stats
    moved = (rgb - ms) * np.clip(sd / np.maximum(ss, 1), 0.6, 1.6) + md
    moved = moved * np.asarray(gain, np.float64)
    w = (weight * strength)[..., None]
    return rgb * (1 - w) + moved * w


def piece(spec: dict, coat_t, fur_t, photos: Path):
    src = photos / spec["src"]
    rgb = np.asarray(Image.open(src).convert("RGB")).astype(np.float64)
    h, w = rgb.shape[:2]
    keep = Image.new("L", (w, h), 0)
    ImageDraw.Draw(keep).polygon([tuple(p) for p in spec["keep"]], fill=255)
    keep = gaussian_filter(np.asarray(keep).astype(np.float64) / 255, spec.get("soft", 2.0))
    alpha = np.clip(matte(src) * keep, 0, 1)
    rgb = unmix(rgb, matte(src))
    # The colours: the fleece to the coat's, the fur and skin toward his fur, each by how much a pixel is which.
    solid = (alpha > 0.5).astype(np.float64)
    fl = fleece_mask(rgb)
    # A repainted sleeve (photo_sleeves.py writes its mask next to the photograph) is cotton in its shade too: its folds'
    # shadows are matched with the coat's light, never taken for fur.
    sleeve = src.with_suffix(".sleeve.png")
    if sleeve.exists():
        near = gaussian_filter(binary_dilation(np.asarray(Image.open(sleeve)) > 127, iterations=SLEEVE_REACH).astype(np.float64), 3)
        fl = np.maximum(fl, near * cotton_mask(rgb))
    rgb = match(rgb, fl, stats(rgb, fl * solid), coat_t, spec.get("coat", [1, 1, 1]))
    fur_w = (1 - fl) * solid
    rgb = match(rgb, 1 - fl, stats(rgb, fur_w), fur_t, spec.get("skin", [1, 1, 1]), spec.get("furStrength", 0.55))
    # A macaque's palm and fingers are dark grey-brown leather, not pink: the bare skin (warm, lighter than the fur,
    # not fleece) is laid over with `leather`'s colour, its own shading kept, by `leather.strength`.
    if "leather" in spec:
        L = rgb.mean(-1)
        r, b_ = rgb[..., 0], rgb[..., 2]
        warm = np.clip(((r - b_) / np.maximum(r, 1) - 0.06) / 0.10, 0, 1)
        bare = (1 - fl) * solid * warm * np.clip((L - 25) / 30, 0, 1)
        bare = np.clip(gaussian_filter(bare, 2.0) * 1.3, 0, 1)
        ref = (L * bare).sum() / max(bare.sum(), 1e-9)
        tone = np.asarray(spec["leather"]["rgb"], np.float64)
        shade = np.clip(L / max(ref, 1), 0.35, 1.6) ** spec["leather"].get("contrast", 1.0)
        dark = tone[None, None, :] * shade[..., None]
        w_ = (bare * spec["leather"].get("strength", 0.85))[..., None]
        rgb = rgb * (1 - w_) + dark * w_
    # The light from the upper left, as on the portrait: a gentle ramp across the piece as it will hang.
    fx, fy = spec["from"]
    tx, ty = spec["to"]
    if spec.get("flip"):
        rgb, alpha = rgb[:, ::-1], alpha[:, ::-1]
        fx, tx = w - 1 - fx, w - 1 - tx
    ang = np.degrees(np.arctan2(tx - fx, ty - fy))  # from straight down, counter-clockwise on screen
    s = spec["scale"]
    img = Image.fromarray(np.dstack([np.clip(rgb, 0, 255), 255 * alpha]).astype(np.uint8), "RGBA")
    # Room round the photograph, so nothing of the piece is turned out of it.
    room = max(w, h) // 2
    padded = Image.new("RGBA", (w + 2 * room, h + 2 * room), (0, 0, 0, 0))
    padded.paste(img, (room, room))
    img, fx, fy, tx, ty, w, h = padded, fx + room, fy + room, tx + room, ty + room, w + 2 * room, h + 2 * room
    shift = room
    # Turn about the joint so the piece hangs straight down, then scale to the bust's pixels.
    big = img.rotate(-ang, center=(fx, fy), resample=Image.BICUBIC, expand=False)
    big = big.resize((round(w * s), round(h * s)), Image.LANCZOS)
    jx, jy = fx * s, fy * s
    a = np.asarray(big)[..., 3]
    ys, xs = np.nonzero(a > 8)
    half = max(jx - xs.min(), xs.max() + 1 - jx) + PAD
    top = jy - max(0, jy - ys.min()) - PAD
    box = (round(jx - half), round(top), round(jx + half), round(ys.max() + 1 + PAD))
    out = big.crop(box)
    joint = (jx - box[0], jy - box[1])
    arr = np.asarray(out).astype(np.float64)
    yy, xx = np.mgrid[0 : arr.shape[0], 0 : arr.shape[1]]
    lit = 1 + spec.get("light", 0.06) * (-(xx - joint[0]) / max(half, 1))
    arr[..., :3] = np.clip(arr[..., :3] * lit[..., None], 0, 255)
    # Fade in over the rows at the joint's end, so it meets what it comes out of softly.
    fade = spec.get("fade", 0)
    if fade:
        arr[..., 3] *= np.clip((yy - joint[1] + fade * 0.2) / fade, 0, 1)
    # Soften the cut edge a touch.
    arr[..., 3] = np.minimum(arr[..., 3], gaussian_filter(arr[..., 3], 0.8) * 1.15)
    out = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGBA")
    rot = lambda p: _turn(p, (fx, fy), ang, s, box)
    meas = {"w": out.width, "h": out.height, "joint": {"x": round(joint[0], 1), "y": round(joint[1], 1)}}
    if "length" in spec:
        meas["length"] = spec["length"]
    else:
        meas["length"] = round(rot((tx, ty))[1] - joint[1], 1)
    if "palm" in spec:
        px, py = spec["palm"]
        if spec.get("flip"):
            px = w - 2 * shift - 1 - px
        p = rot((px + shift, py + shift))
        meas["palm"] = {"x": round(p[0], 1), "y": round(p[1], 1)}
    meas["outline"] = bands(np.asarray(out)[..., 3])
    return out, meas


def _turn(p, about, ang, s, box):
    """Where a photograph's pixel lands in a piece: turned by -ang about the joint, scaled, cropped."""
    t = np.radians(ang)
    dx, dy = p[0] - about[0], p[1] - about[1]
    # PIL's rotate(-ang) turns the picture clockwise by ang on screen.
    x = about[0] + dx * np.cos(t) - dy * np.sin(t)
    y = about[1] + dx * np.sin(t) + dy * np.cos(t)
    return (x * s - box[0], y * s - box[1])


def bands(al, step=20):
    out = []
    for y0 in range(0, al.shape[0], step):
        y1 = min(al.shape[0], y0 + step)
        cols = np.nonzero((al[y0:y1] > 40).any(0))[0]
        if len(cols):
            out.append([y0, y1, int(cols.min()), int(cols.max()) + 1])
    return out


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    sheet = next((a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith("--sheet=")), None)
    photos = Path(next((a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith("--photos=")), "."))
    spec, cut, pub, gen = json.loads(Path(args[0]).read_text()), Path(args[1]), Path(args[2]), Path(args[3])
    coat_t, fur_t = portrait_targets(cut)
    measures = {}
    pics = {}
    for name in ("upper", "fore", "point"):  # the spec's other keys (its prompts) are notes
        img, meas = piece(spec[name], coat_t, fur_t, photos)
        img.save(pub / f"arm-{name}-L.webp", quality=92, method=6)
        img.transpose(Image.FLIP_LEFT_RIGHT).save(pub / f"arm-{name}-R.webp", quality=92, method=6)
        measures[name] = meas
        pics[name] = img
    def ts(v):
        if isinstance(v, dict):
            return "{" + ", ".join(f"{k}: {ts(x)}" for k, x in v.items()) + "}"
        if isinstance(v, list):
            return "[" + ", ".join(ts(x) for x in v) + "]"
        return json.dumps(v)

    lines = [
        "// Generated by tools/cast/photo_arms.py: do not edit. The photo doctor's arm pictures' measures, in the bust's pixels.",
        "",
        "/** Each arm picture (public/cast/photo/arm-<name>-L.webp): its size, the joint it turns about, the upper sleeve's",
        " *  length to the elbow, the hand's middle, and its ink band by band ([first row, row after the last, leftmost",
        " *  column, column after the rightmost]). */",
        "export const ARM_PICTURES = {",
    ]
    for name, meas in measures.items():
        lines.append(f"  {name}: {ts(meas)},")
    lines.append("} as const;")
    gen.write_text("\n".join(lines) + "\n")
    print(json.dumps({k: {x: y for x, y in v.items() if x != "outline"} for k, v in measures.items()}))
    if sheet:
        S = Image.new("RGBA", (120 + sum(p.width + 40 for p in pics.values()), 40 + max(p.height for p in pics.values())), (244, 246, 249, 255))
        x = 40
        for p in pics.values():
            S.alpha_composite(p, (x, 20))
            x += p.width + 40
        S.save(sheet)


if __name__ == "__main__":
    main()
