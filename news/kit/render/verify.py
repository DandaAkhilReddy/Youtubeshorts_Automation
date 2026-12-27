"""The gate on a finished film: python3 verify.py <video.mp4> <plan.json> [--uhd] [--sheets]

1080x1920 (--uhd: 2160x3840), 30 fps, h264 yuv420p BT.709, exactly the plan's frames evenly spaced, AAC 48 kHz stereo of the
same length, about -14 LUFS, true peak under -1 dBFS, the voice where it was recorded, no black or frozen stretch, no
screen green left: looked for only where the plan shows a photograph whose screen the film has to fill (a hose, tiles, a cube
of a real picture are green themselves). A real clip that is dark itself is named, not failed. "note" lines are things to
know; FAIL is a fault; the last line is ALL OK only without one. The full video (the plan's "format" is "wide"): 1920x1080, --uhd 2560x1440; there a chapter's picture and the
last one, after the last word, may stand still, and the voice is compared minute by minute. --sheets also writes contact sheets beside the film, one tile a shot (its middle frame).
"""

import json
import subprocess
import sys
from pathlib import Path

import numpy as np

UHD = "--uhd" in sys.argv
argv = [a for a in sys.argv[1:] if not a.startswith("--")]
video, plan_file = argv
prefix = str(Path(video).with_suffix("")) + "-sheet" if "--sheets" in sys.argv else None
plan = json.loads(Path(plan_file).read_text())
FRAMES, SHOTS = plan["frames"], plan["shots"]
SECONDS = FRAMES / 30
WIDE = plan.get("format") == "wide"
SIZE = ((2560, 1440) if UHD else (1920, 1080)) if WIDE else ((2160, 3840) if UHD else (1080, 1920))
MOST = (21 if UHD else 12) if WIDE else (55 if UHD else 16)
ok = True
unproven = []


def say(good, text):
    global ok
    ok = ok and bool(good)
    print(("ok   " if good else "FAIL ") + text)


def note(text):
    print("note " + text)


def out(*cmd):
    return subprocess.run(cmd, capture_output=True, check=True).stdout


probe = json.loads(out("ffprobe", "-v", "error", "-show_streams", "-of", "json", video))
v = next(s for s in probe["streams"] if s["codec_type"] == "video")
a = next((s for s in probe["streams"] if s["codec_type"] == "audio"), None)
say((v["width"], v["height"]) == SIZE, f"size {v['width']}x{v['height']} (want {SIZE[0]}x{SIZE[1]})")
say(v["codec_name"] == "h264" and v["pix_fmt"] == "yuv420p", f"{v['codec_name']} {v['pix_fmt']}")
mbps = float(v["bit_rate"]) / 1e6
say(mbps <= MOST, f"video {mbps:.1f} Mb/s, profile {v['profile']}")
colour = [v.get(k) for k in ("color_range", "color_space", "color_primaries", "color_transfer")]
say(colour == ["tv", "bt709", "bt709", "bt709"], f"colour {colour}")
say(
    v["r_frame_rate"] == "30/1" and v["avg_frame_rate"] == "30/1",
    f"rate {v['r_frame_rate']}, average {v['avg_frame_rate']}",
)
pts = np.sort(
    np.array(
        [
            float(x.split(b",")[0])
            for x in out(
                "ffprobe",
                "-v",
                "error",
                "-select_streams",
                "v:0",
                "-show_entries",
                "packet=pts_time",
                "-of",
                "csv=p=0",
                video,
            ).split()
        ]
    )
)
steps = np.diff(pts)
say(len(pts) == FRAMES, f"{len(pts)} frames (want {FRAMES})")
say(
    abs(pts[0]) < 0.001 and len(steps) and np.abs(steps - 1 / 30).max() < 0.001,
    f"first frame at {pts[0]:.4f} s, steps {steps.min() * 1000:.2f} to {steps.max() * 1000:.2f} ms",
)

if a is None:
    say(False, "no sound")
