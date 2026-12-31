"""hook: giant letters stand behind the robot, thin wires in front of them. On the robot's word the camera flies through the glass
of its face into the shelf of plates; on the word of the day row after row lights up."""

import functools
import math

import cv2
import numpy as np

import fx
import made_up

S = (1080, 1920)
# text, height of its capitals, foot line: giant and small, no middle size. A Telugu row needs more air
TITLE = {'en': (('400', 250, 440), ('PLATES!', 210, 690)), 'te': (('400', 250, 440), ('PLATES!', 210, 690))}
NOTE = {'en': 'one robot, one day', 'te': 'ఒకే robot, ఒక్క రోజు'}
EYES = (540, 1010)  # where the robot looks at us in its video, px
GLASS = (540, 1021, 165, 110)  # the glass of its face there: middle, half its width and height
SIZE = 0.55  # px of its video for one px of the drawing: the whole head from the wires to the chin stays above the captions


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
    return fx.place(layer, S, 540 - layer.shape[1] / 2, 768 - y0)


def camera(f):
    """It creeps towards the robot and breathes: a camera never stands still."""
    x, y = fx.sway(f, 2.5)
    return 540 + x, 960 + y, 1.012 * math.exp(0.0009 * f), 0.0


def stage(f, lang, shutter=0.5):
    """The robot with the title behind it at picture f, also before picture 0 (for the loop). Linear."""
    p, i = robot(), int(f) % made_up.PERIOD
    # wall and letters stand, the figure moves in front of them; what is read grows much less than the place
    figure = fx.camera(fx.cut(p.pic(i), p.matte(i), p.clean(i)), camera, f, S, shutter, cv2.BORDER_CONSTANT)
    ground = fx.camera(p.clean(i), camera, f, S, shutter)
    ground = ground * (1 - 0.35 * np.exp(-(((np.arange(S[1], dtype=np.float32) - 560) / 330) ** 2)))[:, None, None]
    read = lambda t: (540, 960, 1 + 0.00015 * t, 0.0)
    letters = fx.camera(title(lang), read, f, S, shutter, cv2.BORDER_CONSTANT)
    a = figure[..., 3]
    x = fx.title_behind(ground * (1 - a[..., None]) + figure[..., :3], letters, a, ground)
    return fx.over(x, fx.camera(note(lang), read, f, S, shutter, cv2.BORDER_CONSTANT))


@functools.lru_cache(1)
def shelf():
    folder = fx.REAL + '/shelf'
    return fx.Row(folder)[0], made_up.shelf_places(fx.Row(folder)[0].shape[1::-1])


GOAL = (675, 1200, 1080 / 1350 * 1.02, 0.0)  # the camera on the shelf at the end of the flight


def flight(T):
    """The first picture of the flight and its length: it lands on the word."""
    return T.at('day') - 34, 35


def shelf_at(f, T):
    """The shelf at picture f, 8 bit: dark until the word, then one row lights up after the other."""
    since = [f - (T.at('day') + 2 * abs(row - 4)) for row in range(9)]
    return lit_shelf(tuple(-1 if d < 0 else min(d, 14) for d in since))


@functools.lru_cache(2)
def lit_shelf(since):
    """since: for every row how many pictures it is lit already, -1 = dark. For half of the shot that is the same."""
    picture, places = shelf()
    bright = fx.lin(picture)
    x = bright * 0.16
    y = np.arange(picture.shape[0], dtype=np.float32)[:, None, None]
    for row, d in enumerate(since):
        if d >= 0:
            on = np.clip(1.15 - np.abs(y - places[row * 5][1]) / (picture.shape[0] / 9 * 0.5), 0, 1) ** 0.5
            x += bright * on * (0.84 + 0.5 * 0.7**d) * np.float32([0.92, 0.98, 1.0])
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
        hole = fx.round_hole(near.shape, 540 + (x + dx - cx) * s, 960 + (y + dy - cy) * s, rx * s, ry * s, 5.0)
        still = (540, 960, 1.0, 0.0)
        # first its eyes go out, then the next place is seen in the dark glass: small, long before we get there
        k = fx.ease(fx.unit(f, start, start + 7))
        far = fx.out8(fx.lin(shelf_at(f, T)) * k + np.float32([0.012, 0.007, 0.006]))
        return fx.zoom_through(near, far, hole, f - start, n, S, still, GOAL, wall=0.05, dark=0.4)
    k = f - start - n + 1
    x, y = fx.sway(f, 2.5)
    camera_ = lambda t: (
        GOAL[0] + x * fx.unit(k, 0, 8),
        GOAL[1] + y * fx.unit(k, 0, 8),
        GOAL[2] * math.exp(0.004 * (t - start - n + 1)),
        0,
    )
    return fx.camera(shelf_at(f, T), camera_, f, S)
