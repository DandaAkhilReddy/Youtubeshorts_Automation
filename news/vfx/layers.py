"""layers.py: what an effect draws over the edge of its own picture, over the whole screen. Not called by hand.

The program of a shot may have, beside picture(f, T), one or both of
  def front(f, T): return z      over everything but the captions: what falls past the presenter, flies past the lens
  def behind(f, T): return z     between the presenter and their room: letters, light, smoke behind their head
      z    1080 x 1920, float32 BGRA, linear, premultiplied (as the library makes its layers), or None: nothing is there.
           Light has no cover (alpha 0, fx.pool): it only makes brighter what lies under it.
Each picture of a layer is one see-through .webp; where nothing is there is none. How strong a layer is over the time says
calm(T) in <shot>_sound.py (film.py, events()): "vfx lay" does that to the finished pictures, nothing is drawn again for it.
"""

import glob
import os
import sys
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import film as films  # noqa: E402
import where  # noqa: E402

try:
    import cv2
    import numpy as np
except ImportError as gone:
    where.again(gone.name)

W, H = films.FULL
SOLID = 0.9  # from this cover on a thing is solid
GONE = 0.03  # a layer as weak as this is not there
MUCH = 0.0025  # and this share of the screen of it can be seen


# ------------------------------------------------------------------ one layer
def layer8(z, name='a layer'):
    """A layer as an 8-bit see-through picture, or None when nothing is seen in it.

    The film kit draws in a browser, which lays pictures over each other in screen values and not in linear light. So a thing
    is stored with exactly its own colour (else its soft edges get a pale rim), and what is brighter than its cover, light,
    becomes a veil of the same brightness."""
    if not isinstance(z, np.ndarray) or z.shape != (H, W, 4) or z.dtype == np.uint8:
        what = (
            f'{z.shape[1]} x {z.shape[0]}, {z.dtype}' if isinstance(z, np.ndarray) and z.ndim > 1 else type(z).__name__
        )
        sys.exit(f'{name} is {what}. A layer is float32 BGRA of {W} x {H}, or None')
    a = np.clip(z[..., 3:4], 0, 1).astype(np.float32)
    thing = np.clip(np.minimum(z[..., :3], a), 0, 1).astype(np.float32)
    light = np.clip(z[..., :3] - thing, 0, 1).astype(np.float32)
    seen = a * cv2.pow(np.clip(thing / np.maximum(a, 1e-4), 0, 1), 1 / 2.2) + cv2.pow(light, 1 / 2.2)
    cover = np.maximum(a, np.clip(seen, 0, 1).max(2, keepdims=True))
    if cover.max() < 2.5 / 255:
        return None
    return (np.dstack([np.clip(seen / np.maximum(cover, 1e-4), 0, 1), cover]) * 255 + 0.5).astype(np.uint8)


def write(path, picture):
    ok, b = cv2.imencode('.webp', picture, [cv2.IMWRITE_WEBP_QUALITY, 90])
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + '.part', 'wb') as f:
        f.write(b.tobytes())
    os.replace(path + '.part', path)


def paint(module, f, times, out):
    """The layers of picture f, into <out>/front and <out>/behind."""
    for name in films.LAYERS:
        draw = getattr(module, name, None)
        z = draw(f, times) if callable(draw) else None
        z = None if z is None else layer8(z, f'{name} of picture {f}')
        path = os.path.join(out, name, f'{f:04d}.webp')
        if z is not None:
            write(path, z)
        elif os.path.exists(path):
            os.remove(path)


# ------------------------------------------------------------------ calm
def strength(keys, f):
    """How strong a layer is at picture f: keys of calm(), or nothing = always 1."""
    return float(np.interp(f, *zip(*keys))) if keys else 1.0


def number(path):
    return int(os.path.basename(path)[:4])


def pictures(folder):
    return sorted(glob.glob(os.path.join(glob.escape(folder), '[0-9]*.webp')))


def soften(folder, keys):
    """calm() done to the pictures in a folder: they become more transparent, or go."""

    def one(path):
        k = strength(keys, number(path))
        if k < GONE:
            os.remove(path)
        elif k < 0.985:
            x = cv2.imread(path, cv2.IMREAD_UNCHANGED)
            x[..., 3] = np.clip(x[..., 3] * k + 0.5, 0, 255).astype(np.uint8)
            write(path, x)

    if keys:
        with ThreadPoolExecutor(3) as pool:
            list(pool.map(one, pictures(folder)))


