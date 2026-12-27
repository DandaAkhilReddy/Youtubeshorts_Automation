"""The instruments of the films: every sound is made here from numbers, none is a recording. Mono arrays, peak 1.0.
Also the rooms (beds), the reverb and the loudness measures. mix.py plays them; NAMES at its top says which are which.
"""

import math
import subprocess

import numpy as np
from scipy import signal
from scipy.io import wavfile

SR = 48000
FPS = 30


def db(x):
    return 10.0 ** (x / 20.0)


def ns(seconds):
    return int(round(seconds * SR))


def tt(n):
    return np.arange(n) / SR


def sos(kind, freq, order=2):
    return signal.butter(order, freq, btype=kind, fs=SR, output="sos")


def lp(x, f, order=2):
    return signal.sosfilt(sos("lowpass", f, order), x)


def hp(x, f, order=2):
    return signal.sosfilt(sos("highpass", f, order), x)


def bp(x, lo, hi, order=2):
    return signal.sosfilt(sos("bandpass", [lo, hi], order), x)


def norm(x):
    p = np.max(np.abs(x))
    return x / p if p > 0 else x


def attack(x, seconds):
    """Raised-cosine fade-in, so no sound starts with a click it did not ask for."""
    n = min(len(x), max(1, ns(seconds)))
    y = x.copy()
    y[:n] *= 0.5 - 0.5 * np.cos(np.pi * np.arange(n) / n)
    return y


def release(x, seconds):
    n = min(len(x), max(1, ns(seconds)))
    y = x.copy()
    y[-n:] *= 0.5 + 0.5 * np.cos(np.pi * np.arange(1, n + 1) / n)
    return y


def decay(n, tau):
    return np.exp(-tt(n) / tau)


def sine(freq, n, phase=0.0):
    return np.sin(2 * np.pi * freq * tt(n) + phase)


def glide(f0, f1, n):
    """A sine whose pitch moves exponentially from f0 to f1."""
    f = f0 * (f1 / f0) ** (np.arange(n) / max(1, n - 1))
    return np.sin(2 * np.pi * np.cumsum(f) / SR)


def add(dst, src, at=0):
    """Mix src into dst starting at sample `at` (clipped at both ends)."""
    a = max(0, at)
    b = min(len(dst), at + len(src))
    if b > a:
        dst[a:b] += src[a - at : b - at]
    return dst


def svf_bandpass(x, fc, q):
    """Time-varying band-pass (topology-preserving state variable filter)."""
    g = np.tan(np.pi * np.clip(fc, 20, SR * 0.45) / SR)
    k = 1.0 / q
    a1 = 1.0 / (1.0 + g * (g + k))
    a2 = g * a1
    a3 = g * a2
    out = np.empty(len(x))
    ic1 = ic2 = 0.0
    xs, a1s, a2s, a3s = x.tolist(), a1.tolist(), a2.tolist(), a3.tolist()
    for i in range(len(xs)):
        v3 = xs[i] - ic2
        v1 = a1s[i] * ic1 + a2s[i] * v3
        v2 = ic2 + a2s[i] * ic1 + a3s[i] * v3
        ic1 = 2 * v1 - ic1
        ic2 = 2 * v2 - ic2
        out[i] = v1
    return out * k


# ---------------------------------------------------------------- the sounds
# Every function returns a mono float array with peak 1.0.


def key_click(rng, big=1.0, pitch=1.0):
    """A laptop (scissor) key: a crisp tick, case resonances and a soft thock."""
    n = ns(0.06)
    u = lambda s=0.06: 1.0 + rng.uniform(-s, s)
    tick = bp(rng.standard_normal(n), 2200 * pitch, 7500, 2) * decay(n, 0.0013)
    modes = (
        0.55 * sine(2900 * pitch * u(), n) * decay(n, 0.0021)
        + 0.30 * sine(4350 * pitch * u(), n) * decay(n, 0.0014)
        + 0.32 * sine(1180 * pitch * u(), n) * decay(n, 0.0035)
    )
    body = 0.55 * sine(235 * pitch * u() / big, n) * decay(n, 0.0085 * big) + 0.45 * norm(
        lp(rng.standard_normal(n), 750)
    ) * decay(n, 0.0055 * big)
    y = 0.9 * norm(tick) + modes * 0.75 + body * 0.8 * big
    return norm(release(attack(y, 0.00025), 0.008))


def key_up(rng, pitch=1.0):
    n = ns(0.02)
    y = norm(bp(rng.standard_normal(n), 2600, 8000)) * decay(n, 0.0009) + 0.45 * sine(
        3300 * pitch * (1 + rng.uniform(-0.06, 0.06)), n
    ) * decay(n, 0.0018)
    return norm(release(attack(y, 0.0002), 0.004))


def enter_key(rng):
    n = ns(0.2)
    y = np.zeros(n)
    add(y, key_click(rng, big=1.7, pitch=0.82), 0)
    add(y, 0.45 * key_click(rng, big=1.0, pitch=0.9), ns(0.006))  # stabiliser rattle
    add(y, 0.55 * sine(150, ns(0.09)) * decay(ns(0.09), 0.016), 0)
    add(y, 0.22 * key_up(rng, 0.85), ns(0.115))
    return norm(y)


