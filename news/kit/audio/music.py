"""The music bed of a film, made here from numbers: a low pulse, a light tick, a warm chord far back. plan.json `music`:
{bpm, level, parts: [{from (frame), beats, mood, enter, leave, goesOn?, gain? (dB more than its mood)}]}; core/music.ts lays the beats on the cues.

One key (A minor) and only the tones of the chord that sounds: Am F C G, two bars each. No melody, nothing sudden.
Moods: "news" pulse, soft kick, tick and chord; "thin" single beats and a far chord; "soft" the chord, a beat now and then.
"""

import zlib

import numpy as np
from scipy import signal
from scipy.ndimage import maximum_filter1d

import instruments as m
from instruments import FPS, SR, add, attack, bp, db, decay, glide, hp, lp, norm, ns, release, sine

BAR, CHORD = 4, 8  # beats of a bar, beats a chord stays
ROOTS = (110.0, 87.31, 130.81, 98.0)
CHORDS = ((220.0, 261.63, 329.63), (220.0, 261.63, 349.23), (196.0, 261.63, 329.63), (196.0, 246.94, 293.66))
# how loud each layer is, and how loud the whole mood is beside "news" (dB)
MOODS = {
    "news": dict(
        pulse=(1, 0.4, 0.62, 0.4, 0.85, 0.4, 0.62, 0.5),
        octave=1,
        ring=0.15,
        kick=(0, 2),
        tick=(0, 0.55, 0.5, 0.55, 0, 0.55, 0.5, 0.7),
        chord=0.17,
        whole=0.0,
    ),
    "thin": dict(
        pulse=(1, 0, 0.6, 0, 0.85, 0, 0.6, 0),
        octave=2,
        ring=0.12,
        kick=(),
        tick=(0, 0, 0.5, 0, 0, 0, 0.5, 0),
        chord=0.15,
        whole=-4.5,
    ),
    "soft": dict(pulse=(1, 0, 0, 0, 0.7, 0, 0, 0), octave=1, ring=0.32, kick=(), tick=(0,) * 8, chord=0.26, whole=-3.0),
}
DUCK_DB = -3.5  # under the voice
LEAST_DB, SOFTER_DB = 16.0, 12.0
RIDE_DB = 2.0  # what that costs in the middle, given back, so that the bed ends up 0 to 2 dB below its level
STOP = 0.07  # a dead stop: no click, and what the small room still answers


def pulse_note(freq, ring):
    """A muted low string. Its second to fourth partials lie at 200 to 500 Hz, which a phone can play."""
    n = ns(ring * 5)
    y = sum(
        a * sine(freq * k, n) * decay(n, ring / (1 + 0.3 * (k - 1)))
        for k, a in ((1, 0.8), (2, 1), (3, 0.55), (4, 0.3), (5, 0.13), (6, 0.06))
    )
    return norm(release(attack(y, 0.009), ring))


def kick(r):
    n = ns(0.32)
    y = (
        glide(112, 54, n) * decay(n, 0.085)
        + 0.45 * glide(230, 165, n) * decay(n, 0.04)
        + 0.1 * norm(lp(r.standard_normal(n), 1200)) * decay(n, 0.006)
    )
    return norm(release(attack(y, 0.004), 0.08))


def tick(r):
    n = ns(0.05)
    return norm(release(attack(bp(r.standard_normal(n), 4500, 9500) * decay(n, 0.010), 0.0015), 0.015))


def chord_tone(freq, seconds, cents):
    """Soft partials that end near 1200 Hz: warm, and out of the way of a voice's consonants."""
    n, f = ns(seconds), freq * 2 ** (cents / 1200)
    return sum(
        k**-1.5 * db(-6 * max(0.0, np.log2(f * k / 500))) * sine(f * k, n, 1.7 * k) for k in range(1, 7) if f * k < 1400
    )


