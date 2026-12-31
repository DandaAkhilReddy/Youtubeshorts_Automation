"""page_turn.py: the real post turns away round its own video, and we stand in the place.

WHAT ONE SEES. The real post stands level and is read, its video runs in it. Then the post turns a quarter turn round
its own video and grows out of the picture. The world in the video does NOT turn: it stays level, comes near and
stands. Behind the post lies the same place from the first picture on, dark and out of focus; when the post is gone it
is sharp and light.
HOW MANY PICTURES. `start` (43): the post is read until 7 pictures before it, then the video in it begins to grow. The
turn takes 15 pictures until no white is left, fastest at number 11 to 12 (12.5 degrees in one picture). The word lies
on start + 12; then the place stands 36 pictures or more: 99 in all. It needs 55 PICTURES BEFORE ITS WORD.
SPEED. Degrees and size of the page picture by picture (TURN, GROW). The world has ONE smooth curve for its size and
for the way of its middle (bell .5 / 1.6 over 18 pictures, fastest 12 percent a picture) and rests when the page stands
at 35 degrees, so a face in it is sharp on every picture. Afterwards .3 percent a picture.
LIGHT. Paper 235, lamp from the upper left; the new place 25 percent too bright, settles with .9 a picture.
IT NEEDS. The post in which EXACTLY this video stands (page.Post, cut to the spoken lines), the whole 16:9 video,
`look` = x of the face in it. Private people beside the face are made soft before: page.Slow(fix=lambda z:
page.soft_heads(z, boxes)).
WHERE. split: S=T.size, wide=940, top=172, only head, line, video (rows until y + h + 14, no date); in the older split of
1000 px wide=830.
NEVER. With a post that shows another video or photograph. Not when its headline could not be read before. Not directly
before or after another page. Once in a film, and not together with post_out.
SOUND. paper_take on start, whoosh start + 5, bigline start + 12.

    import page, page_turn as pt
    x = pt.page_turn(f, P, V.at(f * .78), start=43, look=1040)          # P and V as in post_out.py

See it: npm run news -- vfx demo page_turn
"""

import math

import cv2
import numpy as np

import fx
import page as pg

# degrees of the page, picture by picture
TURN = [0, 0.7, 1.4, 2.2, 3.4, 5.2, 7.2, 9.9, 13.6, 18.5, 25, 35.5, 48, 60, 69, 74, 78.5, 82, 84, 85.5, 86.6, 87.4, 88]
# its size, in parts of the size at rest
GROW = [
    1,
    1.02,
    1.04,
    1.07,
    1.11,
    1.15,
    1.21,
    1.28,
    1.39,
    1.53,
    1.73,
    2.0,
    2.38,
    2.71,
    2.96,
    3.12,
    3.25,
    3.35,
    3.45,
    3.55,
    3.63,
    3.7,
    3.76,
]


def turn_ways(post, S=pg.FULL, look=None, start=43, wide=955, top=190, before=7, n=18, creep=0.003):
    """(camera of the post, camera of the level world, curve 0..1 of the world)"""
    vw, vh = post.v
    look = vw / 2 if look is None else look
    w = post.f[2]
    cov = max(S[0] / vw, S[1] / vh) * 1.004
    q0 = wide / post.w
    z0 = w * q0 / vw * 1.004
    Y0 = top + post.mid[1] * q0
    X0 = post.mid[0] * q0 + (S[0] - wide) / 2 - S[0] / 2
    E = lambda t: fx.ease(fx.unit(t, start - before, start + n - before), 'bell', 0.5, 1.6)
    way = lambda t: (X0 * (1 - E(t)), Y0 + (S[1] / 2 - Y0) * E(t) - S[1] / 2)
    deg = lambda t: float(np.interp(t - start, range(len(TURN)), TURN))
    size = lambda t: q0 * float(np.interp(t - start, range(len(GROW)), GROW)) * 1.0005 ** min(0, t - start + before)

    def page(t):
        s, a = size(t), deg(t)
        c = complex(*post.mid) - complex(*way(t)) / (s * complex(math.cos(math.radians(a)), math.sin(math.radians(a))))
        return (c.real, c.imag, s, a)

    def world(t):
        e = E(t)
        z = z0 * (cov / z0) ** e * 1.0005 ** min(0, t - start + before)
        u = fx.unit(z, z0, cov)
        z = z * math.exp(creep * max(0, t - start - n + before))
        cx = vw / 2 + (look - vw / 2) * u
        m = S[0] / 2 / z
        cx = min(max(cx, m), vw - m) if m <= vw / 2 else vw / 2
        dx, dy = way(t)
        return (cx - dx / z, vh / 2 - dy / z, z, 0.0)

    return page, world, E


