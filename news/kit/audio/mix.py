"""The sound of a film: the voice, every sound plan.json asks for, the tone of every room. Any film, any language.

    python3 mix.py <plan.json> <voice.wav, or - when there is none yet> <folder> [--stems]        (kit.mjs mix <film> <lang> runs it)

plan.json gives `sounds` [{frame, sound, db, shot, why, until?, char?}], `rooms` [{from, to, room}] and `hushes`
[{from, to, db}] (db null: whole silence, everything ringing stops too), and `music` when the film has a bed (music.py). Nothing is timed here. Into the folder:
    mix.wav   48 kHz stereo, exactly the film's length, -14 LUFS, true peak under -1.5 dBTP, the voice where it was
    mix.json  what sounds when, the measurements, and `made`: what it was made from
Every sound has its own random seed, made from its shot and name, so moving one changes nothing else.
Two kinds of sounds: the calculated ones (instruments.py), which begin on their picture, and 28 made of recordings (recorded.py): of those
the hit or the loudest moment falls on the picture, so they may begin before it. While they are not fetched, calculated ones stand in for them.
A film with "upper": 60 has effects in every sentence: thin() leaves out the weaker of two sounds that come close together, voice_on_top()
keeps the voice in front of all the others. Any other film sounds as it always did, to the last bit.
"""

import json
import math
import sys
import zlib
from collections import Counter
from pathlib import Path

import numpy as np
from scipy import signal
from scipy.io import wavfile
from scipy.ndimage import maximum_filter1d, minimum_filter1d, uniform_filter1d

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import instruments as m  # noqa: E402
import recorded  # noqa: E402
from instruments import (
    FPS,
    SR,
    WARM,
    add,
    attack,
    bell,
    blip,
    carve,
    chime,
    db,
    hp,
    norm,
    ns,
    pop,
    release,
    thud,
    whoosh,
)  # noqa: E402

SEED = 42
TARGET_LUFS, CEILING_DBTP = -14.0, -1.9  # a little under -1.5, so the AAC encode keeps headroom
VOICE_LUFS_PER_CH = -17.05
ROOM_DB = {"desk": -41, "hub": -40, "cage": -40, "server": -39, "datahall": -38, "home": -41, "street": -40}
FAR = ("datahall", "cage", "server")  # large rooms: longer echo
TRAVELS = ("data_whirr", "riser", "riser_soft", "scan_sweep", "drone", "marker")
TRIM = {"riser_soft": 3, "power_on": 3}  # these lie on the last word of a line
SEMI = 2 ** (1 / 12)


# ---------------------------------------------------------------- name -> sound

CHIMES = {
    "chime42": ([1568.0, 2349.3], 0.07, 0.5),
    "message_ding": ([1318.5, 1975.5], 0.085, 0.55),
    "glass_chime": ([2093.0, 3136.0, 4186.0], 0.04, 0.4),
    "ting": ([2637.0, 3520.0], 0.02, 0.6),
    "chime_ok": ([1046.5, 1568.0], 0.09, 0.5),
    "chime_yes": ([783.99, 1174.66, 1567.98], 0.06, 0.5),
    "chime_confirm": ([880.0, 1318.5], 0.12, 0.55),
    "confirm": ([880.0, 1318.5], 0.12, 0.55),
    "glint": ([4186.0], 0, 0.25),
}
BLIPS = {
    "blip": (880, 1.5, 0.05, 0.14, 0.004),
    "dot": (700, 1.0, 0.02, 0.06),
    "dock": (930, 1.0, 0.05, 0.16, 0.004),
    "chip_land": (720, 0.92, 0.045, 0.14, 0.003),
    "blip_up": (1240, 1.4, 0.09, 0.22, 0.01),
}
THUDS = {
    "paper_tap": (150, 0.02, 1500),
    "tap_stop": (210, 0.016, 1400),
    "tag_tick": (240, 0.014, 1600),
    "stamp_thud": (110, 0.03, 1200),
    "thud_small": (95, 0.028, 900),
}
KNOCKS = {"metal": (320, 1200, -0.3), "lid": (180, 0, 0.0), "box": (420, 2100, 0.3)}


def click(r):
    y = np.zeros(ns(0.2))
    add(y, m.trackpad_press(r), 0)
    add(y, 0.53 * m.trackpad_release(r), ns(0.14))
    return y


def dialog_pop(r):
    y = np.zeros(ns(0.3))
    add(y, pop(r, 260, 760), 0)
    add(y, 0.6 * thud(r, 120, 0.022, 700), 0)
    return norm(y)


def power_down(r):
    y = m.power_on(r)[: ns(0.75)][::-1]
    return norm(release(attack(y, 0.01), 0.2) * np.linspace(1, 0.1, len(y)))


def plugs_out(r):
    y = np.zeros(ns(0.95))  # six go out, 4 frames apart
    for k in range(6):
        add(y, (0.6, 0.65, 0.7, 0.75, 0.85, 1)[k] * m.plug_out(r), ns(k * 4 / FPS))
    return norm(y)


def three_letters(r):
    y = np.zeros(ns(0.6))
    for k, f in enumerate((784.0, 987.8, 1174.7)):
        add(y, (0.7, 0.8, 1.0)[k] * bell(f, 0.4), ns(k * 2 / FPS))
        add(y, 0.5 * m.note_tick(r, f), ns(k * 2 / FPS))
    return norm(y)


def piano_note(r, count):
    """One soft note of a piano: its partials (each a little too high, the high ones die first) and a small felt knock. Tones of A minor, the key of the music."""
    f, n = (440.0, 523.25, 659.26, 880.0, 1046.5)[count % 5], ns(1.15)
    t = np.arange(n) / SR
    y = sum(
        k**-1.45
        * np.exp(-t / (0.62 / k**0.75))
        * np.sin(2 * np.pi * f * k * math.sqrt(1 + 0.0004 * k * k) * t + 0.7 * k)
        for k in range(1, 8)
        if f * k < 9000
    )
    y = y + 0.06 * m.lp(r.standard_normal(n), 900) * np.exp(-t / 0.012)
    return norm(release(attack(y, 0.004), 0.35))


