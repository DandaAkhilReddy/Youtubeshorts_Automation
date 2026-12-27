"""Where every word really begins: the voice's own sound against the times its recording was delivered with.

    python3 align.py <voice.wav> <words.json> <out.json>

words.json is a list of {"text", "start", "end", "scene"} as the take's alignment gives them. Those run late (0.1 s in the
middle, up to 0.5 s after a pause). Here
  1. the voice is cut into spoken stretches (silences of 0.1 s or more under -50 dBFS),
  2. the words are dealt out to them: a stretch as long as its words need, broken where the text has punctuation,
  3. the first word of a stretch begins where its sound begins; every other word moves to the nearest clear rise of the sound.
out.json: {"words": [{"text", "start", "end", "recorded", "how"}], "phrases": [{"start", "end", "firstWord", "lastWord"}], "report"}.
A word's end is the next word's start, or the end of its stretch. Measured against a table made by hand: see KIT.md, "Voice".
"""

import json
import re
import sys

import numpy as np
from scipy import signal
from scipy.io import wavfile

HOP = 0.002
INDIC = re.compile(r"[\u0900-\u0dff]")


def letters(text):
    """Length of a word in spoken letters. A spelled-out name (AI, MCP) counts three a letter, an Indic syllable two."""
    n = 0
    for part in re.findall(r"[A-Za-z0-9]+", text):
        n += len(part) * (3 if len(part) >= 2 and part.isupper() else 1)
    for ch in text:
        if INDIC.match(ch):
            code = ord(ch) & 0x7F
            n += 2 if code <= 0x39 and code > 0x04 else 1 if code in (0x02, 0x40, 0x42, 0x47, 0x4B) else 0
            n -= 2 if code == 0x4D else 0  # a joined consonant has no vowel of its own
    return max(1, n)


def read(path):
    sr, x = wavfile.read(path)
    x = x.astype(np.float64) / (32768 if x.dtype == np.int16 else 2147483648)
    return sr, x if x.ndim == 1 else x.mean(1)


def stretches(sr, x):
    hop, win = int(sr * HOP), int(sr * 0.010)
    level = 10 * np.log10(np.convolve(x**2, np.ones(win) / win, mode="same")[::hop] + 1e-12)
    quiet = np.concatenate([[True], level < -50, [True]])
    out = []
    edges = np.flatnonzero(np.diff(quiet.astype(int)))
    for a, b in zip(edges[::2], edges[1::2]):
        a, b = a * HOP, b * HOP
        if out and a - out[-1][1] < 0.10:
            out[-1][1] = b
        else:
            out.append([a, b])
    return [(round(a, 3), round(b, 3)) for a, b in out if b - a > 0.02]


def rises(sr, x):
    hop = int(sr * HOP)

    def band(lo, hi, win=0.012):
        y = signal.sosfiltfilt(signal.butter(4, [lo, hi], btype="bandpass", fs=sr, output="sos"), x)
        w = np.hanning(int(sr * win))
        return 10 * np.log10(np.convolve(y**2, w / w.sum(), mode="same")[::hop] + 1e-10)

    def rise(env, k=int(0.024 / HOP)):
        r = np.zeros_like(env)
        r[k:] = env[k:] - env[:-k]
        return np.clip(r, 0, None)

    return 0.6 * rise(band(300, 3400)) + 0.4 * rise(band(80, 7000)) + 0.25 * rise(band(3400, 9000))


def onsets(on, a, b, least=6.0):
    i, end, out = int(a / HOP), int(b / HOP), []
    while i < min(end, len(on)):
        if on[i] < least:
            i += 1
            continue
        j = i
        while j < end and on[j] >= least * 0.5:
            j += 1
        out.append((i * HOP - 0.012, float(on[i:j].max())))
        i = j
    return out


def deal(words, isl):
    """The words of each stretch (first, one past the last), by dynamic programming."""
    n, k = len(words), len(isl)
    size = [letters(w["text"]) for w in words]
    pace = sum(b - a for a, b in isl) / sum(size)
    need = np.concatenate([[0], np.cumsum([s * pace for s in size])])

    def stop(w):
        t = w["text"].rstrip("\"'")
        return 0.0 if t.endswith(("...", ".", "?", "!", "…", "।")) else 0.25 if t[-1] in ":,;" else 2.5

    stops = [stop(w) for w in words]
    cost = np.full((k + 1, n + 1), 1e9)
    back = np.zeros((k + 1, n + 1), int)
    cost[0][0] = 0
    for s in range(1, k + 1):
        a, b = isl[s - 1]
        long = b - a
        for j in range(n + 1):
            for i in range(max(0, j - 24), j + 1):
                c = cost[s - 1][i]
                if c >= 1e9:
                    continue
                if i == j:
                    c += 3.0 + 6.0 * long  # a breath
                else:
                    c += abs(need[j] - need[i] - long) / (0.18 + 0.12 * long) + (stops[j - 1] if j < n else 0)
                    late = words[i]["start"] - a
                    c += 0.6 * late if late >= 0 else -1.8 * late
                    # recorded middle of the last word inside the stretch, roughly
                    over = words[j - 1]["start"] - b
                    c += 4 * max(0.0, over)
                if c < cost[s][j]:
                    cost[s][j], back[s][j] = c, i
    runs, j = [], n
    for s in range(k, 0, -1):
        runs.append((int(back[s][j]), int(j)))
        j = back[s][j]
    if j != 0:
        raise SystemExit(
            "align.py: the words cannot be dealt out to the spoken stretches of this voice; is it the right recording?"
        )
    return runs[::-1]