def chord_at(beat, beats):
    """Which chord, and until which beat: one that would last less than a bar is not begun."""
    k = beat // CHORD
    last = max(0, (beats - BAR) // CHORD)
    k = min(k, last)
    return k, beats if k == last else (k + 1) * CHORD


def play_part(part, beat, seconds_in, whole):
    """(stereo, samples it begins before the part). `seconds_in`, `whole`: beats since the grid began, and how long the grid goes on."""
    mood, beats = MOODS[part["mood"]], part["beats"]
    r = np.random.default_rng([42, zlib.crc32(f"{part['mood']}.{part['index']}".encode())])
    n = ns(beats * beat + 2.0)
    low, light, chords = np.zeros(n), np.zeros((n, 2)), np.zeros((n, 2))
    end = beats - 2 if part["leave"] == "ring" else beats
    soft = part["enter"] == "soft"
    for half in range(end * 2):
        at, k, slot = ns(half / 2 * beat), chord_at(seconds_in + half // 2, whole)[0] % 4, (half + 2 * seconds_in) % 8
        v = mood["pulse"][slot]
        if v:
            add(low, v * r.uniform(0.96, 1.04) * pulse_note(ROOTS[k] * mood["octave"], mood["ring"]), at)
        if slot % 2 == 0 and slot // 2 in mood["kick"] and not (soft and half < 4 * BAR):
            add(low, 0.65 * kick(r), at)
        v = mood["tick"][slot]
        if v and not (soft and half < 2 * BAR):
            y, pan = 0.45 * v * r.uniform(0.9, 1.1) * tick(r), 0.2 if slot % 4 == 1 else -0.2
            for c in (0, 1):
                y_ = y * (1 + (pan if c else -pan))
                light[at : at + len(y_), c] += y_[: max(0, n - at)]
    b = 0
    while b < beats:
        k, until = chord_at(seconds_in + b, whole)
        stop = min(beats, until - seconds_in)
        over = 0.35  # a chord goes while the next one comes
        first, last = b == 0, stop == beats
        length = (stop - b) * beat + (1.0 if last else over)
        come = 0.03 if first and part.get("goesOn") else 0.18 if first and not soft else 0.9 if first else over
        # a middle, and a little beside it that the two sides have the other way round: one speaker plays the middle, whole
        middle, side = (
            sum(chord_tone(f, length, cents * (1 if i % 2 else -1)) for i, f in enumerate(CHORDS[k % 4]))
            for cents in (0, 4)
        )
        for c, sign in ((0, -0.4), (1, 0.4)):
            y = attack(middle + sign * side, come)
            add(chords[:, c], y if last else release(y, over), ns(b * beat))
        b = stop
    out = low[:, None] + light + mood["chord"] * chords
    return out, mood


def leave(x, part, beat):
    """The end on a beat. "stop": dead, 70 ms. "ring": the last chord dies away over the last two beats."""
    end = ns(part["beats"] * beat)
    a, b = (
        (end - ns(2 * beat), end + ns(0.15))
        if part["leave"] == "ring"
        else (end, end + ns(0.03 if part["leave"] == "on" else STOP))
    )
    x[a:b] *= (0.5 + 0.5 * np.cos(np.pi * np.linspace(0, 1, b - a)))[:, None]
    x[b:] = 0
    return x


def smooth(x, seconds):
    win = np.hanning(ns(seconds))
    return signal.oaconvolve(np.pad(x, len(win), mode="edge"), win / win.sum(), mode="same")[len(win) : -len(win)]


def loud(x):
    """Loudness (LUFS) of the 200 ms round every sample."""
    k = m.k_weight(x) ** 2
    return -0.691 + 10 * np.log10(smooth(k.sum(1) if k.ndim == 2 else k, 0.2).clip(1e-9))


def bed(music, n, voice, voice_lufs):
    """The whole bed, `n` samples, in its place and at its level: `level` dB under the voice while it speaks, 3.5 dB more in its pauses."""
    beat = 60 / music["bpm"]
    parts = [dict(p, index=i) for i, p in enumerate(music["parts"])]
    out, room, notes = np.zeros((n, 2)), m.impulse(np.random.default_rng([42, 7]), 0.45, 0.5, 0.008, 3800), []
    for i, p in enumerate(parts):
        j = i  # the grid it is on: its own, or the one of the part it goes on from
        while parts[j].get("goesOn"):
            j -= 1
        before, whole, k = sum(x["beats"] for x in parts[j:i]), sum(x["beats"] for x in parts[j : i + 1]), i + 1
        while k < len(parts) and parts[k].get("goesOn"):
            whole += parts[k]["beats"]
            k += 1
        x, mood = play_part(p, beat, before, whole)
        x = signal.sosfilt(m.sos("highpass", 48), x, axis=0)
        if p.get("goesOn"):  # the other mood goes in 30 ms while this one comes
            x = np.stack([attack(x[:, c], 0.03) for c in (0, 1)], 1)
        x *= db(
            voice_lufs
            + music["level"]
            - DUCK_DB
            + RIDE_DB
            + mood["whole"]
            + p.get("gain", 0)
            - m.integrated_lufs(x[: ns(p["beats"] * beat)])
        )
        if p["enter"] == "soft":
            w = min(len(x), ns(min(2 * BAR, p["beats"]) * beat))
            x[:w] *= db(np.linspace(-12, 0, w))[:, None]
        x = leave(x, p, beat)
        wet = m.reverb(x, room) * db(-13)
        x = x + wet
        at = ns(p["from"] / FPS)
        stop = min(n, at + len(x))
        out[at:stop] += x[: stop - at]
    # the voice pushes it down slowly and holds it between words, so that it does not pump
    active = smooth(maximum_filter1d(m.envelope_activity(voice), size=ns(0.26)), 0.22).clip(0, 1)
    out = m.carve(out, active, -4.0) * db(DUCK_DB * active)[:, None]
    # a word that is said softly gets a softer bed: the bed never comes nearer than LEAST_DB
    near = loud(out) + LEAST_DB - (loud(voice) + 3.01)
    near = np.where(m.envelope_activity(voice) > 0.1, near, 0).clip(0, SOFTER_DB)
    out *= db(-smooth(maximum_filter1d(near, size=ns(0.16)), 0.24))[:, None]
    return out.astype(np.float32)
