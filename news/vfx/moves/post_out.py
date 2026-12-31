"""post_out.py: the running video draws back into its own real post.

WHAT ONE SEES. A real video fills the screen, we believe that we are in the place. The camera draws back, pale paper
comes in from above and below, and the whole thing was the video in a real post. It goes on running in there; name,
date and words stand round it, on a dark glossy table that mirrors both. On the next word the marker runs over the
post's own words.
HOW MANY PICTURES. `start` (24) the video alone, `n` (38) the flight, 3 rest, then the word; the post stands 36
pictures or more: 98 in all. It needs 65 PICTURES BEFORE ITS WORD.
SPEED. The size goes in the logarithm with the bell .42 / 2.2: fastest 7.4 percent a picture at picture 17 of the
flight, in all to 25 percent of the size (split: 5.2, to 38). Before the flight the camera already creeps back (.22
percent a picture, so nothing turns round), afterwards .05 percent: what is read stands almost still. While it lands it
leans (3 and -7 degrees): the post is a thing on a table, not a card on a slide.
THE FIRST PICTURE DECIDES. Only who believes the place is surprised by the post. Take the brightest and clearest moment
of the video, begin ON it, and let `look` follow the action. Mean light under 40 of 255 = nobody sees anything on a
phone (use `grade`, or another moment).
LIGHT. Paper 55 to 100 percent of 235 (never 255), video 100 to 90; one lamp from the upper left on wall, table and
paper; the light of the running video lies on the wall.
IT NEEDS. The post in which EXACTLY this video stands (page.Post), the WHOLE picture of the video (16:9, not a crop),
only the spoken lines (page.cut_post). An uncut take in its own pictures a second (page.take), long enough for all
pictures (54 of its pictures with page.ramp): it may never stand still. Letters that lie on the video: `near` keeps
them outside until the flight, `line` takes them out as long as the edge would cut them, page.Slow(still=...) keeps
them from shaking.
WHERE. full: wide 1010, top 262 (paper from y 250 to 1154, the caption stands under it on the mirror). split, where it
is strongest: S=T.size, wide=940, top=172 and only head, one line, video (rows until y + h + 14, no date): its foot has
to end above y 990 (in the older split of 1000 px: wide=810, above y 860). An upright video (9:16) in a post was not tried: test the first and the last picture before you draw.
NEVER. With another post than the one that holds this video: a forged source. Not when name and date cannot be read for
a second. Not directly before or after another page. Once in a film, and not together with page_turn.
SOUND. whoosh_in 10 pictures before the fastest picture (start + 7), tag_tick when it stands (start + n), marker on the
word.

    import page, post_out as po
    P = T.cache('post', lambda: page.Post(page.cut_post(pic, rows), field, (1920, 1080)))
    V = T.cache('video', lambda: page.Slow(fx.REAL + '/05-robot-post-video'))
    x = po.post_out(f, P, V.at(page.ramp(f, 22)), start=24, look=lambda t: (1480 - 310 * fx.ease(fx.unit(t, 1, 23)), 0),
                    near=1.1, marks=[((1127, 254, 327, 84), 65, 78)], grade=1.7)

See it: npm run news -- vfx demo post_out
"""

import math

import cv2
import numpy as np

import fx
from page import FULL, lift, mirrored, on_screen, plane, room, shade, sweep, warp


def whole_line(pic, line, H, S):
    """Letters that lie on the video at `line` (x, y, w, h) and would be cut at the edge of the screen while the
    camera flies: they are taken out (thin bright strokes only) until the whole line is inside, then they stand as
    in the real video. H: px of the video -> screen."""
    x, y, w, h = line
    q = on_screen(H, [(x, y), (x + w, y), (x + w, y + h), (x, y + h)])
    air = float(min(q.min(), S[0] - q[:, 0].max(), S[1] - q[:, 1].max()))
    k = 1 - fx.ease(fx.unit(air, 6, 60))
    if k <= 0:
        return pic
    m = 40
    a, b, c, d = max(0, y - m), min(pic.shape[0], y + h + m), max(0, x - m), min(pic.shape[1], x + w + m)
    z = pic[a:b, c:d]
    e = cv2.GaussianBlur(
        cv2.morphologyEx(z, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))), (0, 0), 3.6
    )
    u = np.zeros(z.shape[:2], np.float32)
    cv2.rectangle(u, (x - c, y - a), (x - c + w, y - a + h), 1.0, -1)
    u = cv2.GaussianBlur(u, (0, 0), 7)[..., None] * k
    o = pic.copy()
    o[a:b, c:d] = np.clip(z * (1 - u) + e * u + 0.5, 0, 255)
    return o