GRID = np.round(np.arange(-0.06, 0.62, 0.01), 3)


def place(ws, a, b, found):
    """Starts of the words of one stretch: each moves by a lag; lags change little from word to word, and a clear rise is rewarded."""
    n = len(ws)
    if n == 1:
        return [a], [True]
    at = np.array([t for t, _ in found])
    gain = np.array([0.5 + 0.5 * min(g, 30.0) / 30.0 for _, g in found])
    size = [letters(w["text"]) for w in ws]
    first = ws[0]["start"] - a

    def reward(t):
        return float(np.max(gain * np.clip(1 - np.abs(at - t) / 0.018, 0, None))) if len(at) else 0.0

    pause = [0.0] + [ws[i]["start"] - ws[i - 1]["end"] for i in range(1, n)]
    wide = np.cumsum(
        [max(0.0, p - 0.08) if p >= 0.15 else 0.0 for p in pause]
    )  # pauses in the recorded times that the sound does not have
    wider = np.cumsum([max(0.0, p - 0.08) if p >= 0.19 else 0.0 for p in pause])
    cost, back = np.full((n, len(GRID)), 1e9), np.zeros((n, len(GRID)), int)
    for i in range(1, n):
        own = max(0.0, pause[i] - 0.08) if pause[i] >= 0.15 else 0.0
        for s, d in enumerate(GRID):
            t = ws[i]["start"] - d
            if t <= a + 0.04 or t >= b - 0.05:
                continue
            c = (
                -reward(t)
                + 10 * max(0.0, d - 0.20 - 1.3 * wide[i])
                + 10 * max(0.0, -0.03 - d)
                + 2.5 * abs(d - 0.07 - wider[i])
            )
            if i == n - 1:
                c += 8 * max(0.0, 0.10 + 0.03 * size[i] - (b - t)) + 8 * max(0.0, (b - t) - 0.30 - 0.12 * size[i])
            least = 0.05 + 0.012 * size[i - 1]
            if i == 1:
                if t - a >= least:
                    cost[i][s] = c
                continue
            before = ws[i - 1]["start"] - GRID
            move = np.where(
                (t - before >= least) & (cost[i - 1] < 1e8),
                cost[i - 1] + 3.0 * np.minimum(np.abs(d - GRID), np.abs(d - GRID - own) + 0.02),
                1e9,
            )
            k = int(np.argmin(move))
            cost[i][s], back[i][s] = c + move[k], k
    s = int(np.argmin(cost[n - 1]))
    if cost[n - 1][s] >= 1e8:  # the recorded times do not fit in here at all: by length
        cum = np.concatenate([[0], np.cumsum(size)]) / sum(size)
        return [round(float(a + c * (b - a)), 3) for c in cum[:-1]], [True] + [False] * (n - 1)
    lags = [s]
    for i in range(n - 1, 1, -1):
        s = back[i][s]
        lags.append(s)
    starts = [a] + [round(float(ws[i]["start"] - GRID[s]), 3) for i, s in zip(range(1, n), lags[::-1])]
    return starts, [True] + [reward(t) > 0.3 for t in starts[1:]]


def align(voice, words):
    sr, x = read(voice)
    isl = stretches(sr, x)
    on = rises(sr, x)
    out, phrases = [], []
    for (a, b), (i, j) in zip(isl, deal(words, isl)):
        if i == j:
            continue
        ws = words[i:j]
        starts, clear = place(ws, a, b, onsets(on, a, b))
        phrases.append(dict(start=a, end=b, firstWord=i, lastWord=j - 1))
        for k, w in enumerate(ws):
            end = starts[k + 1] if k + 1 < len(ws) else b
            out.append(
                dict(
                    text=w["text"],
                    start=starts[k],
                    end=round(end, 3),
                    recorded=round(w["start"], 3),
                    how="start of the sound" if k == 0 else "rise of the sound" if clear[k] else "between rises",
                )
            )
    late = np.array([w["recorded"] - w["start"] for w in out])
    how = [w["how"] for w in out]
    report = dict(
        words=len(out),
        phrases=len(phrases),
        lateMedian=round(float(np.median(late)), 3),
        late90=round(float(np.percentile(late, 90)), 3),
        lateMost=round(float(late.max()), 3),
        earliest=round(float(late.min()), 3),
        betweenRises=how.count("between rises"),
    )
    return dict(words=out, phrases=phrases, report=report)


if __name__ == "__main__":
    voice, words, target = sys.argv[1:]
    result = align(voice, json.load(open(words)))
    json.dump(result, open(target, "w"), ensure_ascii=False, indent=1)
    print(json.dumps(result["report"]))