def play(name, r, count, span, far):
    """(mono, keyword arguments of Desk.place, seconds to start before the frame). `count`: how often it sounded before."""
    air = dict(hall=-15) if far else dict(room=-16)
    low = dict(hall=-20) if far else dict(room=-18)
    fx, move, note, hand = (
        dict(bus="fx", **air),
        dict(bus="move", **air),
        dict(bus="chime", **air),
        dict(bus="typing", pan=0.12, room=-16),
    )
    if name in CHIMES:
        return chime(*CHIMES[name]), note, 0
    if name in BLIPS:
        return blip(*BLIPS[name]), move, 0
    if name in THUDS:
        return thud(r, *THUDS[name]), dict(room=-15), 0
    if name.startswith("knock_") and name[6:] in KNOCKS:
        f, ring, pan = KNOCKS[name[6:]]
        return m.knock(r, f, ring), dict(hall=-15, pan=pan), 0
    table = {
        "click": lambda: (click(r), hand, 0),
        "trackpad_press": lambda: (m.trackpad_press(r), hand, 0),
        "trackpad_release": lambda: (m.trackpad_release(r), hand, 0),
        "enter_key": lambda: (m.enter_key(r), dict(hand, pan=0.1), 0),
        "key_click": lambda: (m.key_click(r), dict(hand, pan=-0.05), 0),
        "phone_key": lambda: (m.key_click(r, 1.0, 1.25), dict(hand, pan=0.0), 0),
        "token_tick": lambda: (m.token_tick(r, 1560 if far else 2150), dict(bus="ticks", **low), 0),
        "term_tick": lambda: (m.term_tick(r), low, 0),
        "low_hit": lambda: (m.low_hit(r), dict(room=-20), 0),
        "impact": lambda: (m.impact(r), dict(room=-18), 0),
        "mesh_clank": lambda: (m.mesh_clank(r), dict(room=-10, hall=-18), 0),
        "lock_clunk": lambda: (m.lock_clunk(r), dict(hall=-13), 0.07),
        "server_thunk": lambda: (m.server_thunk(r), dict(hall=-14), 0),
        "slap": lambda: (m.slap(r), dict(room=-13), 0),
        "phone_buzz": lambda: (m.phone_buzz(r), dict(room=-14), 0),
        "printer_chirp": lambda: (m.printer_chirp(r), dict(pan=-0.2, room=-12), 0),
        "power_on": lambda: (m.power_on(r), dict(hall=-14), 0),
        "power_down": lambda: (power_down(r), dict(room=-15), 0),
        "alarm_pulses": lambda: (m.alarm_pulses(), dict(room=-16), 0),
        "wrong_buzz": lambda: (m.wrong_buzz(), dict(room=-20), 0),
        "ui_pulse": lambda: (m.ui_pulse((520, 587, 660, 600)[count % 4]), fx, 0),
        "ui_slide": lambda: (m.ui_slide(r, 800, 2400, 0.3), dict(move, pan=(0.25, 0.0)), 0),
        "bubble": lambda: (m.bubble(300, 900, 0.16), move, 0),
        "pop": lambda: (pop(r, (330, 360, 400)[count % 3], (880, 940, 1040)[count % 3]), fx, 0),
        "pop42": lambda: (pop(r, 520, 1350), fx, 0),
        "dialog_pop": lambda: (dialog_pop(r), dict(room=-15), 0),
        "blip2": lambda: (
            np.concatenate([blip(1760, 1.0, 0.03, 0.06, 0.002), blip(2350, 1.0, 0.035, 0.09, 0.002)]),
            fx,
            0,
        ),
        "router_blips": lambda: (m.router_blips(r), dict(fx, pan=0.25), 0),
        "thud": lambda: (thud(r, 70, 0.07, 1600), dict(room=-18), 0),
        "chime_success": lambda: (
            chime([1046.5, 1318.5, 1567.98, 2093.0], 0.1, 0.75, shimmer=0.12, gains=(0.4, 0.55, 0.75, 1.0)),
            dict(bus="chime", room=-12, hall=-20),
            0,
        ),
        "chime_warm": lambda: (
            chime([698.46, 880.0, 1046.5], 0.11, 0.62, WARM, gains=(0.6, 0.8, 1.0)),
            dict(bus="chime", room=-13),
            0,
        ),
        "scan_short": lambda: (m.scan_sweep(r, 0.2, 600, 1900), move, 0),
        "scan_sweep": lambda: (m.scan_sweep(r, min(1.0, max(0.3, span))), dict(move, pan=(-0.2, 0.2)), 0),
        "data_whirr": lambda: (
            m.data_whirr(r, min(1.2, max(0.32, span)), 600, 2800, 18.0),
            dict(move, pan=(-0.15, 0.35)),
            0,
        ),
        "riser": lambda: (m.riser(r, span + 0.05, 220, 5200, 0.16), dict(bus="move", hall=-16), 0),
        "riser_soft": lambda: (m.riser(r, span, 260, 2600, 0.12), dict(bus="move", hall=-16), 0),
        "whoosh": lambda: (whoosh(r, 0.34, 0.12, 700, 3400, 4600, 1.5, 0.4), move, 0),
        "whoosh_in": lambda: (whoosh(r, 0.32, 0.26, 700, 3400, 1500, 1.4), dict(move, pan=(-0.3, 0.3)), 0),
        "whoosh_long": lambda: (whoosh(r, 0.95, 0.8, 250, 2600, 3800, 1.3), dict(bus="move", hall=-14), 0),
        "whoosh_drain": lambda: (whoosh(r, 0.5, 0.2, 2400, 1500, 250, 1.6), move, 0),
        "fly": lambda: (whoosh(r, 0.75, 0.42, 500, 3600, 5200, 1.2, 0.5), dict(move, pan=(0.0, 0.2)), 0),
        "dive_out": lambda: (thud(r, 64, 0.05, 700), dict(hall=-16), 0),
        "plug_click": lambda: (m.plug_click(r), dict(hall=-18) if far else dict(room=-14), 0),
        "plug_click_hero": lambda: (m.plug_click(r, True), dict(room=-11), 0),
        "plug_out": lambda: (plugs_out(r), dict(room=-14), 0),
        "plug_out1": lambda: (m.plug_out(r), dict(room=-14), 0),
        "cable_snap": lambda: (m.cable_snap(r), dict(hall=-15), 0),
        "cable_rustle": lambda: (m.rustle(r), dict(room=-16), 0),
        "cable_creak": lambda: (m.narrow(r, 0.24, 300, 520), dict(hall=-15), 0),
        "door_creak": lambda: (m.narrow(r, 0.34, 480, 720, wobble=0.05), dict(hall=-12), 0),
        "slide_scrape": lambda: (m.slide(r, 0.36, 250, 1000, 85), dict(hall=-14, pan=(0.2, -0.15)), 0),
        "drawer_slide": lambda: (m.slide(r, 0.42, 250, 900, 95, rattle=9, rise=1.6), dict(room=-14), 0),
        "laptop_down": lambda: (m.laptop_down(r), dict(pan=0.2, room=-15), 0),
        "label_feed": lambda: (m.label_feed(r), dict(room=-13), 0),
        "cutter_snip": lambda: (m.cutter_snip(r), dict(room=-13), 0.02),
        "sleeve": lambda: (m.cloth(r, 0.14, 400, 1500), dict(room=-16, pan=0.1), 0),
        "paper_take": lambda: (m.cloth(r, 0.15, 1800, 6000), dict(room=-16), 0),
        "tap": lambda: (m.finger_tap(r), dict(room=-14, pan=0.05), 0),
        "tick": lambda: (m.clock_tick(r), dict(room=-10), 0),
        "quiz_tick": lambda: (m.clock_tick(r, 1.15), dict(room=-13, pan=(-0.3, 0.0, 0.3)[count % 3]), 0),
        "stopwatch_click": lambda: (m.two_ticks(r), dict(room=-14), 0),
        "relay_tick": lambda: (m.note_tick(r, 700 * (1 + r.uniform(-0.03, 0.03))), low, 0),
        "count_tick": lambda: (m.note_tick(r, 880 * SEMI**count, 0.012), dict(hall=-18), 0),
        "piano_note": lambda: (piano_note(r, count), dict(bus="chime", hall=-15), 0),
        "letter_tick": lambda: (three_letters(r), dict(room=-13), 0),
        "rollers": lambda: (m.rollers(r), dict(room=-14, pan=(-0.3, 0.0)), 0),
        "lock_rattle": lambda: (m.jingle(r, 5, 2000, 3600, 0.4), dict(hall=-14), 0),
        "metal": lambda: (m.jingle(r, 2, 1700, 2700, 0.25), dict(hall=-14), 0),
        "key_jingle": lambda: (m.jingle(r, 5, 3000, 5000, 0.35), dict(hall=-15), 0),
        "bigline": lambda: (m.big_line(r), dict(room=-20), 0),
        "card": lambda: (m.card_lands(r), dict(room=-15), 0.06),
        "marker": lambda: (m.marker_stroke(r, min(3.0, max(0.15, span))), dict(room=-18, pan=(-0.25, 0.25)), 0),
        "drone": lambda: (m.drone(span), dict(bus="drone"), 0),
    }
    if name not in table:
        raise SystemExit(f'mix.py: no sound called "{name}"')
    return table[name]()


