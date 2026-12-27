"""One voice track for the full video of a day: stretches of the voices of its Shorts, and silence, joined on whole frames.

    python3 join.py <join.json> <out.wav> <report.json>

join.json: {"frames": n, "voices": {film: voice.wav}, "runs": [{"film", "from", "to", "at"} | {"from", "to", "at"} (silence)]},
frames of 1600 samples at 48 kHz. No sample moves against its frame: the presenter's lips and the captions belong to it.
 - Loudness: every voice is measured over what is used of it and brought to the softest one (at most 6 dB down, never up).
 - Joints: 8 ms fades in a true pause. When the 40 ms at a cut are louder than -50 dBFS, the fade goes to the quietest
   40 ms of the 6 frames inside of it, and the rest is silence. The report names what stays too loud."""

import json
import sys
from pathlib import Path

import numpy as np
from scipy.io import wavfile

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import instruments as m  # noqa: E402

SR, FRAME = 48000, 1600
FADE, LOOK, REACH, QUIET = int(0.008 * SR), int(0.04 * SR), 6 * FRAME, -50.0


def level(x):
    return round(float(20 * np.log10(np.sqrt((x**2).mean()) + 1e-6)), 1) if len(x) else -120.0


def read(path):
    sr, x = wavfile.read(path)
    if sr != SR or x.ndim != 1 or x.dtype != np.int16:
        raise SystemExit(f"join.py: {path} has to be 48 kHz, mono, 16 bit")
    return x / 32768.0


def close(x, end):
    """Fades one edge of a stretch, in place. Returns how far inside (ms) it had to go."""
    y = x[::-1] if end else x  # the edge is now at the beginning
    at = 0
    if level(y[:LOOK]) > QUIET:
        steps = range(0, max(1, min(REACH, len(y) // 2) - LOOK), 48)
        at = min(steps, key=lambda k: float((y[k : k + LOOK] ** 2).mean()))
        y[:at] = 0
    y[at : at + FADE] *= np.linspace(0, 1, FADE)
    return round(at * 1000 / SR)


job = json.loads(Path(sys.argv[1]).read_text())
voices = {f: read(p) for f, p in job["voices"].items()}
used = {f: [r for r in job["runs"] if r.get("film") == f] for f in voices}
loud = {
    f: m.integrated_lufs(np.concatenate([voices[f][r["from"] * FRAME : r["to"] * FRAME] for r in rs]))
    for f, rs in used.items()
    if rs
}
target = min(loud.values())
gain = {f: max(-6.0, target - v) for f, v in loud.items()}
out = np.zeros(job["frames"] * FRAME)
moved, runs = [], job["runs"]
for i, r in enumerate(runs):
    if not r.get("film"):
        continue
    want = (r["to"] - r["from"]) * FRAME
    x = voices[r["film"]][r["from"] * FRAME : r["to"] * FRAME] * 10 ** (gain[r["film"]] / 20)
    x = np.pad(x, (0, want - len(x))).copy()
    a = close(x, False) if i else 0
    b = close(x, True)
    moved.append((a, b))
    out[r["at"] * FRAME : r["at"] * FRAME + want] = x
joints = []
speaking = [r for r in runs if r.get("film")]
for r, n, (_, b), (a, _) in zip(speaking, speaking[1:], moved, moved[1:]):
    left, right = (r["at"] + r["to"] - r["from"]) * FRAME, n["at"] * FRAME
    row = {
        "frame": r["at"] + r["to"] - r["from"],
        "next": n["at"],
        "from": f"{r['film']} f{r['to']}",
        "to": f"{n['film']} f{n['from']}",
        "before40ms": level(out[left - LOOK : left]),
        "after40ms": level(out[right : right + LOOK]),
        "movedInMs": [b, a],
        # what is heard on both sides: the last and the first five seconds
        "lufsBefore": round(float(m.integrated_lufs(out[max(0, left - 5 * SR) : left])), 1),
        "lufsAfter": round(float(m.integrated_lufs(out[right : right + 5 * SR])), 1),
    }
    row["ok"] = row["before40ms"] < QUIET and row["after40ms"] < QUIET
    joints.append(row)
wavfile.write(sys.argv[2], SR, np.clip(np.round(out * 32768), -32768, 32767).astype(np.int16))
after = {
    f: round(
        float(
            m.integrated_lufs(
                np.concatenate([out[r["at"] * FRAME : (r["at"] + r["to"] - r["from"]) * FRAME] for r in rs])
            )
        ),
        2,
    )
    for f, rs in used.items()
    if rs
}
report = {
    "made": job.get("made", ""),
    "lufs": {f: round(float(v), 2) for f, v in loud.items()},
    "gainDb": {f: round(float(g), 2) for f, g in gain.items()},
    "lufsAfter": after,
    "joints": joints,
    "good": all(j["ok"] for j in joints),
}
Path(sys.argv[3]).write_text(json.dumps(report, indent=1) + "\n")
print(
    f"voice of {job['frames']} frames from {len(speaking)} stretches; loudness {', '.join(f'{f} {v:.1f}' for f, v in loud.items())} -> {', '.join(str(v) for v in after.values())} LUFS; {len(joints)} joints, the loudest {max(max(j['before40ms'], j['after40ms']) for j in joints) if joints else 0} dBFS"
)
for j in joints:
    if not j["ok"]:
        print(f"JOINT TOO LOUD at f{j['frame']}: {j['from']} {j['before40ms']} dBFS | {j['to']} {j['after40ms']} dBFS")
