"""The photo doctor's mouths: a set of mouth pictures made from his one generated portrait, by moving the jaw.

Run (numpy, scipy and Pillow):
  python -I tools/cast/mouths.py <portrait.png> <public/cast/photo> <src/video/cast/photo/mouths.gen.ts> --old=<dir> [--bust=<bust.webp>] [--sheet=out.png]

<portrait.png> is the generated 896 x 1152 portrait the bust was cut from (public/cast/photo/doctor.webp is that
portrait at 2/3, its first 20 rows dropped, with the cut-out's alpha). With --bust, doctor.webp is that finished bust
(597 x 748, placed the same way: its pixels and its alpha, written losslessly) and the patches take its alpha; without
it, doctor.webp is the portrait at 2/3 with the first bust's cut-out alpha (--old). The bust in the repository is the
lab-coat outfit (white coat over a white shirt and gold tie, a black stethoscope, a name badge), its neck sides made
firm by tools/cast/photo_neck.py: its portrait has the first portrait's head, so the face, the mouth and the eyes are
where they were. For each mouth shape and opening the lower face
is moved down as a jaw drops: the lower lip by the opening, the chin with it, the fur under the chin stretching, the
upper lip lifting a little; rounded shapes draw the corners in, spread ones push them out. The gap the jaw leaves is
painted as the inside of a mouth: dark, the inner lips' moist rims, and on wide openings the tongue's back low in it.
No teeth. Lips pressed for m, b and p roll in and deepen the seam, the chin rising a little.

Each picture is a patch: the region around the mouth at the bust's size, drawn over the bust with the bust's own
placement, its edges feathered where nothing moved. The blink is a patch too (eyes only), so he can blink with any
mouth. The TypeScript file lists the patches with the opening each one draws, in the bust's pixels.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import binary_closing, binary_dilation, binary_fill_holes, gaussian_filter, gaussian_filter1d, label, map_coordinates

# The portrait: mouth middle and the lips' line, in its pixels.
CX, LY = 455.0, 568.0
# Where the bust comes from: the portrait at 2/3, rows from 20.
SCALE, TOP = 2.0 / 3.0, 20
BUST_W, BUST_H = 597, 748
# The region the jaw moves, in the portrait.
RX0, RX1, RY0, RY1 = 266, 650, 438, 830
# Openings as a share of a shape's widest, the levels a shape is drawn at.
LEVELS = [0.36, 0.5, 0.63, 0.76, 0.88, 1.0]
# How far, across the face, the jaw's movement is smoothed away from the lips (px of the portrait), and in how many rows
# above and below the lips the mouth's own sharp profile gives way to it.
SEAM_SIGMA = 22.0
# The first row (of the portrait) where his clothes can lie in front of the chin, and the row his clothes reach
# down past (a piece of them goes on below the jaw's region; the fur of his chin does not).
COLLAR_TOP = 615
CLOTHES_BELOW = 760
LIP_ROWS = 7.0
SHAPES = {
    # hw: half the opening's width; a: the profile's power (lower is boxier); lift: the upper lip's share of the
    # opening; dmax: the widest opening, px of the portrait; pucker: corners drawn in (+) or out (-); tongue.
    "aa": dict(hw=72, a=0.62, lift=0.22, dmax=84, pucker=0.0, tongue=1.0),
    "eh": dict(hw=66, a=0.62, lift=0.18, dmax=64, pucker=0.04, tongue=0.6),
    "oo": dict(hw=36, a=0.5, lift=0.45, dmax=54, pucker=0.30, tongue=0.0),
    "ee": dict(hw=82, a=0.5, lift=0.14, dmax=50, pucker=-0.12, tongue=0.0),
    "fv": dict(hw=52, a=0.7, lift=0.0, dmax=15, pucker=0.05, tongue=0.0),
}


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def profile(u, a):
    return np.where(np.abs(u) < 1, np.clip(1 - u * u, 0, 1) ** a, 0.0)


def pucker_warp(img, c):
    """Draws the mouth's corners in toward its middle (c > 0) or out (c < 0): a horizontal warp around the mouth."""
    if c == 0:
        return img
    H, W, _ = img.shape
    yy, xx = np.mgrid[RY0:RY1, RX0:RX1].astype(np.float64)
    g = lambda x: np.exp(-(((x - CX) / 110.0) ** 2)) * np.exp(-(((yy - LY) / 46.0) ** 2))
    xs = xx.copy()
    for _ in range(30):  # fixed point of x = xs + D(xs)
        xs = xx + c * (xs - CX) * g(xs)
    out = img.copy()
    for ch in range(3):
        out[RY0:RY1, RX0:RX1, ch] = map_coordinates(img[..., ch], [yy, xs], order=3, mode="nearest")
    return out


