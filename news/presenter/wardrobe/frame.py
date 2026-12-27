"""frame.py: the picture that the model starts from, out of a portrait of 1024 x 1536 px. Library for outfit.py.

The model wants 1088 x 832. The portrait is cut from row 130 on, and the wall is continued 16 px to the left and 48 px to
the right: with its own slope of light and its own grain, because a flat strip beside a photographed wall is seen as an
edge, and the model then moves that edge.
"""

import numpy as np

X0, Y0, W, H = -16, 130, 1088, 832


def running_mean(x, k):
    """down the rows"""
    c = np.cumsum(np.vstack([np.zeros((1, 3)), np.pad(x, ((k, k), (0, 0)), mode='edge')]), 0)
    return (c[2 * k + 1 :] - c[: -2 * k - 1]) / (2 * k + 1)


def wall(edge, n):
    """n more columns of wall. edge: the columns of the portrait, from its border inwards"""
    near, far = running_mean(edge[:, :6].mean(1), 24), running_mean(edge[:, 24:36].mean(1), 24)
    slope = np.median((near - far)[:600] / 27, 0)[None]  # only the upper rows: there is no sleeve
    d = np.arange(1, n + 1)
    base = near[:, None] + slope[:, None] * (24 * (1 - np.exp(-(d + 6) / 24)))[None, :, None]
    grain = edge[:600, :n].copy()
    grain -= running_mean(grain.mean(1), 24)[:, None]
    grain -= grain.mean(0)[None]
    return base + np.vstack([grain, grain[::-1]])[:H]


def start_picture(portrait):
    """portrait: 1536 x 1024 x 3 -> 832 x 1088 x 3 (uint8)"""
    a = portrait.astype(np.float64)[Y0 : Y0 + H]
    left, right = -X0, X0 + W - a.shape[1]
    out = np.hstack([wall(a, left)[:, ::-1], a, wall(a[:, ::-1], right)])
    assert out.shape == (H, W, 3), out.shape
    return np.clip(out + 0.5, 0, 255).astype(np.uint8)