def trackpad_press(rng):
    n = ns(0.05)
    y = (
        0.75 * sine(135, n) * decay(n, 0.0065)
        + 0.8 * norm(bp(rng.standard_normal(n), 1500, 4200)) * decay(n, 0.0012)
        + 0.45 * sine(1850, n) * decay(n, 0.0022)
    )
    return norm(release(attack(y, 0.0004), 0.008))


def trackpad_release(rng):
    n = ns(0.03)
    y = (
        0.8 * norm(bp(rng.standard_normal(n), 2200, 6000)) * decay(n, 0.0009)
        + 0.4 * sine(2600, n) * decay(n, 0.0016)
        + 0.3 * sine(170, n) * decay(n, 0.004)
    )
    return norm(release(attack(y, 0.0003), 0.006))


def token_tick(rng, f0):
    n = ns(0.016)
    f = f0 * (1 + rng.uniform(-0.025, 0.025))
    y = sine(f, n) * decay(n, 0.0028) + 0.35 * sine(2.01 * f, n) * decay(n, 0.0017)
    y += 0.12 * norm(bp(rng.standard_normal(n), 3000, 8000)) * decay(n, 0.0008)
    return norm(release(attack(y, 0.0004), 0.004))


def term_tick(rng):
    n = ns(0.04)
    f = 1120 * (1 + rng.uniform(-0.03, 0.03))
    y = (
        sine(f, n) * decay(n, 0.007)
        + 0.5 * sine(f * 2.5, n) * decay(n, 0.003)
        + 0.55 * norm(bp(rng.standard_normal(n), 1800, 5000)) * decay(n, 0.0011)
    )
    return norm(release(attack(y, 0.0004), 0.01))


def blip(freq, up=1.12, tau=0.03, dur=0.11, soft=0.006):
    n = ns(dur)
    y = glide(freq, freq * up, n) + 0.28 * glide(freq * 1.5, freq * up * 1.5, n)
    return norm(release(attack(y * decay(n, tau), soft), 0.02))


def bubble(f0=520, f1=1040, dur=0.085):
    n = ns(dur)
    y = glide(f0, f1, n) * np.sin(np.pi * np.arange(n) / n) ** 1.5
    return norm(y)


def pop(rng, f0=340, f1=920):
    n = ns(0.07)
    y = glide(f0, f1, n) * decay(n, 0.019)
    y += 0.25 * norm(bp(rng.standard_normal(n), 1500, 6000)) * decay(n, 0.001)
    return norm(release(attack(y, 0.0012), 0.012))


def bell(freq, dur, partials=((1.0, 1.0, 1.0), (2.76, 0.22, 0.36), (5.40, 0.07, 0.18))):
    """A struck glass or wood note: partials are (ratio, amplitude, decay factor)."""
    n = ns(dur)
    y = np.zeros(n)
    for ratio, amp, dk in partials:
        y += amp * sine(freq * ratio, n) * decay(n, dur * 0.28 * dk)
    return release(attack(y, 0.0025), 0.05)


def chime(notes, gap, dur, partials=None, shimmer=0.0, gains=None):
    n = ns(gap * (len(notes) - 1) + dur)
    y = np.zeros(n)
    for i, f in enumerate(notes):
        note = bell(f, dur) if partials is None else bell(f, dur, partials)
        g = 1.0 - 0.06 * i if gains is None else gains[i]
        add(y, note * g, ns(gap * i))
        if shimmer:
            add(y, shimmer * g * bell(f * 2.003, dur * 0.7), ns(gap * i))
    return norm(y)


WARM = ((1.0, 1.0, 1.0), (3.93, 0.16, 0.22), (9.2, 0.035, 0.08))


def whoosh(rng, dur, peak, f0, fp, f1, q=1.6, air=0.25):
    """Band-passed noise whose pitch rises to fp at the peak and falls after it."""
    n = ns(dur)
    k = max(1, min(n - 1, ns(peak)))
    fc = np.concatenate([f0 * (fp / f0) ** np.linspace(0, 1, k), fp * (f1 / fp) ** np.linspace(0, 1, n - k)])
    env = np.concatenate([np.linspace(0, 1, k) ** 2.2, np.exp(-np.linspace(0, 1, n - k) * 3.6)])
    noise = rng.standard_normal(n)
    y = svf_bandpass(noise, fc, q) + air * hp(noise, 5000) * 0.35
    return norm(release(attack(y * env, 0.004), 0.03))


def riser(rng, dur, f0=300, f1=4200, tone=0.18):
    n = ns(dur)
    p = np.linspace(0, 1, n)
    fc = f0 * (f1 / f0) ** p
    y = norm(svf_bandpass(rng.standard_normal(n), fc, 2.2))
    y += tone * glide(160, 640, n) + tone * 0.5 * glide(240, 960, n)
    return norm(release(attack(y * p**1.8, 0.05), 0.07))


