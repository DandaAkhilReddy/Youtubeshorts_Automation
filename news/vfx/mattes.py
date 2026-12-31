"""mattes.py: cuts the person (or the one thing) out of a real piece, so that letters can stand behind it. Free, on this computer.

  npm run news -- vfx mattes <film> <piece> [...] [--net modnet | rvm] [--edge] [--again]
      <piece>   the id of the piece in material.json, such as 03-robot-a
      --net     modnet, the usual one: people, picture by picture (Apache-2.0; "vfx fetch modnet", or "setup face"). rvm: people in
                a video, with a memory from picture to picture (Robust Video Matting, GPL-3.0; "vfx fetch rvm"). Try it when the
                hair flickers
      --edge    a smooth coloured or pale ground behind the person (curtain, studio wall): the edge is measured again from the
                colours, single hairs come back. Not for a ground full of things
  writes WORK/<workshop>/vfx/<film>/mattes/<piece>/a-0000.png ..., one for every picture, as large as the picture, white = person;
  and look.jpg, some of them before red. In a shot's program: p = fx.Piece('03-robot-a'); p.pic(i), p.matte(i), p.clean(i)

LOOK at look.jpg at once: hair, ears, glasses, a hand near the lens. A net can lose a piece of pale skin before a pale wall: paint
it into the PNG along the real edge. One picture clean.webp in the folder (the place without the person, when the camera stands)
is used instead of a calculated one.

WITHOUT A NET, in the shot's own program:
  ground.dark_figure(picture)     a dark figure before a pale wall
  fx.median_plate(row, mattes)    the empty place from all pictures of a standing camera
  a polygon (cv2.fillPoly) with a soft edge: for a thing with straight sides, or a figure that hardly moves
A net needs the package onnxruntime: npm run news -- setup face. About half a second a picture; one of these programs at
a time.
"""

import glob
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import film as films  # noqa: E402
import where  # noqa: E402

try:
    import cv2
    import numpy as np
except ImportError as gone:
    where.again(gone.name)
import fetch  # noqa: E402

LUM = np.float32([0.11, 0.59, 0.30])


def circle(r):
    return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))


def session(name):
    path = os.path.join(fetch.models(), {'modnet': 'modnet.onnx', 'rvm': 'rvm_mobilenetv3_fp32.onnx'}[name])
    if not os.path.exists(path):
        sys.exit(f'the net {name} is not here yet: npm run news -- vfx fetch {name}')
    try:
        import onnxruntime as ort
    except ImportError:
        sys.exit('the package onnxruntime is not here: npm run news -- setup face')
    o = ort.SessionOptions()
    o.intra_op_num_threads = 2
    return ort.InferenceSession(path, o, providers=['CPUExecutionProvider'])


def modnet(pictures):
    """The person in every picture, each for itself; a flicker of one picture is taken out by clean()."""
    net = session('modnet')
    name = net.get_inputs()[0].name
    for i in range(len(pictures)):
        p = pictures[i]
        h, w = p.shape[:2]
        k = 512 / min(h, w)  # its own size: larger, and dark clothes before a dark ground get holes
        size = (max(32, round(w * k / 32) * 32), max(32, round(h * k / 32) * 32))
        x = cv2.resize(cv2.cvtColor(p, cv2.COLOR_BGR2RGB), size, interpolation=cv2.INTER_AREA).astype(np.float32)
        a = net.run(None, {name: (x / 127.5 - 1).transpose(2, 0, 1)[None]})[0][0, 0]
        yield np.clip(cv2.resize(a, (w, h), interpolation=cv2.INTER_CUBIC), 0, 1)


def rvm(pictures):
    """The net remembers the pictures before: it is warmed up on the first ten backwards. A photograph is shown six times."""
    net, n = session('rvm'), len(pictures)
    memory = [np.zeros((1, 1, 1, 1), np.float32)] * 4
    order = [0] * 5 if n == 1 else list(range(min(n - 1, 9), 0, -1))
    ratio = np.float32([min(1.0, 512 / max(pictures[0].shape[:2]))])
    for k, i in enumerate(order + list(range(n))):
        p = pictures[i]
        x = (cv2.cvtColor(p, cv2.COLOR_BGR2RGB).astype(np.float32) / 255).transpose(2, 0, 1)[None]
        feed = {
            'src': x,
            'r1i': memory[0],
            'r2i': memory[1],
            'r3i': memory[2],
            'r4i': memory[3],
            'downsample_ratio': ratio,
        }
        _, a, *memory = net.run([], feed)
        if k >= len(order):
            yield np.clip(a[0, 0], 0, 1)