else:
    say(
        a["codec_name"] == "aac" and a["sample_rate"] == "48000" and a["channels"] == 2,
        f"sound {a['codec_name']} {a['sample_rate']} Hz, {a['channels']} channels",
    )
    say(abs(float(a["duration"]) - SECONDS) < 0.03, f"sound {float(a['duration']):.3f} s (want {SECONDS:.3f})")
    log = subprocess.run(
        [
            "ffmpeg",
            "-hide_banner",
            "-nostats",
            "-i",
            video,
            "-vn",
            "-af",
            "ebur128=peak=true:framelog=quiet",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        text=True,
    ).stderr
    log = log[log.rindex("Summary:") :]
    lufs, peak = (float(log.split(k, 1)[1].split()[0]) for k in ("I:", "Peak:"))
    silent = lufs < -60
    say(
        silent or abs(lufs + 14) <= 0.7,
        f"loudness {lufs} LUFS (want -14)" + (", silent: no voice yet" if silent else ""),
    )
    say(peak <= -1.0, f"true peak {peak} dBFS (want under -1)")

    # the voice against the recorded track: the envelope's best shift, over the whole film
    def envelope(path):
        pcm = np.frombuffer(
            out(
                "ffmpeg",
                "-loglevel",
                "error",
                "-i",
                path,
                "-vn",
                "-ac",
                "1",
                "-ar",
                "8000",
                "-af",
                "highpass=200,lowpass=3000",
                "-f",
                "s16le",
                "-",
            ),
            np.int16,
        ).astype(np.float64)
        n = len(pcm) // 40
        e = np.sqrt((pcm[: n * 40].reshape(n, 40) ** 2).mean(1))
        return np.log1p(e)

    voice = plan["voice"] and str(Path(plan_file).parent / plan["voice"])
    if voice and not Path(voice).exists():
        unproven.append(f"the voice was not compared, {voice} is not there")
    if not voice and not silent:
        note("the plan names no recorded voice: nothing to compare the sound with")
    if voice and Path(voice).exists():
        p, q = envelope(video), envelope(voice)
        n = min(len(p), len(q))
        raw_p, raw_q = p[:n], q[:n]
        p, q = p[:n] - p[:n].mean(), q[:n] - q[:n].mean()
        score = {k: float((p[max(0, k) : n + min(0, k)] * q[max(0, -k) : n - max(0, k)]).sum()) for k in range(-60, 61)}
        best = max(score, key=score.get)
        say(
            abs(best * 5) <= 10,
            f"voice against voice.wav: {best * 5} ms (match {score[best] / float(np.sqrt((p ** 2).sum() * (q ** 2).sum())):.2f})",
        )
        if WIDE and n > 4000:
            # three voices were cut together: every minute by itself, so that one part cannot lie late behind the others
            late = {}
            for at in range(0, n - 4000, 12000):
                x, y = raw_p[at : at + 12000], raw_q[at : at + 12000]
                m, x, y = len(x), x - x.mean(), y - y.mean()
                part = {
                    k: float((x[max(0, k) : m + min(0, k)] * y[max(0, -k) : m - max(0, k)]).sum())
                    for k in range(-60, 61)
                }
                late[at // 12000] = max(part, key=part.get) * 5
            worst = max(late, key=lambda k: abs(late[k]))
            say(
                abs(late[worst]) <= 15,
                f"voice minute by minute: at most {late[worst]} ms (minute {worst + 1} of {len(late)})",
            )

# every third frame and the last, small; one after the other, a full video would not fit into the memory
w, h = (480, 270) if WIDE else (270, 480)
index = [i for i in range(FRAMES) if i % 3 == 0 or i == FRAMES - 1]
tiles = {}
for s in SHOTS:
    tiles.setdefault(min(len(index) - 1, (s["from"] + s["to"]) // 2 // 3), []).append(s["id"])
last_word = max([c["to"] for c in plan["cards"]], default=FRAMES)
calm = [(s["from"], s["to"]) for s in SHOTS if s["use"] == "chapter"] + [(last_word, FRAMES)] if WIDE else []
LISTS = [d / "photos.json" for d in Path(plan_file).resolve().parents if (d / "photos.json").exists()]
PLATES = json.loads(LISTS[0].read_text())["plates"] if LISTS else {}


def has_screen():
    """frame -> could a green screen be left there at all? Only in a shot that shows a photograph with a screen: the plan has something to put on it (`screens`), or its photograph is known to have one (photos.json)."""

    def to_fill(s):
        if (
            s["use"] == "follow"
        ):  # it names a photograph, but draws a ground of its own; its "Following" buttons are green
            return False
        if s.get("screens") or (s.get("extra") or {}).get("other") or s.get("cross"):
            return True
        return bool(PLATES.get(s["plate"], {}).get("screens"))

    spans = [(s["from"], s["to"]) for s in SHOTS if to_fill(s)]
    return lambda f: any(a <= f < b for a, b in spans)


def clip_time(s, t):
    """The second of a real clip at second t of its shot, as shots/clip.tsx has it."""
    x, acts = s.get("extra") or {}, s["acts"]
    at, speed, last = (
        float(x.get("from") or 0),
        0 if any(a["act"] == "play" for a in acts) else float(x.get("speed") or 1),
        0.0,
    )
    for a in acts:
        if a["act"] not in ("play", "freeze", "slow") or a["at"] > t:
            continue
        when = max(0.0, a["at"])
        at += speed * max(0.0, when - last)
        last = max(last, when)
        speed = (
            0
            if a["act"] == "freeze"
            else float(a.get("speed") or x.get("speed") or 1) if a["act"] == "play" else float(a.get("speed") or 0.4)
        )
        if a.get("from") is not None:
            at = float(a["from"])
    return at + speed * max(0.0, t - last)


def own_light(i):
    """How bright the real picture is that the film shows on frame i, or None when it shows none or its file is not here."""
    from PIL import Image

    s = next((x for x in SHOTS if x["from"] <= i < x["to"]), None)
    real = s and PLATES.get(s["plate"], {}).get("real")
    if not real:
        return None
    files = real.get("files") or [PLATES[s["plate"]]["photo"]]
    f = (
        LISTS[0].parent
        / "public"
        / files[
            max(0, min(len(files) - 1, int(clip_time(s, (i - s["zero"]) / 30) * 30 + 1e-4))) if len(files) > 1 else 0
        ]
    )
    return (
        float((np.asarray(Image.open(f).convert("RGB").resize((90, 160))) @ np.array([0.2126, 0.7152, 0.0722])).mean())
        if f.exists()
        else None
    )


def ends():
    """The ends of brightness and of colour, each on at least a two-thousandth of a picture, at the key pictures of the film
    (every two seconds and where a piece begins). Black is 16, white 235, the strongest colours 16 and 240."""
    code = ["ffmpeg", "-loglevel", "error", "-skip_frame", "nokey", "-i", video, "-an", "-fps_mode", "passthrough"]
    pipe = subprocess.Popen([*code, "-f", "rawvideo", "-pix_fmt", "yuv420p", "-"], stdout=subprocess.PIPE)
    found, points = [255, 0, 255, 0], v["width"] * v["height"]
    while len(raw := pipe.stdout.read(points * 3 // 2)) == points * 3 // 2:
        step = max(1, points // (1080 * 1920))
        for k, part in ((0, np.frombuffer(raw, np.uint8, points)), (2, np.frombuffer(raw, np.uint8, offset=points))):
            low, high = np.percentile(part[::step], [0.05, 99.95])
            found[k : k + 2] = min(found[k], int(low)), max(found[k + 1], int(high))
    pipe.wait()
    return found


low, high, least, most = ends()
# captions are white with a dark edge. A range squeezed twice turns this white into 218 and black into 30, and no colour
# leaves 30 to 226: everything looks flat
flat = low >= 24 and 208 <= high <= 226 and least >= 26 and most <= 230
say(not flat, f"black and white: from {low} to {high} (black is 16, white 235)")
shown = has_screen()
luma, green, small = [], [], {}
still, calm_still, run, before, was_quiet = (0, 0), (0, 0), 0, None, False
reader = subprocess.Popen(
    [
        "ffmpeg",
        "-loglevel",
        "error",
        "-i",
        video,
        "-vf",
        f"select='not(mod(n,3))+eq(n,{FRAMES - 1})',scale={w}:{h},format=rgb24",
        "-fps_mode",
        "passthrough",
        "-f",
        "rawvideo",
        "-",
    ],
    stdout=subprocess.PIPE,
)
for n, i in enumerate(index):
    raw = reader.stdout.read(w * h * 3)
    if len(raw) < w * h * 3:
        break
    pix = np.frombuffer(raw, np.uint8).reshape(h, w, 3)
    if n in tiles and prefix:
        small[n] = pix
    x = pix.astype(np.int16)
    luma.append(float((pix @ np.array([0.2126, 0.7152, 0.0722])).mean()))
    g = (x[..., 1] - np.maximum(x[..., 0], x[..., 2]) > 70) & (x[..., 1] > 140)
    # a green screen that was not filled is an area; the small green lamps of a real rack never fill a square of 5 x 5
    c = np.pad(g.cumsum(0).cumsum(1), ((1, 0), (1, 0)))
    full = c[5:, 5:] - c[:-5, 5:] - c[5:, :-5] + c[:-5, :-5] == 25
    green.append(0 if not shown(i) else int(full.sum()) if g.sum() < 600 else int(g.sum()))
    # a stretch where nothing moves at all
    same = before is not None and np.abs(x - before).mean() < 0.15
    quiet = any(a <= i < b for a, b in calm)
    run = run + 1 if same and quiet == was_quiet else 0
    was_quiet = quiet
    if quiet:
        calm_still = max(calm_still, (run, i))
    else:
        still = max(still, (run, i))
    before = x
reader.stdout.close()
reader.wait()
say(len(luma) == len(index), f"{len(luma)} of {len(index)} pictures read")
worst = int(np.argmax(green))
if any(shown(i) for i in index):
    say(green[worst] == 0, f"screen green left: at most {green[worst]} px of a green area (f{index[worst]})")
else:
    print("ok   screen green: no photograph with a screen in this film")
black, night = [], []
for i, l in zip(index, luma):
    if l < 12:
        source = own_light(i)
        (night if source is not None and source < 26 else black).append(i)
if night:
    named = sorted({s["id"] for s in SHOTS for i in night if s["from"] <= i < s["to"]})
    note(
        f'dark, as the real picture is there: {", ".join(named)} ({len(night)} of the measured frames, from f{night[0]}); look whether a viewer still sees something'
    )
say(not black, f'black frames: {black[:8] or "none"}; darkest {min(luma):.0f}, brightest {max(luma):.0f}')
say(
    still[0] * 3 < 41,
    f"longest frozen stretch {still[0] * 3} frames (ends f{still[1]})"
    + (f"; in chapters and after the last word {calm_still[0] * 3} (allowed)" if WIDE else ""),
)

if prefix:
    from PIL import Image, ImageDraw

    tw, th, cols, rows = (384, 216, 6, 6) if WIDE else (270, 480, 10, 4)
    for n in range(0, len(SHOTS), cols * rows):
        sheet = Image.new("RGB", (tw * cols, (th + 18) * min(rows, (len(SHOTS) - n + cols - 1) // cols)), (16, 16, 16))
        for k, s in enumerate(SHOTS[n : n + cols * rows]):
            i = min(len(index) - 1, (s["from"] + s["to"]) // 2 // 3)
            x, y = (k % cols) * tw, (k // cols) * (th + 18)
            if i in small:
                im = Image.fromarray(small[i])
                sheet.paste(im if im.size == (tw, th) else im.resize((tw, th), Image.LANCZOS), (x, y))
            ImageDraw.Draw(sheet).text(
                (x + 4, y + th + 3),
                f"{s['id']} f{index[i]} luma {luma[i] if i < len(luma) else 0:.0f}",
                fill=(255, 230, 0),
            )
        name = f"{prefix}-{n // (cols * rows) + 1}.jpg"
        sheet.save(name, quality=88)
        print("sheet", name)
print(("ALL OK" if ok else "SOMETHING FAILED") + (f', but {"; ".join(unproven)}' if unproven else ""))
sys.exit(0 if ok else 1)