def low_hit(rng):
    n = ns(0.6)
    y = (
        glide(86, 50, n) * decay(n, 0.13)
        + 0.45 * glide(172, 100, n) * decay(n, 0.07)
        + 0.22 * glide(258, 150, n) * decay(n, 0.045)
        + 0.6 * norm(lp(rng.standard_normal(n), 2400)) * decay(n, 0.004)
    )
    return norm(release(attack(y, 0.0015), 0.1))


def thud(rng, f=72, tau=0.05, crack=1800):
    n = ns(0.3)
    y = (
        glide(f * 1.35, f * 0.85, n) * decay(n, tau)
        + 0.4 * sine(f * 2, n) * decay(n, tau * 0.55)
        + 0.5 * norm(lp(rng.standard_normal(n), crack)) * decay(n, 0.008)
    )
    return norm(release(attack(y, 0.0012), 0.05))


def impact(rng):
    n = ns(0.5)
    y = np.zeros(n)
    add(y, thud(rng, 64, 0.09, 1400), 0)
    add(y, 0.35 * norm(bp(rng.standard_normal(ns(0.2)), 200, 1500)) * decay(ns(0.2), 0.035), 0)
    return norm(y)


def mesh_clank(rng):
    n = ns(0.55)
    y = np.zeros(n)

    def hit(gain, detune):
        m = ns(0.45)
        h = np.zeros(m)
        for f, a, tau in (
            (523, 1.0, 0.11),
            (831, 0.8, 0.095),
            (1372, 0.62, 0.08),
            (2104, 0.45, 0.06),
            (2893, 0.26, 0.045),
            (3650, 0.15, 0.03),
        ):
            h += a * sine(f * detune * (1 + rng.uniform(-0.004, 0.004)), m, rng.uniform(0, 6.28)) * decay(m, tau)
        h += 0.9 * norm(bp(rng.standard_normal(m), 2000, 8000)) * decay(m, 0.004)
        return norm(attack(h, 0.0008)) * gain

    add(y, hit(1.0, 1.0), 0)
    add(y, hit(0.35, 1.013), ns(0.034))  # the mesh rattles back
    add(y, hit(0.16, 0.991), ns(0.071))
    return norm(release(y, 0.08))


def lock_clunk(rng):
    n = ns(0.4)
    y = np.zeros(n)
    c = ns(0.03)
    click = norm(bp(rng.standard_normal(c), 2500, 7000)) * decay(c, 0.0014) + 0.5 * sine(3150, c) * decay(c, 0.004)
    add(y, 0.7 * click, 0)
    m = ns(0.3)
    clunk = (
        sine(178, m) * decay(m, 0.028)
        + 0.55 * sine(1120, m) * decay(m, 0.035)
        + 0.35 * sine(1910, m) * decay(m, 0.028)
        + 0.2 * sine(2630, m) * decay(m, 0.022)
        + 0.6 * norm(bp(rng.standard_normal(m), 700, 4000)) * decay(m, 0.006)
    )
    add(y, norm(attack(clunk, 0.0008)), ns(0.07))
    return norm(release(y, 0.05))


def server_thunk(rng):
    n = ns(0.45)
    y = np.zeros(n)
    add(y, thud(rng, 68, 0.085, 900), 0)
    m = ns(0.3)
    add(y, 0.3 * sine(418, m) * decay(m, 0.05) + 0.14 * sine(1243, m) * decay(m, 0.03), ns(0.004))
    return norm(y)


def slap(rng):
    n = ns(0.2)
    y = norm(bp(rng.standard_normal(n), 700, 5500)) * decay(n, 0.011)
    y += 0.7 * sine(112, n) * decay(n, 0.024)
    add(y, 0.25 * norm(bp(rng.standard_normal(ns(0.04)), 3000, 9000)) * decay(ns(0.04), 0.008), ns(0.032))
    return norm(release(attack(y, 0.0006), 0.03))


def phone_buzz(rng):
    """A phone vibrating on a wooden desk, twice."""
    n = ns(0.42)
    y = np.zeros(n)
    m = ns(0.15)
    t = tt(m)
    motor = (
        np.sin(2 * np.pi * 156 * t)
        + 0.55 * np.sin(2 * np.pi * 312 * t)
        + 0.3 * np.sin(2 * np.pi * 468 * t)
        + 0.15 * np.sin(2 * np.pi * 624 * t)
    )
    rattle = bp(rng.standard_normal(m), 900, 3500) * np.clip(np.sin(2 * np.pi * 156 * t), 0, None) ** 3
    burst = release(attack(motor + 0.8 * norm(rattle), 0.012), 0.03)
    add(y, burst, 0)
    add(y, 0.92 * burst, ns(0.24))
    return norm(y)


def printer_chirp(rng):
    n = ns(0.34)
    y = np.zeros(n)
    for i, start in enumerate((0.0, 0.065, 0.13)):
        m = ns(0.048)
        tone = np.sign(np.sin(2 * np.pi * (1180 + 40 * i) * tt(m))) * 0.5 + 0.6 * norm(
            bp(rng.standard_normal(m), 2000, 6000)
        )
        add(y, release(attack(lp(tone, 4200), 0.004), 0.008), ns(start))
    m = ns(0.08)
    add(y, 0.55 * release(attack(sine(2090, m), 0.004), 0.02), ns(0.215))
    return norm(y)