def stand_in(name, r, count, far):
    """The calculated sound in the place of one that is not fetched; its loudest moment too falls on the picture."""
    other, lead = recorded.STAND_IN[name]
    y, kw, before = play(other, r, count, 1.5, far)
    return y, kw, before or lead


class Desk:
    """Buses of the mix. float32: a film of three minutes has 8.6 million samples a channel."""

    def __init__(self, n):
        self.n, self.bus, self.hits, self.lent = n, {}, [], {}

    def on(self, name):
        if name not in self.bus:
            self.bus[name] = np.zeros((self.n, 2), np.float32)
        return self.bus[name]

    def place(self, t, mono, level, *, bus="fx", pan=0.0, room=None, hall=None):
        """level: peak dBFS; pan -1..1, or (from, to) for a sweep; room and hall: how much of it echoes there."""
        p = np.linspace(pan[0], pan[1], len(mono)) if isinstance(pan, tuple) else np.full(len(mono), float(pan))
        stereo = np.stack([mono * np.minimum(1, 1 - p), mono * np.minimum(1, 1 + p)], 1) * db(level)
        at = ns(t)
        a, b = max(0, at), min(self.n, at + len(stereo))
        for name, gain in ((bus, 0), ("+room", room), ("+hall", hall)):
            if gain is not None and b > a:
                self.on(name)[a:b] += stereo[a - at : b - at] * db(gain)

    def lay_down(self, t, stereo, level, *, bus="fx", room=None, hall=None):
        """A recording: it is stereo already."""
        at = ns(t)
        a, b = max(0, at), min(self.n, at + len(stereo))
        for name, gain in ((bus, 0), ("+room", room), ("+hall", hall)):
            if gain is not None and b > a:
                self.on(name)[a:b] += (stereo[a - at : b - at] * db(level + gain)).astype(np.float32)

    def note(self, t, y, level):
        """Remembers when a sound hits: where its loudest 10 ms begin."""
        e = uniform_filter1d(
            np.sum(np.asarray(y, np.float64).reshape(len(y), -1) ** 2, axis=1), ns(0.01), mode="constant"
        )
        k = int(np.argmax(e))
        a = max(0, k - ns(0.05))
        self.hits.append((t + (a + int(np.argmax(e[a : k + 1] > 0.16 * e[k]))) / SR, level))


def seeded(key):
    return np.random.default_rng([SEED, zlib.crc32(key.encode())])


