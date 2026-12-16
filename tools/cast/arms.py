"""The photo doctor's arms: each a fleece upper sleeve, and a forearm sleeve with a small macaque hand at its cuff.

Run (numpy, scipy and Pillow):
  python -I tools/cast/arms.py <portrait.png> <public/cast/photo> [--sheet=out.png]

<portrait.png> is the doctor's generated portrait: its coat gives the sleeves' fleece (its shading taken out and laid
again round a tube lit from the upper left), and the bare skin of his muzzle the hand's (a young macaque's hand is
that same wrinkled pink-grey skin). The hand is open, palm to the viewer, four long fingers a little spread and the
thumb toward his head, darker toward the fingertips.

Two pictures a side, at the bust's scale (public/cast/photo/doctor.webp), each hanging straight down from its joint
at the top: arm-upper-L.webp turns at the shoulder, arm-fore-L.webp at the elbow. The design draws them behind the
bust, so a raised arm comes out from behind the coat's shoulder. The right side's pictures are the left's pixels
turned over (an open hand palm-out is its own mirror image), so the design never mirrors a picture. Prints the
measures pose.ts needs.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

# The segments, in the bust's pixels: the joint at (W/2, TOP), the next joint (or the cuff) LENGTH below it.
W = 110
TOP = 22
UPPER = dict(length=118, top_w=84, end_w=70, h=TOP + 118 + 40)
FORE = dict(length=104, top_w=70, end_w=60, h=TOP + 104 + 76)
HAND_W = 64              # the hand's width across the palm and fingers


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def fleece(portrait):
    """The coat's fleece as a flat texture (its folds' shading divided out), and its mean colour."""
    q = np.asarray(Image.open(portrait).convert("RGB")).astype(np.float64)
    patch = q[470:640, 110:250]  # the coat's collar on his right: bright fleece, no stethoscope
    low = np.stack([gaussian_filter(patch[..., c], 3.5) for c in range(3)], -1)
    detail = np.clip(patch / np.maximum(low, 1), 0.7, 1.3)
    # The loops a little stronger than in the coat: the sleeve is drawn smaller than the fleece it was taken from.
    detail = 1 + 1.6 * (detail - 1)
    colour = np.median(low.reshape(-1, 3), 0)  # the coat's own lit colour
    return detail, colour


def segment(detail, colour, length, top_w, end_w, h, cuff):
    """A sleeve segment hanging from (W/2, TOP): a tapered fleece tube with rounded ends (the joints), its edge fuzzy."""
    yy, xx = np.mgrid[0:h, 0:W].astype(np.float64)
    end = TOP + length
    t = np.clip((yy - TOP) / length, 0, 1)
    half = (top_w + (end_w - top_w) * t) / 2
    if cuff:
        half = half + 3 * np.exp(-(((yy - end + 7) / 7) ** 2))
    u = (xx - W / 2) / half
    th, tw, _ = detail.shape
    tu = (np.arcsin(np.clip(u, -0.999, 0.999)) / np.pi + 0.5) * (tw - 1) * 0.8 + 10
    tv = (yy * 0.75 + 37 * cuff) % (th - 1)
    tex = np.stack([map_coordinates(detail[..., c], [tv, tu], order=1, mode="reflect") for c in range(3)], -1)
    nz = np.sqrt(np.clip(1 - u * u, 0, 1))
    light = 0.66 + 0.34 * np.clip(-0.45 * u + 0.85 * nz, 0, 1)
    rgb = colour * tex * light[..., None]
    for c, k, sk in ((TOP + 0.45 * length, 0.08, 0.5), (TOP + 0.8 * length, 0.06, -0.4)):
        rgb *= 1 - k * np.exp(-(((yy - c - 12 * sk * u - 4 * u * u) / 6) ** 2))[..., None]
    fuzz = (gaussian_filter(tex.mean(2), 2.2) - 1) * 10
    # The tube with round ends: inside a capsule from TOP to the end, fuzzy at its rim.
    dy = np.where(yy < TOP, TOP - yy, np.where(yy > end, yy - end, 0))
    if cuff:
        dy = np.where(yy > end, (yy - end) * 4, dy)  # the cuff ends square (the hand comes out of it)
    r = np.sqrt((xx - W / 2) ** 2 + dy ** 2)
    rim = np.where(dy > 0, (half[np.clip(yy, 0, h - 1).astype(int) * 0 + np.clip(np.where(yy < TOP, TOP, np.where(yy > end, end, yy)), 0, h - 1).astype(int), xx.astype(int)]), half)
    alpha = np.clip((rim + fuzz - r) / 2.5, 0, 1)
    return np.clip(rgb, 0, 255), alpha


def bands(al, step=20):
    h = al.shape[0]
    out = []
    for y0 in range(0, h, step):
        y1 = min(h, y0 + step)
        cols = np.nonzero((al[y0:y1] > 40).any(0))[0]
        if len(cols):
            out.append([y0, y1, int(cols.min()), int(cols.max()) + 1])
    return out


def capsule(draw, a, b, r):
    (x0, y0), (x1, y1) = a, b
    draw.line([a, b], fill=255, width=int(2 * r))
    draw.ellipse([x0 - r, y0 - r, x0 + r, y0 + r], fill=255)
    draw.ellipse([x1 - r, y1 - r, x1 + r, y1 + r], fill=255)


def hand_picture(portrait):
    """The open hand, fingers up, palm to the viewer, thumb on its right; HAND_W wide, RGBA."""
    from PIL import ImageDraw
    q = np.asarray(Image.open(portrait).convert("RGB")).astype(np.float64)
    skin = q[440:540, 390:520]  # the muzzle's bare skin
    low = np.stack([gaussian_filter(skin[..., c], 6) for c in range(3)], -1)
    wrinkle = np.clip(skin / np.maximum(low, 1), 0.75, 1.25)
    S = 8  # drawn at 8 px a unit... of a 40-unit-wide hand, then brought down
    U = 40
    w, h = U * S, int(U * 1.9) * S
    m = Image.new("L", (w, h), 0)
    d = ImageDraw.Draw(m)
    px = lambda x, y: (x * S, y * S)
    # The palm, its heel at the bottom, the wrist under it.
    d.rounded_rectangle([px(5, 34), px(33, 64)], radius=9 * S, fill=255)
    d.rectangle([px(9, 56), px(29, 76)], fill=255)
    # Four fingers, a little spread, the middle longest; each slimmer toward its tip.
    for base, tip, r in (((10, 38), (6, 13), 3.9), ((17, 36), (16.5, 6), 4.1), ((24, 36), (26.5, 8), 4.0), ((30, 40), (35, 18), 3.6)):
        capsule(d, px(*base), px(*tip), r * S)
    # The thumb, low on the palm's right, out and up.
    capsule(d, px(32, 56), px(39, 43), 3.9 * S)
    mask = gaussian_filter(np.asarray(m).astype(np.float64) / 255, 1.2 * S / 4)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float64)
    # Skin: the muzzle's colour and wrinkles, darker and greyer toward the fingertips, the palm's middle lighter.
    th, tw, _ = wrinkle.shape
    tex = np.stack([map_coordinates(wrinkle[..., c], [(yy / S * 1.6) % (th - 1), (xx / S * 2.6) % (tw - 1)], order=1) for c in range(3)], -1)
    # His own skin's colour (the muzzle's, a shade darker), the fingers only a little greyer: no dark tips.
    pink = np.median(skin.reshape(-1, 3), 0) * 0.82
    grey = pink * np.array([0.82, 0.8, 0.84])
    tipness = smoothstep(36, 10, yy / S)
    base = pink * (1 - 0.4 * tipness[..., None]) + grey * 0.4 * tipness[..., None]
    palm = np.exp(-(((xx / S - 19) / 10) ** 2 + ((yy / S - 50) / 9) ** 2))
    shade = 0.78 + 0.22 * palm + 0.08 * smoothstep(10, 30, xx / S)
    # Creases between the fingers and the palm, and an edge shadow so the shape reads small.
    edge = np.clip(1 - (gaussian_filter(mask, 2.2 * S / 4) - 0.5) * 2.2, 0, 1)
    rgb = base * tex * shade[..., None] * (1 - 0.35 * edge[..., None])
    crease = np.exp(-(((yy / S - 39 - 0.08 * (xx / S - 20) ** 2 / 4) / 0.9) ** 2)) * (xx / S > 7) * (xx / S < 32)
    rgb *= 1 - 0.06 * crease[..., None]
    # The back of the hand's fur shows round its edge, and the wrist's under the cuff: his own grey-brown fur.
    fur = np.array([120, 104, 96], np.float64)
    rim = np.clip(edge * 1.4, 0, 1)[..., None] * 0.55
    rgb = rgb * (1 - rim) + fur * tex * rim
    wrist = smoothstep(58, 68, yy / S)[..., None]
    rgb = rgb * (1 - wrist) + fur * tex * wrist
    img = Image.fromarray(np.dstack([np.clip(rgb, 0, 255), 255 * np.clip(mask, 0, 1)]).astype(np.uint8))
    return img.resize((HAND_W, round(HAND_W * h / w)), Image.LANCZOS)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    sheet = next((a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith("--sheet=")), None)
    portrait, pub = Path(args[0]), Path(args[1])
    detail, colour = fleece(portrait)
    out = {"w": W, "joint": {"x": W / 2, "y": TOP}}
    pics = {}
    for name, sp, cuff in (("upper", UPPER, False), ("fore", FORE, True)):
        rgb, alpha = segment(detail, colour, sp["length"], sp["top_w"], sp["end_w"], sp["h"], cuff)
        if name == "upper":
            # The shoulder end lies in the coat's shadow.
            yy = np.arange(sp["h"])[:, None]
            rgb = rgb * (1 - 0.25 * smoothstep(TOP + 40, TOP - 10, yy))[..., None]
        canvas = Image.new("RGBA", (W, sp["h"]), (0, 0, 0, 0))
        if cuff:
            hand = hand_picture(portrait).rotate(180)
            canvas.alpha_composite(hand, (round(W / 2 - HAND_W / 2), TOP + sp["length"] - 22))
            out["palm"] = {"x": W / 2, "y": round(TOP + sp["length"] - 22 + 0.45 * hand.height, 1)}
        canvas.alpha_composite(Image.fromarray(np.dstack([rgb, 255 * alpha]).astype(np.uint8)))
        canvas.save(pub / f"arm-{name}-L.webp", quality=92, method=6)
        canvas.transpose(Image.FLIP_LEFT_RIGHT).save(pub / f"arm-{name}-R.webp", quality=92, method=6)
        out[name] = {"h": sp["h"], "length": sp["length"], "outline": bands(np.asarray(canvas)[..., 3])}
        pics[name] = canvas
    print(json.dumps(out))
    if sheet:
        # The left arm in three poses: at rest, half up, hands up (upper 115, elbow 65), over a grey card.
        S = Image.new("RGBA", (900, 520), (240, 244, 248, 255))
        for k, (a, e) in enumerate(((10, 0), (60, 30), (115, 65))):
            base = (150 + 300 * k, 200)
            up = pics["upper"].rotate(-a, center=(W / 2, TOP), resample=Image.BICUBIC, expand=False)
            # Rotate about the joint, then place the joint at base: work on a big canvas.
            big = Image.new("RGBA", (600, 600), (0, 0, 0, 0))
            def put(img, joint_at, ang):
                c = Image.new("RGBA", (600, 600), (0, 0, 0, 0))
                c.alpha_composite(img, (int(300 - W / 2), int(300 - TOP)))
                c = c.rotate(-ang, center=(300, 300), resample=Image.BICUBIC)
                big.alpha_composite(c, (int(joint_at[0] - 300), int(joint_at[1] - 300)))
            put(pics["upper"], (300, 300), a)
            th = np.radians(a)
            elbow = (300 - UPPER["length"] * np.sin(th), 300 + UPPER["length"] * np.cos(th))
            put(pics["fore"], elbow, a + e)
            S.alpha_composite(big.resize((300, 300)), (base[0] - 150, base[1] - 150))
        S.save(sheet)


if __name__ == "__main__":
    main()
