"""fx.py: the library of our own effects: light, camera, letters, flights, pages. Python with numpy and OpenCV, free.

run.py starts the program of a shot and says where its film lies; the program itself only says "import fx".
README.md says how many pictures a move takes and how strong it is.

Pictures are BGR. 8 bit = as on the screen; float32 = LINEAR LIGHT 0..1 (lin and out8 change between them). All mixing,
blur and light happens in linear light: that is why it looks like a lens and not like a slide.
Layers with transparency are float32 BGRA, linear, PREMULTIPLIED. Masks are float32 0..1. size = (width, height). A
camera is (cx, cy, s, turn): the point of the picture that lies in the middle of the screen, px of the screen for one
px of the picture, degrees.
Every function draws from the number of the picture alone: no clock, no chance, no memory of the picture before.
Nothing here writes into an existing file: save() and write_row() make a new one and rename it. The real pieces of a
film may be hard links to those of another workshop; whoever writes over one changes both films.
"""

import functools
import glob
import math
import os
import re
import shutil
import subprocess
import sys
import weakref

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'tools'))
import where  # noqa: E402

try:
    import cv2
    import numpy as np
except ImportError as gone:
    where.again(gone.name)

cv2.setNumThreads(2)
# the workshop and the film, as run.py says them
ROOT = os.environ.get('VFX_ROOT') or where.shop('w1')
FILM = os.environ.get('VFX_FILM', '')
# the film's real pieces: a video is a folder of f-0000.webp ..., a photograph a folder with photo.webp
REAL = f'{ROOT}/data/public/real/{FILM}'
MATTES = f'{ROOT}/vfx/{FILM}/mattes'
W, H, FPS = 1080, 1920, 30
FONTS = os.path.join(where.WORK, 'fonts')
_npm = os.path.join(where.ROOT, 'node_modules', '@fontsource')


def _font(own, instead):
    """The font that "npm run news -- setup" fetched (fetch.py), or one that every "npm install" brings."""
    p = os.path.join(FONTS, own)
    return p if os.path.exists(p) else os.path.join(_npm, *instead)


ANEK = ('anek-latin', 'files', 'anek-latin-latin-800-normal.woff2')
# ANTON: the giant letters. ARCHIVO: small lines. TELUGU: both. All under the SIL Open Font License
ANTON = _font('anton-latin-400-normal.woff2', ANEK)
ARCHIVO = _font('archivo-black-latin-400-normal.woff2', ANEK)
TELUGU = os.path.join(_npm, 'anek-telugu', 'files', 'anek-telugu-telugu-800-normal.woff2')
_LUT = ((np.arange(256) / 255.0) ** 2.2).astype(np.float32)


# ------------------------------------------------------------------ light, files
def lin(x):
    """8-bit -> linear light float32; a float picture passes through."""
    return cv2.LUT(x, _LUT) if x.dtype == np.uint8 else x.astype(np.float32, copy=False)


def out8(x):
    """Linear light -> 8-bit."""
    return np.clip(cv2.pow(np.clip(x, 0, 1), 1 / 2.2) * 255 + 0.5, 0, 255).astype(np.uint8)