def jaw(img, d, sp, pressed=False):
    """Moves the jaw down by d px; returns the picture and, per column of the region, the gap's top and bottom.

    The lips part along the shape's profile, but what lies above and below them moves with a profile smoothed across
    the face (SEAM_SIGMA), the sharp one fading out within a few rows of the lips: so the chin and the fur under it
    move as one piece, with no straight-sided band where the mouth's corners are.
    """
    H, W, _ = img.shape
    out = img.copy()
    xs = np.arange(RX0, RX1, dtype=np.float64)
    u = (xs - CX) / sp["hw"]
    p = profile(u, sp["a"])
    ps = gaussian_filter1d(p, SEAM_SIGMA, mode="constant")
    J = 1 - smoothstep(70, 150, np.abs(xs - CX))  # the jaw's width
    s_up = np.arange(RY0 - 40, LY, 0.25)
    s_lo = np.arange(LY, RY1 + 120, 0.25)
    yt = np.arange(RY0, RY1, dtype=np.float64)
    top = np.full(xs.shape, LY)
    bot = np.full(xs.shape, LY)
    rows = np.zeros((RY1 - RY0, RX1 - RX0))
    e_lo = np.exp(-(s_lo - LY) / LIP_ROWS)
    e_up = np.exp(-(LY - s_up) / LIP_ROWS)
    w = np.exp(-(s_lo - LY) / 30.0)
    V = 1 - smoothstep(655, 790, s_lo)
    rise = np.exp(-(LY - s_up) / 26.0)
    for i, x in enumerate(xs):
        if pressed:
            Du = 1.5 * J[i] * np.exp(-(LY - s_up) / 8.0)
            Dl = -6.0 * J[i] * (1 - np.exp(-(s_lo - LY) / 9.0)) * (1 - smoothstep(650, 760, s_lo))
        else:
            pu = p[i] * e_up + ps[i] * (1 - e_up)
            pl = p[i] * e_lo + ps[i] * (1 - e_lo)
            Du = -sp["lift"] * d * pu * rise
            Dl = d * (pl * w + J[i] * V * (1 - w))
        yu = s_up + Du
        yl = s_lo + Dl
        # Keep each side's rows in order (a fold would draw a row twice).
        yu = np.maximum.accumulate(yu + 1e-6 * np.arange(len(yu)))
        yl = np.maximum.accumulate(yl + 1e-6 * np.arange(len(yl)))
        top[i] = yu[-1]
        bot[i] = yl[0]
        # Inverse: the source row of each target row, from the side of the lips it is on.
        rows[:, i] = np.where(yt <= top[i], np.interp(yt, yu, s_up), np.interp(yt, yl, s_lo))
    cols = np.broadcast_to(xs[None, :], rows.shape)
    for ch in range(3):
        out[RY0:RY1, RX0:RX1, ch] = map_coordinates(img[..., ch], [rows, cols], order=3, mode="nearest")
    # His clothes lie in front of his chin (the coat's collar, the shirt's, the tie and the stethoscope's tubes): they
    # stay where they are, and the dropped chin goes behind them.
    front = in_front(img)[RY0:RY1, RX0:RX1]
    reg = out[RY0:RY1, RX0:RX1]
    reg[:] = reg * (1 - front[..., None]) + img[RY0:RY1, RX0:RX1] * front[..., None]
    return out, top, bot