def half_there(folder, keys):
    """Where does calm() make a SOLID thing half transparent, or take it away while it is on the screen? A stone or a letter
    is there or it is not; only light, dust and smoke may fade. -> [(first picture, last picture, percent of the screen)]
    """

    def solid(path):
        x = cv2.imread(path, cv2.IMREAD_UNCHANGED)
        return number(path), float((x[::4, ::4, 3] > SOLID * 255).mean())

    if not keys:
        return []
    weak = [p for p in pictures(folder) if strength(keys, number(p)) < 0.985]
    with ThreadPoolExecutor(3) as pool:
        bad = [(f, 100 * share) for f, share in pool.map(solid, weak) if share > MUCH]
    runs = []
    for f, share in bad:
        if runs and f - runs[-1][1] <= 2:
            runs[-1] = (runs[-1][0], f, max(runs[-1][2], share))
        else:
            runs.append((f, f, share))
    return runs


def faults(film, shot, lang, times):
    """The sentences about it for a finished piece, for "vfx calm" and "vfx lay"."""
    calm = (films.events(film, shot, times) or {}).get('calm') or {}
    return [
        f'{shot} {lang}: calm() fades "{name}" on the pictures {a} to {b}, and something solid is there (up to {share:.1f} '
        'percent of the screen). A solid thing is there or not, never half: move the numbers in '
        f'{shot}_sound.py, or let the program itself leave it out'
        for name, keys in calm.items()
        for a, b, share in half_there(film.piece(shot, lang, name), keys)
    ]


# ------------------------------------------------------------------ the whole screen, for the eye
# how far a hit throws the whole picture, px, on its own picture and after it (as the kit does it, kit/core/shake.ts)
HIT = ((24, -30), (-20, 22), (15, -15), (-11, 11), (8, -8), (-5, 5), (3, -3), (-2, 2), (1, -1))
DARK = (11, 7, 5)


