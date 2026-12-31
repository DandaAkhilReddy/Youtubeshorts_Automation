"""word_lies.py: the name of a place lies painted on its REAL ground or water while the aircraft (or the hand) flies
on.

WHAT ONE SEES. A real video flies along a coast. On its word the name lies on the water beside the land, in the slant
of the sea, white like the foam. The camera flies on, the name keeps its place. The waves run through its letters, foam
and rocks stay above it.
HOW MANY PICTURES. It is written in 3 (on-3 to on, from its first letter to its last), complete ON the first picture of
its word. No sliding, no bounce: paint does not jump. Then it stands 36 or more; 60 is good.
HOW STRONG. As white as the whitest real thing of the picture, and in its colour. Cover 92 percent; in the dark valleys
of the waves a quarter less, and there it takes the colour of the water: that makes it foam and not a white plate. The
waves are read from the real picture, so they run through the letters as they run beside them. Its edge follows them by
about 1 px, on a road or a roof less (rough=.3). Letters at least 110 px long along their slanted side, better 200:
under that nobody reads them.
IT NEEDS. A video whose ground can be followed: ground.Ground (2 s, once; for a drone horizon = the real horizon line,
high = any number, only the slant counts). Two points of the foot line on that ground, along a real edge: coast, road,
roof. The land is followed, never the water: waves run.
LOOK AT THE LAST PICTURE. A flight forward moves the word down. Nothing where the captions stand.
NEVER. On a place that is not the named one. On a house or a field when the story speaks about somebody's home: it
would say "this is the house". Not where people or cars cover the ground, unless they have a matte (above=). Not
together with number_stands: one ground trick in a film.
SOUND. One bigline on the word; if the video has its own sea or wind, that is better than any whoosh.

    import ground, word_lies as wl
    G = T.cache('land', lambda: ground.Ground(fx.REAL + '/07-coast-a', key=28, land=[...], horizon=14, lens=1050,
                                              high=100, shrink=2, ransac=1.5))
    x = wl.word_lies(f, G, NAME[T.lang], T.word('island'), (1050, 872), (1680, 712), when=lambda f: .75 * f,
                     look=(1190, 560), above=wl.not_water)

About .3 s a picture on one core. See it: npm run news -- vfx demo word_lies
"""

import functools
import math

import cv2
import numpy as np

import fx
from ground import LUM, SPLIT, aim, screen, warp

step = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


@functools.lru_cache(8)
def flat(text, px=520, font=None):
    """A word as a flat mask, letters px high; Telugu with its own font, always the whole word."""
    from PIL import Image, ImageDraw, ImageFont

    f = font or (fx.TELUGU if any('\u0c00' <= c <= '\u0c7f' for c in text) else fx.ANTON)
    b = ImageFont.truetype(f, 600).getbbox('\u0c2e' if f == fx.TELUGU else 'H', anchor='ls')
    t = ImageFont.truetype(f, round(600 * px / -b[1]))
    l, a, r, d = t.getbbox(text, anchor='ls')
    im = Image.new('L', (r - l + 40, d - a + 40), 0)
    ImageDraw.Draw(im).text((20 - l, 20 - a), text, font=t, fill=255, anchor='ls')
    return np.asarray(im).astype(np.float32) / 255


def not_water(x):
    """above= for the sea: foam, rocks and boats lie above the paint. x: linear picture -> mask 0..1 (water is blue or
    green: it has little red)"""
    y = cv2.GaussianBlur(x, (0, 0), 1.6)
    return cv2.GaussianBlur(step(y[..., 2] / np.maximum(y[..., 0], 0.01), 0.42, 0.80), (0, 0), 1.2)