def in_front(img):
    """0..1 where the portrait shows his clothes below the chin, softened at its edge: the white coat and shirt (light
    and unsaturated, or a cool grey where the shirt's collar is in shade), the gold tie (warm, far less blue than red)
    and the stethoscope's black tubes (dark, unsaturated). Fur can pass some of these tests, so only pieces that go on
    down past CLOTHES_BELOW count, as clothes do and the chin does not."""
    lum = img.mean(2)
    sat = img.max(2) - img.min(2)
    r, b = img[..., 0], img[..., 2]
    white = (smoothstep(175, 200, lum) * (1 - smoothstep(60, 90, sat)) > 0.5) | ((lum > 110) & (sat < 30) & (b >= r - 4))
    tie = (r > 40) & (b < 0.45 * r)
    tube = (img.max(2) < 75) & (sat < 26)
    m = np.zeros(lum.shape, bool)
    for part in (white | tie, tube):  # apart: the chin's dark fur meets the shirt, never a tube
        part = binary_closing(part, iterations=2)
        part[:COLLAR_TOP] = False
        lab, _ = label(part)
        m |= np.isin(lab, np.unique(lab[CLOTHES_BELOW:][lab[CLOTHES_BELOW:] > 0]))
    # Whole pieces: the cloth's shaded folds, the tie's dark creases and the tubes' highlights filled in, then the edge
    # softened.
    solid = binary_fill_holes(binary_closing(m, iterations=6))
    solid[:COLLAR_TOP] = False
    solid = binary_dilation(solid, iterations=2)
    return np.clip(gaussian_filter(solid.astype(np.float64), 2.0), 0, 1)


def paint_inside(img, top, bot, d, sp):
    """The inside of the mouth in the gap between the lips, with its rims; returns the picture."""
    out = img.copy()
    xs = np.arange(RX0, RX1, dtype=np.float64)
    yy = np.arange(RY0, RY1, dtype=np.float64)[:, None]
    T = top[None, :]
    B = bot[None, :]
    gap = np.maximum(B - T, 1e-6)
    cover = np.clip(yy - T + 0.5, 0, 1) * np.clip(B - yy + 0.5, 0, 1) * np.clip(gap, 0, 1)
    v = np.clip((yy - T) / gap, 0, 1)
    u = (xs[None, :] - CX) / sp["hw"]
    deep = np.array([24, 10, 12], np.float64)
    upper = np.array([14, 6, 8], np.float64)
    col = deep[None, None, :] * (1 - 0.5 * (1 - v)[..., None]) + upper[None, None, :] * 0.5 * (1 - v)[..., None]
    # The tongue's back, low in a wide mouth.
    if sp["tongue"] > 0 and d > 22:
        t = np.clip(1 - ((u / 0.62) ** 2 + ((v - 1.05) / 0.55) ** 2), 0, 1)
        k = sp["tongue"] * smoothstep(22, 60, d)
        tongue = np.array([132, 58, 66], np.float64)
        col = col * (1 - (k * t)[..., None]) + tongue[None, None, :] * (k * t)[..., None]
    # The inner lips: a dark-rose rim under the upper lip, a moist pink one on the lower lip.
    # The upper lip's inner side shows as a band under its edge, thicker as the mouth opens wider.
    rimU = np.clip(1.4 - (yy - T) / (2.2 + 0.07 * d), 0, 1) * np.clip((gap - 3) / 4, 0, 1)
    rimL = np.clip(1 - (B - yy) / (2.2 + 0.05 * d), 0, 1) * (gap > 3)
    col = col * (1 - 0.85 * rimU[..., None]) + np.array([112, 62, 66])[None, None, :] * 0.85 * rimU[..., None]
    col = col * (1 - 0.85 * rimL[..., None]) + np.array([150, 88, 92])[None, None, :] * 0.85 * rimL[..., None]
    reg = out[RY0:RY1, RX0:RX1]
    reg[:] = reg * (1 - cover[..., None]) + col * cover[..., None]
    # Outside: the upper lip's edge a little darker, the lower lip's top lit, where the lips have parted.
    part = np.clip(gap / 4.0, 0, 1)
    above = np.clip(1 - np.abs(yy - (T - 1.5)) / 2.0, 0, 1) * part
    below = np.clip(1 - np.abs(yy - (B + 3.0)) / 3.0, 0, 1) * part
    reg[:] = reg * (1 - 0.25 * above[..., None])
    reg[:] = reg * (1 - 0.18 * below[..., None]) + np.array([214, 160, 158])[None, None, :] * 0.18 * below[..., None]
    return out


