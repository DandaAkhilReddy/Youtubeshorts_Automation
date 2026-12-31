"""demo.py: every move once, over pictures that made_up.py draws. Look before you plan: free, half a minute for a sheet.

  npm run news -- vfx demo                     the list
  npm run news -- vfx demo <move>              a sheet with 24 pictures of it: WORK/vfx-demo/<move>.jpg
  npm run news -- vfx demo <move> --film       the whole move as mp4 as well (one to three minutes)

The function of a move below is also its shortest example: how it is called, with which numbers.
"""

import functools
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, 'moves'), os.path.join(HERE, '..', 'tools')]
import where  # noqa: E402

try:
    import cv2
except ImportError as gone:
    where.again(gone.name)
import fx  # noqa: E402
import ground  # noqa: E402
import made_up  # noqa: E402
import number_stands as ns  # noqa: E402
import page  # noqa: E402
import page_turn as pt  # noqa: E402
import post_out as po  # noqa: E402
import run  # noqa: E402
import same_spot as ss  # noqa: E402
import word_lies as wl  # noqa: E402
import words_out as wo  # noqa: E402

SPLIT, FULL = (1080, 1000), (1080, 1920)
once = functools.lru_cache(None)


@once
def kitchen():
    """The robot's own video in a post, 16:9, as a folder of pictures; and the post in which exactly this video stands."""
    folder = os.path.join(where.FAST, 'vfx', 'demo-kitchen')
    size = (1280, 720)
    if not os.path.isdir(folder):
        fx.write_row(folder, (p for p, _ in made_up.robot_film(size, 84, 700, 330, 0.42, (120, 150, 190))))
    pic, field, rows, word = made_up.post(cv2.imread(os.path.join(folder, 'f-0000.webp')))
    return page.Slow(folder), page.Post(page.cut_post(pic, rows), field, size), word


def post_out(f):
    """The video draws back into its own post; the word "plates" is spoken on picture 65."""
    video, post, word = kitchen()
    return po.post_out(f, post, video.at(8 + 0.7 * f), start=24, look=700, near=1.05, marks=[(word, 65, 78)])


def page_turn(f):
    """The post turns away round its own video; the word of the place is spoken on picture 55."""
    video, post, _ = kitchen()
    return pt.page_turn(f, post, video.at(0.7 * f), start=43, look=700)


@once
def paper():
    whole, cut, boxes = made_up.article()
    places = (((330, 420), 1.05, -3.0), ((790, 470), 1.15, 2.4), ((540, 733), 1.45, -1.4))
    words = [wo.Word(b, on, *q) for b, on, q in zip(boxes, (36, 53, 77), places)]
    layer, x0, y0 = fx.small('THE EXAMPLE, 31 January 2026', 30)
    return wo.Page(cut), words, fx.place(layer, SPLIT, 80 - x0, 236 - y0)


def words_out(f):
    """Three words step out of the page: "plates" on 36, "cups" on 53, "pan" on 77."""
    sheet, words, line = paper()
    return wo.words_out(f, sheet, words, S=SPLIT, centre=(540, 556), wide=860, year=line)


@once
def hall():
    land = [(420, 380), (1300, 380), (1300, 735), (420, 735)]
    return ground.Ground(list(made_up.hall_film(48)), 24, land, 240, 900, 1.0, mattes=ground.dark_figure, need=12)


def number_stands(f, info=None):
    """A number counts up on the floor of a hall and stands on picture 33; a dark robot rolls past in front of it."""
    size = dict(tall=0.44, room=0.80, pool=0.92, cast=(0.5, 0.14, 0.4), info=info)
    return ns.number_stands(f, hall(), 400, '', 33, (500, 625), lambda t: 8 + 0.5 * t, (700, 400), **size, **ns.RED)


@once
def coast():
    land = [(0, 160), (300, 160), (380, 420), (200, 715), (0, 715)]
    return ground.Ground(list(made_up.coast_film(56)), 20, land, -160, 900, 100, ransac=1.5)


def word_lies(f, info=None):
    """The name of a place lies on the sea beside its coast, from picture 14 on."""
    where_ = ((500, 500), (890, 476))
    return wl.word_lies(f, coast(), 'ISLAND', 14, *where_, lambda t: 0.7 * t, (620, 380), above=wl.not_water, info=info)


@once
def faces():
    rooms = [(200, 170, 120), (60, 190, 235), (230, 225, 215), (60, 60, 200), (120, 160, 60)]
    chain = []
    for k, tint in enumerate(rooms):
        size, s, turn = (1900, 1700), 0.55 + 0.06 * k, (-6, 4, 0, 7, -3)[k]
        x, y = 920 + 15 * k, 760
        figure = made_up.robot_at(size, x, y, s, turn)
        chain.append((fx.out8(fx.over(made_up.wall(size, tint), figure)), *made_up.eyes_at(x, y, s, turn)))
    last = ground.Slow([p for p, _ in made_up.robot_film((1600, 1200), 24, 800, 560, 0.7)])
    dx, dy, turn, _ = made_up.nod(0)
    a, b = made_up.eyes_at(800 + dx, 560 + dy, 0.7, turn)
    return ss.chain(chain), last, ss.follow_points(last, a, b, 0)


def same_spot(f):
    """Five rooms, one robot, its eyes always on the same spot; on picture 28 it stops and lives."""
    chain, last, eyes = faces()
    return ss.same_spot(f, chain, last, eyes, 28, when=lambda t: 0.5 * t)


MOVES = {  # name: (the function, how many pictures, the size)
    'post_out': (post_out, 98, FULL),
    'page_turn': (page_turn, 99, FULL),
    'words_out': (words_out, 102, SPLIT),
    'number_stands': (number_stands, 64, SPLIT),
    'word_lies': (word_lies, 75, SPLIT),
    'same_spot': (same_spot, 66, SPLIT),
}


def main(args):
    film = '--film' in args
    names = [a for a in args if a != '--film']
    if len(names) != 1 or names[0] not in MOVES:
        print(__doc__)
        for name, (move, n, size) in MOVES.items():
            print(f'  {name:14} {n:3} pictures, {size[0]} x {size[1]}: {move.__doc__.splitlines()[0]}')
        return 0 if not names else 1
    name = names[0]
    move, n, _ = MOVES[name]
    out = os.path.join(where.WORK, 'vfx-demo', name)
    room = os.path.join(where.FAST, 'vfx', 'demo-' + name)
    wanted = list(range(n)) if film else [round(k * (n - 1) / 23) for k in range(24)]
    for f in wanted:
        fx.save(f'{room}/{f:04d}.png', fx.finish(move(f), f, 0.65))
    some = [wanted[round(k * (len(wanted) - 1) / 23)] for k in range(24)]
    print(run.sheet([f'{room}/{f:04d}.png' for f in some], some, out + '.jpg', 240, 8, True))
    if film:
        make = [
            'ffmpeg',
            '-v',
            'error',
            '-y',
            '-framerate',
            '30',
            '-i',
            f'{room}/%04d.png',
            '-c:v',
            'libx264',
            '-crf',
            '15',
        ]
        subprocess.run([*make, '-pix_fmt', 'yuv420p', out + '.mp4'], check=True)
        print(out + '.mp4')
    for f in wanted:
        os.remove(f'{room}/{f:04d}.png')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
