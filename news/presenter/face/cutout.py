"""cutout.py: the presenter cut out of a clip, ready for the film.

  python3 cutout.py <clip.mp4> <clip-m.mkv> <pictures> <late> <out folder> <folder of the portrait> [--neck 639]
      clip      1080 x 800, 25 pictures a second, and its mask, as gpu/render.py makes them
      pictures  how many pictures of the film are wanted (30 a second)
      late      which picture of the clip the film begins with. -2: the clip is shown 2 of its pictures later, its first
                one is held until then. That is the normal case, see lips/setlate.py. Quarters are allowed: -1.75
      portrait  the folder with portrait.png and portrait-mask.npz of these clothes
      --neck    the row of the portrait below which there is no hair any more, only neck and clothes
Writes <out>/f-0000.webp ... : RGBA, 984 x 1058, which is the canvas 1200 x 1290 of the clip's own px at 0.82. The last line
that it prints is JSON. No graphics card, about 40 seconds of one core for a clip of 3 seconds. make.py cut calls it.

WHAT IT DOES, AND WHY A PLAIN MASK IS NOT ENOUGH
  * The clip shows head and shoulders only; the film needs the person down to its lower edge. So the clothes are continued
    from the portrait: it is laid under the clip (found by its own points), its colours are matched, every
    brightness by itself, and it moves with the chest of the clip (optical flow).
  * Where a sleeve leaves the picture it goes on in its own direction and becomes steeper, as an arm does. Without that
    a vertical cut stands at the edge.
  * Single hairs: a mask makes a helmet of them. Dark hair on a light wall is found by its darkness instead. Fair hair is
    not: there the plain mask is used, so take a wall that differs from the hair.
  * Light clothes on the light wall have a soft mask: below the neck the edge is made firm. What is left of the wall in
    the last pixels of dark cloth (a grey line in the film) is taken out by the colour of the cloth just inside.
Needs ffmpeg, numpy, opencv-python-headless.
"""

import json
import os
import shutil
import subprocess
import sys

import cv2
import numpy as np

cv2.setNumThreads(2)
W, H = 1200, 1290  # the canvas, in px of the clip
w0, h0 = 1080, 800  # the clip
K = 0.82  # the pictures are stored at this size
PAD, PP = 60, 240  # room beside the canvas, and beside the portrait
LUM = np.float32([0.3, 0.59, 0.11])
G = lambda z, s: cv2.GaussianBlur(z, (0, 0), s)
soft = lambda t: t * t * (3 - 2 * t)


def read(path, kind, colours, n):
    b = subprocess.check_output(
        ['ffmpeg', '-v', 'error', '-i', path, '-frames:v', str(n), '-f', 'rawvideo', '-pix_fmt', kind, '-']
    )
    x = np.frombuffer(b, np.uint8).reshape(-1, h0, w0, colours)
    return x if colours == 3 else x[..., 0]


def spread(picture, where, s, least):
    """The colour of the places "where", carried over to the places beside them. -> picture, how much of it was near"""
    near = G(where, s)
    return np.stack([G(picture[..., c] * where, s) for c in range(3)], -1) / np.maximum(near, least)[..., None], near


def portrait_on_clip(portrait, first, body):
    """Where the portrait lies on the first picture of the clip (2 x 3 matrix)."""
    sift = cv2.SIFT_create(6000)
    k0, d0 = sift.detectAndCompute(first, body)
    k1, d1 = sift.detectAndCompute(cv2.cvtColor(portrait, cv2.COLOR_RGB2GRAY), None)
    m = [a for a, b in cv2.BFMatcher().knnMatch(d0, d1, k=2) if a.distance < 0.75 * b.distance]
    A = inside = None
    if len(m) >= 12:
        to, at = np.float32([k1[x.trainIdx].pt for x in m]), np.float32([k0[x.queryIdx].pt for x in m])
        A, inside = cv2.estimateAffinePartial2D(to, at, ransacReprojThreshold=2.5)
    if A is None or inside.sum() < 12:
        sys.exit('the portrait was not found in the clip: is it the portrait of these clothes?')
    size = np.hypot(A[0, 0], A[1, 0])
    print('portrait on clip: %d points, scale %.4f, shift %.1f %.1f' % (inside.sum(), size, A[0, 2], A[1, 2]))
    return A