def lay(plan, n):
    desk, log, seen, counts = Desk(n), [], Counter(), Counter()
    rooms = plan["rooms"]
    sounds = sorted(plan["sounds"], key=lambda s: s["frame"])
    typing = {"key_click", "phone_key", "token_tick"}
    marks = sorted({s["frame"] for s in sounds if s["sound"] not in typing})
    for i, s in enumerate(sounds):
        name, level = s["sound"], s["db"] - TRIM.get(s["sound"], 0)
        seen[(s["shot"], name)] += 1
        r = seeded(f"{s['shot']}.{name}.{seen[(s['shot'], name)]}")
        t = s["frame"] / FPS
        far = next((x["room"] for x in rooms if x["from"] <= s["frame"] < x["to"]), "desk") in FAR
        if "char" in s and name != "token_tick":  # one key of a typed text
            ch, soft = s["char"], name == "phone_key"
            space = ch == " "
            pitch = (0.82 if space else 1.0) * (1 + r.uniform(-0.05, 0.05)) * (1.25 if soft else 1)
            level += r.uniform(-1.8, 0.6) + (0.5 if space else 0)
            pan = float(
                np.clip((-0.14 if ch.lower() in "qwertasdfgzxcvb12345" else 0.12) + r.normal(0, 0.05), -0.3, 0.3)
            )
            desk.place(t, m.key_click(r, 1.45 if space else 1.0, pitch), level, bus="typing", pan=pan, room=-17)
            gap = (
                next(
                    (
                        x["frame"] - s["frame"]
                        for x in sounds[i + 1 : i + 9]
                        if x["sound"] == name and x["shot"] == s["shot"] and x["frame"] > s["frame"]
                    ),
                    3,
                )
                / FPS
            )
            desk.place(t + min(gap, 0.12) * r.uniform(0.55, 0.7), m.key_up(r, pitch), level - 15, bus="typing", pan=pan)
            continue
        # what is counted starts again in every shot
        k = counts[(s["shot"], name) if name in ("count_tick", "quiz_tick") else name]
        counts[(s["shot"], name) if name in ("count_tick", "quiz_tick") else name] += 1
        said = dict(frame=s["frame"], shot=s["shot"], sound=name, db=s["db"])
        if name in recorded.samples():
            y, kw, before = recorded.recording(name, k, (s["until"] - s["frame"]) / FPS if s.get("until") else None)
            desk.lay_down(t - before, y, level, **kw)
            desk.note(t - before, y, level)
            log.append(dict(said, seconds=round(len(y) / SR, 2), why=s["why"], recorded=True))
            continue
        end = s.get("until") or next((f for f in marks if f > s["frame"]), plan["frames"])
        if name in recorded.STAND_IN:
            y, kw, before = stand_in(name, r, k, far)
            desk.lent[name] = said["standIn"] = recorded.STAND_IN[name][0]
        else:
            y, kw, before = play(name, r, k, (end - s["frame"]) / FPS if name in TRAVELS else 0.5, far)
        if name == "token_tick":
            level += r.uniform(-1, 0.5)
        if name == "drone":  # its level is an RMS, all others are peaks
            level -= 20 * math.log10(math.sqrt(np.mean(y[int(len(y) * 0.8) : int(len(y) * 0.97)] ** 2)))
        desk.place(max(0.0, t - before), y, level, **kw)
        if name not in typing:
            desk.note(max(0.0, t - before), y, level)
        if name != "token_tick":
            log.append(dict(said, seconds=round(len(y) / SR, 2), why=s["why"]))
    return desk, log


# ---------------------------------------------------------------- rooms and silences


