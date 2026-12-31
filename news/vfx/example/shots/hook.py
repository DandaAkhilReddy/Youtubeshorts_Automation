"""hook: giant letters stand behind the robot, thin wires in front of them. On "plates" two plates fall slowly out of the story, past
the presenter. Then nothing happens for a moment. One slow flight through the glass of the robot's face into the shelf; on the
word of the day row after row lights up, and its light falls into the presenter's room. The sounds stand in hook_sound.py.
"""

import functools
import math

import cv2
import numpy as np

import fx
import made_up

S = (1080, 1214)  # the upper 60 percent; the layers front() and behind() are the whole screen, fx.W x fx.H
# text, height of its capitals, foot line: giant and small, no middle size. A Telugu row needs more air
TITLE = {'en': (('400', 205, 385), ('PLATES!', 172, 590)), 'te': (('400', 205, 385), ('PLATES!', 172, 590))}
NOTE = {'en': 'one robot, one day', 'te': 'ఒకే robot, ఒక్క రోజు'}
EYES = (540, 846)  # where the robot looks at us in its video, px
GLASS = (540, 855, 139, 93)  # the glass of its face there: middle, half its width and height
SIZE = 0.46  # px of its video for one px of the drawing: the whole head from the wires to the chin stays above the captions


@functools.lru_cache(1)
def robot():
    return fx.Piece('robot')


@functools.lru_cache(2)
def title(lang):
    """All letters on an empty screen: they stand from picture 0 on."""
    out = np.zeros((S[1], S[0], 4), np.float32)
    for text, px, foot in TITLE[lang]:
        letters = fx.letters(text, px, top=(255, 255, 255), low=(255, 206, 150))
        k = min(1.0, 900 / letters[0]['width'])
        x = 540 - k * (letters[0]['width'] / 2 + fx.title_pad(letters))
        out = fx.over_(out, fx.place(fx.rise(letters, 999), S, x, foot - k * fx.title_line(letters), k))
    return out


@functools.lru_cache(2)
def note(lang):
    """The small line under it. It stands in front of the wires: what is that small must be whole."""
    layer, _, y0 = fx.small(NOTE[lang], 34)
    return fx.place(layer, S, 540 - layer.shape[1] / 2, 664 - y0)


def camera(f):
    """It creeps towards the robot and breathes: a camera never stands still."""
    x, y = fx.sway(f, 2.5)
    return 540 + x, 607 + y, 1.012 * math.exp(0.0006 * f), 0.0


def stage(f, lang, shutter=0.5):
    """The robot with the title behind it at picture f, also before picture 0 (for the loop). Linear."""
    p, i = robot(), int(f) % made_up.PERIOD
    # wall and letters stand, the figure moves in front of them; what is read grows much less than the place
    figure = fx.camera(fx.cut(p.pic(i), p.matte(i), p.clean(i)), camera, f, S, shutter, cv2.BORDER_CONSTANT)
    ground = fx.camera(p.clean(i), camera, f, S, shutter)
    ground = ground * (1 - 0.35 * np.exp(-(((np.arange(S[1], dtype=np.float32) - 460) / 300) ** 2)))[:, None, None]
    read = lambda t: (540, 607, 1 + 0.00015 * t, 0.0)
    letters = fx.camera(title(lang), read, f, S, shutter, cv2.BORDER_CONSTANT)
    a = figure[..., 3]
    x = fx.title_behind(ground * (1 - a[..., None]) + figure[..., :3], letters, a, ground)
    return fx.over(x, fx.camera(note(lang), read, f, S, shutter, cv2.BORDER_CONSTANT))


@functools.lru_cache(1)
def shelf():
    folder = fx.REAL + '/shelf'
    return fx.Row(folder)[0], made_up.shelf_places(fx.Row(folder)[0].shape[1::-1])


GOAL = (675, 1200, 1080 / 1350 * 1.02, 0.0)  # the camera on the shelf at the end of the flight
NEARER = 1.05  # so much nearer it is at the end of the shot: loop.py goes on from there


def flight(T):
    """The first picture of the flight and its length: one movement that lands on the word."""
    return T.at('day') - 35, 36