def whole_body(portrait, mask):
    """The portrait with both sleeves completed beyond its edges. It is done on the portrait itself, so that a tilt of the
    clip cannot open a slit. -> picture, mask, both PP px wider on each side"""
    wall = np.median(portrait[40:400, 20:180].reshape(-1, 3), 0).astype(np.float32)
    clean = np.clip((portrait - (1 - mask[..., None]) * wall) / np.maximum(mask[..., None], 0.3), 0, 255)
    h, w = mask.shape

    def leaves(column):
        row = next((y for y in range(h // 2, h) if mask[y : y + 40, column].min() > 0.5), None)
        if row is None:
            sys.exit('the sleeves do not reach the edge of the portrait: see "The portrait" in README.md')
        return row

    right, left = leaves(-3), leaves(2)
    clean = cv2.copyMakeBorder(clean, 0, 0, PP, PP, cv2.BORDER_REFLECT_101)
    wide = cv2.copyMakeBorder(mask, 0, 0, PP, PP, cv2.BORDER_CONSTANT)
    yy, xx = np.mgrid[0:h, 0 : w + 2 * PP].astype(np.float32)
    xx -= PP
    # clean cloth colour at the edges of the sleeves
    sure = (cv2.copyMakeBorder(mask, 0, 0, PP, PP, cv2.BORDER_REFLECT_101) > 0.985).astype(np.float32)
    sure = cv2.erode(sure, np.ones((13, 13)))
    fill, near = spread(clean.astype(np.float32), sure, 7, 1e-3)
    side = np.abs(xx - w / 2) > w / 2 - 60
    clean = np.where((side & (sure < 0.5) & (near > 0.004))[..., None], fill, clean)

    def edge(y, flip):
        row = np.maximum.accumulate((mask[y, ::-1] if flip else mask[y])[:200])
        return float(np.interp(0.5, row, np.arange(200)))

    def goes_on(y, flip, most):  # most: so many px it may still go outwards
        steps = [(edge(y - d, flip) - edge(y - 8, flip)) / (d - 8) for d in (28, 38, 48)]
        slope = max(float(np.clip(np.median(steps), 0, 0.35)), 1e-6)
        return most * (1 - np.exp(-np.maximum(yy - y, 0) * slope / most)) - edge(y, flip)

    out_right, out_left = goes_on(right, True, 28), goes_on(
        left, False, 11
    )  # the canvas ends 15 px left of the portrait
    wide = np.where((xx > w - 5) & (yy > right), np.clip((w - 1 + out_right - xx) / 2.5 + 0.5, 0, 1), wide)
    wide = np.where((xx < 4) & (yy > left), np.clip((xx + out_left) / 2.5 + 0.5, 0, 1), wide).astype(np.float32)
    print('sleeves leave the portrait at row %d right, %d left' % (right, left))
    return clean, wide


def movement(F, body):
    """How the chest moves from picture to picture: turn, size and shift, smoothed."""
    first = cv2.cvtColor(F[0], cv2.COLOR_RGB2GRAY)
    chest = (body * (np.arange(h0)[:, None] >= 600)).astype(np.uint8)
    p0 = cv2.goodFeaturesToTrack(first, 400, 0.004, 7, mask=chest)
    if p0 is None:
        sys.exit('nothing to hold on to on the chest: clothes without any fold or seam cannot be followed')
    points, before, keep, T = p0, first, np.ones(len(p0), bool), []
    for picture in F:
        g = cv2.cvtColor(picture, cv2.COLOR_RGB2GRAY)
        n, found, _ = cv2.calcOpticalFlowPyrLK(before, g, points, None, winSize=(31, 31), maxLevel=3)
        keep &= found[:, 0] > 0
        points, before = n, g
        B, _ = cv2.estimateAffinePartial2D(p0[keep], points[keep], ransacReprojThreshold=2.0)
        T.append([B[0, 0], B[1, 0], *(B @ np.float32([540, 760, 1]) - [540, 760])])
    T = np.float32(T)
    k = np.exp(-0.5 * (np.arange(-3, 4) / 1.2) ** 2)
    k /= k.sum()
    T = np.stack([np.convolve(np.pad(T[:, j], 3, 'edge'), k, 'valid') for j in range(4)], 1)
    span = (T[:, 2].min(), T[:, 2].max(), T[:, 3].min(), T[:, 3].max(), keep.sum())
    print('the chest moves x %.1f..%.1f y %.1f..%.1f, %d points' % span)
    return T


ROW = np.mgrid[0:h0, 0:w0][0].astype(np.float32)
CIRCLE = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))


def head_and_shoulders(f, a, neck):
    """One picture of the clip and its mask -> the pure colours of the person, and how much of each px they are.
    neck: the row of the clip where the hair ends"""
    L = f @ LUM
    core = (cv2.erode(a, CIRCLE) > 0.97).astype(np.float32)
    wall, near = spread(f, (cv2.dilate(a, np.ones((11, 11))) < 0.03).astype(np.float32), 25, 1e-4)
    wall = np.where(near[..., None] > 1e-3, wall, np.median(f[40:300, 20:160].reshape(-1, 3), 0))
    lw = wall @ LUM
    # the wall seen between hairs, well inside the mask: as grey and as bright as the wall itself (skin is redder)
    rim = cv2.distanceTransform(1 - (a < 0.5).astype(np.uint8), cv2.DIST_L2, 5) < 34
    d = f - wall
    gap = (np.abs(d @ LUM) < 26) & (np.abs(d[..., 0] - d[..., 2]) < 22) & rim & (ROW < 430)
    core = core * (1 - np.clip(G(cv2.dilate(gap.astype(np.float32), np.ones((3, 3))), 1.6) * 1.6, 0, 1))
    # single hairs, by their darkness against the light wall
    hair = core * (L < 62) * (ROW < 640)
    hc, _ = spread(f, hair, 18, 1e-4)
    lh = hc @ LUM
    beside = np.clip(G(hair, 12) * 8 - 0.3, 0, 1) * (ROW < 640)
    dark = np.clip((lw - 9 - L) / np.maximum(lw - lh - 30, 30), 0, 1)
    band = np.clip(G(cv2.dilate(a, np.ones((23, 23))), 5) * 1.2, 0, 1) * (1 - core) * beside
    below = np.clip((ROW - neck) / 16, 0, 1)
    band = band * (1 - below)
    a2 = a * (1 - band) + dark * band
    a2 = a2 * (1 - below) + np.clip((G(a, 1) - 0.5) * 2.5 + 0.5, 0, 1) * below  # clothes: a firm edge
    e = np.clip(a2, 0, 1)[..., None]
    pure = np.clip((f - (1 - e) * wall) / np.maximum(e, 0.2), 0, 255)
    own = hc * (np.minimum(pure @ LUM, lh * 1.5) / np.maximum(lh, 4))[..., None]
    pure = np.where(e > 0.985, f, pure * (1 - band[..., None]) + own * band[..., None])
    # what is left of the wall in the last px of the cloth
    hard = (a2 > 0.5).astype(np.uint8)
    last = np.clip((6 - cv2.distanceTransform(hard, cv2.DIST_L2, 5)) / 2, 0, 1) * below
    cloth, near = spread(f, cv2.erode(hard, np.ones((13, 13), np.uint8)).astype(np.float32), 4, 1e-4)
    v = wall - cloth
    d2 = (v * v).sum(-1)
    part = np.clip(((pure - cloth) * v).sum(-1) / np.maximum(d2, 1), 0, 1) * last * (near > 2e-3)
    part = part * np.clip((np.sqrt(d2) - 60) / 40, 0, 1)
    return np.clip(pure - part[..., None] * v, 0, 255), a2


def same_colours(low, low_mask, first, first_mask):
    """The clothes of the portrait in the colours of the clip, measured where the two lie over each other.

    One factor for everything is wrong: what fits a dark blue jacket (red 0.86, blue 0.97) makes the white shirt beside it
    light blue. So every brightness of every colour gets a small step of its own; what is not seen there takes the nearest."""
    rows, columns = slice(600, 790), slice(PAD, PAD + w0)
    was = np.stack([G(low[rows, columns, c].astype(np.float32), 2.5) for c in range(3)], -1)
    now = np.stack([G(first[rows, :, c].astype(np.float32), 2.5) for c in range(3)], -1)
    both = (low_mask[rows, columns] > 0.985) & (first_mask[rows] > 250)
    both = cv2.erode(both.astype(np.uint8), np.ones((9, 9))) > 0
    levels = np.arange(0, 256, 8, dtype=np.float32)
    out, said = low.astype(np.float32), []
    for c in range(3):
        step = np.full(len(levels), np.nan)
        for j, level in enumerate(levels):
            here = both & (np.abs(was[..., c] - level) < 14)
            if here.sum() > 300:
                step[j] = np.median((now[..., c] - was[..., c])[here])
        seen = ~np.isnan(step)
        if not seen.any():
            sys.exit('the portrait and the clip do not lie over each other: is it the portrait of these clothes?')
        step = np.interp(levels, levels[seen], step[seen])
        step = np.clip(np.convolve(np.pad(step, 1, 'edge'), [0.25, 0.5, 0.25], 'valid'), -30, 30)
        out[..., c] += np.interp(out[..., c], levels, step)
        said.append(step)
    dark, light = ([round(float(s[j]), 1) for s in said] for j in (5, 28))
    print('colour of the clothes, portrait to clip: dark', dark, 'light', light)
    return np.clip(out, 0, 255)


def main(clip, clip_mask, pictures, late, out, folder, neck):
    n = int(np.ceil(pictures / 30 * 25 + late - 1e-6))
    F, M = read(clip, 'rgb24', 3, n), read(clip_mask, 'gray', 1, n)
    n = min(len(F), len(M))
    F = F[:n]
    first = cv2.cvtColor(F[0], cv2.COLOR_RGB2GRAY)
    body = np.zeros(first.shape, np.uint8)
    body[560:795, 60:1020] = body[30:560, 300:790] = 255
    portrait = cv2.imread(folder + '/portrait.png')[..., ::-1]
    mask = np.load(folder + '/portrait-mask.npz')['m'].astype(np.float32) / 65535
    A = portrait_on_clip(portrait, first, body)
    picture, wide = whole_body(portrait.astype(np.float32), mask)
    AP = A.copy()
    AP[:, 2] -= A[:, 0] * PP
    AP[0, 2] += PAD
    size = (W + 2 * PAD, H + 60)
    low = cv2.warpAffine(picture, AP, size, flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REFLECT_101).astype(np.float32)
    low_mask = cv2.warpAffine(wide, AP, size, flags=cv2.INTER_AREA, borderMode=cv2.BORDER_CONSTANT)
    low = same_colours(low, low_mask, F[0], M[0])
    T = movement(F, body)
    neck = neck * float(np.hypot(A[0, 0], A[1, 0])) + A[1, 2]

    # the film shows 30 pictures a second, the clip has 25: always the last one that is due
    show = np.clip(np.floor(np.arange(pictures) * 25 / 30 + late + 1e-6).astype(int), 0, n - 1)
    fade = soft(np.clip((792 - np.arange(H, dtype=np.float32)[:, None]) / 70, 0, 1))  # clip above, portrait below
    small, done = (round(W * K), round(H * K)), {}
    for i in sorted(set(show.tolist())):
        pure, a2 = head_and_shoulders(F[i].astype(np.float32), M[i].astype(np.float32) / 255, neck + T[i, 3])
        B = np.float32([[T[i, 0], -T[i, 1], 0], [T[i, 1], T[i, 0], 0]])
        c = np.float32([540, 760])
        B[:, 2] = c + T[i, 2:] - B[:, :2] @ c
        B[:, 2] -= B[:, 0] * PAD
        lo = cv2.warpAffine(low, B, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
        al = cv2.warpAffine(low_mask, B, (W, H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        P, Q = np.zeros((H, W, 3), np.float32), np.zeros((H, W), np.float32)
        P[:h0, :w0], Q[:h0, :w0] = pure, a2
        up, down = Q * fade, np.clip(al, 0, 1) * (1 - fade)
        both = P * up[..., None] + np.clip(lo, 0, 255) * down[..., None]
        p, a = (cv2.resize(z, small, interpolation=cv2.INTER_AREA) for z in (both, up + down))
        rgba = np.dstack([np.clip(p / np.maximum(a, 2e-3)[..., None], 0, 255)[..., ::-1], a * 255])
        rgba = np.clip(rgba + 0.5, 0, 255).astype(np.uint8)
        done[i] = cv2.imencode('.webp', rgba, [cv2.IMWRITE_WEBP_QUALITY, 93])[1].tobytes()
    # the new folder takes the place of the old one only when it is whole
    new, old = out + '.new', out + '.old'
    shutil.rmtree(new, ignore_errors=True)
    os.makedirs(new)
    for j, i in enumerate(show):
        with open(f'{new}/f-{j:04d}.webp', 'wb') as o:
            o.write(done[int(i)])
    shutil.rmtree(old, ignore_errors=True)
    if os.path.exists(out):
        os.rename(out, old)
    os.rename(new, out)
    shutil.rmtree(old, ignore_errors=True)
    size = round(sum(len(done[int(i)]) for i in show) / 1e6, 1)
    print(json.dumps({'frames': pictures, 'canvas': [W, H], 'megabytes': size, 'folder': out}))


if __name__ == '__main__':
    a, neck = sys.argv[1:], 639.0
    if '--neck' in a[:-1]:
        j = a.index('--neck')
        neck = float(a[j + 1])
        del a[j : j + 2]
    if len(a) != 6:
        sys.exit(__doc__)
    if not shutil.which('ffmpeg'):
        sys.exit('ffmpeg is not installed: apt-get install ffmpeg, or brew install ffmpeg')
    main(a[0], a[1], int(a[2]), float(a[3]), a[4].rstrip('/'), a[5].rstrip('/'), neck)
