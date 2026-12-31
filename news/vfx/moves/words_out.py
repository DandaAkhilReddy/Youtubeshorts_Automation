"""words_out.py: the spoken words step out of the real page.

WHAT ONE SEES. A printed sentence lies before its own page, which stands large, dark and far out of focus behind it. It
turns to us a little. On its word a strip of the page's own paper comes off with exactly this word, bends, grows, goes
a little too far and settles in front. The strip of the word that is spoken now is YELLOW like the marker, the ones
before it are paper again. The next word follows, the last one is the largest. The sentence behind goes soft and dark.
HOW MANY PICTURES. The sentence stands SHARP for 36 pictures, until the first word. Every strip arrives in 18 (full
size after 4, largest at 6 to 7, 12 percent too far, no second swing), yellow in 3, paper again in 8. The last word
needs 24 pictures of rest: 102 in all with words on 36, 53 and 77. It needs 36 PICTURES BEFORE ITS FIRST WORD.
LIGHT AND LENS. Paper 235; a lamp glides over the lines while they are read, the card turns 5 degrees and comes 3
percent nearer in the same time (never a still card), then .05 percent a picture. From the first word on, within 10
pictures, the sentence goes 7 px soft and to 38 percent of its light; the strips stay sharp and light. A small dark
shadow at the edge, a large soft one that goes away as the strip rises.
IT NEEDS. A cut page with ONLY the spoken lines; the boxes of the words in px of that page, exactly to the gaps (a
letter of the neighbour looks like dirt); places so that no letter is ever covered: covered(...) counts it for every
picture and says how much air is left (10 px or more). A dashed line stands only where something is left out, never
between rows that run on in the real page.
FULL. behind=Behind(whole page): the same page as the place, 48 px out of focus. Take a part of it that holds no line
which the film leaves out, and look at one picture with three times the contrast: NO WORD OF IT MAY BE READABLE. SPLIT,
where it is better. S=T.size, centre=(540, 640), wide=940, no `behind` (dark table with mirror: the strips fill the
picture), the year 105 px high with its foot at y 292 (in the older split of 1000 px: centre=(540, 556), wide=860). At most three strips, at most 3 degrees turned, never single
letters (that is a ransom letter). Year and source stand from picture 0.
WHEN. Only when there is NO real picture of the things: a thing that is really seen is stronger than its word.
NEVER. A word that says something else without its neighbour ("not" stays with its word), another order than on the
page, a word that is not on the page, a sentence that somebody only spoke. Not next to another page or post. Once in a
film.
SOUND. paper_take on each word, one bigline 4 pictures after the last one.

    import words_out as wo
    # box in px of the page, first picture of the word, its middle on the screen, size (screen px per page px), turn
    WORDS = [wo.Word((643, 98, 243, 113), T.word('plates'), (300, 566), 1.66, -3.0), ...]
    G = T.cache('page', lambda: wo.Page(cut_page)); B = T.cache('behind', lambda: wo.Behind(whole_page))
    x = wo.words_out(f, G, WORDS, year=layer, behind=B)

See it: npm run news -- vfx demo words_out
"""

import collections
import math

import cv2
import numpy as np

import fx
import page as pg

# how a strip arrives, picture by picture: its size in parts of the last size
UP = [0.33, 0.54, 0.73, 0.94, 1.13, 1.27, 1.35, 1.37, 1.35, 1.31, 1.27, 1.21, 1.17, 1.12, 1.10, 1.06, 1.04, 1.02, 1.0]
Q = 2
Word = collections.namedtuple('Word', 'box on at size turn')


def arrive(t, over=0.12):
    """0 = still on the page, 1 = at its place; from picture 4 on it goes `over` too far, once, and settles until
    picture 18."""
    if t <= 0:
        return 0.0
    v = float(np.interp(t, range(19), UP))
    return v if t < 4 and v <= 1 else 1 + (v - 1) * over / 0.37