def page_turn(
    f,
    post,
    pic,
    S=pg.FULL,
    start=43,
    look=None,
    wide=955,
    top=190,
    before=7,
    open_=(13.2, 15.2),
    behind=0.62,
    soft=20,
    wall=0.16,
    over=0.25,
    grade=1.0,
):
    """Picture f of the move, linear BGR.
    post: page.Post. pic: the picture of its video at this moment (8 bit, the WHOLE one; it runs from picture 0
    on). start: first picture of the turn (the word is start + 12). look: x in the video that stands in the middle
    at the end. before: how many pictures earlier the world begins to come.
    open_: from which picture of the turn to which the place opens completely. behind, soft: light and softness
    (px) of the same place behind the post. over: how much too bright the new place is. grade: exposure of a dark
    video (1.4 = its shadows get 1.4 times the light, whites stay), in the post and after it."""
    page, world, _ = turn_ways(post, S, look, start, wide, top, before)
    t = f - start
    bright = 1 + over * fx.ease(fx.unit(t, 7, 13)) * 0.9 ** max(0, t - 13)
    o = fx.ease(fx.unit(t, *open_))
    mid = (post.w / 2, post.h / 2)
    V = pg.lift(np.clip(fx.camera(pic, world, f, S, 0.5), 0, None), grade)
    if o >= 1:
        return V * bright
    # the same place, dark and out of focus, waits behind the post
    last = lambda u: (lambda c: (c[0], c[1], c[2] * 1.0012 ** (u - start), 0.0))(world(start + 18 - before))
    q = 6
    small = (S[0] // q, S[1] // q)
    c = last(f)
    g = fx.lin(
        fx.view(
            cv2.resize(pic, None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA),
            ((c[0] - 1.5) / 4, (c[1] - 1.5) / 4, c[2] * 4 / q, 0),
            small,
        )
    )
    g = fx.defocus(g, soft / q)
    g = cv2.resize(g, S, interpolation=cv2.INTER_CUBIC)
    G0 = pg.lift(np.clip(g, 0, None), grade) * (behind + (1 - behind) * o)
    H = pg.plane(page(f), S, mid)
    m = post.card * (1 - post.hole)
    P = np.clip(
        fx.camera(np.dstack([post.page * m[..., None], m]).astype(np.float32), page, f, S, 0.5, cv2.BORDER_CONSTANT),
        0,
        None,
    )
    k = np.clip(fx.camera(post.hole, page, f, S, 0.5, cv2.BORDER_CONSTANT), 0, 1)[..., None]
    y, x = np.mgrid[0 : S[1] : 8, 0 : S[0] : 8].astype(np.float32)
    lamp = cv2.resize(np.exp(-(((x - 430) / 800) ** 2) - ((y - 520) / 760) ** 2), S, interpolation=cv2.INTER_LINEAR)[
        ..., None
    ]
    x = G0 + pg.col(0.040, 0.0275, 0.0205) * wall * (0.22 + 0.95 * lamp) * (1 - o)
    x = pg.shade(x, H, post.w, post.h, dark=0.7, k=1 - o)
    x = fx.over(x, P)
    k = np.maximum(k, o)
    return x * (1 - k) + V * bright * k