def scan_sweep(rng, dur, f0=520, f1=1720):
    n = ns(dur)
    t = tt(n)
    y = glide(f0, f1, n) * (0.75 + 0.25 * np.sin(2 * np.pi * 27 * t))
    y += 0.55 * norm(svf_bandpass(rng.standard_normal(n), np.linspace(f0 * 2, f1 * 2.4, n), 5.0))
    return norm(release(attack(y, dur * 0.25), dur * 0.3))


def power_on(rng):
    """Racks waking up: a relay, a sub swell and a rising shimmer."""
    n = ns(1.5)
    t = tt(n)
    swell = (
        np.sin(2 * np.pi * 46 * t)
        + 0.6 * np.sin(2 * np.pi * 92 * t)
        + 0.32 * np.sin(2 * np.pi * 138 * t)
        + 0.18 * np.sin(2 * np.pi * 230 * t)
    )
    swell *= (1 - np.exp(-t / 0.05)) * np.exp(-np.clip(t - 0.18, 0, None) / 0.42)
    shimmer = np.zeros(n)
    for f, a in ((2093, 1.0), (2637, 0.7), (3136, 0.55), (4186, 0.35)):
        shimmer += (
            a * np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * (0.6 + 0.4 * np.sin(2 * np.pi * (7 + a * 4) * t))
        )
    shimmer *= (1 - np.exp(-t / 0.22)) * np.exp(-np.clip(t - 0.35, 0, None) / 0.3)
    y = norm(swell) + 0.06 * norm(shimmer)
    add(y, 0.42 * trackpad_press(rng), 0)
    add(y, 0.25 * riser(rng, 0.34, 220, 2600, 0.0), ns(0.02))
    return norm(release(y, 0.25))


def alarm_pulses():
    n = ns(0.42)
    y = np.zeros(n)
    m = ns(0.14)
    t = tt(m)
    tone = sum(np.sin(2 * np.pi * 330 * h * t) / h for h in (1, 3, 5, 7))
    tone = release(attack(lp(tone, 1900), 0.008), 0.03)
    add(y, tone, 0)
    add(y, tone, ns(0.21))
    return norm(y)


def wrong_buzz():
    n = ns(0.24)
    y = np.zeros(n)
    m = ns(0.085)
    t = tt(m)
    saw = sum(np.sin(2 * np.pi * 148 * h * t) / h for h in range(1, 10))
    burst = release(attack(lp(saw, 1100), 0.005), 0.015)
    add(y, burst, 0)
    add(y, burst, ns(0.12))
    return norm(y)


def ui_pulse(freq=660):
    n = ns(0.2)
    y = np.zeros(n)
    m = ns(0.07)
    p = release(attack(sine(freq, m) + 0.25 * sine(freq * 2, m), 0.012), 0.035)
    add(y, p, 0)
    add(y, 0.85 * p, ns(0.11))
    return norm(y)


def ui_slide(rng, f0, f1, dur):
    n = ns(dur)
    y = svf_bandpass(rng.standard_normal(n), np.geomspace(f0, f1, n), 2.4)
    return norm(release(attack(y * np.sin(np.pi * np.arange(n) / n), 0.01), 0.02))


def data_whirr(rng, dur, f0, f1, rate=16.0):
    """A packet in transit: soft air plus a stream of tiny data ticks."""
    n = ns(dur)
    p = np.linspace(0, 1, n)
    fc = f0 * (f1 / f0) ** (0.5 - 0.5 * np.cos(np.pi * p))
    fc *= 1 + 0.12 * np.sin(2 * np.pi * 5.0 * tt(n))
    air = norm(svf_bandpass(rng.standard_normal(n), fc, 1.8)) * np.sin(np.pi * p) ** 0.8
    ticks = np.zeros(n)
    k = 0
    while k / rate < dur - 0.03:
        at = ns(k / rate + rng.uniform(0, 0.012))
        f = fc[min(n - 1, at)] * rng.choice([1.0, 1.25, 1.5])
        m = ns(0.014)
        add(ticks, sine(f, m) * decay(m, 0.003) * (0.4 + 0.6 * np.sin(np.pi * at / n)), at)
        k += 1
    return norm(release(attack(air + 0.6 * ticks, 0.03), 0.08))


# ---------------------------------------------------------------- ambience


def periodic_noise(rng, n, shape):
    """Noise with magnitude response shape(f), periodic in n (a seamless loop)."""
    spec = np.fft.rfft(rng.standard_normal(n))
    f = np.fft.rfftfreq(n, 1 / SR)
    h = shape(np.maximum(f, 1.0))
    h[f < 20] = 0
    y = np.fft.irfft(spec * h, n)
    return y / np.sqrt(np.mean(y**2))


def loop_tone(freq, n, phase=0.0):
    """A tone with a whole number of cycles in n samples."""
    k = max(1, round(freq * n / SR))
    return np.sin(2 * np.pi * k * np.arange(n) / n + phase)


def rolloff(f, lo, hi, order=2):
    return (1 / np.sqrt(1 + (lo / f) ** (2 * order))) * (1 / np.sqrt(1 + (f / hi) ** (2 * order)))


