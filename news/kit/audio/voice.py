"""Puts a film's voice together: stretches of a recording and finished sentences, joined on whole frames.

    python3 voice.py <raw voice.wav> <cuts.json> <out.wav>

cuts.json: [{"from": f, "to": f} | {"line": "<voice.wav of the sentence>", "frames": n}], frames of 1600 samples at 48 kHz.
A finished sentence is brought to the level of the recording around it and stays sample for sample at its place: the lips
belong to it. Joints fade over 6 ms. Prints one line a sentence."""

import json
import subprocess
import sys

import numpy as np
from scipy.io import wavfile

SR, FRAME = 48000, 1600


def read(path):
    pcm = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
        capture_output=True,
        check=True,
    ).stdout
    return np.frombuffer(pcm, np.float32).astype(np.float64)


def level(x):
    """RMS of the spoken parts only."""
    n = len(x) // 960
    if not n:
        return 0.0
    e = np.sqrt((x[: n * 960].reshape(n, 960) ** 2).mean(1))
    return float(np.sqrt((e[e > 0.1 * e.max()] ** 2).mean())) if e.max() > 0 else 0.0


raw, cuts, target = read(sys.argv[1]), json.load(open(sys.argv[2])), sys.argv[3]
fade = int(0.006 * SR)
out, end = [], 0
for c in cuts:
    if "line" in c:
        x = read(c["line"])
        want = c["frames"] * FRAME
        if abs(len(x) - want) > FRAME:
            raise SystemExit(f"voice.py: {c['line']} has {len(x) / FRAME:.1f} frames, its line.json says {c['frames']}")
        x = np.pad(x[:want], (0, max(0, want - len(x))))
        around = raw[max(0, end - 6 * SR) : end + 6 * SR]  # what is heard before and after it
        gain = float(np.clip(level(around) / max(1e-6, level(x)), 0.5, 2.0))
        gain = min(gain, 0.97 / max(1e-6, np.abs(x).max()))
        x = x * gain
        print(f"finished sentence of {c['frames']} frames, level {20 * np.log10(gain):+.1f} dB")
    else:
        x = raw[c["from"] * FRAME : c["to"] * FRAME]
        x = np.pad(x, (0, (c["to"] - c["from"]) * FRAME - len(x))).copy()
        end = c["to"] * FRAME
    out.append(x)
for k, x in enumerate(out):
    joint = lambda a, b: "line" in a or "line" in b or a["to"] != b["from"]
    if k and joint(cuts[k - 1], cuts[k]):
        x[:fade] *= np.linspace(0, 1, fade)
    if k + 1 < len(out) and joint(cuts[k], cuts[k + 1]):
        x[-fade:] *= np.linspace(1, 0, fade)
wavfile.write(target, SR, np.clip(np.round(np.concatenate(out) * 32768), -32768, 32767).astype(np.int16))