def press_seam(img):
    """Lips pressed: the seam deeper, the lips rolled in around it."""
    out = img.copy()
    xs = np.arange(RX0, RX1, dtype=np.float64)
    yy = np.arange(RY0, RY1, dtype=np.float64)[:, None]
    along = profile((xs[None, :] - CX) / 74.0, 0.6)
    seam = np.clip(1 - np.abs(yy - LY) / 2.2, 0, 1) * along
    roll = (np.clip(1 - np.abs(yy - (LY + 6)) / 5.0, 0, 1) + np.clip(1 - np.abs(yy - (LY - 5)) / 4.0, 0, 1)) * along
    reg = out[RY0:RY1, RX0:RX1]
    reg[:] = reg * (1 - 0.45 * seam[..., None])
    reg[:] = np.minimum(255, reg * (1 + 0.07 * roll[..., None]))
    return out


def to_bust(img):
    im = Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).resize((BUST_W, round(1152 * SCALE)), Image.LANCZOS)
    return np.asarray(im).astype(np.float64)[TOP:TOP + BUST_H]


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    sheet = next((a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith("--sheet=")), None)
    portrait, pub, gen = Path(args[0]), Path(args[1]), Path(args[2])
    # The first bust's closed and blink pictures (doctor-closed.webp, doctor-blink.webp: in the repository's history,
    # commit 777d5cb), for the cut-out's alpha and the blink's eyes.
    old = Path(next((a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith("--old=")), str(pub)))
    src = np.asarray(Image.open(portrait).convert("RGB")).astype(np.float64)
    bust = next((a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith("--bust=")), None)
    if bust:
        # The finished bust: written as it is, its alpha the patches'.
        rgba = np.asarray(Image.open(bust).convert("RGBA"))
        assert rgba.shape == (BUST_H, BUST_W, 4), rgba.shape
        alpha = rgba[..., 3]
        base = rgba[..., :3].astype(np.float64)
        Image.fromarray(rgba, "RGBA").save(pub / "doctor.webp", lossless=True, quality=100, method=6, exact=True)
    else:
        # The bust's alpha: the cut-out, as the base picture has it.
        alpha = np.asarray(Image.open(old / "doctor-closed.webp").convert("RGBA"))[..., 3]
        base = to_bust(src)
        Image.fromarray(np.dstack([np.clip(base, 0, 255), alpha]).astype(np.uint8)).save(pub / "doctor.webp", quality=92, method=6)

    # The patch: the region in the bust's pixels, a few px inside the moved region.
    bx0, by0 = int(np.ceil(RX0 * SCALE)) + 2, int(np.ceil(RY0 * SCALE - TOP)) + 2
    bx1, by1 = int(RX1 * SCALE) - 2, int(RY1 * SCALE - TOP) - 2
    pw, ph = bx1 - bx0, by1 - by0
    yy, xx = np.mgrid[0:ph, 0:pw]
    edge = np.minimum.reduce([xx, yy, pw - 1 - xx, ph - 1 - yy]).astype(np.float64)
    feather = smoothstep(0, 10, edge)

    def save_patch(name, img):
        b = to_bust(img)[by0:by1, bx0:bx1]
        a = feather * (alpha[by0:by1, bx0:bx1] / 255.0)
        rgba = np.dstack([np.clip(b, 0, 255), 255 * a]).astype(np.uint8)
        Image.fromarray(rgba).save(pub / f"mouth-{name}.webp", quality=90, method=6)
        return b

    patches = {}
    tiles = []
    pressed, _, _ = jaw(src, 0, SHAPES["eh"], pressed=True)
    tiles.append(("mbp", save_patch("mbp", press_seam(pressed))))
    patches["mbp"] = {"open": 0, "wide": 0}
    for shape, sp in SHAPES.items():
        levels = [1.0] if shape == "fv" else LEVELS
        for i, g in enumerate(levels):
            d = sp["dmax"] * g
            img = pucker_warp(src, sp["pucker"] * min(1.0, 0.4 + g))
            img, top, bot = jaw(img, d, sp)
            img = paint_inside(img, top, bot, d, sp)
            name = shape if shape == "fv" else f"{shape}-{i + 1}"
            tiles.append((name, save_patch(name, img)))
            gap = bot - top
            wide = float((gap > 1).sum())
            patches[name] = {"open": round(float(gap.max()) * SCALE, 2), "wide": round(wide * SCALE, 2)}
            print(name, "opening", patches[name], flush=True)

    # The blink: the eyes of the blink picture over the open eyes, where they differ.
    blink_src = old / "doctor-blink.webp"
    closed_src = old / "doctor-closed.webp"
    if blink_src.exists() and closed_src.exists():
        bl = np.asarray(Image.open(blink_src).convert("RGBA")).astype(np.float64)
        cl = np.asarray(Image.open(closed_src).convert("RGBA")).astype(np.float64)
        diff = np.abs(bl[..., :3] - cl[..., :3]).max(2) > 18
        diff[:150] = False
        diff[330:] = False
        ys, xs_ = np.nonzero(diff)
        ex0, ex1, ey0, ey1 = xs_.min() - 14, xs_.max() + 15, ys.min() - 14, ys.max() + 15
        m = binary_dilation(diff, iterations=6).astype(np.float64)
        m = gaussian_filter(m, 3.0)[ey0:ey1, ex0:ex1]
        m = np.clip(m * 1.6, 0, 1)
        rgba = np.dstack([bl[ey0:ey1, ex0:ex1, :3], 255 * m * (alpha[ey0:ey1, ex0:ex1] / 255.0)]).astype(np.uint8)
        Image.fromarray(rgba).save(pub / "eyes-blink.webp", quality=92, method=6)
        blink = {"x": int(ex0), "y": int(ey0), "w": int(ex1 - ex0), "h": int(ey1 - ey0)}
    else:
        raise SystemExit("needs doctor-blink.webp and doctor-closed.webp to cut the blink from")

    names = list(patches)
    ts = [
        "// Generated by tools/cast/mouths.py: do not edit. The photo doctor's mouth and blink patches, in the bust's pixels.",
        "",
        "/** Where every mouth patch is drawn on the bust (public/cast/photo/mouth-<name>.webp). */",
        f"export const MOUTH_PATCH = {{x: {bx0}, y: {by0}, w: {pw}, h: {ph}}} as const;",
        "/** Where the blink patch is drawn on the bust (public/cast/photo/eyes-blink.webp). */",
        f"export const BLINK_PATCH = {{x: {blink['x']}, y: {blink['y']}, w: {blink['w']}, h: {blink['h']}}} as const;",
        "/** The openings each patch's shape is drawn at, as a share of its widest. */",
        f"export const MOUTH_LEVELS = {json.dumps(LEVELS)} as const;",
        "/** Each patch: how far its lips part (its tallest gap) and how wide the gap is, in the bust's pixels. */",
        "export const MOUTH_PATCHES = {",
    ]
    for n in names:
        ts.append(f"  '{n}': {{open: {patches[n]['open']}, wide: {patches[n]['wide']}}},")
    ts += ["} as const;", "", "export type MouthPatch = keyof typeof MOUTH_PATCHES;", ""]
    gen.write_text("\n".join(ts))
    print("wrote", gen)

    if sheet:
        base_reg = base[by0:by1, bx0:bx1]
        tiles = [("base", base_reg)] + tiles
        cols = 7
        rows = (len(tiles) + cols - 1) // cols
        S = Image.new("RGB", (cols * pw * 2, rows * ph * 2), (255, 255, 255))
        for k, (n, t) in enumerate(tiles):
            im = Image.fromarray(np.clip(t, 0, 255).astype(np.uint8)).resize((pw * 2, ph * 2), Image.LANCZOS)
            S.paste(im, ((k % cols) * pw * 2, (k // cols) * ph * 2))
        S.save(sheet)
        print("sheet", sheet)


if __name__ == "__main__":
    main()