def bump(f, centre, width, gain):
    return 1 + gain * np.exp(-0.5 * (np.log2(f / centre) / width) ** 2)


def make_beds(rng, n):
    """Stereo ambience beds, each at RMS 1.0 and periodic over n samples."""
    lfo = lambda cycles, phase, depth: 1 + depth * np.sin(2 * np.pi * cycles * np.arange(n) / n + phase)
    shapes = {
        "desk": lambda f: f**-0.65 * rolloff(f, 60, 1800, 1) * bump(f, 220, 0.7, 0.4),
        "datahall": lambda f: f**-0.45
        * rolloff(f, 80, 2600)
        * bump(f, 190, 0.5, 1.1)
        * bump(f, 430, 0.35, 0.8)
        * bump(f, 1500, 0.8, 0.15),
        "server": lambda f: f**-0.5 * rolloff(f, 100, 2600) * bump(f, 310, 0.4, 1.0) * bump(f, 2100, 0.6, 0.2),
        "cage": lambda f: f**-0.8 * rolloff(f, 45, 900) * bump(f, 120, 0.5, 0.8),
        "hub": lambda f: f**-0.75 * rolloff(f, 50, 2200, 1) * bump(f, 95, 0.6, 1.2),
        "home": lambda f: f**-0.7 * rolloff(f, 70, 1100, 1),
        "street": lambda f: f**-0.7 * rolloff(f, 45, 1500, 1) * bump(f, 95, 0.8, 0.9) * bump(f, 700, 0.6, 0.25),
    }
    beds = {}
    for name, shape in shapes.items():
        ch = []
        shared = periodic_noise(rng, n, shape)
        for c in range(2):
            y = 0.8 * periodic_noise(rng, n, shape) + 0.6 * shared
            ch.append(y)
        beds[name] = np.stack(ch, 1)

    def both(y):
        return np.stack([y, y], 1)

    beds["desk"] += both(0.16 * loop_tone(100, n) + 0.07 * loop_tone(200, n, 1.0))  # the lamp
    beds["datahall"] += both(
        0.20 * loop_tone(119.0, n)
        + 0.20 * loop_tone(121.2, n, 2.0)
        + 0.09 * loop_tone(357, n)
        + 0.05 * loop_tone(601, n, 1.3)
    )
    beds["datahall"] *= lfo(9, 0.4, 0.07)[:, None]
    beds["server"] += both(0.22 * loop_tone(172, n) + 0.11 * loop_tone(344, n, 0.7) + 0.05 * loop_tone(516, n))
    beds["cage"] += both(0.34 * loop_tone(60, n) + 0.30 * loop_tone(120, n, 0.5) + 0.12 * loop_tone(180, n))
    beds["street"] *= lfo(5, 1.1, 0.16)[:, None] * lfo(13, 0.2, 0.08)[:, None]  # traffic that comes and goes
    # conveyor rollers in the sorting hall
    rollers = np.zeros(n)
    k = 0
    while k * 0.143 < n / SR:
        m = ns(0.03)
        add(
            rollers,
            norm(bp(rng.standard_normal(m), 300, 1800)) * decay(m, 0.005) * rng.uniform(0.6, 1.0),
            ns(k * 0.143 + rng.uniform(0, 0.015)),
        )
        k += 1
    beds["hub"] += both(1.6 * rollers)
    for name in beds:
        beds[name] /= np.sqrt(np.mean(beds[name] ** 2))
    return beds


# ---------------------------------------------------------------- things: plugs, paper, locks, printers


def band(r, dur, lo, hi):
    return norm(bp(r.standard_normal(ns(dur)), lo, hi))


def plug_click(r, hero=False):
    n = ns(0.3 if hero else 0.16)
    y = np.zeros(n)
    p = 1 + r.uniform(-0.07, 0.07)
    m = ns(0.03)
    add(y, 0.7 * (band(r, 0.03, 2200, 6500) * decay(m, 0.0016) + 0.6 * sine(3200 * p, m) * decay(m, 0.0025)), 0)
    k = ns(0.12)
    body = (
        sine(180 * p, k) * decay(k, 0.018)
        + 0.45 * sine(910 * p, k) * decay(k, 0.009)
        + 0.5 * band(r, 0.12, 500, 3500) * decay(k, 0.005)
    )
    add(y, norm(attack(body, 0.0006)), ns(0.022))
    if hero:
        add(y, 0.95 * sine(90, ns(0.25)) * decay(ns(0.25), 0.05), ns(0.022))
        add(y, 0.35 * sine(1840 * p, ns(0.2)) * decay(ns(0.2), 0.03), ns(0.024))
    return norm(release(attack(y, 0.0004), 0.03))


def plug_out(r):
    n = ns(0.16)
    y = np.zeros(n)
    k = ns(0.06)
    add(y, sine(190, k) * decay(k, 0.012) + 0.4 * band(r, 0.06, 600, 3000) * decay(k, 0.005), 0)
    add(y, 0.4 * release(attack(band(r, 0.034, 2000, 5000), 0.006), 0.01), ns(0.012))
    m = ns(0.03)
    add(y, 0.8 * (band(r, 0.03, 2500, 7000) * decay(m, 0.0015) + 0.5 * sine(3500, m) * decay(m, 0.002)), ns(0.046))
    return norm(release(attack(y, 0.0004), 0.02))


