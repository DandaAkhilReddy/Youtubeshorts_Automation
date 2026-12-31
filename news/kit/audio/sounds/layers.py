"""How a sound is put together out of recordings (recipes.py says from which): a few layers, each cut out of a recording, turned to another
pitch, filtered, and laid so that its hit falls on the sound's anchor. The anchor is the moment that later falls on the picture.
"""

import os
import sys

import numpy as np
from scipy import signal
from scipy.ndimage import minimum_filter1d, uniform_filter1d

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import instruments as m  # noqa: E402

SR = m.SR
ns = m.ns


def db(x):
    return 10 ** (np.asarray(x) / 20.0)


def _open(name):
    raise RuntimeError("fetch.py says where the recordings are")


recording = _open  # name -> stereo float64 at 48 kHz; fetch.py puts its own here


def filt(x, hp=None, lp=None, order=2):
    if hp:
        x = signal.sosfilt(signal.butter(order, hp, "highpass", fs=SR, output="sos"), x, axis=0)
    if lp:
        x = signal.sosfilt(signal.butter(order, lp, "lowpass", fs=SR, output="sos"), x, axis=0)
    return x


def equal(x, f, g, q=1.0):
    """One band of an equalizer: g dB at f Hz."""
    a, w = 10 ** (g / 40), 2 * np.pi * f / SR
    al, c = np.sin(w) / (2 * q), np.cos(w)
    b = np.array([1 + al * a, -2 * c, 1 - al * a])
    d = np.array([1 + al / a, -2 * c, 1 - al / a])
    return signal.lfilter(b / d[0], d / d[0], x, axis=0)


def env5(x):
    return np.sqrt(np.maximum(uniform_filter1d((x**2).mean(1), ns(0.004)), 0))


def fade(x, i=0.002, o=0.03):
    x = x.copy()
    a, b = min(len(x), max(1, ns(i))), min(len(x), max(1, ns(o)))
    x[:a] *= (0.5 - 0.5 * np.cos(np.pi * np.arange(a) / a))[:, None]
    x[-b:] *= (0.5 + 0.5 * np.cos(np.pi * np.arange(1, b + 1) / b))[:, None]
    return x


def turn(x, speed):
    """Faster and higher (over 1), or slower and deeper."""
    if speed == 1:
        return x
    return signal.resample(np.pad(x, ((0, 200), (0, 0))), int(round((len(x) + 200) / speed)), axis=0)


def saturate(x, k):
    p = np.abs(x).max()
    return np.tanh(x / p * k) * p / np.tanh(k)