def shelf_at(f, T):
    """The shelf at picture f, 8 bit: dark until the word, then row after row comes up softly, from the middle."""
    return lit_shelf(tuple(round(fx.go(f, T.at('day') + 4 * abs(row - 4), 12), 3) for row in range(9)))


@functools.lru_cache(2)
def lit_shelf(lit):
    """lit: how far the light of every row is up, 0..1. For half of the shot that is the same."""
    picture, places = shelf()
    bright = fx.lin(picture)
    x = bright * 0.16
    y = np.arange(picture.shape[0], dtype=np.float32)[:, None, None]
    for row, k in enumerate(lit):
        if k > 0:
            on = np.clip(1.15 - np.abs(y - places[row * 5][1]) / (picture.shape[0] / 9 * 0.5), 0, 1) ** 0.5
            x += bright * on * 0.84 * k * np.float32([0.92, 0.98, 1.0])
    return fx.out8(x)


def picture(f, T):
    start, n = flight(T)
    if f < start:
        return stage(f, T.lang)
    if f < start + n:
        near = fx.out8(stage(start, T.lang))
        cx, cy, s, _ = camera(start)
        x, y, rx, ry = GLASS
        dx, dy, _, _ = made_up.nod(start)
        hole = fx.round_hole(near.shape, 540 + (x + dx - cx) * s, 607 + (y + dy - cy) * s, rx * s, ry * s, 5.0)
        still = (540, 607, 1.0, 0.0)
        # first its eyes go out, then the next place is seen in the dark glass: small, long before we get there
        k = fx.ease(fx.unit(f, start, start + 9))
        far = fx.out8(fx.lin(shelf_at(f, T)) * k + np.float32([0.012, 0.007, 0.006]))
        return fx.zoom_through(
            near, far, hole, f - start, n, S, still, GOAL, power=1.8, wall=0.05, dark=0.4, creep=0.0006
        )
    landed = start + n - 1
    x, y = fx.sway(f, 2.5)
    hand = fx.unit(f, landed, landed + 8) * fx.unit(T.n - f, 0, 8)  # it rests at both ends: nothing jumps at the cut
    near = lambda t: GOAL[2] * (1 + (NEARER - 1) * fx.unit(t, landed, T.n))
    return fx.camera(shelf_at(f, T), lambda t: (GOAL[0] + x * hand, GOAL[1] + y * hand, near(t), 0), f, S)


# ------------------------------------------------------------------ over the edge: the whole screen
FALL = (  # two plates in slow motion: from which side they come in, where they fall, their size, how much later the second one is
    (-1, 150, 190, 0),
    (1, 948, 150, 9),
)


def front(f, T):
    """Two plates fall past the presenter, left and right of their face. Before and after that nothing is there."""
    out = None
    for side, x, wide, late in FALL:
        t = f - (T.word('plates') - 6 + late)
        y = 850 + 1.5 * t + 0.5 * 0.42 * t * t  # about 0.4 of the real speed
        if t < 0 or y > fx.H + wide:
            continue
        x += side * 330 * 0.92**t  # it comes in from the side and slows down
        flat = 0.42 + 0.5 * math.cos(0.035 * t + side) ** 2  # it turns slowly in space
        plate = cv2.resize(made_up.plate(wide), (wide, max(2, round(wide * flat))), interpolation=cv2.INTER_AREA)
        turn = side * (18 + 0.5 * t)
        a = math.radians(turn)
        w, h = wide / 2, plate.shape[0] / 2
        corner = (x - w * math.cos(a) + h * math.sin(a), y - w * math.sin(a) - h * math.cos(a))
        layer = fx.place(plate, (fx.W, fx.H), *corner, 1.0, turn)
        out = layer if out is None else fx.over_(out, layer)
    return out


def behind(f, T):
    """The light of the shelf in the presenter's room, behind them. calm() in hook_sound.py takes it down again."""
    k = fx.go(f, T.at('day'), 26)
    if k == 0:
        return None
    return fx.pool(540, 1180, 720, 460, (0.70, 0.90, 1.0), 0.10 * k, top=(1130, 1230))