def cable_snap(r):
    n = ns(0.6)
    y = np.zeros(n)
    c = ns(0.1)
    add(
        y,
        band(r, 0.1, 1200, 7000) * decay(c, 0.006)
        + 0.6 * sine(2400, c) * decay(c, 0.006)
        + 0.9 * sine(130, c) * decay(c, 0.022),
        0,
    )
    add(y, 0.5 * plug_out(r), ns(0.004))
    add(y, 0.4 * whoosh(r, 0.26, 0.04, 2600, 3000, 500, 1.4), ns(0.02))
    for at, g in ((0.13, 0.32), (0.2, 0.2), (0.31, 0.12)):
        m = ns(0.05)
        add(
            y,
            g * norm(band(r, 0.05, 900, 5000) * decay(m, 0.004) + 0.7 * sine(640 + 500 * g, m) * decay(m, 0.01)),
            ns(at),
        )
    return norm(release(attack(y, 0.0005), 0.05))


def rustle(r, grains=7, span=0.22, lo=1000, hi=4000):
    y = np.zeros(ns(span + 0.06))
    for k in range(grains):
        g = ns(0.022)
        add(
            y,
            r.uniform(0.4, 1) * band(r, 0.022, lo, hi) * np.hanning(g),
            ns(k * span / grains + r.uniform(0, span / grains)),
        )
    return norm(y)


def narrow(r, dur, f0, f1, q=9, wobble=0.0):
    n = ns(dur)
    fc = np.geomspace(f0, f1, n) * (1 + wobble * np.sin(2 * np.pi * 7 * tt(n)))
    stick = 0.55 + 0.45 * np.sign(np.sin(2 * np.pi * np.cumsum(np.linspace(55, 34, n)) / SR))
    y = svf_bandpass(r.standard_normal(n) * lp(stick, 900), fc, q) + 0.4 * svf_bandpass(
        r.standard_normal(n), fc * 2.4, q
    )
    return norm(release(attack(y, dur * 0.2), dur * 0.35))


def slide(r, dur, lo, hi, stop, rattle=0, rise=1.0):
    n = ns(dur + 0.25)
    m = ns(dur)
    fc = np.geomspace(math.sqrt(lo * hi), math.sqrt(lo * hi) * rise, m)
    drag = svf_bandpass(r.standard_normal(m), fc, 0.9) + 0.5 * band(r, dur, 1500, 4000) * (
        0.4 + 0.6 * lp(r.random(m), 25) / 0.6
    )
    y = np.zeros(n)
    add(y, 0.75 * release(attack(norm(drag), 0.05), 0.03), 0)
    for _ in range(rattle):
        k = ns(0.03)
        add(
            y,
            r.uniform(0.15, 0.4)
            * norm(
                band(r, 0.03, 1800, 6000) * decay(k, 0.003) + 0.6 * sine(r.uniform(1500, 2600), k) * decay(k, 0.006)
            ),
            ns(r.uniform(0.03, dur)),
        )
    add(y, thud(r, stop, 0.04, 1500), m - ns(0.01))
    return norm(release(y, 0.04))


def laptop_down(r):
    y = np.zeros(ns(0.35))
    add(y, thud(r, 90, 0.035, 1500), 0)
    for at, g in ((0.03, 0.35), (0.055, 0.25), (0.09, 0.14)):
        k = ns(0.03)
        add(y, g * band(r, 0.03, 1800, 5500) * decay(k, 0.003), ns(at))
    return norm(y)


def label_feed(r):
    """The label printer's stepper: 16 steps over a small motor."""
    n = ns(0.32)
    m = ns(0.3)
    y = np.zeros(n)
    hum = sine(220, m) + 0.4 * sine(440, m) + 0.25 * sine(663, m)
    add(y, 0.11 * release(attack(hum, 0.015), 0.03), 0)
    for k in range(16):
        c = ns(0.012)
        add(
            y,
            r.uniform(0.75, 1)
            * (band(r, 0.012, 1000, 3200) * decay(c, 0.0022) + 0.4 * sine(1650, c) * decay(c, 0.002)),
            ns(k / 55),
        )
    return norm(y)


def cutter_snip(r):
    y = np.zeros(ns(0.14))
    m = ns(0.034)
    add(y, 0.8 * band(r, 0.034, 3000, 8000) * np.linspace(0.35, 1, m) ** 2, 0)
    k = ns(0.09)
    add(
        y,
        sine(400, k) * decay(k, 0.012)
        + 0.4 * sine(2750, k) * decay(k, 0.012)
        + 0.6 * band(r, 0.09, 1200, 6000) * decay(k, 0.003),
        ns(0.03),
    )
    return norm(release(attack(y, 0.001), 0.02))


def cloth(r, dur, lo, hi):
    n = ns(dur)
    return norm(band(r, dur, lo, hi) * np.sin(np.pi * np.arange(n) / n) ** 1.3)


