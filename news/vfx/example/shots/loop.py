"""loop: through the plate in the middle of the shelf back to the robot. The last picture is the one before picture 0 of the film, so
nobody sees where the film ends."""

import math

import numpy as np

import fx
import hook

S = hook.S


def picture(f, T):
    shelf, places = hook.shelf()
    lit = T.cache('lit', lambda: fx.out8(fx.lin(shelf) * np.float32([0.92, 0.98, 1.0])))
    x, y, r = places[22]
    hole = fx.round_hole(lit.shape, x, y, r * 0.62)
    # the plate is white at first; in 8 pictures the robot appears in it
    k = fx.ease(fx.unit(f, 0, 8))
    robot = fx.lin(fx.out8(hook.stage(f - T.n, T.lang))) * k + (1 - k) * np.float32([0.56, 0.59, 0.60])
    start = (*hook.GOAL[:2], hook.GOAL[2] * math.exp(0.004 * 37), 0.0)
    still = (540, 960, 1.0, 0.0)
    return fx.zoom_through(lit, fx.out8(robot), hole, f, T.n + 1, S, start, still, wall=0.03, dark=0.3, creep=0)