def clean(a):
    """Specks outside the figure go, small holes inside it are closed. Worked out on a quarter of the size."""
    h, w = a.shape
    small = cv2.resize(a, (w // 4, h // 4), interpolation=cv2.INTER_AREA)

    def spots(mask, share, grow):
        n, l, s, _ = cv2.connectedComponentsWithStats(mask.astype(np.uint8))
        o = np.zeros(small.shape, np.float32)
        for j in range(1, n):
            if s[j, 4] < share * small.size:
                o = np.maximum(o, cv2.dilate((l == j).astype(np.float32), circle(grow)))
        return cv2.resize(o, (w, h), interpolation=cv2.INTER_LINEAR)

    return np.maximum(a * (1 - spots(small > 0.5, 0.0015, 2)), spots(small < 0.5, 0.0004, 1))


def edge(picture, a):
    """In the zone of the edge the matte is measured again: how far is this point on the way from the colour of the ground to that
    of the figure beside it. Where both have nearly the same colour the matte of the net stays."""
    import fx

    h, w = a.shape
    size = (w // 4, h // 4)
    down = lambda z: cv2.resize(z, size, interpolation=cv2.INTER_AREA)
    up = lambda z: cv2.resize(z, (w, h), interpolation=cv2.INTER_LINEAR)
    soft = lambda z, s: cv2.GaussianBlur(z, (0, 0), s)
    s, x = down(a), down(picture).astype(np.float32)
    ground = fx.clean_plate(down(picture), s, 5).astype(np.float32)
    core = (cv2.erode(s, circle(4)) > 0.97).astype(np.float32)
    near = soft(core, 6)
    figure = soft(x * core[..., None], 6) / np.maximum(near, 1e-3)[..., None]
    v = figure - ground
    d2 = (v * v).sum(-1)
    q = v / np.maximum(d2, 1)[..., None]
    sure = np.clip((np.sqrt(d2) - 38) / 40, 0, 1) * np.clip(near * 30, 0, 1)
    zone = np.clip(soft(cv2.dilate(s, circle(3)) - cv2.erode(s, circle(4)), 1) * 1.3, 0, 1) * sure
    t = np.clip(((picture.astype(np.float32) * up(q)).sum(-1) - up((ground * q).sum(-1)) - 0.10) / 0.78, 0, 1)
    # what is much brighter than the figure there (a lamp, a shining edge) says nothing about hair
    bright = np.clip(((picture.astype(np.float32) @ LUM) - up(figure @ LUM) - 70) / 40, 0, 1)
    z = up(zone) * (1 - bright)
    most = np.clip(up(cv2.dilate(s, circle(2))) * 1.6, 0, 1)
    return a * (1 - z) + np.minimum(t, most) * z


def calm(mattes):
    """What only one picture says is a flicker: 40 percent of the middle of three, 60 of its own."""
    A = None
    for a in mattes:
        A = [a, a] if A is None else [*A[-2:], a]
        if len(A) == 3:
            middle = np.maximum(np.minimum(A[0], A[1]), np.minimum(np.maximum(A[0], A[1]), A[2]))
            yield A[1] * 0.6 + middle * 0.4
    yield A[-1]


def one(film, piece, net, by_colour):
    import fx

    folder = os.path.join(film.data, 'public', 'real', film.name, piece)
    files = sorted(glob.glob(folder + '/f-*.webp')) or glob.glob(folder + '/photo.webp')
    if not files:
        sys.exit(f'there is no piece {piece} in {os.path.dirname(folder)}')

    class Pictures:
        def __len__(self):
            return len(files)

        def __getitem__(self, i):
            return cv2.imread(files[i])

    pictures = Pictures()
    out = os.path.join(film.vfx, 'mattes', piece)
    raw = {'modnet': modnet, 'rvm': rvm}[net](pictures)
    good = (clean(a) for a in raw)
    if by_colour:
        good = (np.clip(edge(pictures[i], a), 0, 1) for i, a in enumerate(good))
    show, some = [], {round(k * (len(files) - 1) / 5) for k in range(6)}
    for i, a in enumerate(calm(good)):
        a = np.where(a < 0.015, 0, np.where(a > 0.985, 1, a))
        fx.save(f'{out}/a-{i:04d}.png', (a * 255 + 0.5).astype(np.uint8))
        if i in some:
            p = pictures[i].astype(np.float32)
            red = p * a[..., None] + np.float32([40, 40, 200]) * (1 - a[..., None])
            show.append(cv2.resize(red, (round(p.shape[1] * 420 / p.shape[0]), 420), interpolation=cv2.INTER_AREA))
    fx.save(out + '/look.jpg', np.hstack(show).clip(0, 255).astype(np.uint8))
    print(f'{piece}: {len(files)} mattes with {net}; look at {out}/look.jpg', flush=True)


def main(args):
    net, rest = 'modnet', []
    flags = {a for a in args if a in ('--edge', '--again')}
    args = [a for a in args if a not in flags]
    while args:
        a = args.pop(0)
        if a == '--net' and args:
            net = args.pop(0)
        else:
            rest.append(a)
    if len(rest) < 2 or net not in ('modnet', 'rvm'):
        sys.exit(__doc__)
    film = films.Film(rest[0])
    os.environ.update(film.environment())
    for piece in rest[1:]:
        if '--again' not in flags and os.path.exists(os.path.join(film.vfx, 'mattes', piece, 'look.jpg')):
            print(f'{piece}: is there already; --again makes it once more')
            continue
        one(film, piece, net, '--edge' in flags)


if __name__ == '__main__':
    main(sys.argv[1:])