def knock(r, freq, ring, tau=0.012):
    n = ns(0.22)
    y = (
        sine(freq, n) * decay(n, tau)
        + 0.5 * sine(freq * 2.1, n) * decay(n, tau * 0.5)
        + 0.35 * band(r, 0.22, 600, 3500) * decay(n, 0.004)
    )
    if ring:
        y += 0.3 * sine(ring, n) * decay(n, 0.045)
    return norm(release(attack(y, 0.0006), 0.03))


def clock_tick(r, bright=1.0):
    n = ns(0.06)
    y = (
        sine(1200 * bright, n) * decay(n, 0.004)
        + 0.7 * sine(300, n) * decay(n, 0.007)
        + 0.5 * sine(2900 * bright, n) * decay(n, 0.0025)
        + 0.4 * band(r, 0.06, 2000, 7000) * decay(n, 0.0011)
    )
    return norm(release(attack(y, 0.0004), 0.01))


def two_ticks(r, freq=4000, gap=0.035):
    y = np.zeros(ns(gap + 0.05))
    k = ns(0.04)
    for i in range(2):
        add(
            y,
            (1, 0.75)[i]
            * (
                sine(freq * (1, 0.88)[i], k) * decay(k, 0.004)
                + 0.8 * band(r, 0.04, 2500, 8000) * decay(k, 0.0015)
                + 0.5 * sine(340, k) * decay(k, 0.007)
            ),
            ns(i * gap),
        )
    return norm(attack(y, 0.0004))


def note_tick(r, freq, tau=0.007):
    n = ns(0.09)
    y = (
        sine(freq, n) * decay(n, tau)
        + 0.4 * sine(freq * 2.5, n) * decay(n, tau * 0.4)
        + 0.4 * band(r, 0.09, 1800, 5000) * decay(n, 0.0011)
    )
    return norm(release(attack(y, 0.0004), 0.02))


def rollers(r):
    """Twelve steel rollers under a parcel, slowing to a stop."""
    y = np.zeros(ns(0.75))
    m = ns(0.6)
    add(y, 0.4 * release(attack(norm(lp(r.standard_normal(m), 170)) * np.linspace(1, 0.3, m), 0.03), 0.15), 0)
    at = 0.0
    for k in range(12):
        c = ns(0.05)
        add(
            y,
            (1 - 0.055 * k)
            * r.uniform(0.7, 1)
            * norm(band(r, 0.05, 500, 2600) * decay(c, 0.004) + 0.5 * sine(r.uniform(700, 860), c) * decay(c, 0.011)),
            ns(at),
        )
        at += 0.025 * 1.12**k
    return norm(release(y, 0.04))


def jingle(r, count, lo, hi, dur=0.4):
    y = np.zeros(ns(dur + 0.1))
    at = 0.0
    for k in range(count):
        c = ns(0.09)
        f = r.uniform(lo, hi)
        add(
            y,
            0.8**k
            * norm(
                sine(f, c) * decay(c, 0.014)
                + 0.5 * sine(f * 1.51, c) * decay(c, 0.008)
                + 0.5 * band(r, 0.09, 2000, 8000) * decay(c, 0.0015)
            ),
            ns(at),
        )
        at += dur / count * r.uniform(0.6, 1.2)
    return norm(release(attack(y, 0.0005), 0.04))


def finger_tap(r):
    n = ns(0.09)
    y = (
        sine(260, n) * decay(n, 0.011)
        + 0.5 * sine(140, n) * decay(n, 0.014)
        + 0.3 * sine(3000, n) * decay(n, 0.0018)
        + 0.35 * band(r, 0.09, 700, 4000) * decay(n, 0.0025)
    )
    return norm(release(attack(y, 0.0008), 0.02))


def drone(dur, rise=0):
    """Low, with a little at 220 and 330 Hz so that a phone's speaker has something of it. RMS -> peak 1.0."""
    n = ns(dur)
    y = sum(
        a * sine(f, n, ph)
        for f, a, ph in (
            (55, 1, 0),
            (55.4, 0.5, 1),
            (110, 0.8, 2),
            (110.6, 0.4, 0.4),
            (165, 0.25, 1),
            (220, 0.22, 3),
            (331, 0.1, 0),
        )
    )
    y *= np.minimum(1, tt(n) / min(2.0, dur * 0.8)) ** 1.2 * db(np.linspace(-rise, 0, n))
    return norm(release(y, 0.012))


def big_line(r):
    """Under a line of large words: short, deep and dry, its second and third partial for a phone, a little air."""
    n = ns(0.42)
    y = (
        glide(118, 55, n) * decay(n, 0.105)
        + 0.95 * glide(232, 165, n) * decay(n, 0.06)
        + 0.5 * sine(330, n) * decay(n, 0.045)
        + 0.4 * norm(lp(r.standard_normal(n), 1500)) * decay(n, 0.007)
        + 0.12 * band(r, 0.42, 1500, 6500) * decay(n, 0.055)
    )
    return norm(release(attack(y, 0.002), 0.08))