def way_out(post, S=FULL, look=None, start=24, n=38, wide=1010, top=262, creep=0.0022, lean=(3.0, -7.0), near=1.0):
    """The camera of post_out: (camera(t), pose(t)). look: the point of the video that stands in the middle at first:
    x, (x, y), or a function of the picture that gives one of them (it follows the action until the flight has
    taken over). near: 1.1 = the first camera stands 10 percent nearer, so that a rim with letters stays outside."""
    x, y, w, h = post.f
    s0 = max(S[0] / w, S[1] / h) * 1.006 * near
    s1 = wide / post.w
    end = (post.w / 2, (S[1] / 2 - top) / s1)
    see = look if callable(look) else (lambda t: look)

    def first(t):
        v = see(t)
        v = v if isinstance(v, (tuple, list)) else (v, None)
        return [
            min(max(m + ((c / 2 if a is None else a) - c / 2) * post.q, o + r / 2 / s0), o + z - r / 2 / s0)
            for a, c, m, o, z, r in zip(v, post.v, post.mid, (x, y), (w, h), S)
        ]

    def E(t):
        return fx.ease(fx.unit(t, start, start + n), 'bell', 0.42, 2.2)

    def cam(t):
        e = E(t)
        s = s0 * (s1 / s0) ** e
        k = (1 / s - 1 / s0) / (1 / s1 - 1 / s0)
        s = s * math.exp(creep * (start - t) * (1 - e)) if t < start + n else s * 1.0005 ** (t - start - n)
        c = first(t)
        return (c[0] + (end[0] - c[0]) * k, c[1] + (end[1] - c[1]) * k, s, 0.0)

    def pose(t):
        e = E(t) ** 1.6
        d = max(0, t - start - n)
        return plane(cam(t), S, (post.w / 2, post.h / 2), (lean[0] * e, lean[1] * e + 0.035 * d))

    return cam, pose


def post_out(
    f,
    post,
    pic,
    S=FULL,
    start=24,
    n=38,
    look=None,
    near=1.0,
    wide=1010,
    top=262,
    marks=(),
    lean=(3.0, -7.0),
    wake=0.55,
    step=0.90,
    dim=0.16,
    mirror=0.46,
    grade=1.0,
    line=None,
):
    """Picture f of the move, linear BGR.
    post: page.Post. pic: the picture of its video at this moment (8 bit, the WHOLE one; it never stops running).
    start: first picture of the flight, n: its length. look, near: the first camera (way_out).
    wide, top: width and upper edge of the post at the end. marks: [(box in px of the post, first picture, last
    picture), ...] for the yellow marker. lean: how it stands at the end. wake: light of the paper at the beginning
    of the flight. step: light of the video at the end. mirror: strength of the table.
    grade: exposure of a dark video (1.6 = its shadows get 1.6 times the light, whites stay). line: (x, y, w, h) of
    letters that lie on the video: never cut at the edge (whole_line)."""
    cam, pose = way_out(post, S, look, start, n, wide, top, lean=lean, near=near)
    e = fx.ease(fx.unit(f, start, start + n), 'bell', 0.42, 2.2)
    pic = pic if line is None else whole_line(pic, line, pose(f) @ post.in_post, S)
    if f < start:
        return np.clip(
            sweep(
                lambda H, size: lift(fx.lin(warp(pic, H @ post.in_post, size, cv2.BORDER_REPLICATE)), grade), pose, f, S
            ),
            0,
            None,
        )
    light = wake + (1 - wake) * e
    m = (post.card * (1 - post.hole))[..., None]
    page = np.dstack([post.marked(f, marks, dim) * m * light, m]).astype(np.float32)
    st = 1 - (1 - step) * e
    hole = np.dstack([post.hole] * 3)

    def draw(H, size):
        k = np.clip(warp(hole, H, size, inter=cv2.INTER_LINEAR), 0, 1)
        L = np.clip(warp(page, H, size), 0, None)
        v = lift(fx.lin(warp(pic, H @ post.in_post, size, cv2.BORDER_REPLICATE)), grade) * st
        L[..., :3] += v * k
        L[..., 3] = np.clip(L[..., 3] + k[..., 0], 0, 1)
        return L

    H = pose(f)
    c = on_screen(H, [(0, post.h), (post.w, post.h), (post.w / 2, post.h / 2)])
    foot = float(c[:2, 1].mean())
    layer = np.clip(sweep(draw, pose, f, S), 0, None)
    # the running video lights the wall a little
    small = (S[0] // 6, S[1] // 6)
    D = np.diag([1 / 6, 1 / 6, 1.0])
    g = fx.lin(warp(pic, D @ H @ post.in_post, small))
    g = cv2.GaussianBlur(g, (0, 0), 24) * 0.30
    x = room(S, foot, (float(c[2, 0]), float(c[2, 1])), g, k=0.6 + 0.4 * e)
    x = shade(x, H, post.w, post.h)
    x = mirrored(x, draw, pose, f, post.h, foot, S, mirror) if foot < S[1] - 30 else x
    return fx.over(x, layer)
