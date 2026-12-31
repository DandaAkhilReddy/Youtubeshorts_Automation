"""The 28 sounds made of recordings. The recordings are not in this repository: "npm run news -- sounds" (sounds/fetch.py) fetches them once and
makes the sounds and samples.json in news/work/sounds. mix.py asks here. Without them each name has a calculated sound that stands in for it.
"""

import hashlib
import json
import os
import sys

import numpy as np
from scipy import signal
from scipy.io import wavfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "tools"))
import where  # noqa: E402
from instruments import SR, db, ns  # noqa: E402

FOLDER = os.path.join(where.WORK, "sounds")
INDEX = os.path.join(FOLDER, "samples.json")
# name: (the calculated sound that stands in for it, how many seconds it runs before the picture, so that its loudest moment falls on it)
STAND_IN = {
    "steel_slam": ("server_thunk", 0),
    "steel_open": ("lock_clunk", 0),
    "rubble": ("thud", 0),
    "rumble": ("low_hit", 0),
    "stone_hit": ("thud", 0),
    "boom": ("bigline", 0),
    "riser_big": ("riser", 1.5),
    "siren": ("alarm_pulses", 0),
    "lamp_on": ("relay_tick", 0),
    "lamp_off": ("tap_stop", 0),
    "breaker": ("plug_click_hero", 0),
    "electric": ("cable_snap", 0),
    "engine_start": ("power_on", 0),
    "paper_fly": ("whoosh", 0.12),
    "page_flip": ("paper_take", 0),
    "stamp_hit": ("slap", 0),
    "glass_break": ("key_jingle", 0),
    "metal_rattle": ("mesh_clank", 0),
    "gold_clank": ("knock_metal", 0),
    "mask_breath": ("whoosh_drain", 0.2),
    "wind_storm": ("whoosh_long", 0.8),
    "thunder": ("impact", 0),
    "ball_bounce": ("thud_small", 0),
    "bed_drop": ("dive_out", 0),
    "door_knock": ("knock_box", 0),
    "heartbeat": ("stamp_thud", 0),
    "swish": ("whoosh", 0.12),
    "whip_big": ("whoosh_in", 0.26),
}
_known, _files = None, {}


def samples():
    """name -> its entry in samples.json; empty when the recordings were not fetched"""
    global _known
    if _known is None:
        _known = {}
        if os.path.exists(INDEX):
            with open(INDEX, encoding="utf-8") as f:
                _known = json.load(f)
    return _known


def _load(take):
    path = os.path.join(FOLDER, take["file"])
    again = "npm run news -- sounds make"
    if not os.path.exists(path):
        raise SystemExit(f"mix.py: {path} is not there although samples.json names it: {again}")
    with open(path, "rb") as f:
        if hashlib.sha256(f.read()).hexdigest() != take["sum"]:
            raise SystemExit(f"mix.py: {path} is not the file that samples.json was written for: {again}")
    sr, x = wavfile.read(path)
    if sr != SR or x.dtype != np.int16 or x.ndim != 2:
        raise SystemExit(f"mix.py: {path} has to be 48 kHz, stereo, 16 bit")
    return (
        x / 32768.0 * db(3.0)
    )  # the files stand at -3 dB: here their peak counts as 0, like that of the calculated ones


def recording(name, count, seconds=None):
    """(stereo, keyword arguments of Desk.lay_down, its anchor in seconds). `count`: how often it sounded before: then it is another take, or a
    little higher or lower, because no two stones fall alike. `seconds`: it ends there (`until`)."""
    e = samples()[name]
    takes = [e, *e.get("more", [])]
    take = takes[count % len(takes)]
    if take["file"] not in _files:
        _files[take["file"]] = _load(take)
    x, anchor = _files[take["file"]], take["anchor"]
    turn = 100 + (0, 4, -5, 7, -3, 2, -7, 5, -2)[count // len(takes) % 9]
    if turn != 100:
        x, anchor = signal.resample_poly(x, 100, turn, axis=0), anchor * 100 / turn
    if seconds is not None and anchor + seconds < len(x) / SR:
        x = x[: ns(anchor + max(seconds, 0.05))].copy()
        k = min(len(x), ns(0.08))
        x[-k:] *= (0.5 + 0.5 * np.cos(np.pi * np.arange(1, k + 1) / k))[:, None]
    return x, dict(bus=e.get("bus", "fx"), room=e.get("room"), hall=e.get("hall")), anchor
