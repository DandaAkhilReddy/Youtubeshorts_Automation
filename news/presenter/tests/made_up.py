"""made_up.py: a drawn figure and made-up voices, so that the tests need no real face, no model and no graphics card."""

import os
import sys
import tempfile

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
try:
    import cv2
    import numpy as np
except ImportError as gone:  # not the Python of "npm run news -- setup": the same test once more with that one
    sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'tools'))
    import where

    where.again(gone.name)
WORK = tempfile.mkdtemp(prefix='presenter-test-')
os.environ.update(NEWS_WORK=WORK, NEWS_FAST=WORK + '/fast', NEWS_PYTHON=sys.executable)
sys.dont_write_bytecode = True
for d in ('', '/gpu', '/lips', '/face', '/training', '/wardrobe'):
    sys.path.insert(0, HERE + d)


def figure():
    """1024 x 1536: a light grey wall, a head, a jacket with a weave. -> picture (RGB), outline 0 .. 1"""
    r = np.random.default_rng(1)
    a = np.full((1536, 1024, 3), 182, np.float32) + r.normal(0, 1.5, (1536, 1024, 1))
    m = np.zeros((1536, 1024), np.uint8)
    body = np.array([[430, 740], [594, 740], [860, 830], [960, 1000], [1024, 1130], [1024, 1536], [0, 1536], [0, 1130]])
    body = np.vstack([body, [[70, 1000], [180, 830]]]).astype(np.int32)
    cloth = cv2.GaussianBlur(r.normal(0, 1, (1536, 1024)).astype(np.float32), (0, 0), 2.5) * 220 + np.float32(75)
    cv2.fillPoly(m, [body], 1)
    a[m > 0] = np.dstack([cloth * 0.8, cloth * 0.9, cloth * 1.3])[m > 0]
    for middle, size, colour in (((512, 420), (190, 250), 25), ((512, 480), (125, 215), 0)):
        e = cv2.ellipse(np.zeros_like(m), middle, size, 0, 0, 360, 1, -1)
        skin = np.dstack([cloth * 0.4 + 170, cloth * 0.4 + 120, cloth * 0.4 + 95])
        a[e > 0] = skin[e > 0] if not colour else colour
        m |= e
    return np.clip(a, 0, 255), cv2.GaussianBlur(m.astype(np.float32), (0, 0), 0.8)


def presenter():
    """The character folder that character.py would write."""
    import common as C
    import outfit

    P = C.where.PRESENTER
    if not os.path.exists(P + '/drive.png'):
        a, m = figure()
        outfit.finish(P, 'drive.png', a.astype(np.float32), m)
        C.write_json(P + '/character.json', {'name': 'test', 'consent': 'nobody: a drawing', 'who': 'A figure'})
    return P


def voice(seconds, rate=48000, seed=0):
    """Something like speech: a hum whose loudness goes up and down, with noise."""
    r, t = np.random.default_rng(seed), np.arange(round(seconds * rate)) / rate
    loud = np.interp(t, np.arange(0, seconds + 1, 0.12), r.uniform(0.02, 1, len(np.arange(0, seconds + 1, 0.12))))
    return 0.3 * loud * (np.sin(2 * np.pi * 140 * t + 3 * np.sin(2 * np.pi * 3 * t)) + 0.2 * r.normal(0, 1, len(t)))