class Screen:
    """The film's whole screen as the kit will draw it, near enough to judge a shot: the story, the seam, the presenter in their
    room (their real pictures when they are here, else a grey figure), the layers with their calm, the hits, the caption.
    """

    def __init__(self, film, shot, times):
        os.environ.update(film.environment())  # before fx is read: it takes its folders from them
        import fx

        self.times, self.split = times, times.place == 'split'
        self.plan = film.plan(times.lang)
        self.own = os.path.join(film.folder, times.lang)
        self.rooms = os.path.join(film.data, 'public', 'behind')
        # how large the presenter's pictures are, and where their hair begins
        self.k, self.head = (0.74, 1192) if times.upper else (0.86, 1086)
        self.events = films.events(film, shot, times) or {}
        self.fx = fx
        self.kept = {}

    def once(self, name, make):
        if name not in self.kept:
            self.kept[name] = make()
        return self.kept[name]

    def figure(self):
        """The grey figure that stands where the presenter will be."""
        out = np.zeros((H, W, 4), np.uint8)
        x, y, k = W // 2, self.head, self.k
        cv2.ellipse(
            out, (x, y + round(1050 * k)), (round(520 * k), round(560 * k)), 0, 180, 360, (52, 46, 44, 255), -1, 16
        )
        cv2.ellipse(
            out, (x, y + round(250 * k)), (round(165 * k), round(245 * k)), 0, 0, 360, (84, 84, 92, 255), -1, 16
        )
        return out

    def presenter(self, moment, f):
        """Their picture on the screen at picture f of the film."""
        folder = os.path.join(self.own, 'host', str((moment or {}).get('id')))
        files = self.once(folder, lambda: sorted(glob.glob(os.path.join(glob.escape(folder), 'f-*.webp'))))
        if not files:
            return self.once('figure', self.figure)
        note = os.path.join(self.own, 'hostshadow', moment['id'], 'head.json')
        at = self.once(note, lambda: films.read(note) if os.path.exists(note) else {'top': 0.01, 'mid': 0.434})
        x = cv2.imread(files[min(f - moment['from'], len(files) - 1)], cv2.IMREAD_UNCHANGED)
        wide = 1200 * self.k
        x = cv2.resize(x, (round(wide), round(wide * x.shape[0] / x.shape[1])), interpolation=cv2.INTER_AREA)
        left, top = round(W / 2 - at['mid'] * wide), round(self.head - at['top'] * x.shape[0])
        out = np.zeros((H, W, 4), np.uint8)
        a, b, low = max(left, 0), min(left + x.shape[1], W), min(top + x.shape[0], H)
        out[top:low, a:b] = x[: low - top, a - left : b - left]
        return out

    def room(self, moment):
        """Their room from the seam down, dark at its upper edge; without a picture of it a wall with a lamp."""
        top = self.times.seam - (30 if self.times.upper else 40)
        name = (moment or {}).get('room') or 'desk'
        files = sorted(glob.glob(os.path.join(glob.escape(self.rooms), glob.escape(name) + '-split-*.webp')))
        if files:
            x = cv2.imread(files[0])
            k = max(W / x.shape[1], (H - top) / x.shape[0])
            x = cv2.resize(x, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
            a, b = (x.shape[1] - W) // 2, (x.shape[0] - H + top) // 2
            x = x[b : b + H - top, a : a + W].astype(np.float32)
        else:
            y, x = np.mgrid[0 : H - top, 0:W].astype(np.float32)
            lamp = np.exp(-(((x - 190) / 420) ** 2) - ((y - 260) / 380) ** 2)[..., None]
            x = np.float32([44, 38, 34]) + lamp * np.float32([46, 72, 104])
        soft = np.clip(np.arange(H - top) / (84 if self.times.upper else 130), 0, 1)[:, None, None]
        out = np.zeros((H, W, 3), np.float32)
        out[top:] = x * soft
        rest = np.ones((H, 1, 1), np.float32)
        rest[top:] = 1 - soft
        return out, rest

    def stage(self, story, moment):
        """The story in its place and the room under it."""
        if not self.split:
            return story.astype(np.float32)
        if story.shape[0] != 1214:  # the kit shows the older split piece 1.056 times larger
            story = cv2.resize(story, None, fx=1.056, fy=1.056)[:, 30 : 30 + W]
        out = np.full((H, W, 3), DARK, np.float32)
        out[: story.shape[0]] = story
        s = self.times.seam
        way = (s - 120, s - 46, s + 6, s + 50) if self.times.upper else (s - 150, s - 70, s, s + 60)
        dark = np.interp(np.arange(H), way, (0, 0.55, 0.94, 1)).astype(np.float32)[:, None, None]
        out = out * (1 - dark) + np.float32(DARK) * dark
        x, rest = self.once(('room', (moment or {}).get('room')), lambda: self.room(moment))
        return out * rest + x

    def lay(self, under, layer, k=1.0):
        a = layer[..., 3:4].astype(np.float32) * (k / 255)
        return under * (1 - a) + layer[..., :3].astype(np.float32) * a

    def caption(self, x, f):
        card = next((c for c in self.plan.get('cards') or [] if c['from'] <= f < c['to']), None)
        if not card:
            return x
        text = ' '.join(t['text'] for t in card['tokens'])
        line, _, _ = self.once(('line', text), lambda: self.fx.small(text, 54, shadow=1.0))
        y = (1086 if self.times.upper else 984) if self.split else 1300
        top = y - line.shape[0] // 2
        part = self.fx.lin(x[top : top + line.shape[0]])
        layer = self.fx.place(line, (W, line.shape[0]), (W - line.shape[1]) / 2, 0)
        x[top : top + line.shape[0]] = self.fx.out8(self.fx.over(part, layer))
        return x

    def picture(self, f, story, folder):
        """Picture f of the shot, 8 bit. story: what picture() drew. folder: its layer -> where that one's pictures lie."""
        g = self.times.first + f
        moment = next((m for m in self.plan['moments'] if m['from'] <= g < m['to']), None) if self.split else None
        x = self.stage(story, moment)
        for name in ('behind', None, 'front'):
            if name is None:
                x = self.lay(x, self.presenter(moment, g)) if self.split else x
                continue
            path = os.path.join(folder(name), f'{f:04d}.webp')
            k = strength((self.events.get('calm') or {}).get(name), f)
            if k >= GONE and os.path.exists(path):
                x = self.lay(x, cv2.imread(path, cv2.IMREAD_UNCHANGED), k)
        for hit in self.events.get('shakes') or []:
            t = f - hit['picture']
            if 0 <= t < len(HIT):
                dx, dy = (v * hit['k'] for v in HIT[t])
                # a little larger too, so that no edge of the picture is seen
                s = max(1 + 0.036 * hit['k'] * (1 - t / len(HIT)), 1 + 2 * abs(dx) / W, 1 + 2 * abs(dy) / H)
                way = np.float32([[s, 0, (1 - s) * W / 2 + dx], [0, s, (1 - s) * H / 2 + dy]])
                x = cv2.warpAffine(x, way, (W, H), borderMode=cv2.BORDER_REPLICATE)
        return self.caption(np.clip(x + 0.5, 0, 255).astype(np.uint8), g)
