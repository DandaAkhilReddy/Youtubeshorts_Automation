"""The photo doctor's shoulders, cut from his bust so they can lift with his arms.

Run (numpy and Pillow), from the repository's root:
  python -I tools/cast/photo_shoulders.py [tools/cast/photo_shoulders.json] [public/cast/photo] [src/video/cast/photo/shoulders.gen.ts] 
(the defaults are those paths: `python -I tools/cast/photo_shoulders.py` remakes everything from the doctor.webp there).

Reads public/cast/photo/doctor.webp (the bust, 597 x 748) and the mouth and blink patches drawn over it, and writes:
  shoulder-<L|R>-<n>.webp          each shoulder, from the cut toward his neck out to the coat's edge, whole down to about
                                    his armpits and less and less down his side below them, as `levels` nested pieces: a
                                    weight (how much of the shoulder's movement a pixel takes) cut into steps, each piece
                                    whole above its step and fading to the one under it, so that drawn each with its share
                                    of the movement the coat stretches rather than tears. Its own pixels, alpha cut down;
                                    cropped to its ink; where it sits is in the .ts. Along the coat's soft edge the
                                    body and the pieces share its coverage, so that drawn over each other unmoved they
                                    are doctor.webp again (never a darker, harder rim at rest).
  doctor-body.webp                  the bust under them: the same pixels everywhere but under the shoulders, where the
                                    coat's top edge is drawn `room` px lower (the coat pulled down, never a hole), so a
                                    shoulder settling down by up to `room` px never shows the edge it left.
  shoulders.gen.ts                  each layer's place in the bust, the point it turns about (on the cut, at the base of
                                    his neck), its ink band by band, and `room`.

All lossless, so the face, the mouth and the eyes in doctor-body.webp are doctor.webp's pixels exactly. The cut lines are
in photo_shoulders.json, in the bust's pixels; the face's place and size stay the same when the outfit changes, so a
new doctor.webp needs only this run again. The script checks that no shoulder pixel and no changed body pixel lies on
the face, the mouth patches or the blink.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

MOUTH_AT = (180, 274)  # mouths.gen.ts MOUTH_PATCH x, y
BLINK_AT = (197, 174)  # mouths.gen.ts BLINK_PATCH x, y
SOLID = 249 / 255


def gauss1d(a: np.ndarray, sigma: float, axis: int) -> np.ndarray:
    r = max(1, int(3 * sigma + 0.5))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2)
    k /= k.sum()
    pad = [(0, 0)] * a.ndim
    pad[axis] = (r, r)
    p = np.pad(a, pad, mode="edge")
    out = np.zeros_like(a, dtype=np.float64)
    for i, w in enumerate(k):
        sl = [slice(None)] * a.ndim
        sl[axis] = slice(i, i + a.shape[axis])
        out += w * p[tuple(sl)]
    return out


def blur(a: np.ndarray, sy: float, sx: float) -> np.ndarray:
    return gauss1d(gauss1d(a.astype(np.float64), sy, 0), sx, 1)


def dilate(m: np.ndarray, r: int) -> np.ndarray:
    """Square dilation by r px (a box is enough for a margin)."""
    out = m.copy()
    for _ in range(r):
        o = out.copy()
        o[1:] |= out[:-1]
        o[:-1] |= out[1:]
        o[:, 1:] |= out[:, :-1]
        o[:, :-1] |= out[:, 1:]
        out = o
    return out


def face_mask(pub: Path, h: int, w: int) -> np.ndarray:
    """Every pixel a mouth patch or the blink draws over."""
    face = np.zeros((h, w), bool)
    for f in sorted(pub.glob("mouth-*.webp")) + [pub / "eyes-blink.webp"]:
        a = np.asarray(Image.open(f).convert("RGBA"))[..., 3] > 0
        x, y = BLINK_AT if f.name == "eyes-blink.webp" else MOUTH_AT
        hh, ww = min(a.shape[0], h - y), min(a.shape[1], w - x)
        face[y : y + hh, x : x + ww] |= a[:hh, :ww]
    return face


def inner_x(poly, ys: np.ndarray) -> np.ndarray:
    px = np.array([p[0] for p in poly], np.float64)
    py = np.array([p[1] for p in poly], np.float64)
    return np.interp(ys, py, px)


def bands(alpha: np.ndarray, x0: int, y0: int, step=20):
    """The ink (alpha over 40) band by band: [first row, row after the last, leftmost column, column after the rightmost], in the bust's pixels."""
    out = []
    ink = alpha > 40
    for r in range(0, alpha.shape[0], step):
        part = ink[r : r + step]
        if not part.any():
            continue
        rows = np.nonzero(part.any(1))[0]
        cols = np.nonzero(part.any(0))[0]
        out.append([int(y0 + r + rows[0]), int(y0 + r + rows[-1] + 1), int(x0 + cols[0]), int(x0 + cols[-1] + 1)])
    return out


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    spec_path = Path(args[0] if len(args) > 0 else "tools/cast/photo_shoulders.json")
    pub = Path(args[1] if len(args) > 1 else "public/cast/photo")
    gen = Path(args[2] if len(args) > 2 else "src/video/cast/photo/shoulders.gen.ts")
    spec = json.loads(spec_path.read_text())

    src = np.asarray(Image.open(pub / "doctor.webp").convert("RGBA")).astype(np.float64)
    H, W = src.shape[:2]
    alpha = src[..., 3] / 255
    room, rows, levels = float(spec["room"]), float(spec["room_rows"]), int(spec["levels"])
    face = face_mask(pub, H, W)
    # No shoulder pixel within reach of the face: the weight is nothing within `face_pad` + `face_clear` px of it.
    keep_off = dilate(face, int(spec["face_pad"]) + int(spec["face_clear"]))
    face_pad = dilate(face, int(spec["face_pad"]))
    ys, xs = np.mgrid[0:H, 0:W].astype(np.float64)

    # How much of each shoulder's movement each pixel takes, 0..1: all of it over the shoulder, from the full rows down to
    # the armpit's; less and less up the collar toward the top row, in toward the cut at his neck, and down his side to
    # the `fall` row, so the coat stretches with a raised shoulder rather than tearing from it.
    weights, pivots = {}, {}
    for side in ("L", "R"):
        s = spec[side]
        cut = inner_x(s["inner"], ys[:, 0])[:, None]
        across = np.clip(((cut - xs) if side == "L" else (xs - cut)) / spec["inner_ramp"], 0, 1)
        y = ys
        down = np.where(y < s["full"], (y - s["top"]) / (s["full"] - s["top"]), np.where(y <= s["bottom"], 1, 1 - (y - s["bottom"]) / (s["fall"] - s["bottom"])))
        w = np.minimum(across, np.clip(down, 0, 1))
        w[keep_off] = 0
        w = blur(w, spec["soften"], spec["soften"])
        w[(y < s["top"]) | (y > s["fall"]) | ((xs >= cut) if side == "L" else (xs < cut)) | face_pad] = 0
        w[w < 0.002] = 0
        weights[side] = np.clip(w, 0, 1)
        pr = float(s["pivot_row"])
        pivots[side] = (round(float(inner_x(s["inner"], np.array([pr]))[0]), 1), pr)

    # The body: under each shoulder the coat's top edge pulled down by `room` px (as much as the weight there), tapering
    # to nothing `rows` px under it.
    body = src.copy()
    pre = src[..., :3] * alpha[..., None]
    shoulder = np.maximum(weights["L"], weights["R"])
    shift = np.zeros((H, W))
    for x in range(W):
        col = shoulder[:, x]
        if not (col > 0).any():
            continue
        solid = np.nonzero((alpha[:, x] > 0.5) & (col > 0))[0]
        top = solid[0] if solid.size else H
        yy = np.arange(H, dtype=np.float64)
        taper = np.clip(1 - (yy - top) / rows, 0, 1)
        shift[:, x] = room * col * taper
    # Shifted in y only, sampled between rows (premultiplied, so no edge colour bleeds in).
    for x in np.nonzero(shift.max(0) > 0)[0]:
        yy = np.arange(H, dtype=np.float64)
        sy = yy - shift[:, x]
        moved = shift[:, x] > 0
        a = np.interp(sy, yy, alpha[:, x], left=0)
        for c in range(3):
            q = np.interp(sy, yy, pre[:, x, c], left=0)
            body[moved, x, c] = np.where(a > 1e-4, q / np.maximum(a, 1e-4), src[:, x, c])[moved]
        body[moved, x, 3] = (a * 255)[moved]
    shifted = np.abs(body - src).max(-1) > 0

    # Each shoulder as `levels` nested pieces, drawn in order over the body: piece k is whole where the weight is k/levels
    # or more and fades out to the weight of the piece under it, and moves k/levels of the shoulder's movement. Where two
    # meet, their pixels are at most one step apart; together they are the coat stretched.
    masks = {}
    for side in ("L", "R"):
        w = weights[side]
        ms = []
        for k in range(1, levels + 1):
            lo, hi = (k - 1) / levels, k / levels
            m = np.clip((w - lo) / (hi - lo), 0, 1)
            ms.append(m * m * (3 - 2 * m))
        masks[side] = ms

    # At rest, the body and every piece over it must be doctor.webp again. Inside the coat that holds whatever each piece's
    # alpha is (the same opaque pixels over each other), but along its soft edge copies of one half-clear pixel drawn over
    # each other grow darker and harder with every copy. So there each layer takes a share c of its own coverage (the
    # body all of c, a piece c times its mask), c chosen per pixel so that what shows through all of them is exactly what
    # shows through doctor.webp: (1 - c) * prod(1 - c * m_k) = 1 - alpha. Inside the coat (alpha 1) c is 1: nothing
    # changes. Under the body's pulled-down top edge the body keeps its own alpha, or c if that is less.
    allm = masks["L"] + masks["R"]  # the two sides never overlap
    under = np.zeros((H, W), bool)
    for m in allm:
        under |= m > 0
    through = 1 - alpha
    body_a = body[..., 3] / 255
    # Where the pieces over the pulled-down edge are too faint to make it up (near the cut toward his neck, where they take
    # little of the movement and a steep edge of fur or coat runs through them), the body keeps as much of its coverage
    # as they cannot give, so that at rest the whole is doctor.webp again.
    clear = np.ones((H, W))
    for m in allm:
        clear = clear * (1 - m)
    need = np.clip(1 - through / np.maximum(clear, 1e-6), 0, 1)
    body_a = np.where(shifted, np.maximum(body_a, need), body_a)
    body[..., 3] = np.where(shifted, np.maximum(body[..., 3], np.ceil(need * 255)), body[..., 3])

    def shown_through(c):
        t = 1 - np.where(shifted, np.minimum(body_a, c), c)
        for m in allm:
            t = t * (1 - c * m)
        return t

    lo_c, hi_c = np.zeros((H, W)), np.ones((H, W))
    for _ in range(40):
        mid = (lo_c + hi_c) / 2
        more = shown_through(mid) > through  # still too clear: more coverage
        lo_c = np.where(more, mid, lo_c)
        hi_c = np.where(more, hi_c, mid)
    share = np.where(under, (lo_c + hi_c) / 2, 1.0)
    # Pixels all but opaque (doctor.webp is lossy: its coat is 249 to 255 inside) are taken as opaque, or a body sharing
    # them with six pieces would be half clear under a lifted shoulder; at rest they come out at most 6/255 more opaque.
    solid = alpha >= SOLID
    share[solid] = 1.0
    keep = under & ~solid
    body[keep, 3] = np.round(np.where(shifted, np.minimum(body_a, share), share) * 255)[keep]

    changed = np.abs(body - src).max(-1) > 0
    assert not (changed & face_pad).any(), "the body changed on the face"
    out_body = np.clip(np.round(body), 0, 255).astype(np.uint8)
    out_body[~changed] = src.astype(np.uint8)[~changed]
    Image.fromarray(out_body, "RGBA").save(pub / "doctor-body.webp", lossless=True, quality=100, method=6, exact=True)

    layers = {}
    for side in ("L", "R"):
        pieces = []
        for k in range(1, levels + 1):
            hi = k / levels
            m = masks[side][k - 1]
            a = np.round(np.where(solid, alpha, share) * m * 255)
            nz = np.nonzero(a > 0)
            y0, y1, x0, x1 = nz[0].min(), nz[0].max() + 1, nz[1].min(), nz[1].max() + 1
            piece = src[y0:y1, x0:x1].astype(np.uint8).copy()
            piece[..., 3] = a[y0:y1, x0:x1].astype(np.uint8)
            assert not ((piece[..., 3] > 0) & face_pad[y0:y1, x0:x1]).any(), f"shoulder {side} on the face"
            Image.fromarray(piece, "RGBA").save(pub / f"shoulder-{side}-{k}.webp", lossless=True, quality=100, method=6, exact=True)
            pieces.append({"x": int(x0), "y": int(y0), "w": int(x1 - x0), "h": int(y1 - y0), "weight": round(hi, 4), "outline": bands(piece[..., 3], int(x0), int(y0))})
        layers[side] = {"pivot": pivots[side], "pieces": pieces}

    def pt(p):
        return f"{{x: {p[0]}, y: {p[1]}}}"

    lines = [
        "// Generated by tools/cast/photo_shoulders.py from public/cast/photo/doctor.webp: do not edit. The photo doctor's",
        "// shoulders, in the bust's pixels.",
        "",
        "/** Each shoulder: the point it turns about (on the cut toward his neck, at the base of his neck) and its pieces",
        " *  (public/cast/photo/shoulder-<side>-<n>.webp, n from 1), drawn in order over the body: where each one's top left",
        " *  corner sits on the bust, its size, the share of the shoulder's movement it takes, and its ink band by band",
        " *  ([first row, row after the last, leftmost column, column after the rightmost]). */",
        "export const SHOULDER_PICTURES = {",
    ]
    for side in ("L", "R"):
        L = layers[side]
        lines.append(f"  {side}: {{")
        lines.append(f"    pivot: {pt(L['pivot'])},")
        lines.append("    pieces: [")
        for q in L["pieces"]:
            lines.append(f"      {{x: {q['x']}, y: {q['y']}, w: {q['w']}, h: {q['h']}, weight: {q['weight']}, outline: {json.dumps(q['outline'])}}},")
        lines.append("    ],")
        lines.append("  },")
    lines += [
        "} as const;",
        "/** How far down the coat's top edge under each shoulder is drawn in public/cast/photo/doctor-body.webp, in the bust's",
        " *  pixels: a shoulder may settle that far below its place without showing the edge it left. */",
        f"export const SHOULDER_ROOM = {room:g};",
    ]
    gen.write_text("\n".join(lines) + "\n")
    for old in pub.glob("shoulder-*.webp"):
        if not any(old.name == f"shoulder-{side}-{k}.webp" for side in "LR" for k in range(1, levels + 1)):
            old.unlink()
    for side in ("L", "R"):
        print(side, "pivot", layers[side]["pivot"], [(q["x"], q["y"], q["w"], q["h"]) for q in layers[side]["pieces"]])
    print("body changed px:", int(changed.sum()), "bytes:", sum(f.stat().st_size for f in pub.glob("shoulder-*.webp")) + (pub / "doctor-body.webp").stat().st_size)


if __name__ == "__main__":
    main()