class Layers:
    """`before` and `after`: the seconds of the sound on both sides of its anchor."""

    def __init__(self, before, after):
        self.a = ns(before)
        self.x = np.zeros((self.a + ns(after), 2))
        self.snap = False

    # fmt: off
    def lay(self, what, g=0.0, at=0.0, speed=1.0, cut=None, pt=None, hp=None, lp=None, eq=None, i=0.002, o=0.03,
            rev=False, drive=None, pan=None, shape=None, mono=False):
        # fmt: on
        """One layer. what: the name of a recording, or samples; g: its peak in dB; at: seconds from the anchor; cut (from, to) and pt (its hit)
        in seconds of the recording; i, o: fade in and out; rev: backwards; pan: -1..1, or (from, to); shape: [(second, 0..1), ...]"""
        x = recording(what) if isinstance(what, str) else np.asarray(what, float).reshape(len(what), -1) * np.ones((1, 2))
        if cut:
            x = x[ns(cut[0]) : ns(cut[1])]
        x = x - x.mean(0)
        if mono:
            x = np.repeat(x.mean(1, keepdims=True), 2, 1)
        x = fade(x, i, o)
        if rev:
            x = x[::-1].copy()
        x = filt(turn(x, speed), hp, lp)
        for band in eq or []:
            x = equal(x, *band)
        if drive:
            x = saturate(x, drive)
        if shape is not None:
            t = np.arange(len(x)) / SR
            x = x * np.interp(t, [p[0] for p in shape], [p[1] for p in shape])[:, None] ** 1.5
        if pt is None:  # the beginning of its strongest hit
            e = env5(x)
            k = int(np.argmax(e))
            k0 = max(0, k - ns(0.05))
            k = k0 + int(np.argmax(e[k0 : k + 1] > 0.4 * e[k]))
        else:
            k = ns((pt - (cut[0] if cut else 0)) / speed)
        if self.snap and k > ns(0.004):  # nothing before the blow: all layers strike together
            x = x.copy()
            x[: k - ns(0.004)] = 0
            x[k - ns(0.004) : k] *= np.linspace(0, 1, ns(0.004))[:, None]
        x = x / np.abs(x).max() * db(g)
        if pan is not None:
            ends = pan if isinstance(pan, tuple) else (pan, pan)
            p = np.interp(np.arange(len(x)) / SR, [0, len(x) / SR], ends)
            x = np.stack([x[:, 0] * np.minimum(1, 1 - p), x[:, 1] * np.minimum(1, 1 + p)], 1)
        first = self.a + ns(at) - k
        a, b = max(0, first), min(len(self.x), first + len(x))
        if first < 0:
            x = x.copy()
            n = min(len(x) + first, ns(0.01))
            x[-first : -first + n] *= np.linspace(0, 1, n)[:, None]
        if first + len(x) > len(self.x):
            r = min(b - a, ns(0.05))
            x = x[: len(self.x) - first].copy()
            x[-r:] *= np.linspace(1, 0, r)[:, None]
        self.x[a:b] += x[a - first : b - first]
        return self

    def hall(self, g, rt=1.4, lp=5000, seed=1, pre=0.018):
        ir = m.impulse(np.random.default_rng(seed), rt, rt * 1.1, pre, lp)
        wet = np.stack([signal.fftconvolve(self.x[:, c], ir[:, c])[: len(self.x)] for c in range(2)], 1)
        self.x = self.x + wet * db(g)
        return self

    def eq(self, *bands):
        for band in bands:
            self.x = equal(self.x, *band)
        return self

    def low(self, g, f=170):
        """The deep part, which no phone plays, g dB louder or quieter."""
        self.x = self.x + (db(g) - 1) * filt(self.x, None, f, 1)
        return self

    def hp(self, f):
        self.x = filt(self.x, f)
        return self

    def tight(self):
        self.snap = True
        return self

    def loose(self):
        self.snap = False
        return self

    def strike(self, g=5, t=0.03):
        """The blow itself g dB over its body."""
        q = (np.arange(len(self.x)) - self.a) / SR
        self.x = self.x * db(g * np.where(q < -0.004, 0, np.exp(-np.maximum(q, 0) / t)))[:, None]
        return self

    def drive(self, k):
        self.x = saturate(self.x, k)
        return self

    def shape(self, *points):
        t = (np.arange(len(self.x)) - self.a) / SR
        self.x = self.x * np.interp(t, [a for a, _ in points], [b for _, b in points])[:, None] ** 1.5
        return self


def loud(x, k, seconds=0.4):
    z, a = m.k_weight(x), max(0, k - ns(seconds / 4))
    return float(-0.691 + 10 * np.log10((z[a : a + ns(seconds)] ** 2).sum() / ns(seconds) + 1e-12))


def limit(x, top):
    need = np.minimum(1, top / np.maximum(np.abs(x).max(1), 1e-9))
    n = ns(0.0015) * 2 + 1
    return x * uniform_filter1d(minimum_filter1d(need, n * 2 + 1), n)[:, None]


def finish(s, target, most):
    """(stereo, its anchor in samples): equally loud in its family, never over -3 dB; what stands out more than `most` dB is held by a fast limiter."""
    x, top = fade(s.x, 0.003, 0.06), db(-3.05)
    g = db(target - loud(x, s.a))
    for _ in range(6):
        highest = top * db(most) / np.abs(x).max()
        g = min(g, highest)
        y = limit(x * g, top)
        d = target - loud(y, s.a)
        if abs(d) < 0.05 or g >= highest * 0.999 and d > 0:
            break
        g *= db(d)
    y *= min(1, top / np.abs(y).max())
    # what nobody hears before it and after it
    e = np.abs(y).max(1)
    first = int(np.argmax(e > db(-60)))
    last = len(e) - int(np.argmax(e[::-1] > db(-54)))
    y = y[first : min(len(y), last + ns(0.03))]
    return fade(y, 0.002, min(0.3, 0.14 * len(y) / SR)), max(0, s.a - first)