def ambience(plan, n):
    """Beds are loops that fit the film a whole number of times, so its end runs into its beginning."""
    parts, tone = 4, []
    for r in plan[
        "rooms"
    ]:  # a room begins 4 frames before its cut; one shorter than 20 frames keeps the last one's tone
        if tone and (r["room"] == tone[-1][0] or r["to"] - r["from"] < 20):
            tone[-1][2] = r["to"]
        else:
            if tone:
                tone[-1][2] = r["from"] - 4
            tone.append([r["room"], r["from"] - 4 if tone else 0, r["to"]])
    win = np.hanning(ns(0.3))
    win /= win.sum()
    pad = len(win)
    out = np.zeros((n, 2), np.float32)
    used = {t[0] for t in tone}
    beds = m.make_beds(np.random.default_rng(SEED + 1), n // parts)
    for name in used:
        power = np.zeros(n)
        for room, a, b in tone:
            if room == name:
                power[ns(a / FPS) : ns(b / FPS)] = db(ROOM_DB[name]) ** 2
        power = signal.fftconvolve(np.concatenate([power[-pad:], power, power[:pad]]), win, mode="same")[pad : pad + n]
        out += (
            np.tile(beds[name].astype(np.float32), (parts, 1))[:n]
            * np.sqrt(np.clip(power, 0, None)).astype(np.float32)[:, None]
        )
    hush = np.zeros(n)  # dB
    for h in plan["hushes"]:
        a, b = ns(h["from"] / FPS), min(n, ns(h["to"] / FPS))
        depth = -70.0 if h["db"] is None else float(h["db"])
        fall, rise = min(b - a, ns(0.06)), min(b - a, ns(0.1))
        curve = np.full(b - a, depth)
        curve[:fall] = np.linspace(0, depth, fall) if a == 0 or hush[a - 1] == 0 else depth
        if h["db"] is not None:
            curve[-rise:] = np.linspace(depth, 0, rise)
        hush[a:b] = np.minimum(hush[a:b], curve)
        if h["db"] is None:
            e = min(n, b + rise)
            hush[b:e] = np.minimum(hush[b:e], np.linspace(depth, 0, rise)[: e - b])
    return out * db(hush).astype(np.float32)[:, None], tone


# ---------------------------------------------------------------- voice and loudness


def process_voice(voice):
    """Rumble off, 2:1 above -18 dBFS, one make-up gain. No sample changes its place."""
    x = hp(voice * db(-21.0 - m.integrated_lufs(voice)), 70)
    att, rel = 1 - math.exp(-1 / (0.003 * SR)), 1 - math.exp(-1 / (0.120 * SR))
    env, e = np.empty(len(x)), 0.0
    for i, p in enumerate((x**2).tolist()):
        e += (att if p > e else rel) * (p - e)
        env[i] = e
    over = 10 * np.log10(env + 1e-12) + 18.0
    cut = np.where(over >= 3, over, np.where(over > -3, (over + 3) ** 2 / 12, 0.0)) / 2
    y = x * db(-cut)
    return y * db(VOICE_LUFS_PER_CH - m.integrated_lufs(y)), round(float(cut.max()), 2)


def true_peaks(x):
    n, step, pad = len(x), SR * 20, 256
    out = np.max(np.abs(x), axis=1).astype(np.float64)
    for a in range(0, n, step):
        lo, hi = max(0, a - pad), min(n, a + step + pad)
        up = (
            np.abs(signal.resample_poly(x[lo:hi], 4, 1, axis=0)).max(axis=1)[: (hi - lo) * 4].reshape(-1, 4).max(axis=1)
        )
        b = min(n, a + step)
        out[a:b] = np.maximum(out[a:b], up[a - lo : b - lo])
    return np.maximum(out, np.concatenate([out[1:], out[-1:]]))


def limit(x, peaks, gain_db):
    need = np.minimum(1.0, db(CEILING_DBTP - gain_db) / np.maximum(peaks, 1e-12))
    look = ns(0.004)
    held = minimum_filter1d(np.concatenate([need, np.ones(look)]), size=look, origin=-(look // 2), mode="nearest")[
        : len(x)
    ]
    a, g, env = 1 - math.exp(-1 / (0.07 * SR)), 1.0, np.empty(len(x))
    for i, v in enumerate(held.tolist()):
        g = v if v < g else g + (v - g) * a
        env[i] = g
    smooth = np.convolve(np.concatenate([np.full(look - 1, env[0]), env]), np.ones(look) / look, mode="valid")
    return x * (smooth * db(gain_db)).astype(np.float32)[:, None], smooth


def loudness_of_frames(x, frames, seconds=0.4):
    c = np.concatenate([[0], np.cumsum(np.sum(m.k_weight(x.astype(np.float64)) ** 2, axis=1))])
    mid = (np.arange(frames) + 0.5) * SR / FPS
    a, b = (np.clip(mid + k * seconds * SR / 2, 0, len(x)).astype(int) for k in (-1, 1))
    return -0.691 + 10 * np.log10((c[b] - c[a]) / (seconds * SR) + 1e-12)


def has_vfx(plan):
    """Does a piece of our own effects play in this film? Its plate says so: "<film>.vfx-<shot>-<language>"."""
    return any(".vfx-" in str(s.get("plate")) for s in plan["shots"])


def voice_first(bed, voice, lead=7.0, strike=4.0, most=15.0):
    """A film with VFX pieces has many large effects right on the words. While the voice speaks, everything else stays `lead` dB under it:
    the first 40 ms of a hit pass (its strike, at most `strike` dB over the voice), then its tail steps back; between the words all of it comes up again.
    Gives the bed, and by how many dB it stepped back, one value for every 10 ms."""
    n, hop = len(voice), ns(0.01)
    at = np.arange(hop // 2, n, hop)

    def loud(x, seconds):
        c = np.concatenate([[0], np.cumsum(np.sum(m.k_weight(x.astype(np.float64)) ** 2, axis=1))])
        a, b = (np.clip(at + k * seconds * SR / 2, 0, n).astype(int) for k in (-1, 1))
        return -0.691 + 10 * np.log10((c[b] - c[a]) / (seconds * SR) + 1e-12)

    v = loud(np.stack([voice, voice], 1), 0.3)
    speaks = np.clip((v - (np.percentile(v, 90) - 20)) / 8, 0, 1)
    need = np.clip(lead - (v - loud(bed, 0.06)), 0, most) * speaks
    up, down, e, env = 1 - math.exp(-0.01 / 0.035), 1 - math.exp(-0.01 / 0.16), 0.0, np.empty(len(at))
    for i, x in enumerate(need.tolist()):
        e += (x - e) * (up if x > e else down)
        env[i] = e
    hard = np.clip(loud(bed, 0.03) - v - strike, 0, most) * speaks
    env = np.maximum(env, np.convolve(np.pad(maximum_filter1d(hard, 5), 1, mode="edge"), np.ones(3) / 3, mode="valid"))
    return bed * db(-np.interp(np.arange(n), at, env)).astype(np.float32)[:, None], env


def thin(sounds, gap=0.95):
    """Not every small thing needs a sound: the strongest one in `gap` seconds stays (two on the same picture may stay together), the others
    are left out. Four sounds in a second hide the voice, and none of them is heard as itself. The letters of a typed text do not count:
    they stay, and they push nothing out.
    """
    typed = [i for i, s in enumerate(sounds) if s.get("char")]
    keep = []
    for i in sorted(set(range(len(sounds))) - set(typed), key=lambda i: (-sounds[i]["db"], sounds[i]["frame"], i)):
        s = sounds[i]
        same = sum(sounds[k]["frame"] == s["frame"] for k in keep)
        alone = not same and all(abs(sounds[k]["frame"] - s["frame"]) >= gap * FPS for k in keep)
        if alone or same == 1:
            keep.append(i)
    return [sounds[i] for i in sorted(typed + keep)]


def rms(x, at, seconds):
    """dB (the power of both channels) in a window round each sample number of `at`"""
    c = np.concatenate([[0], np.cumsum(np.sum(np.asarray(x, np.float64).reshape(len(x), -1) ** 2, axis=1))])
    a, b = (np.clip(at + k * seconds * SR / 2, 0, len(x)).astype(int) for k in (-1, 1))
    return 10 * np.log10((c[b] - c[a]) / np.maximum(b - a, 1) + 1e-12)


SPEECH = [500, 4000]  # Hz, the band in which words are understood
STEP = 0.005  # seconds between two values of the curves below


def in_speech(x):
    return signal.sosfiltfilt(m.sos("bandpass", SPEECH, 2), x, axis=0)


def speaking(voice):
    """Every 5 ms: (sample numbers, the level of the voice in its own band, 0..1: does it speak)"""
    at = np.arange(ns(STEP / 2), len(voice), ns(STEP))
    v = in_speech(voice)
    v = np.stack([v, v], 1)
    short = rms(v, at, 0.06)
    return at, rms(v, at, 0.2), np.clip((short - (np.percentile(short, 90) - 24)) / 8, 0, 1)


UNDER = {"band": 23.0, "rest": 17.0}  # dB under the voice while it speaks: in the band of speech, and outside it
HIT = {"band": 11.0, "rest": 8.0}  # the same in the first moment of a great hit


def voice_on_top(bed, voice, hits, pause=13.0, first=0.05, apart=1.0, gap=0.45, most=45.0):
    """For films with "upper": 60. The voice is always in front, the effects are felt behind it:
    1. while the voice speaks, and in the short breaths between its words (`gap` s), all effects stay UNDER it;
    2. only the `first` 50 ms of a great hit (one in `apart` s) may come nearer, to HIT, never over the voice;
    3. in a real pause they come up to `pause` dB under the voice's usual level, slowly, so that nothing pumps.
    Gives the effects, by how many dB they stepped back (one value every 5 ms), and what was kept."""
    n = len(voice)
    at, v, speaks = speaking(voice)
    usual = float(np.median(v[speaks > 0.5]))
    talk = maximum_filter1d(speaks, int(gap / STEP) | 1)
    # the voice's own loudness round each moment, not the hole between two syllables
    level = np.maximum(maximum_filter1d(v, 61), usual - 5)
    great, last = np.zeros(len(at), bool), -9.0
    for second, loud in sorted(hits):
        if loud >= -13 and second - last >= apart:
            last = second
            i = int(second / STEP)
            great[max(0, i - 1) : i + int(first / STEP)] = True
    fall, rise = 1 - math.exp(-STEP / 0.006), 1 - math.exp(-STEP / 0.16)

    def hold(x, under, hit):
        y = np.maximum(rms(x, at, 0.04), rms(x, at, 0.012) - 3)
        speech = np.clip(y - np.where(great, level - hit, level - under), 0, most)
        need = speech * talk + np.clip(y - (usual - pause), 0, most) * (1 - talk)
        env, g = np.empty(len(at)), 0.0
        for i, w in enumerate(need.tolist()):
            g += (w - g) * (fall if w > g else rise)
            env[i] = g
        return x * db(-np.interp(np.arange(n), at, env)).astype(np.float32)[:, None], env

    band = in_speech(bed).astype(np.float32)
    a, b = hold(band, UNDER["band"], HIT["band"]), hold(bed - band, UNDER["rest"], HIT["rest"])
    kept = dict(bandUnderDb=UNDER["band"], restUnderDb=UNDER["rest"], hits=int(round(great.sum() * STEP / first)))
    return a[0] + b[0], np.maximum(a[1], b[1]), kept


def lufs(power):
    return round(float(-0.691 + 10 * np.log10(np.mean(10 ** ((power + 0.691) / 10)))), 1) if len(power) else None


def how_clear(voice, bed, effects):
    """Measured on the finished mix, every 5 ms: in the band of speech the voice against everything else (0.2 s), and how loud the effects are."""
    at, v, speaks = speaking(voice)
    on = speaks > 0.5
    lead = (v - rms(in_speech(bed), at, 0.2))[on]
    k = np.concatenate([[0], np.cumsum(np.sum(m.k_weight(np.asarray(effects, np.float64)) ** 2, axis=1))])
    a, b = (np.clip(at + q * 0.05 * SR, 0, len(voice)).astype(int) for q in (-1, 1))
    loud = -0.691 + 10 * np.log10((k[b] - k[a]) / (0.1 * SR) + 1e-12)
    return dict(
        band=SPEECH,
        over5dBPercent=round(float((lead >= 5).mean() * 100), 1),
        lowest5percent=round(float(np.percentile(lead, 5)), 1),
        median=round(float(np.median(lead)), 1),
        effectsLufsBetweenWords=lufs(loud[~on]),
        effectsLufsUnderVoice=lufs(loud[on]),
        effectsHeardPercent=round(float((loud > -34).mean() * 100), 1),
    )


def standing_out(voice, effects, log):
    """How far each effect stands over (+) or under (-) the voice in the first 60 ms after its picture, K-weighted; only where the voice speaks without a pause."""
    _, _, speaks = speaking(voice)
    sure = minimum_filter1d(speaks, 53) > 0.5
    at = np.array([ns(e["frame"] / FPS + 0.03) for e in log if e["db"] >= -16])
    if not len(at):
        return None
    v = rms(m.k_weight(np.stack([voice, voice], 1)), at, 0.4)
    d = rms(m.k_weight(np.asarray(effects, np.float64)), at, 0.06) - v
    d = d[sure[np.minimum(at // ns(STEP), len(sure) - 1)]]
    if not len(d):
        return None
    return dict(
        hits=len(d),
        medianDb=round(float(np.median(d)), 1),
        overTheVoicePercent=round(float((d > 0).mean() * 100)),
        loudestDb=round(float(d.max()), 1),
    )


def faults(report):
    """Every limit that is not kept: its value, what is allowed, and what to do."""
    bad, loud, peak, off = [], report["integratedLufs"], report["truePeakDbtp"], report["voiceOffsetMs"]
    if not abs(loud - TARGET_LUFS) <= 0.5:
        bad.append(
            f"loudness {loud} LUFS, allowed {TARGET_LUFS - 0.5} to {TARGET_LUFS + 0.5}: is voice.wav nearly silent, or only "
            "a few words long? Listen to it"
        )
    if not peak <= -1.0:
        bad.append(
            f"true peak {peak} dBTP, allowed -1.0 at most: a single sound is too loud, lower its db in film.json"
        )
    if not abs(off) <= 0.1:  # the high-pass alone may turn a sample or two
        bad.append(
            f"voice offset {off} ms, allowed -0.1 to 0.1: the voice was not found at its place in the finished sound. "
            "Speech and noise are always found; an artificial tone is not, because it looks the same after every wave: "
            "then voice.wav is no recording of a voice. Else a sound as loud as the voice lies over it: lower it"
        )
    return bad


def finish(report, plan, folder, log, tone, lent, tune=None, tight=()):
    """Writes mix.json, gives the mix its name and says how it came out. `lent`: the calculated sounds that stand in for recorded ones."""
    made = next((a.split("=", 1)[1] for a in sys.argv if a.startswith("--made=")), "")
    bad = faults(report)
    good = not bad
    (folder / "mix.json").write_text(
        json.dumps(
            dict(
                made=made,
                good=good,
                frames=plan["frames"],
                report=report,
                sounds=log,
                rooms=tone,
                hushes=plan["hushes"],
            ),
            indent=1,
        )
        + "\n"
    )
    (folder / "mix.part.wav").replace(folder / ("mix.wav" if good else "mix-wrong.wav"))
    said = f"{len(log)} sounds and {len(plan['sounds']) - len(log)} letters: {report['integratedLufs']} LUFS, true peak {report['truePeakDbtp']} dBTP"
    if "voiceLeadDb" in report:
        lead = report["voiceLeadDb"]
        said += f", voice offset {report['voiceOffsetMs']} ms, the voice {lead['median']} dB over the rest ({lead['lowest5percent']} at the tightest 5 %)"
    print(said)
    if tune is not None:
        u = report["music"]["underVoiceDb"]
        print(
            f"  music: {u['median']} dB under the voice while it speaks ({u['lowest5percent']} at the tightest 5 %, {u['least']} at the least)"
        )
    if "voiceFirst" in report:
        f = report["voiceFirst"]
        print(
            f"  voice first: the effects step back by up to {f['mostDb']} dB, more than 3 dB in {f['secondsOver3Db']} s, more than 8 dB in {f['secondsOver8Db']} s"
        )
    if "voiceClear" in report:
        c, o = report["voiceClear"], report["effectsStandOut"]
        print(
            f"  voice on top, 500 to 4000 Hz: 5 dB and more over everything else in {c['over5dBPercent']} % of its time; the effects {c['effectsLufsBetweenWords']} LUFS between the words, {c['effectsLufsUnderVoice']} under them"
            + (
                f"; the first 60 ms of {o['hits']} hits: {o['medianDb']} dB against the voice in the middle, {o['overTheVoicePercent']} % stand over it"
                if o
                else ""
            )
        )
        lead = report["voiceLeadDb"]
        if lead["median"] < 17 or lead["lowest5percent"] < 9:
            print(
                "  LOOK: the voice needs 17 dB over the rest, 9 at the tightest 5 %: fewer or quieter sounds, or a quieter music"
            )
    if lent:
        print(
            f"  calculated in the place of recorded ones: {', '.join(sorted(lent))}. The recorded ones are better, free and fetched once: npm run news -- sounds"
        )
    for t in tight if "voiceClear" not in report else ():
        if t["leadDb"] < 3 and t["sounds"]:
            print(f"  loud under the voice at f{t['from']}-{t['to']} ({t['leadDb']} dB): {', '.join(t['sounds'])}")
    if not good:
        raise SystemExit("OUT OF LIMITS, nothing is made from this sound:\n  " + "\n  ".join(bad))


def main():
    argv = [a for a in sys.argv[1:] if not a.startswith("--")]
    plan_file, voice_file, folder = Path(argv[0]), Path(argv[1]), Path(argv[2])
    plan = json.loads(plan_file.read_text())
    frames = plan["frames"]
    spoken_for = argv[1] != "-"  # "-": the film has no recording yet; music, effects and rooms are mixed alone
    sr, raw = wavfile.read(voice_file) if spoken_for else (SR, np.zeros(frames * 1600, np.int16))
    if sr != SR or raw.ndim != 1 or raw.dtype != np.int16 or abs(len(raw) - frames * 1600) > 1600:
        raise SystemExit(
            f"mix.py: {voice_file.name} has to be 48 kHz, mono, 16 bit and as long as the film: {frames} frames, it has {len(raw) / 1600:.1f}"
        )
    n = frames * 1600
    voice_in = np.pad(raw[:n], (0, max(0, n - len(raw)))) / 32768.0
    voice, reduction = process_voice(voice_in) if spoken_for else (np.zeros(n), 0.0)

    upper = plan.get("upper") == 60
    if upper:
        asked = len(plan["sounds"])
        plan = {**plan, "sounds": thin(plan["sounds"])}
        if len(plan["sounds"]) < asked:
            print(f"{len(plan['sounds'])} of {asked} sounds stay, the weaker of two within a second are left out")
    desk, log = lay(plan, n)
    active = m.envelope_activity(voice)
    duck = (1 - (1 - db(-4.0)) * active)[:, None]
    ir = np.random.default_rng(SEED + 2)
    irs = {"+room": m.impulse(ir, 0.32, 0.4, 0.009, 6500), "+hall": m.impulse(ir, 1.25, 1.3, 0.022, 4500)}
    bed = np.zeros((n, 2), np.float32)
    # how far the band of speech goes down under the voice; with "upper" voice_on_top does it
    depth = {"ticks": -6.0, "fx": -7.0, "chime": -10.0, "move": -7.0, "+room": -7.0, "+hall": -7.0} if not upper else {}
    for name in list(desk.bus):
        x = desk.bus.pop(name)
        if name in irs:
            x = m.reverb(x, irs[name])
        if name == "move" and not upper:
            x = x * duck
        bed += carve(x, active, depth[name]) if name in depth else x
        del x
    stepped = None
    if upper and spoken_for:
        bed, stepped, kept = voice_on_top(bed, voice, desk.hits)
    alone = bed.copy() if upper else None  # the effects without music and rooms, for the measures
    tune = None
    if plan.get("music"):  # only then: a film without it stays the same to the last bit
        import music

        tune = music.bed(plan["music"], n, voice, VOICE_LUFS_PER_CH + 3.01)
    # what is already ringing also goes quiet in a silence
    gate = np.ones(n, np.float32)
    for h in plan["hushes"]:
        if h["db"] is None and h.get("stop") or h["db"] is not None and h["db"] <= -16:
            a, b = ns(h["from"] / FPS), ns(h["to"] / FPS)
            r = ns(0.01) if h["db"] is None else ns(0.06)
            low = 0.0 if h["db"] is None else db(h["db"])
            gate[a:b] = low
            gate[a : a + r] = np.linspace(1, low, r)[: max(0, n - a)]
    bed *= gate[:, None]
    if upper:
        alone *= gate[:, None]
    if tune is not None:
        k = ns(0.02)
        tune *= (
            signal.oaconvolve(np.pad(gate, k, mode="edge"), np.ones(k) / k, mode="same")[k:-k]
            .clip(0, 1)
            .astype(np.float32)[:, None]
        )  # it sounds all the time, so it goes and comes in 20 ms
        bed += tune
    air, tone = ambience(plan, n)
    bed += carve(air, active, -3.0)
    del air
    if (
        spoken_for and not upper and has_vfx(plan)
    ):  # only then: a film without VFX pieces stays the same to the last bit
        bed, stepped = voice_first(bed, voice)
    mix = bed + voice.astype(np.float32)[:, None]
    edge = ns(0.003)
    for x in (mix, bed):
        x[:edge] *= np.linspace(0, 1, edge)[:, None]
        x[-edge:] *= np.linspace(1, 0, edge)[:, None]

    peaks, gain = true_peaks(mix), 0.0
    for _ in range(5):
        out, smooth = limit(mix, peaks, gain)
        measured = m.integrated_lufs(out)
        if abs(measured - TARGET_LUFS) < 0.03:
            break
        gain += TARGET_LUFS - measured
    folder.mkdir(parents=True, exist_ok=True)
    m.write_wav(folder / "mix.part.wav", out, np.random.default_rng(SEED + 3))
    report = m.ffmpeg_measure(folder / "mix.part.wav")
    report.update(limiterMostDb=round(float(-20 * np.log10(smooth.min())), 2), voiceCompressorMostDb=reduction)
    # the voice's place: the finished mix against the file it came from
    k = ns(0.2)

    def shift(a, b):
        size = 1 << int(np.ceil(np.log2(2 * (b - a))))
        corr = np.fft.irfft(np.fft.rfft(out[a:b].mean(axis=1), size) * np.conj(np.fft.rfft(voice_in[a:b], size)), size)
        return round((int(np.argmax(np.concatenate([corr[-k:], corr[:k]]))) - k) * 1000 / SR, 3)

    # a long film: its first and its last three minutes, which needs a quarter of the memory
    long = ns(180)
    if not spoken_for:
        report.update(voiceOffsetMs=0.0, voice="none yet")
        return finish(report, plan, folder, log, tone, desk.lent)
    report["voiceOffsetMs"] = shift(0, n) if n <= ns(300) else max(shift(0, long), shift(n - long, n), key=abs)
    # how clear the voice stays: the voice against everything else, on the frames where it speaks
    v = loudness_of_frames(np.stack([voice, voice], 1) * db(gain), frames)
    lead = v - loudness_of_frames(bed * db(gain), frames)
    spoken = v > -30
    tight = []
    for f in np.flatnonzero(spoken & (lead < 6)):
        if tight and f - tight[-1]["to"] <= 6:
            tight[-1].update(to=int(f), leadDb=round(min(tight[-1]["leadDb"], float(lead[f])), 1))
        else:
            tight.append({"from": int(f), "to": int(f), "leadDb": round(float(lead[f]), 1)})
    for t in tight:
        t["sounds"] = sorted(
            {f"{e['shot']} {e['sound']}@{e['db']:g}" for e in log if t["from"] - 12 <= e["frame"] <= t["to"] + 6}
        )
    report["voiceLeadDb"] = dict(
        median=round(float(np.median(lead[spoken])), 1),
        lowest5percent=round(float(np.percentile(lead[spoken], 5)), 1),
        under6=tight,
    )
    if stepped is not None:
        hop = STEP if upper else 0.01
        report["voiceFirst"] = dict(
            mostDb=round(float(stepped.max()), 1),
            secondsOver3Db=round(float((stepped > 3).sum() * hop), 1),
            secondsOver8Db=round(float((stepped > 8).sum() * hop), 1),
        )
    if upper:
        report["voiceFirst"].update(kept)
        report["voiceClear"] = how_clear(voice * db(gain), bed * np.float32(db(gain)), alone * np.float32(db(gain)))
        report["effectsStandOut"] = standing_out(voice, alone, log)
    if tune is not None:  # the bed alone against the voice
        t = loudness_of_frames(tune * db(gain), frames)
        inside = np.zeros(frames, bool)
        for p in plan["music"]["parts"]:
            inside[math.ceil(p["from"]) + 6 : int(p["to"]) - 6] = True
        near, say = (loudness_of_frames(x * db(gain), frames, 0.2) for x in (tune, np.stack([voice, voice], 1)))
        on = inside & (
            active[((np.arange(frames) + 0.5) * SR / FPS).astype(int)] > 0.6
        )  # frames with a voice, not the pauses beside them
        under = say - near
        report["music"] = dict(
            underVoiceDb=dict(
                median=round(float(np.median(under[on])), 1),
                lowest5percent=round(float(np.percentile(under[on], 5)), 1),
                least=round(float(under[on].min()), 1),
            ),
            parts=[
                dict(p, lufs=round(float(np.median(t[math.ceil(p["from"]) : int(p["to"])])), 1))
                for p in plan["music"]["parts"]
            ],
        )
    if "--stems" in sys.argv:
        if tune is not None:
            m.write_wav(folder / "mix-music.wav", tune * db(gain), np.random.default_rng(1))
            bed = bed - tune
        for name, x in (("voice", np.stack([voice, voice], 1)), ("effects", bed)):
            m.write_wav(folder / f"mix-{name}.wav", x * db(gain), np.random.default_rng(1))
    finish(report, plan, folder, log, tone, desk.lent, tune, tight)


def names():
    """Every name of names.json can be played, and nothing plays that is not in it; the 28 recorded ones also without their recordings."""
    known = json.loads((Path(__file__).resolve().parent / "names.json").read_text())
    for name, (other, _) in recorded.STAND_IN.items():
        assert name in known and other in known and other not in recorded.STAND_IN, name
    for name in recorded.samples():
        for k in range(len(recorded.samples()[name].get("more", [])) + 2):
            y, _, anchor = recorded.recording(name, k)
            assert np.isfinite(y).all() and 0.3 < np.abs(y).max() <= 1.12 and 0 <= anchor < len(y) / SR, name
    for name in known:
        lent = name in recorded.STAND_IN
        y, _, _ = stand_in(name, seeded(name), 0, False) if lent else play(name, seeded(name), 0, 0.5, False)
        assert np.isfinite(y).all() and 0.9 < np.abs(y).max() <= 1.01, name
    print(f"{len(known)} sounds can be played")


if __name__ == "__main__":
    names() if sys.argv[1:] == ["--names"] else main()