class Page:
    """A real cut page, 8 bit. tint: colour of the lamp on the paper (BGR). lit(u): the page when the lamp stands at u
    (0 left, 1 right)."""

    def __init__(s, pic, tint=(0.93, 0.975, 1.0), seed=5):
        s.h, s.w = pic.shape[:2]
        r = np.random.default_rng(seed)
        g = cv2.GaussianBlur(r.standard_normal((s.h, s.w)).astype(np.float32), (0, 0), 1.2)
        g = (
            g / g.std() * 0.008
            + cv2.resize(
                r.standard_normal((s.h // 70 + 2, s.w // 70 + 2)).astype(np.float32),
                (s.w, s.h),
                interpolation=cv2.INTER_CUBIC,
            )
            * 0.008
        )
        s.k = pg.rounded((s.h, s.w), 1, 1, s.w - 2, s.h - 2, 3)
        s.clean = (
            np.clip(fx.lin(pic) * pg.PAPER * pg.col(*tint) * (1 + g[..., None]), 0, None) * s.k[..., None]
        ).astype(np.float32)
        s.pic, s.tint, s.strips = pic, pg.col(*tint), {}

    def lit(s, u):
        y, x = np.mgrid[0 : s.h : 16, 0 : s.w : 16].astype(np.float32)
        l = cv2.resize(
            0.74 + 0.26 * np.exp(-(((x / s.w - u) / 0.62) ** 2) - ((y / s.h - 0.30) / 0.85) ** 2),
            (s.w, s.h),
            interpolation=cv2.INTER_LINEAR,
        )
        return np.dstack([s.clean * l[..., None], s.k]).astype(np.float32)

    def strip(s, box, seed, air=(30, 14), m=70):
        """(layer, its middle, its size): the word on clean paper of the same page, its cut a little uneven. The layer
        has Q = 2 px for every px of the page (its letters stay crisp when they are large); middle and size are
        given in px of the page."""
        if box not in s.strips:
            x, y, w, h = box
            H, W = h + 2 * air[1], w + 2 * air[0]
            c = cv2.resize(s.pic[y : y + h, x : x + w], None, fx=Q, fy=Q, interpolation=cv2.INTER_CUBIC).astype(
                np.float32
            )
            c = np.clip((c + 0.8 * (c - cv2.GaussianBlur(c, (0, 0), 1.7)) - 8) * 1.17, 0, 255)
            r = np.random.default_rng(seed)
            C = np.full(((H + 2 * m) * Q, (W + 2 * m) * Q, 3), 255, np.float32)
            C[(m + air[1]) * Q : (m + air[1] + h) * Q, (m + air[0]) * Q : (m + air[0] + w) * Q] = c
            g = cv2.GaussianBlur(r.standard_normal(C.shape[:2]).astype(np.float32), (0, 0), 1.6)
            C = (C / 255) ** 2.2 * pg.PAPER * s.tint * (1 + (g / g.std() * 0.012)[..., None])
            q = (
                np.float32([[0, 0], [W, 0], [W, H], [0, H]])
                + np.random.default_rng(seed).uniform(-3.5, 3.5, (4, 2)).astype(np.float32)
                + m
            ) * Q
            k = np.zeros(C.shape[:2], np.uint8)
            cv2.fillConvexPoly(k, np.round(q * 16).astype(np.int32), 255, cv2.LINE_AA, 4)
            s.strips[box] = (
                np.dstack([C, k.astype(np.float32) / 255]).astype(np.float32),
                (m + W / 2, m + H / 2),
                (W, H),
            )
        return s.strips[box]


class Behind:
    """The real page itself, large, far out of focus and dark, as the place in which the card lies. pic: the page (8
    bit), focus: the part of it that is seen (0..1 of its width and height; never a line that the film leaves out),
    size: screen px for one of its px, soft: px of the lens blur. NO WORD OF IT MAY BE READABLE, also not on a
    small phone: soft has to be larger than half the height of its small letters."""

    def __init__(
        s, pic, focus=(0.5, 0.36), size=1.6, turn=-2.2, soft=48, colour=(1.75, 1.0, 0.64), light=(0.011, 0.105)
    ):
        s.pic, s.c, s.size, s.turn, s.soft, s.colour, s.light = (
            pic,
            (pic.shape[1] * focus[0], pic.shape[0] * focus[1]),
            size,
            turn,
            soft,
            pg.col(*colour),
            light,
        )

    def at(s, f, S, k=1.0):
        """The page behind the card at picture f; k: its light."""
        q = 6
        x = fx.lin(
            fx.view(
                s.pic,
                (s.c[0], s.c[1] - 0.25 * f, s.size * 1.0009**f / q, s.turn + 0.004 * f),
                (S[0] // q, S[1] // q),
                cv2.BORDER_REPLICATE,
            )
        )
        x = np.clip(fx.G(fx.defocus(x, s.soft / q), 0.8), 0, 1) ** 1.9
        v, u = np.mgrid[0 : S[1] // q, 0 : S[0] // q].astype(np.float32) * q
        lamp = np.exp(-(((u / S[0] - 0.42) / 0.74) ** 2) - ((v / S[1] - 0.36) / 0.36) ** 2)[..., None]
        return cv2.resize(x * s.colour * (s.light[0] + s.light[1] * lamp) * k, S, interpolation=cv2.INTER_CUBIC)


def bent(L, size, mid, bow):
    """A strip that is not quite flat: its ends hang back by `bow` px and take a little less light; L: colour and
    alpha, premultiplied layer out."""
    h, w = L.shape[:2]
    mid, size, bow = (mid[0] * Q, mid[1] * Q), (size[0] * Q, size[1] * Q), bow * Q
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    u = (x - mid[0]) / (size[0] / 2)
    z = cv2.remap(L, x, y - bow * (u * u - 0.35), cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    light = 1.0 - 0.045 * np.clip(u + 0.25, -1.2, 1.4) ** 2 * (1 + bow / 14 / Q)
    return np.dstack([np.clip(z[..., :3], 0, None) * light[..., None], np.ones((h, w), np.float32)]) * np.clip(
        z[..., 3:4], 0, 1
    )


def way(word, page, at, f, S):
    """Matrix of a strip at picture f (px of its layer -> screen), and how high it is above the page (0..1). at(t):
    matrix of the page."""
    t = f - word.on
    b = word.box
    o = pg.on_screen(at(f), [(b[0] + b[2] / 2, b[1] + b[3] / 2)])[0]
    e = fx.ease(fx.unit(t, -1, 7), 'out')
    u = arrive(t + 1)
    q = pg.on_screen(at(f), [(b[0], b[1] + b[3]), (b[0] + b[2], b[1] + b[3])])
    s0 = float(np.linalg.norm(q[1] - q[0])) / b[2]
    s = (s0 + (word.size - s0) * u) * 1.0005 ** max(0, t)
    p = max(0.0, (t + 1) / 3.0)
    peel = p * math.exp(1 - p)
    X, Y = o[0] + (word.at[0] - o[0]) * e, o[1] + (word.at[1] - o[1]) * e
    mid = page.strips[b][1]
    r = math.radians(word.turn * e - (1 - e))
    c = complex(*mid) - complex(X - S[0] / 2, Y - S[1] / 2) / (s * complex(math.cos(r), math.sin(r)))
    return (
        pg.plane(
            (c.real, c.imag, s, math.degrees(r)), S, mid, (4 * (1 - e) - 20 * peel, -4 * (1 - e) + 7 * peel), lens=0.55
        )
        @ np.diag([1 / Q, 1 / Q, 1.0]),
        min(1.0, u),
        peel,
    )


def stand(page, S, centre, wide, lean, first):
    """at(t) -> matrix of the page: it turns to us and comes 3 percent nearer until the first word (never a still
    card), then .05 percent a picture."""
    mid = (page.w / 2, page.h / 2)
    s = wide / page.w

    def at(t):
        e = 1 - fx.ease(fx.unit(t, 0, first + 8), 'out')
        k = 1.0005**t * (1 - 0.03 * e)
        return pg.plane(
            (mid[0] - (centre[0] - S[0] / 2) / s / k, mid[1] - (centre[1] - S[1] / 2) / s / k, s * k, lean[2]),
            S,
            mid,
            (lean[0], lean[1] - 5 * e + 0.02 * t),
        )

    return at


def words_out(
    f,
    page,
    words,
    S=pg.FULL,
    centre=(540, 712),
    wide=960,
    lean=(4.0, -4.5, -1.0),
    year=None,
    behind=None,
    soft=7,
    dark=0.62,
    mirror=0.26,
    reach=430,
    marker=(60, 214, 255),
):
    """Picture f of the move, linear BGR.
    page: Page. words: [Word(box, on, at, size, turn), ...] in the order of the voice. centre, wide, lean: where
    and how the page stands. year: a layer of the size of the screen (year and source) that stands from picture 0
    on. behind: Behind (full: the page itself as the place) or None (split: dark table with mirror). marker: colour
    of the word that is spoken now (BGR): its strip is yellow in 3 pictures and paper again in 8 when the next word
    comes."""
    for i, w in enumerate(words):
        page.strip(w.box, i + 3)
    first = words[0].on
    at = stand(page, S, centre, wide, lean, first)
    H = at(f)
    k = fx.ease(fx.unit(f, first - 1, first + 9))
    c = pg.on_screen(H, [(0, 0), (page.w, 0), (page.w, page.h), (0, page.h)])
    layer = page.lit(0.10 + 0.62 * fx.ease(fx.unit(f, -6, first + 14)))
    draw = lambda M, size: np.clip(pg.warp(layer, M, size), 0, None)
    if behind is not None:
        x = behind.at(f, S, 1 - 0.30 * k)
        x = pg.shade(x, H, page.w, page.h, soft=54, dark=0.72, dx=26, dy=54, k=1 - 0.4 * k)
    else:
        foot = float(c[2:, 1].mean())
        x = pg.room(S, foot, (centre[0], centre[1] - 60), k=1 - 0.45 * k)
        x = pg.shade(x, H, page.w, page.h, k=1 - 0.4 * k)
        x = pg.mirrored(x, draw, at, f, page.h, foot, S, mirror, reach, k=1 - dark * k)
    a, b = max(0, int(c[:, 1].min()) - 40), min(S[1], int(c[:, 1].max()) + 40)
    L = draw(np.array([[1, 0, 0], [0, 1, -a], [0, 0, 1.0]]) @ H, (S[0], b - a))
    L = fx.defocus(L, soft * k)
    L[..., :3] *= 1 - dark * k
    x[a:b] = fx.over(x[a:b], L)
    yellow = fx.lin(np.uint8([[marker]])).reshape(1, 1, 3) * 1.15
    if year is not None:
        x = fx.over(x, year)
    for i, w in enumerate(words):
        if f < w.on:
            continue
        L, m, size = page.strips[w.box]
        q = fx.unit(f, w.on - 1, w.on + 2) * (
            1 - fx.ease(fx.unit(f, words[i + 1].on, words[i + 1].on + 8)) if i + 1 < len(words) else 1
        )
        L = np.dstack([L[..., :3] * (1 - q + q * yellow), L[..., 3]]) if q > 0 else L
        M, up, peel = way(w, page, at, f, S)
        L = bent(L, size, m, 4 + 26 * peel)
        T = np.clip(
            pg.sweep(
                lambda Z, z: pg.warp(L, Z, z, inter=cv2.INTER_CUBIC),
                lambda t: way(w, page, at, max(t, w.on - 0.5), S)[0],
                f,
                S,
                0.22,
            ),
            0,
            None,
        )
        A = np.clip(T[..., 3], 0, 1)
        mv = lambda u, v: cv2.warpAffine(A, np.float32([[1, 0, u], [0, 1, v]]), S)
        sh = 1 - (1 - 0.60 * fx.G(mv(3, 6), 5)[..., None]) * (
            1 - 0.50 * fx.G(mv(8 + 14 * up, 16 + 30 * up), 10 + 16 * up)[..., None]
        )
        e = np.clip(mv(1.2, 3.4) - A, 0, 1)[..., None]
        x = x * (1 - sh)
        x = x * (1 - e) + 0.30 * (1 - q + q * yellow) * e
        T[..., :3] *= 0.97 - (0.20 - 0.10 * q) * peel
        x = fx.over(x, T)
    return x


def covered(page, words, n, S=pg.FULL, step=1, centre=(540, 712), wide=960, lean=(4.0, -4.5, -1.0)):
    """Share of the ink of every strip that a later strip hides, at its worst picture: has to be 0.0 for all; and how
    many px of air are left between a later strip and the letters. Returns [(share, picture, least air in px,
    picture), ...]"""
    at = stand(page, S, centre, wide, lean, words[0].on)
    out = []
    for i, w in enumerate(words):
        page.strip(w.box, i + 3)
    z = (S[0] // 2, S[1] // 2)
    D = np.diag([0.5, 0.5, 1.0])
    edge = []
    for i, w in enumerate(words):
        L, m, size = page.strips[w.box]
        ink = ((L[..., :3].mean(2) < 0.35) & (L[..., 3] > 0.5)).astype(np.float32)
        worst = (0.0, w.on)
        air = (999, w.on)
        for f in range(w.on, n, step):
            a = cv2.warpPerspective(ink, D @ way(w, page, at, f, S)[0], z) > 0.4
            u = np.nonzero(a.any(0))[0]
            edge.append((int(u[0]) * 2, S[0] - int(u[-1]) * 2))
            o = np.zeros_like(a)
            for v in words[i + 1 :]:
                if f >= v.on:
                    o |= cv2.warpPerspective(page.strips[v.box][0][..., 3], D @ way(v, page, at, f, S)[0], z) > 0.4
            q = float((a & o).sum() / max(1, a.sum()))
            worst = max(worst, (q, f))
            air = (
                min(air, (int(cv2.distanceTransform((~o).astype(np.uint8), cv2.DIST_L2, 5)[a].min() * 2), f))
                if o.any()
                else air
            )
        out.append((round(worst[0], 4), worst[1]) + air)
    return out, 'air left and right of the letters at least %d and %d px' % (
        min(e[0] for e in edge),
        min(e[1] for e in edge),
    )