def finish(x, f, grain=1.3, seed=7):
    """The last step of every picture: linear -> 8 bit, with fine film grain. grain: standard deviation in steps of 8
    bit, less in black and white. It also stops bands in smooth grounds. The grain comes from the number of the
    picture, so the same picture is always the same."""
    y = cv2.pow(np.clip(lin(x), 0, 1), 1 / 2.2) * 255
    if grain:
        h, w = y.shape[:2]
        r = np.random.default_rng(seed * 100003 + int(f))
        g = r.standard_normal((h // 2 + 2, w // 2 + 2)).astype(np.float32)
        g = (
            cv2.resize(g, (w + 2, h + 2), interpolation=cv2.INTER_CUBIC)[:h, :w] * 1.35 * 0.7
            + r.standard_normal((h, w)).astype(np.float32) * 0.5
        )
        l = y.mean(2) / 255
        y = y + (g * grain * (0.45 + 2.2 * l * (1 - l)))[..., None]
    return np.clip(y + 0.5, 0, 255).astype(np.uint8)


def G(x, s):
    """Gaussian blur; large ones are made small first (fast)"""
    if s < 0.3:
        return x
    k = 1
    while s / k > 7:
        k *= 2
    if k == 1:
        return cv2.GaussianBlur(x, (0, 0), s)
    h, w = x.shape[:2]
    y = cv2.resize(x, (max(2, round(w / k)), max(2, round(h / k))), interpolation=cv2.INTER_AREA)
    return cv2.resize(
        cv2.GaussianBlur(y, (0, 0), s / k, borderType=cv2.BORDER_REPLICATE),
        (w, h),
        interpolation=cv2.INTER_CUBIC if x.ndim > 2 else cv2.INTER_LINEAR,
    )


def defocus(x, r):
    """Lens blur with a round disc of r px (linear light), for what is too near to the lens."""
    if r < 0.7:
        return x
    k = 1
    while r / k > 9:
        k *= 2
    h, w = x.shape[:2]
    y = cv2.resize(x, (max(2, round(w / k)), max(2, round(h / k))), interpolation=cv2.INTER_AREA) if k > 1 else x
    q = r / k
    n = int(math.ceil(q)) + 1
    a, b = np.mgrid[-n : n + 1, -n : n + 1]
    d = np.clip(q + 0.5 - np.hypot(a, b), 0, 1).astype(np.float32)
    y = cv2.filter2D(y, -1, d / d.sum(), borderType=cv2.BORDER_REPLICATE)
    return cv2.resize(y, (w, h), interpolation=cv2.INTER_CUBIC) if k > 1 else y


def save(path, img, q=93):
    """Writes one picture as a NEW file, never through a hard link."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    e = os.path.splitext(path)[1]
    ok, b = cv2.imencode(
        e,
        img,
        {
            '.webp': [cv2.IMWRITE_WEBP_QUALITY, q],
            '.jpg': [cv2.IMWRITE_JPEG_QUALITY, q],
            '.png': [cv2.IMWRITE_PNG_COMPRESSION, 4],
        }[e],
    )
    with open(path + '.new~', 'wb') as z:
        z.write(b.tobytes())
    os.replace(path + '.new~', path)


def write_row(folder, pictures, q=93, ext='webp'):
    """A row of 8-bit pictures as f-0000.webp ... in a new folder, which is then renamed into place. Gives their
    number."""
    folder = folder.rstrip('/')
    t = folder + '.new~'
    shutil.rmtree(t, ignore_errors=True)
    os.makedirs(t)
    n = 0
    for x in pictures:
        save('%s/f-%04d.%s' % (t, n, ext), x, q)
        n += 1
    if os.path.exists(folder):
        os.rename(folder, folder + '.old~')
    os.rename(t, folder)
    shutil.rmtree(folder + '.old~', ignore_errors=True)
    return n


def film(folder, out, crf=15, ext='webp'):
    """The row as an mp4 with 30 pictures a second, to look at."""
    subprocess.run(
        [
            'nice',
            '-n',
            '12',
            'ffmpeg',
            '-v',
            'error',
            '-y',
            '-framerate',
            str(FPS),
            '-i',
            f'{folder}/f-%04d.{ext}',
            '-vf',
            'scale=trunc(iw/2)*2:trunc(ih/2)*2',
            '-c:v',
            'libx264',
            '-preset',
            'fast',
            '-crf',
            str(crf),
            '-pix_fmt',
            'yuv420p',
            out,
        ],
        check=True,
    )


class Row:
    """The pictures of a folder: row[i] is 8-bit BGR; over the ends the last one stands. first, step: where it begins
    and its speed (0.72 = slower)."""

    def __init__(s, folder, first=0, step=1.0, flag=cv2.IMREAD_COLOR):
        s.F = sorted(
            glob.glob(folder + '/f-*.webp')
            or glob.glob(folder + '/a-*.png')
            or glob.glob(folder + '/photo.webp')  # beside it lies ground.webp, the kit's soft ground
            or glob.glob(folder + '/*.png')
            or glob.glob(folder + '/*.webp')
        )
        s.first, s.step = first, step
        assert s.F, 'no pictures in ' + folder
        s._r = functools.lru_cache(12)(lambda i: cv2.imread(s.F[i], flag))
        s.folder = folder

    def __len__(s):
        return len(s.F)

    def __getitem__(s, i):
        return s._r(int(min(max(math.floor(s.first + i * s.step + 1e-6), 0), len(s.F) - 1)))


def between(r, m, t):
    """(8-bit picture, matte 0..1) of a real piece at the time t BETWEEN its pictures: the movement is calculated, so
    a slowed real video does not stutter. r, m: two Rows of the same length, pictures and mattes."""
    t = min(max(t, 0), len(r) - 1)
    i = int(t + 1e-6)
    q = t - i
    a, ma = r[i], m[i].astype(np.float32)
    if q < 0.04 or i + 1 >= len(r):
        return a, ma / 255
    b, mb = r[i + 1], m[i + 1].astype(np.float32)
    h, w = a.shape[:2]
    half = lambda z: cv2.cvtColor(cv2.resize(z, (w // 2, h // 2), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
    g0, g1 = half(a), half(b)
    D = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_FAST)
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    up = lambda u, v: cv2.resize(cv2.GaussianBlur(D.calc(u, v, None), (0, 0), 2), (w, h)) * 2
    ab, ba = up(g0, g1), up(g1, g0)
    W = lambda z, fl, k: cv2.remap(
        z, x + fl[..., 0] * k, y + fl[..., 1] * k, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE
    )
    return (
        cv2.addWeighted(W(a, ba, q), 1 - q, W(b, ab, 1 - q), q, 0),
        cv2.addWeighted(W(ma, ba, q), 1 - q, W(mb, ab, 1 - q), q, 0) / 255,
    )


class Piece:
    """A real piece with its matte: p = Piece('03-robot-a', first=61). p.pic(i), p.matte(i), p.clean(i) (the picture
    without the figure), and p.at(i, camera, size) -> the three on the screen: linear picture, matte, linear clean
    plate."""

    def __init__(s, id, first=0, step=1.0):
        s.id = id
        s.r = Row(REAL + '/' + id, first, step)
        s.m = Row(MATTES + '/' + id, first, step, cv2.IMREAD_GRAYSCALE)
        s._c = functools.lru_cache(4)(s._clean)
        s.n = min(len(s.r), len(s.m))
        assert s.n >= len(s.r) - 3 or len(s.m) == 1, 'mattes of %s are not complete: %d of %d' % (
            id,
            len(s.m),
            len(s.r),
        )
        s.m.F = [s.m.F[min(j, len(s.m.F) - 1)] for j in range(len(s.r))]

    def pic(s, i):
        return s.r[i]

    def matte(s, i):
        return s.m[i].astype(np.float32) / 255

    def _clean(s, i):
        p = MATTES + '/' + s.id + '/clean.webp'
        # a standing camera: one plate made from all pictures
        if os.path.exists(p):
            return cv2.imread(p)
        return clean_plate(s.pic(i), s.matte(i))

    def clean(s, i):
        return s._c(i)

    def at(s, i, cam, size=(W, H)):
        """Picture, matte and clean plate as the camera sees them."""
        return (
            lin(view(s.pic(i), cam, size)),
            np.clip(view(s.matte(i), cam, size), 0, 1),
            lin(view(s.clean(i), cam, size)),
        )


# ------------------------------------------------------------------ curves
def unit(f, a, b):
    """How far picture f is on the way from a to b, 0..1."""
    return min(max((f - a) / max(b - a, 1e-6), 0.0), 1.0)


def ease(t, kind='soft', p=0.62, q=2.6):
    """The curves of all movement, 0..1 -> 0..1.
    slow: a soft beginning and a soft end, without a jerk (what most movements of a calm film take: go()).
    soft: the same, a little harder. in, out, line: as their names say.
    fall: full speed at once, then 10 percent less with every picture (an opening).
    bell: slow start, greatest speed at p, long soft landing (a flight). q: how sharp the bell is.
    back: goes 10 percent too far and returns."""
    t = min(max(float(t), 0.0), 1.0)
    if kind == 'line':
        return t
    if kind == 'slow':
        return t * t * t * (t * (6 * t - 15) + 10)
    if kind == 'soft':
        return t * t * (3 - 2 * t)
    if kind == 'in':
        return t**3
    if kind == 'out':
        return 1 - (1 - t) ** 3
    if kind == 'fall':
        return (1 - math.exp(-5 * t)) / (1 - math.exp(-5))
    if kind == 'bell':
        return p * (t / p) ** q if t < p else 1 - (1 - p) * ((1 - t) / (1 - p)) ** q
    if kind == 'back':
        return 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2
    raise ValueError(kind)


def go(f, a, n):
    """One calm movement: 0 before picture a, 1 from a + n on. n: README.md, "The pace"."""
    return ease(unit(f, a, a + n), 'slow')


def path(f, keys):
    """Value at picture f of keys [(picture, value or tuple, 'curve that leads to it'), ...]"""
    if f <= keys[0][0]:
        return keys[0][1]
    for a, b in zip(keys, keys[1:]):
        if f <= b[0]:
            e = ease(unit(f, a[0], b[0]), b[2] if len(b) > 2 else 'soft')
            return (
                tuple(x + (y - x) * e for x, y in zip(a[1], b[1]))
                if isinstance(b[1], (tuple, list))
                else a[1] + (b[1] - a[1]) * e
            )
    return keys[-1][1]


def sway(f, amp=3.0, seed=1):
    """(x, y) px of a hand that holds the camera: about 3.5 small movements a second, never a jump."""
    a = seed * 1.7
    w = 2 * math.pi / FPS
    return amp * (0.6 * math.sin(3.4 * w * f + a) + 0.4 * math.sin(1.3 * w * f + 2 * a)), amp * 0.7 * (
        0.6 * math.sin(3.0 * w * f + 3 * a) + 0.4 * math.sin(1.1 * w * f + a)
    )


# ------------------------------------------------------------------ camera
def cover(img, size=(W, H), cx=None, cy=None, zoom=1.0):
    """The camera that lets the picture just fill the screen (zoom 1), its middle at cx, cy."""
    h, w = img.shape[:2]
    s = max(size[0] / w, size[1] / h) * zoom
    mx, my = size[0] / 2 / s, size[1] / 2 / s
    return (
        min(max(w / 2 if cx is None else cx, mx), w - mx),
        min(max(h / 2 if cy is None else cy, my), h - my),
        s,
        0.0,
    )


def from_box(box, size=(W, H)):
    """The camera of a crop box [x, y, w, h] of the plan (film.json)"""
    x, y, w, h = box
    return (x + w / 2, y + h / 2, max(size[0] / w, size[1] / h), 0.0)


def _ab(cam, size):
    cx, cy, s = cam[:3]
    t = cam[3] if len(cam) > 3 else 0
    a = s * complex(math.cos(math.radians(t)), math.sin(math.radians(t)))
    return a, complex(size[0] / 2, size[1] / 2) - a * complex(cx, cy)


def _warp(img, a, b, size, inter, border):
    return cv2.warpAffine(
        img, np.float32([[a.real, -a.imag, b.real], [a.imag, a.real, b.imag]]), size, flags=inter, borderMode=border
    )


_small = {}


def _mip(img, s):
    k = 1
    while s * k < 0.55 and k < 16:
        k *= 2
    if k == 1:
        return img, 1
    key = (id(img), img.shape, k)
    if key not in _small:
        if len(_small) > 6:
            _small.clear()
        _small[key] = (img, cv2.resize(img, (img.shape[1] // k, img.shape[0] // k), interpolation=cv2.INTER_AREA))
    return _small[key][1], k


def view(img, cam, size=(W, H), border=cv2.BORDER_REFLECT_101, inter=cv2.INTER_CUBIC):
    """The picture as the standing camera sees it: sub-pixel, sharp (8-bit in, 8-bit out; also masks and layers)"""
    m, k = _mip(img, abs(cam[2]))
    a, b = _ab(cam, size)
    return _warp(m, a * k, b + a * (k - 1) / 2, size, inter, border)


def camera(img, at, f, size=(W, H), shutter=0.5, border=cv2.BORDER_REFLECT_101):
    """Picture f of a moving camera WITH motion blur, linear light out. at(f) -> (cx, cy, s, turn), also between two
    pictures.
    shutter: .5 is natural, .8 to 1 a whip. The blur is the average of up to 256 pictures along the way, built by
    doubling: smooth, without ghosts. A camera that nearly stands stays sharp.
    img: 8 bit, linear BGR, premultiplied BGRA or a mask (border=cv2.BORDER_CONSTANT for layers that end)."""
    c0, c1 = at(f - shutter / 2), at(f + shutter / 2)
    a0, b0 = _ab(c0, size)
    a1, b1 = _ab(c1, size)
    A = a1 / a0
    B = b1 - A * b0
    d = max(abs(A * complex(x, y) + B - complex(x, y)) for x in (0, size[0]) for y in (0, size[1]))
    if d < 1.2:
        x = view(img, at(f), size, border)
        return (
            lin(x)
            if img.ndim == 3 and img.shape[2] == 3
            else np.clip(x, 0, None) if img.dtype != np.uint8 else x.astype(np.float32) / 255
        )
    k = min(8, max(1, math.ceil(math.log2(d / 1.5))))
    N = 2**k
    m = int(min(d, max(size) * 0.6)) + 4
    big = (size[0] + 2 * m, size[1] + 2 * m)
    off = complex(m, m)
    s, q = _mip(img, abs(c0[2]))
    x = _warp(s, a0 * q, b0 + a0 * (q - 1) / 2 + off, big, cv2.INTER_LINEAR if d > 4 else cv2.INTER_CUBIC, border)
    x = (
        lin(x)
        if x.ndim == 3 and x.shape[2] == 3
        else (x.astype(np.float32) / 255 if x.dtype == np.uint8 else np.clip(x, 0, None))
    )
    # one small step of the way, on the canvas with its margin
    r = A ** (1 / N)
    t = B * (r - 1) / (A - 1) if abs(A - 1) > 1e-7 else B / N
    t = t + off - r * off
    for _ in range(k):
        x = cv2.addWeighted(
            x,
            0.5,
            _warp(x, r, t, big, cv2.INTER_LINEAR, cv2.BORDER_REPLICATE if border != cv2.BORDER_CONSTANT else border),
            0.5,
            0,
        )
        t = r * t + t
        r = r * r
    return x[m : m + size[1], m : m + size[0]]


def smear(x, dx, dy):
    """Directional blur of a finished picture (linear) over dx, dy px."""
    h, w = x.shape[:2]
    return camera(x, lambda f: (w / 2 - dx * f, h / 2 - dy * f, 1.0, 0.0), 0, (w, h), 1.0)


def zoom_blur(x, centre, amount):
    """Radial blur of a finished picture (linear): it grows by amount (0.06 = 6 percent) round centre while the
    shutter is open."""
    h, w = x.shape[:2]
    c = complex(*centre)
    m = complex(w / 2, h / 2)

    def at(f):
        s = math.exp(math.log(1 + amount) * f)
        p = c + (m - c) / s
        return (p.real, p.imag, s, 0.0)

    return camera(x, at, 0, (w, h), 1.0)


# ------------------------------------------------------------------ layers
def over(under, layer):
    """A premultiplied BGRA layer over a linear BGR picture (or over another layer)"""
    a = layer[..., 3:4]
    if under.shape[2] == 4:
        return under * (1 - a) + layer
    return under * (1 - a) + layer[..., :3]


def cut(pic, matte, clean):
    """The figure as a premultiplied layer. The colour of the old ground is taken out of the single hairs (clean: the
    picture without the figure), so use this and never a plain x * a."""
    I, B = lin(pic), lin(clean)
    a = np.clip(matte, 0, 1)[..., None]
    return np.dstack([np.clip(np.minimum(I - (1 - a) * B, a * 1.2), 0, None), a[..., 0]]).astype(np.float32)


def clean_plate(img, matte, grow=18):
    """The picture without the figure: the hole is filled softly from around it. Right for curtains, walls, paper. A
    structured ground behind a standing camera: median_plate."""
    h, w = img.shape[:2]
    k = 8
    sz = (w // k, h // k)
    q = cv2.resize(matte.astype(np.float32), (w // 4, h // 4), interpolation=cv2.INTER_AREA)
    q = cv2.dilate(q, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * max(1, round(grow / 4)) + 1,) * 2))
    ok = (cv2.resize(q, (w, h), interpolation=cv2.INTER_LINEAR) < 0.02).astype(np.float32)
    x = img.astype(np.float32)
    o = cv2.resize(ok, sz, interpolation=cv2.INTER_AREA)
    s = cv2.resize(x * ok[..., None], sz, interpolation=cv2.INTER_AREA)
    y = s / np.maximum(o, 1e-3)[..., None]
    done = o > 0.5
    y[~done] = 0
    base = done.astype(np.float32)
    for q in (2, 5, 12, 28, 60, 120):
        a, b = cv2.GaussianBlur(y * base[..., None], (0, 0), q), cv2.GaussianBlur(base, (0, 0), q)
        new = (~done) & (b > 0.06)
        y[new] = (a / np.maximum(b, 1e-4)[..., None])[new]
        done |= new
        base = np.maximum(base, new * 0.15)
    known = (o > 0.5)[..., None]
    y0 = y.copy()
    # the filling meets its surroundings without a step
    for q in (8, 8, 5, 5, 3, 3, 3, 2, 2, 2, 2, 2, 1.2, 1.2, 1.2, 1.2, 1.2, 1.2):
        y = np.where(known, y0, cv2.GaussianBlur(y, (0, 0), q))
    y = cv2.resize(y, (w, h), interpolation=cv2.INTER_CUBIC)
    e = np.clip(G(ok, 7.5) * 2 - 1, 0, 1)[..., None]
    return np.clip(x * e + y * (1 - e) + 0.5, 0, 255).astype(np.uint8)


def median_plate(row, mattes, step=3, grow=18):
    """The ground behind a STANDING camera from all pictures of the row: for every point the middle of the moments in
    which the figure did not cover it; the rest like clean_plate."""
    X, O = [], []
    for i in range(0, len(row), step):
        m = mattes[i]
        h, w = m.shape
        q = cv2.dilate(
            cv2.resize(m, (w // 4, h // 4), interpolation=cv2.INTER_AREA),
            np.ones((max(3, grow // 2 + 1),) * 2, np.uint8),
        )
        X.append(row[i])
        O.append(cv2.resize(q, (w, h), interpolation=cv2.INTER_LINEAR) > 5)
    n = np.zeros(O[0].shape, np.int64)
    for o in O:
        n += ~o
    y = np.empty_like(X[0])
    # in stripes: little memory
    for r in range(0, y.shape[0], 135):
        z = np.stack([np.where(o[r : r + 135, :, None], 255, x[r : r + 135]).astype(np.uint8) for x, o in zip(X, O)])
        z.sort(axis=0)
        y[r : r + 135] = np.take_along_axis(z, (np.maximum(n[r : r + 135] - 1, 0) // 2)[None, :, :, None], 0)[0]
    return clean_plate(y, (n == 0).astype(np.float32), 4)


def match_colour(img, like, strength=0.7, mask=None, like_mask=None):
    """Gives a picture the mean colour, brightness and contrast of another (Lab), so that two places look like one
    film."""
    a, b = (cv2.cvtColor(z, cv2.COLOR_BGR2LAB).astype(np.float32) for z in (img, like))
    f = lambda z, m: z[(m > 0.5) if m is not None else np.ones(z.shape[:2], bool)]
    p, q = f(a, mask), f(b, like_mask)
    g = np.clip(q.std(0) / np.maximum(p.std(0), 1), 0.6, 1.7)
    return cv2.cvtColor(
        np.clip(a * (1 - strength) + ((a - p.mean(0)) * g + q.mean(0)) * strength, 0, 255).astype(np.uint8),
        cv2.COLOR_LAB2BGR,
    )


# ------------------------------------------------------------------ title
def letters(
    text,
    px,
    font=ANTON,
    top=(255, 255, 255),
    low=(200, 170, 255),
    deep=0.075,
    bevel=0.035,
    light=(-0.45, -0.8),
    gap=0.02,
    words=None,
):
    """Every letter as a thick, lit body: a list of dicts {rgba (premultiplied, linear), x, w} on one common ground
    line. px: height of the capitals. top, low: colours of the face from above to below, BGR 8 bit. deep:
    thickness, bevel: round edge, both in parts of px.
    TELUGU: a whole word is one body, because its letters may never be parted. It is drawn with the Telugu font,
    English words beside it with `font`; this happens by itself. words=True does it for English too: then rise()
    lets word after word grow."""
    from PIL import Image, ImageDraw, ImageFont

    te = lambda s: any('\u0c00' <= c <= '\u0c7f' for c in s)
    words = te(text) if words is None else words
    Q = 2
    pad = int(px * (0.62 if te(text) else 0.22))
    h = px + 2 * pad
    L = []
    x = 0.0
    F = {}

    # the font in the size in which its capitals (Telugu: the round letter MA) are px high
    def fnt(tel):
        if tel not in F:
            f, probe, high = (TELUGU, '\u0c2e', 0.9) if tel else (font, 'H', 1.0)
            a = ImageFont.truetype(f, 200)
            b = a.getbbox(probe, anchor='ls')
            F[tel] = ImageFont.truetype(f, max(8, round(200 * px * high * Q / -b[1])))
        return F[tel]

    def body(s, tel):
        ft = fnt(tel)
        l, _, r, _ = ft.getbbox(s, anchor='ls')
        w = math.ceil((r - l) / Q) + 2 * pad
        im = Image.new('L', (w * Q, h * Q), 0)
        ImageDraw.Draw(im).text((pad * Q - l, (pad + px) * Q), s, font=ft, fill=255, anchor='ls')
        m = cv2.resize(np.asarray(im), (w, h), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
        y = np.clip((np.arange(h, dtype=np.float32) - pad) / px, 0, 1)[:, None, None]
        face = lin(np.uint8([[top]])) * (1 - y) + lin(np.uint8([[low]])) * y
        bv = max(1.5, px * bevel)
        d = cv2.distanceTransform((m > 0.5).astype(np.uint8), cv2.DIST_L2, 5)
        hgt = cv2.GaussianBlur(
            np.sqrt(np.clip(1 - (1 - np.clip(d / bv, 0, 1)) ** 2, 0, 1)) * bv, (0, 0), max(0.8, bv * 0.22)
        )
        gx, gy = cv2.Sobel(hgt, cv2.CV_32F, 1, 0, scale=0.125), cv2.Sobel(hgt, cv2.CV_32F, 0, 1, scale=0.125)
        nz = 1 / np.sqrt(gx * gx + gy * gy + 1)
        lx, ly = light
        lz = math.sqrt(max(0.05, 1 - lx * lx - ly * ly))
        sh = np.clip((-gx * nz * lx - gy * nz * ly + nz * lz) / lz, 0.25, 2.3)[..., None]
        n = max(1, round(px * deep))
        side = np.zeros((h, w), np.float32)
        sc = np.zeros((h, w, 3), np.float32)
        base = lin(np.uint8([[low]])) * 0.5 + lin(np.uint8([[top]])) * 0.08
        for k in range(n, 0, -1):
            s2 = cv2.warpAffine(m, np.float32([[1, 0, k * 0.42], [0, 1, k * 0.8]]), (w, h))
            q = 0.16 + 0.34 * (1 - k / n)
            sc = sc * (1 - s2[..., None]) + base * q * s2[..., None]
            side = side + s2 * (1 - side)
        return (
            np.dstack([np.clip(face * sh, 0, 1.4) * m[..., None] + sc * (1 - m[..., None]), m + side * (1 - m)]).astype(
                np.float32
            ),
            w,
        )

    if words:
        for s in text.split(' '):
            for u in re.findall('[\u0c00-\u0c7f\u200c\u200d]+|[^\u0c00-\u0c7f\u200c\u200d]+', s):
                tel = te(u)
                rgba, w = body(u, tel)
                L.append({'rgba': rgba, 'x': x - pad, 'w': w, 'pad': pad, 'px': px, 'c': u})
                x += fnt(tel).getlength(u) / Q + (gap * px if u != s else 0)
            x += 0.24 * px
        x -= 0.24 * px
    else:
        ft = fnt(False)
        for i, c in enumerate(text):
            adv = ft.getlength(text[: i + 1]) / Q - ft.getlength(text[:i]) / Q
            if c.strip():
                rgba, w = body(c, False)
                L.append({'rgba': rgba, 'x': x - pad, 'w': w, 'pad': pad, 'px': px, 'c': c})
            x += adv + gap * px
        x -= gap * px
    if L:
        L[0]['width'] = x
    return L


def rise(L, f, start=0, each=1.5, dur=16, over=0.18, low0=0.28, order=None, k=1.0):
    """The title at picture f: the letters grow out of their ground line one after another (each: pictures between
    two, dur: pictures of one), go `over` too high and settle. Returns a premultiplied BGRA layer; its ground line
    is at y = title_line(L, over), its first letter begins at x = title_pad(L). order: list with the turn of every
    letter."""
    pad, px = L[0]['pad'], L[0]['px']
    top = pad + int(px * (over + 0.05))
    w, h = int(math.ceil(L[0]['width'])) + 2 * pad + 4, px + pad + top
    C = np.zeros((h, w, 4), np.float32)
    for i, l in enumerate(L):
        s = start + (order[i] if order else i) * each
        t = unit(f, s, s + dur)
        if f < s:
            continue
        hgt = lambda t: (
            low0 + (1 + over - low0) * ease(t / 0.62, 'out') if t < 0.62 else 1 + over * (1 - ease((t - 0.62) / 0.38))
        )
        r = l['rgba']
        q = 0
        n = 1 if t in (0, 1) else 5
        for u in range(n):
            y = hgt(unit(f + ((u + 0.5) / n - 0.5) * 0.5, s, s + dur))
            x0 = l['x'] + pad
            g = pad + px
            q = (
                q
                + cv2.warpAffine(r, np.float32([[1, 0, x0], [0, y, top + px - g * y]]), (w, h), flags=cv2.INTER_LINEAR)
                / n
            )
        C = over_(C, q * min(1.0, (f - s + 1) / 2) * k)
    return C


def over_(a, b):
    """Layer b over layer a, both premultiplied."""
    return a * (1 - b[..., 3:4]) + b


def title_line(L, over=0.18):
    """Y of the ground line in the layer of rise() (the same `over`): to put the foot of the letters at Y: place(t,
    size, x, Y - k * title_line(L), k)"""
    return L[0]['pad'] + int(L[0]['px'] * (over + 0.05)) + L[0]['px']


def title_pad(L):
    return L[0]['pad']


# for reading.py: the small lines that are there, and where place() has put one on the screen since the last clear
LINES, SEEN = {}, []


def is_line(layer):
    """(a weak reference, the text) when `layer` is one of small(), else None. A layer that is gone leaves its number to others."""
    known = LINES.get(id(layer))
    return known if known and known[0]() is layer else None


def place(layer, size, x, y, s=1.0, turn=0.0):
    """A layer onto an empty screen: its top left corner at x, y (sub-pixel), scaled by s."""
    line = is_line(layer)
    if line and size[0] >= W:
        SEEN.append((line[1], layer, float(x), float(y), float(s), float(turn)))
    a = s * complex(math.cos(math.radians(turn)), math.sin(math.radians(turn)))
    m, k = _mip(layer, s)
    return np.clip(
        _warp(m, a * k, complex(x, y) + a * (k - 1) / 2, size, cv2.INTER_LINEAR, cv2.BORDER_CONSTANT), 0, None
    )


def title_behind(pic, title, matte, clean, light=0.55, tint=0.22, shadow=(12, 20, 16, 0.5), wrap=(9, 0.3), k=1.0):
    """A title that stands BEHIND the figure and in front of the wall. pic, clean: linear pictures of the same camera
    (Piece.at), title: a layer of the size of the screen (place), matte: the alpha of the figure.
    light: how much the light of the wall lies on the letters, tint: how much of its colour, shadow: (dx, dy,
    softness px, darkness) on the wall, wrap: (px, strength) of the light that the letters throw on the edge of the
    hair. Where no title is, the picture stays untouched to the bit."""
    I, B, a = pic, clean, np.clip(matte, 0, 1)[..., None]
    T = title * k
    ta = T[..., 3:4]
    m = float(ta.sum())
    if m < 1:
        return I
    soft = G(B, 70)
    lum = soft @ np.float32([0.0722, 0.7152, 0.2126])
    w = ta[..., 0]
    mean = max(float((lum * w).sum() / m), 1e-4)
    fall = np.clip(lum / mean, 0.35, 1.9)[..., None]
    col = (soft * w[..., None]).sum((0, 1)) / m
    col = col / max(float(col.max()), 1e-4)
    c = (
        T[..., :3]
        * (1 - light + light * fall)
        * (1 - tint + tint * (col * 1.0 + soft / np.maximum(soft.max(2, keepdims=True), 1e-4)) / 2)
    )
    dx, dy, sg, dk = shadow
    sh = G(cv2.warpAffine(w, np.float32([[1, 0, dx], [0, 1, dy]]), (w.shape[1], w.shape[0])), sg)[..., None] * dk
    S = B * (1 - sh) * (1 - ta) + c
    out = I + (1 - a) * (S - B)
    if wrap and wrap[1]:
        e = a * G((1 - a)[..., 0], wrap[0])[..., None]
        out = out + e * G(c, wrap[0]) * wrap[1]
    return np.clip(out, 0, None)


def pool(cx, cy, rx, ry, colour, k, top=None, size=(W, H)):
    """A soft pool of coloured light for the layers over the whole screen (front, behind): light without cover, it only makes
    brighter what lies under it. colour: linear BGR, top: (y at which it begins, y at which it is whole), so that the light of
    the story falls on the presenter's room and not a second time on the story."""
    y, x = np.mgrid[0 : size[1] : 8, 0 : size[0] : 8].astype(np.float32)
    a = np.exp(-(((x - cx) / rx) ** 2) - ((y - cy) / ry) ** 2) * k
    if top:
        a = a * np.clip((y - top[0]) / max(1, top[1] - top[0]), 0, 1)
    a = cv2.resize(a.astype(np.float32), size, interpolation=cv2.INTER_LINEAR)
    return np.dstack([a * c for c in colour] + [np.zeros_like(a)]).astype(np.float32)


def mist(layer, k, seed=3, scale=130, drift=(0, -40)):
    """A layer that goes away as mist: k 0 = whole, 1 = gone (a title needs 16 pictures). Its edge dissolves in
    clouds, it gets softer and rises a little."""
    if k <= 0:
        return layer
    h, w = layer.shape[:2]
    r = np.random.default_rng(seed)
    n = 0
    for j, s in enumerate((scale * 2, scale, scale / 2)):
        z = r.random((int(h / s) + 3, int(w / s) + 3)).astype(np.float32)
        n = n + cv2.resize(z, (w, h), interpolation=cv2.INTER_CUBIC) * 0.5**j
    n = (n - n.min()) / (n.max() - n.min())
    e = np.clip((n - (k * 1.7 - 0.7)) / 0.7, 0, 1)
    e = e * e * (3 - 2 * e)
    y = place(G(layer, 1 + 16 * k), (w, h), drift[0] * k, drift[1] * k)
    return y * (e * (1 - k * 0.55))[..., None]


# ------------------------------------------------------------------ light, flash, whip
def light_up(x, mask, k, gain=2.1, tint=None, lift=0.3, spill=0.5, reach=60):
    """One part of the picture lights up. k 0..1: on in 1 picture, 4 to 8 pictures long, off in 1. x linear, mask 0..1
    with a soft edge of 2 to 3 px.
    gain: its own brightness grows. lift: light that is ADDED in the colour tint (BGR 0..1, a pale kind of the
    part's own colour), 0.2 to 0.6; only this works on dark things. Its texture stays.
    spill: light that falls on what is around it, 60 percent at 20 px, 40 at 40, 24 at 80, 9 at 140. reach: how
    far."""
    if k <= 0:
        return x
    x = lin(x)
    m = mask[..., None]
    t = np.float32(tint if tint is not None else (1, 1, 1))
    l = x @ np.float32([0.0722, 0.7152, 0.2126])
    mean = max(float((l * mask).sum() / max(float(mask.sum()), 1e-3)), 1e-4)
    tex = np.clip(l / mean, 0.25, 2.2)[..., None] ** 0.6
    lit = x * (1 + (gain * t - 1) * k * m)
    lit = 1 - (1 - np.minimum(lit, 1)) * (1 - np.clip(lift * t * tex, 0, 0.95) * k * m) + np.maximum(lit - 1, 0)
    add = np.clip((lit - x) * m, 0, 2)
    glow = G(add, reach) * 0.6 + G(add, reach / 4) * 0.5
    return lit + glow * spill * k * (1 - m) * (0.25 + 0.75 * np.clip(x * 4, 0, 1))


def flash(x, k, gain=3.2, smear_y=60):
    """A white flash: the picture is OVEREXPOSED (bright parts burn out, dark ones keep their colour), it is no white
    sheet. k 1 at the landing, then x 0.6 with every picture (flash_k). Once in a film, and only when something
    lands."""
    if k <= 0.01:
        return x
    y = lin(x)
    y = smear(y, 0, smear_y * k) if smear_y * k > 2 else y
    b = np.clip(y - 0.35, 0, None)
    return y * (1 + gain * k) + G(b, 40) * 0.8 * k + 0.012 * k


def flash_k(f, at):
    """The strength of flash() at picture f when the landing is at `at`."""
    return 0.0 if f < at else 0.6 ** (f - at)


def shake(f, at, amp=(0, 90), fade=0.45, turn=2.6):
    """What is left of the movement after a hard landing: (x, y) px that swing and die in about 6 pictures."""
    if f < at:
        return 0.0, 0.0
    d = f - at
    q = fade**d * math.cos(d * turn)
    return amp[0] * q, amp[1] * q


def whip(
    a, b, f, n, cam_a, cam_b, way=(1.0, -0.5), dist=1.35, size=(W, H), shutter=0.95, grow=0.1, peak=0.6, power=3.0
):
    """A whip from picture a to picture b, picture f of 0..n-1; n = 14 to 18, 10 are enough inside a cut. way: where
    the camera goes (x to the right, y down), dist: how many screens. Both go the same way at the same speed; they
    change places where the blur is greatest. Linear light out; add flash() and shake() at the landing."""
    E = lambda t: ease(t / (n - 1), 'bell', peak, power)
    l = math.hypot(*way)
    ux, uy = way[0] / l * size[0] * dist, way[1] / l * size[0] * dist

    def A(t):
        e = E(t)
        c = cam_a
        s = c[2] * (1 + grow * e)
        return (c[0] + ux * e / s, c[1] + uy * e / s, s, 0.0)

    def Bm(t):
        e = E(t)
        c = cam_b
        s = c[2] * (1 - grow * (1 - e) * 0.5)
        return (c[0] - ux * (1 - e) / s, c[1] - uy * (1 - e) / s, s, 0.0)

    m = unit(E(f), 0.38, 0.62)
    m = m * m * (3 - 2 * m)
    if m <= 0:
        return camera(a, A, f, size, shutter)
    if m >= 1:
        return camera(b, Bm, f, size, shutter)
    return camera(a, A, f, size, shutter) * (1 - m) + camera(b, Bm, f, size, shutter) * m


# ------------------------------------------------------------------ depth
def depth_move(pic, matte, clean, at, f, ref=0, near=1.8, size=(W, H), shutter=0.5, shade=0.0, behind=None):
    """A still photograph that moves in depth: the ground goes with the camera at(f), the figure `near` times as far,
    measured from picture ref. behind: a layer (screen size) between ground and figure, for a title. shade: soft
    shadow of the figure on the ground."""
    r = at(ref)

    def q(t):
        c = at(t)
        return (
            r[0] + (c[0] - r[0]) * near,
            r[1] + (c[1] - r[1]) * near,
            r[2] * (c[2] / r[2]) ** near,
            (c[3] if len(c) > 3 else 0) * 1.0,
        )

    g = camera(clean, at, f, size, shutter)
    fig = camera(cut(pic, matte, clean), q, f, size, shutter, cv2.BORDER_CONSTANT)
    if shade:
        g = g * (1 - shade * G(cv2.warpAffine(fig[..., 3], np.float32([[1, 0, 18], [0, 1, 26]]), size), 26)[..., None])
    if behind is not None:
        g = over(g, behind)
    return over(g, fig)


def round_hole(shape, cx, cy, rx, ry=None, square=2.0, soft=1.5):
    """A round hole (square 2) or one a little squarer than round (2.4) as a mask of the shape of a picture."""
    h, w = shape[:2]
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    ry = ry or rx
    d = (np.abs((x - cx) / rx) ** square + np.abs((y - cy) / ry) ** square) ** (1 / square)
    return np.clip((1 - d) * min(rx, ry) / soft + 0.5, 0, 1)


def zoom_through(
    a,
    b,
    hole,
    f,
    n,
    size=(W, H),
    start=None,
    goal=None,
    peak=0.6,
    power=2.4,
    ratio=3.5,
    fill=1.12,
    soft=(1.5, 26),
    lens=12,
    wall=0.10,
    dark=0.6,
    shutter=0.6,
    creep=0.004,
    a_extra=None,
):
    """The camera flies through a hole of picture a into picture b; picture f of 0..n-1, n = 30 to 36.
    a, b: 8-bit pictures. hole: mask in the px of a (round_hole, a matte, a drawn shape; 1 = hole). start: camera
    on a at f = 0 (cover), goal: camera on b at the end (cover); after it go on with the same `creep`, the growth
    of a picture.
    The speed is a bell with its peak at `peak`. ratio: the near edge grows this many times faster than the place
    behind (3 to 4.6). soft: softness of the edge in px at the beginning and at the lens. lens: lens blur of the
    near picture there. wall: thickness of the wall that is seen in the hole (an arch .12 to .2, a thin lid .03),
    dark: how dark it is. a_extra: function f -> a layer that lies on a, in px of the screen (a lid that lifts)."""
    h, w = a.shape[:2]
    hole = hole.astype(np.float32)
    hs = cv2.resize(hole, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
    d = cv2.distanceTransform(
        cv2.copyMakeBorder((hs > 0.5).astype(np.uint8), 1, 1, 1, 1, cv2.BORDER_CONSTANT), cv2.DIST_L2, 5
    )[1:-1, 1:-1]
    iy, ix = np.unravel_index(int(np.argmax(cv2.GaussianBlur(d, (0, 0), 3))), d.shape)
    hx, hy, r = ix * 4 + 2.0, iy * 4 + 2.0, float(d.max()) * 4
    start = start or cover(a, size)
    goal = goal or cover(b, size)
    s0 = start[2]
    s1 = max(s0 * 1.6, math.hypot(*size) / 2 * fill / r)
    mid = complex(size[0] / 2, size[1] / 2)
    p0 = mid + s0 * complex(hx - start[0], hy - start[1])
    g = math.log(s1 / s0)
    E = lambda t: ease(t / (n - 1), 'bell', peak, power) + min(0.0, 0.0)

    def pos(t):
        e = ease(min(1.0, E(t) * 1.5))
        return p0 + (mid - p0) * e

    def A(t):
        s = s0 * math.exp(g * E(t)) * math.exp(0.004 * min(t, n))
        c = complex(hx, hy) + (mid - pos(t)) / s
        return (c.real, c.imag, s, 0.0)

    def Wl(t):
        s = s0 * math.exp(g * E(t) * (1 - wall * 0.5)) * math.exp(0.004 * min(t, n)) * (1 - wall)
        c = complex(hx, hy) + (mid - pos(t) * (1 - wall * 0.35) - mid * wall * 0.35) / s
        return (c.real, c.imag, s, 0.0)

    def Bc(t):
        s = goal[2] * math.exp(-g / ratio * (1 - E(t))) * math.exp(creep * (t - n + 1))
        c = complex(goal[0], goal[1]) + (mid - pos(t)) / s
        return (c.real, c.imag, s, 0.0)

    e = E(f)
    near = np.dstack([lin(a) * (1 - hole[..., None]), 1 - hole]).astype(np.float32)
    N = camera(near, A, f, size, shutter, cv2.BORDER_REPLICATE)
    m = 1 - np.clip(N[..., 3], 0, 1)
    m2 = np.clip(camera(hole, Wl, f, size, shutter, cv2.BORDER_REPLICATE), 0, 1) * m if wall else m
    z = e**1.5
    sg = soft[0] + (soft[1] - soft[0]) * z
    N = defocus(N, lens * z)
    m = 1 - np.clip(N[..., 3], 0, 1) if lens * z > 0.7 else m
    m, m2 = G(m, sg * 0.6), G(m2, sg)
    m2 = np.minimum(m2, m)
    far = camera(b, Bc, f, size, shutter)
    edge = G(N, 40 + 60 * z)
    col = edge[..., :3] / np.maximum(edge[..., 3:4], 0.05)
    sh = 1 - dark * 0.55 * np.clip(G(m, 18 + 70 * z) * 1.6, 0, 1)[..., None]
    near_ = N[..., :3] / np.maximum(N[..., 3:4], 0.02) * sh
    w_ = col * (1 - dark) * (0.7 + 0.3 * G(m2, 20 + 40 * z)[..., None])
    q, q2 = m[..., None], m2[..., None]
    out = near_ * (1 - q) + w_ * (q - q2) + far * q2
    if a_extra is not None:
        out = over(out, a_extra(f))
    return out


# ------------------------------------------------------------------ small lines, name straps, pages, alarm light
# how high the Telugu letter MA stands in a small line, in heights of the capitals: smaller, and Telugu cannot be
# read beside English on a phone
SMALL_TE = 1.28


def small(text, px, colour=(255, 255, 255), font=ARCHIVO, shadow=0.75):
    """A small flat line (a note under a title) as a premultiplied layer with a soft dark shadow; Telugu words are
    drawn with the Telugu font. px: height of the capitals. Gives (layer, x0, y0): with put(x, layer, X - x0, Y -
    y0) the text begins at X and its ground line is Y."""
    from PIL import Image, ImageDraw, ImageFont

    Q = 2
    pad = int(px * 1.1) + 6
    parts = re.findall('[\u0c00-\u0c7f\u200c\u200d]+|[^\u0c00-\u0c7f\u200c\u200d]+', text)
    F = {}

    def fnt(tel):
        if tel not in F:
            f, probe, high = (TELUGU, '\u0c2e', SMALL_TE) if tel else (font, 'H', 1.0)
            a = ImageFont.truetype(f, 200)
            F[tel] = ImageFont.truetype(f, max(8, round(200 * px * high * Q / -a.getbbox(probe, anchor='ls')[1])))
        return F[tel]

    tel = lambda s: '\u0c00' <= s[0] <= '\u0c7f'
    wide = sum(fnt(tel(s)).getlength(s) for s in parts) / Q
    w, h = math.ceil(wide) + 2 * pad, int(px * 1.9) + 2 * pad
    im = Image.new('L', (w * Q, h * Q), 0)
    d = ImageDraw.Draw(im)
    x = pad * Q
    y = (pad + int(px * 1.25)) * Q
    for s in parts:
        d.text((x, y), s, font=fnt(tel(s)), fill=255, anchor='ls')
        x += fnt(tel(s)).getlength(s)
    m = cv2.resize(np.asarray(im), (w, h), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    sh = np.clip(cv2.GaussianBlur(m, (0, 0), max(2.0, px * 0.16)) * 1.5, 0, 1) * shadow
    sh = cv2.warpAffine(sh, np.float32([[1, 0, px * 0.04], [0, 1, px * 0.08]]), (w, h))
    c = lin(np.uint8([[colour]])).reshape(1, 1, 3)
    L = np.dstack([c * m[..., None], m + sh * (1 - m)]).astype(np.float32)
    LINES[id(L)] = (weakref.ref(L), text)  # so that reading.py can say how long it stands
    return L, pad, pad + int(px * 1.25)


def small_width(text, px, font=ARCHIVO):
    return small(text, px, font=font)[0].shape[1] - 2 * (int(px * 1.1) + 6)


def strap(name, what, px=27, blue=(214, 92, 20)):
    """The name strap of a real person, as on television: the name in dark letters on a white bar, what he or she is
    in white on a blue one under it. It lies on the shoulder or beside the neck and SAYS WHO THIS IS. Never put a
    bare name under the big words of a title: there it reads like the signature under a quote.
    Gives (layer, x0, y0): put(x, layer, X - x0, Y - y0) puts its left upper corner at X, Y. Its width is
    layer.shape[1] - 2 * x0."""
    A, ax, ay = small(name, px, (52, 22, 10), shadow=0)
    B, bx, by = small(what, px * 0.72, (255, 255, 255), shadow=0)
    wa, wb = A.shape[1] - 2 * ax, B.shape[1] - 2 * bx
    m = 16
    e = round(px * 0.5)
    ha, hb = round(px * 1.86), round(px * 1.62)
    w = wa + 2 * e
    wB = min(w, wb + 2 * e)
    W, H = w + 2 * m, ha + hb + 2 * m
    Q = 4

    def bar(x0, y0, x1, y1, r):
        z = np.zeros((H * Q, W * Q), np.uint8)
        a, b, c, d, k = (int(v * Q) for v in (x0, y0, x1, y1, r))
        cv2.rectangle(z, (a + k, b), (c - k, d), 255, -1)
        cv2.rectangle(z, (a, b + k), (c, d - k), 255, -1)
        for q in ((a + k, b + k), (c - k, b + k), (a + k, d - k), (c - k, d - k)):
            cv2.circle(z, q, k, 255, -1)
        return cv2.resize(z, (W, H), interpolation=cv2.INTER_AREA).astype(np.float32) / 255

    b1, b2 = bar(m, m, m + w, m + ha, 5), bar(m, m + ha - 3, m + wB, m + ha + hb, 5)
    sh = np.clip(cv2.GaussianBlur(np.maximum(b1, b2), (0, 0), 6) * 1.1, 0, 1) * 0.5
    L = np.dstack([np.zeros((H, W, 3), np.float32), sh]).astype(np.float32)
    for k, c in ((b2, blue), (b1, (250, 250, 250))):
        L = over_(L, np.dstack([lin(np.uint8([[c]])).reshape(1, 1, 3) * k[..., None], k]).astype(np.float32))
    L = over_(L, place(A, (W, H), m + e - ax, m + round((ha + px) / 2) - ay))
    L = over_(L, place(B, (W, H), m + e - bx, m + ha + round((hb + px * 0.72) / 2) - 2 - by))
    return L, m, m


def put(x, layer, X, Y, k=1.0, s=1.0):
    """A premultiplied layer onto the linear picture x, its top left corner at X, Y (sub-pixel). k: strength 0..1
    (fade), s: scale."""
    return over(x, place(layer, (x.shape[1], x.shape[0]), X, Y, s) * np.float32(k)) if k > 0 else x


def lit_words(page, boxes, k, colour=(60, 214, 255), dim=0.42):
    """The light of the voice on a real page, linear in and out: the page gets darker (dim 0 = not at all), a marker
    of `colour` (BGR 8 bit) runs over the boxes one after another. boxes: [(x, y, w, h), ...] in px of the page,
    one for each word or line in the order of the voice. k: a list of the same length, 0..1 = how far the marker
    has run over each (path, unit). The letters stay the real ones, dark on yellow."""
    h, w = page.shape[:2]
    m = np.zeros((h, w), np.float32)
    for (a, b, c, d), q in zip(boxes, k):
        if q > 0:
            x1 = a + c * min(q, 1)
            cv2.rectangle(m, (int(a), int(b)), (int(round(x1)), int(b + d)), 1.0, -1)
    m = cv2.GaussianBlur(m, (0, 0), 1.6)
    on = max([0] + [min(q * 3, 1) for q in k])
    M = m[..., None]
    c = lin(np.uint8([[colour]])).reshape(1, 1, 3)
    halo = cv2.GaussianBlur(cv2.resize(m, (max(2, w // 4), max(2, h // 4)), interpolation=cv2.INTER_AREA), (0, 0), 7)
    halo = cv2.resize(halo, (w, h))[..., None]
    return np.clip(
        page * (1 - dim * on * (1 - M)) * (1 - M) + page * c * 1.15 * M + c * 0.10 * halo * (1 - M) * on, 0, 1.4
    )


def sheet3d(
    page, size, cx, cy, wide, rx=0.0, ry=0.0, rz=0.0, lens=1.6, thick=6, shadow=0.55, light=(-0.3, -0.7), border=0
):
    """A real page, post or photograph as a stiff sheet in the room. page: linear BGR. Its middle stands at cx, cy,
    its width is `wide` px when it looks straight at us. rx, ry, rz: degrees (rx > 0: its top leans away, ry > 0:
    its right side goes away). lens: how strong the perspective is (1 strong, 3 weak).
    Gives (layer, H): a premultiplied layer with its edge and a soft shadow on the ground behind it, and the 3 x 3
    matrix from px of the page to px of the screen (cv2.perspectiveTransform puts something on the page). A turned
    sheet gets a little lighter or darker as it turns."""
    h, w = page.shape[:2]
    s = wide / w
    X, Y, Z = (math.radians(a) for a in (rx, ry, rz))
    Rx = np.array([[1, 0, 0], [0, math.cos(X), -math.sin(X)], [0, math.sin(X), math.cos(X)]])
    Ry = np.array([[math.cos(Y), 0, math.sin(Y)], [0, 1, 0], [-math.sin(Y), 0, math.cos(Y)]])
    Rz = np.array([[math.cos(Z), -math.sin(Z), 0], [math.sin(Z), math.cos(Z), 0], [0, 0, 1]])
    R = Rz @ Ry @ Rx
    F = lens * max(size)

    def pr(p, dz=0.0):
        q = R @ np.array([p[0], p[1], dz])
        k = F / (F + q[2])
        return (cx + q[0] * k, cy + q[1] * k)

    c0 = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    q = [(-w * s / 2, -h * s / 2), (w * s / 2, -h * s / 2), (w * s / 2, h * s / 2), (-w * s / 2, h * s / 2)]
    dst = np.float32([pr(p) for p in q])
    H = cv2.getPerspectiveTransform(c0, dst)
    src = page
    k = 1
    while max(np.linalg.norm(dst[1] - dst[0]) / w, np.linalg.norm(dst[2] - dst[1]) / h) * k < 0.5:
        k *= 2
    if k > 1:
        src = cv2.resize(page, (max(2, w // k), max(2, h // k)), interpolation=cv2.INTER_AREA)
    H2 = H @ np.diag([w / src.shape[1], h / src.shape[0], 1.0])
    W_, H_ = size
    img = cv2.warpPerspective(src, H2, size, flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)

    def poly(P, big=2):
        m = np.zeros((H_ * big, W_ * big), np.uint8)
        cv2.fillConvexPoly(m, np.round(np.float32(P) * big * 16).astype(np.int32), 255, cv2.LINE_AA, 4)
        return cv2.resize(m, size, interpolation=cv2.INTER_AREA).astype(np.float32) / 255

    m = poly(dst)
    n = R @ np.array([0, 0, -1.0])
    lx, ly = light
    lz = -math.sqrt(max(0.05, 1 - lx * lx - ly * ly))
    g = float(np.clip(0.62 + 0.55 * (n[0] * lx + n[1] * ly + n[2] * lz), 0.45, 1.25))
    back = np.float32([pr(p, thick * s * 2 + thick) for p in q])
    e = poly(cv2.convexHull(np.vstack([dst, back]))[:, 0]) if thick else m
    sh = cv2.warpAffine(poly(dst), np.float32([[1, 0, 14], [0, 1, 34]]), size)
    sh = G(sh, 26) * shadow
    al = np.maximum(m, e)
    rgb = np.clip(img, 0, 1.4) * g * m[..., None] + 0.16 * g * np.clip(e - m, 0, 1)[..., None]
    A = al + sh * (1 - al)
    return np.dstack([rgb, A]).astype(np.float32), H


def alarm(x, f, start, speed=0.62, k=1.0, centre=(0.5, -0.06), matte=None, colour=(20, 28, 255), dark=0.45):
    """A red rotating alarm light over a linear picture from picture `start` on: the scene darkens, a broad beam
    sweeps through it (one turn in 2 pi / speed pictures), everything it touches glows red; the figure (matte) gets
    the light on its edge. k: strength 0..1."""
    h, w = x.shape[:2]
    t = f - start
    if t < 0 or k <= 0:
        return x
    y, z = np.mgrid[0:h:4, 0:w:4].astype(np.float32)
    ox, oy = centre[0] * w, centre[1] * h
    ang = np.arctan2(y - oy, z - ox)
    r = np.hypot(y - oy, z - ox) / h
    on = min(1, (t + 1) / 3) * k
    b = 0
    for p in (0, math.pi):
        b = b + np.exp(-((np.angle(np.exp(1j * (ang - (t * speed + p)))) / 0.42) ** 2))
    glow = 0.5 + 0.5 * math.cos(2 * (t * speed - math.pi / 2))
    B = cv2.resize((b * np.clip(1.25 - 0.5 * r, 0.25, 1.2)).astype(np.float32), (w, h), interpolation=cv2.INTER_LINEAR)[
        ..., None
    ]
    c = lin(np.uint8([[colour]])).reshape(1, 1, 3)
    L = (0.0722 * x[..., 0] + 0.7152 * x[..., 1] + 0.2126 * x[..., 2])[..., None]
    y2 = x * (1 - dark * on) + (L * 1.5 + 0.06) * c * (B * 1.25 + 0.22 * glow) * on
    if matte is not None:
        rim = np.clip(G(1 - matte, 9) * matte * 2.2, 0, 1)[..., None]
        y2 = y2 + rim * c * (0.25 + 0.75 * B) * 0.8 * on
    return np.clip(y2, 0, 1.4)