def card_lands(r):
    """A stiff sheet comes down: a breath of air, a flat soft touch 60 ms later, its far edge."""
    y = np.zeros(ns(0.3))
    a = ns(0.075)
    add(y, 0.3 * band(r, 0.075, 900, 3800) * np.sin(np.pi * np.linspace(0, 1, a) ** 1.6) ** 1.5, 0)
    k = ns(0.2)
    add(
        y,
        attack(
            sine(185, k) * decay(k, 0.02)
            + 0.45 * sine(370, k) * decay(k, 0.012)
            + 0.7 * band(r, 0.2, 450, 3600) * decay(k, 0.013),
            0.0012,
        ),
        ns(0.06),
    )
    add(y, 0.28 * band(r, 0.04, 1400, 5000) * decay(ns(0.04), 0.007), ns(0.092))
    return norm(release(y, 0.04))


def marker_stroke(r, dur):
    """A felt tip over paper, as long as the stroke: soft hiss that is never quite even."""
    n = ns(dur)
    grain = 1 + 0.35 * np.clip(norm(lp(r.standard_normal(n + ns(0.2)), 13)[ns(0.2) :]), -1, 1)
    y = (band(r, dur, 900, 2600) + 0.6 * band(r, dur, 2600, 5200)) * grain * np.linspace(0.8, 1, n)
    y = release(attack(y, min(0.03, dur / 4)), min(0.05, dur / 3))
    k = ns(0.03)
    return norm(add(y, 0.5 * norm(attack(lp(r.standard_normal(k), 900), 0.002)) * decay(k, 0.006) * np.abs(y).max(), 0))


def router_blips(r):
    return np.concatenate([blip(f, 1.0, 0.012, 0.055, 0.002) for f in (2100, 2500, 2100)])


# ---------------------------------------------------------------- reverb and loudness


def impulse(rng, rt60, length, predelay, lowpass):
    n = ns(length)
    ir = np.zeros((n, 2))
    for c in range(2):
        tail = rng.standard_normal(n) * np.exp(-6.91 * tt(n) / rt60)
        tail = lp(tail, lowpass)
        tail[: ns(predelay)] = 0
        for k in range(5):  # a few early reflections off desk and wall
            tail[ns(predelay * (0.3 + 0.32 * k) + rng.uniform(0, 0.002))] += (0.8**k) * 2.2 * rng.choice([-1, 1])
        # unit gain through the band that matters, so a send of -12 dB is a tail at about -12 dB
        spectrum = np.abs(np.fft.rfft(tail, 1 << 17))
        f = np.fft.rfftfreq(1 << 17, 1 / SR)
        ir[:, c] = tail / np.sqrt(np.mean(spectrum[(f > 60) & (f < 4000)] ** 2))
    return ir


def reverb(send, ir):
    return np.stack([signal.fftconvolve(send[:, c], ir[:, c])[: len(send)] for c in range(2)], 1)


K1 = ([1.53512485958697, -2.69169618940638, 1.19839281085285], [1.0, -1.69065929318241, 0.73248077421585])
K2 = ([1.0, -2.0, 1.0], [1.0, -1.99004745483398, 0.99007225036621])


def k_weight(x):
    return signal.lfilter(*K2, signal.lfilter(*K1, x, axis=0), axis=0)


def integrated_lufs(x):
    """BS.1770-4 gated loudness; x is (n,) or (n, channels)."""
    k = k_weight(x)
    if k.ndim == 1:
        k = k[:, None]
    n, hop = ns(0.4), ns(0.1)
    z = np.array([np.sum(np.mean(k[i : i + n] ** 2, axis=0)) for i in range(0, len(k) - n + 1, hop)])
    lk = -0.691 + 10 * np.log10(z + 1e-20)
    z1 = z[lk > -70]
    gate = -0.691 + 10 * np.log10(z1.mean()) - 10
    return -0.691 + 10 * np.log10(z[(lk > -70) & (lk > gate)].mean())


def envelope_activity(voice):
    """0..1: how much the voice is speaking (for ducking effects under it)."""
    env = np.sqrt(signal.sosfiltfilt(sos("lowpass", 12), voice**2).clip(0))
    return np.clip((20 * np.log10(env + 1e-9) + 42) / 18, 0, 1)


def carve(x, active, depth_db):
    """While the voice speaks, pull x down in the band that carries speech."""
    band = signal.sosfiltfilt(sos("bandpass", [700, 4500], 2), x, axis=0)
    return x - band * ((1 - db(depth_db)) * active)[:, None]


def write_wav(path, x, rng):
    dither = (rng.random(x.shape) - rng.random(x.shape)) / 32768.0
    wavfile.write(path, SR, np.clip(np.round((x + dither) * 32767), -32768, 32767).astype(np.int16))


def ffmpeg_measure(path):
    out = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-nostats",
            "-i",
            str(path),
            "-af",
            "ebur128=peak=true:framelog=quiet",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        text=True,
        check=True,
    ).stderr
    summary = out[out.rindex("Summary:") :]
    grab = lambda key: float(summary.split(key, 1)[1].split()[0])
    return {"integratedLufs": grab("I:"), "lra": grab("LRA:"), "truePeakDbtp": grab("Peak:")}