def lie(x, floor, T, A, turn, wide, cam, size, k=1.0, cover=0.92, see=0.26, rough=1.0, glow=0.35, above=None):
    """The mask T of a word lies painted on the ground of the linear picture x. Gives (picture, its four corners on
    the screen).
    A: (X, Z) = left end of its foot line in metres, turn: degrees, wide: metres. k 0..1: how far it is written,
    from the left to the right. cover: how thick the paint is. see: how much more of the ground comes through in
    the dark valleys. glow: how much lighter the ground is just beside the letters. rough: how much its edge
    follows the ground (water 1, road or roof .3). above: a function linear picture -> mask of what stays above the
    paint."""
    d = np.array([math.cos(math.radians(turn)), math.sin(math.radians(turn))])
    b = np.array([-d[1], d[0]])
    tall = wide * T.shape[0] / T.shape[1]
    A = np.array(A, float)
    q = screen(
        [floor.at(*A), floor.at(*(A + d * wide)), floor.at(*(A + d * wide + b * tall)), floor.at(*(A + b * tall))],
        cam,
        size,
    )
    if k <= 0:
        return x, q
    if k < 1:
        u = np.linspace(0, 1, T.shape[1], dtype=np.float32)[None]
        T = T * np.clip((k * 1.5 - u) / 0.5, 0, 1)
    p = 48
    x0, y0, x1, y1 = (
        max(0, int(q[:, 0].min()) - p),
        max(0, int(q[:, 1].min()) - p),
        min(size[0], int(q[:, 0].max()) + p),
        min(size[1], int(q[:, 1].max()) + p),
    )
    I = x[y0:y1, x0:x1]
    s = max(1.0, T.shape[0] / max(1.0, min(np.linalg.norm(q[3] - q[0]), np.linalg.norm(q[2] - q[1]))))
    t = cv2.GaussianBlur(T, (0, 0), 0.45 * s) if s > 1.2 else T
    a = np.clip(warp(t, q - np.float32([x0, y0]), (x1 - x0, y1 - y0)), 0, 1)
    ab = above(I) if above is not None else np.zeros(I.shape[:2], np.float32)
    free = 1 - ab
    l = I @ LUM
    near = np.maximum(fx.G(l * free, 14) / np.maximum(fx.G(free, 14), 0.03), 0.004)
    on = a > 0.5

    def wave(s):
        """The waves: -1 = a dark valley, 1 = a bright crest, against the ground around them (foam does not count) and
        against their own usual strength."""
        z = cv2.GaussianBlur(l * free, (0, 0), s) / np.maximum(cv2.GaussianBlur(free, (0, 0), s), 0.05) / near - 1
        return np.clip(z / max(float(np.percentile(np.abs(z[on]), 90)) if on.any() else 1.0, 0.10), -1.6, 1.6)

    fine, big = wave(1.1), wave(2.2)
    # the edge follows them
    m = cv2.GaussianBlur(a, (0, 0), 3.0)
    a = (
        step((m - 0.5) * 2.4 + 0.5 + 0.24 * rough * big * np.clip(4 * m * (1 - m), 0, 1), 0.15, 0.85)
        if rough
        else cv2.GaussianBlur(a, (0, 0), 0.8)
    )
    # as white as the whitest real thing, in its colour, with the light of the waves; in their valleys it takes the
    # colour of the water
    L = x[::4, ::4] @ LUM
    w = float(np.percentile(L, 99.3))
    c = x[::4, ::4][L >= w].mean(0)
    c = c / max(float(c.max()), 1e-4)
    hue = (I * (on * free)[..., None]).sum((0, 1))
    hue = (hue / max(float(hue.max()), 1e-6)) ** 0.36
    deep = step(-fine, -0.4, 1.45)[..., None]
    paint = c * min(0.92, w * 0.97) * (1 + 0.07 * fine)[..., None] * (1 - deep + deep * hue)
    # in the valleys of the waves the ground comes through
    al = a * cover * (1 - see * step(-fine, -0.2, 1.4)) * free
    foam = np.clip(fx.G(a, 7) - a * 0.5, 0, 0.5)[..., None] * 2 * (1 - a[..., None])
    y = I * (1 + glow * foam)
    y = y * (1 - al[..., None]) + paint * al[..., None]
    x = x.copy()
    x[y0:y1, x0:x1] = y
    return x, q


def word_lies(
    f,
    ground,
    text,
    on,
    left,
    right,
    when=lambda f: f,
    look=None,
    size=SPLIT,
    zoom=1.0,
    come=3,
    cover=0.92,
    rough=1.0,
    above=None,
    info=None,
):
    """Picture f, linear light.
    ground: ground.Ground. text: the name, in the spelling of the film's language. on: first picture of its word.
    left, right: the two ends of its foot line, px of the key picture, along a real edge. when(f): the moment of
    the video, in its own pictures (never faster than 1).
    look: px of the key picture that stays in the middle of the screen. zoom: 1 = the picture just fills the screen
    (1.006 cuts a pale line off its edge). come: pictures in which it is written. above: what lies above the paint
    (not_water for the sea, or lambda x: a matte). info: a list that gets its four corners on the screen: ask
    number_stands.margins(info, size) for the first and the last picture."""
    pic, _, fl = ground.at(when(f))
    c = aim(fl, look, size, zoom)
    x = fx.lin(fx.view(pic, c, size))
    A, B = fl.ground(*left), fl.ground(*right)
    d = B - A
    x, q = lie(
        x,
        fl,
        flat(text),
        A,
        math.degrees(math.atan2(d[1], d[0])),
        float(np.linalg.norm(d)),
        c,
        size,
        fx.unit(f, on - come, on),
        cover,
        rough=rough,
        above=above,
    )
    info is not None and info.append(q)
    return x
