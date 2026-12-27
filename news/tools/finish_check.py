"""finish_check.py <film.mp4> [options]: looks at a finished film from outside, as a stranger's player would, and says every fault.

  --plan <plan.json>     the number of pictures has to be the plan's; dark places are named by their shot
  --frames <n>           the number of pictures, when there is no plan
  --uhd | --any-size     2160x3840 instead of 1080x1920 | any size
  --dark-ok 1311-1506    dark on purpose (a night sky that somebody looked at); may be given several times
  --still-ok 300-420     a picture that stands still on purpose
  --silent-ok            a film without a voice yet

Checked: size, H.264, colours, 30 pictures a second evenly spaced, the number of pictures, sound as long as the picture,
loudness, peaks, dark places, a picture that stands still, and every single picture decoded without an error.
"ok" lines are fine, "FAIL" lines are faults; exit code 1 when there is one. Free; about a third of the film's length.

The numbers and why:
  -14 LUFS (0.7 more or less)  what YouTube and Instagram play at; louder films are turned down, softer ones stay soft
  peak at most -1 dBFS         the platforms code the sound again, and that lifts the peaks
  darkness under 12 of 255     a missing picture is black; a real night picture is rarely under 20
  still for 41 pictures        1.4 seconds without any movement looks like a film that hangs

Needs: ffmpeg. No Python package. The kit's own gate (render/verify.py) knows more about a film (green screens that were
not filled, the place of the voice); it runs when a film is joined. This one is for every copy that leaves the house."""

import re
import subprocess

from finish_lib import FPS, Fault, main, need, probe, read_json, run


def spans(argv, name):
    """Takes every "<name> a-b" out of the arguments."""
    out = []
    while name in argv:
        i = argv.index(name)
        a, _, b = argv[i + 1].partition("-")
        out.append((int(a), int(b or a)))
        del argv[i : i + 2]
    return out


def value(argv, name):
    if name not in argv:
        return None
    i = argv.index(name)
    v = argv[i + 1]
    del argv[i : i + 2]
    return v


def flag(argv, name):
    if name not in argv:
        return False
    argv.remove(name)
    return True


def check(video, frames=None, size=(1080, 1920), dark_ok=(), still_ok=(), shots=(), silent_ok=False, say=print):
    """Gives back the list of faults (empty = good)."""
    need("ffmpeg", "ffprobe")
    faults = []

    def judge(good, text):
        say(("ok   " if good else "FAIL ") + text)
        if not good:
            faults.append(text)

    kinds = run("ffprobe", "-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", video).split()
    if "video" not in [k.strip(",") for k in kinds]:
        judge(False, "no picture in this file")
        return faults
    entries = "width,height,codec_name,pix_fmt,color_range,color_space,color_primaries,color_transfer"
    said = dict(
        line.split("=", 1)
        for line in run(
            *("ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=" + entries),
            *("-of", "default=nw=1", video),
        ).split()
    )
    now = (int(said["width"]), int(said["height"]))
    judge(not size or now == tuple(size), f"size {now[0]}x{now[1]}" + (f" (want {size[0]}x{size[1]})" if size else ""))
    judge(said["codec_name"] == "h264" and said["pix_fmt"] == "yuv420p", f"{said['codec_name']} {said['pix_fmt']}")
    colours = [said.get(k) for k in ("color_range", "color_space", "color_primaries", "color_transfer")]
    # without these marks one player guesses other colours than the next one: skin turns red or grey
    judge(colours == ["tv", "bt709", "bt709", "bt709"], f"colours marked {colours}")
    times = sorted(float(x.strip(",")) for x in probe(video, "packet=pts_time").split())
    n = len(times)
    judge(frames is None or n == frames, f"{n} pictures" + (f" (want {frames})" if frames is not None else ""))
    steps = [b - a for a, b in zip(times, times[1:])] or [1 / FPS]
    even = abs(times[0]) < 0.001 and max(abs(s - 1 / FPS) for s in steps) < 0.001
    judge(
        even,
        f"steps between pictures {min(steps) * 1000:.1f} to {max(steps) * 1000:.1f} ms, the first at {times[0]:.3f} s",
    )

    # one walk through the whole film: every picture is decoded, measured for darkness and for standing still
    has_sound = "audio" in [k.strip(",") for k in kinds]
    chain = (
        "scale=270:-2:flags=area,freezedetect=n=0.0006:d=1.36,select='not(mod(n,3))',signalstats,"
        "metadata=mode=print:file=-"
    )
    sound = ["-map", "0:a:0", "-af", "ebur128=peak=true:framelog=quiet"] if has_sound else ["-an"]
    walk = subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostats", "-loglevel", "level+info", "-i", video, "-map", "0:v:0"]
        + ["-vf", chain, "-fps_mode", "passthrough", *sound, "-f", "null", "-"],
        capture_output=True,
        text=True,
        stdin=subprocess.DEVNULL,
    )
    broken = [x for x in walk.stderr.split("\n") if re.search(r"\[(error|fatal|panic)\]", x)]
    judge(not walk.returncode and not broken, f"every picture decoded{'' if not broken else ': ' + broken[0][-160:]}")

    if not has_sound:
        judge(silent_ok, "no sound in this file")
    else:
        length = max(
            float(x.strip(",")) + 1024 / 48000
            for x in run(
                *("ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "packet=pts_time"),
                *("-of", "csv=p=0", video),
            ).split()
        )
        judge(abs(length - n / FPS) < 0.07, f"sound {length:.2f} s, picture {n / FPS:.2f} s")
        end = walk.stderr[walk.stderr.rfind("Summary:") :]
        loud = re.search(r"I:\s+(-?[\d.]+|-inf)", end)
        peak = re.search(r"Peak:\s+(-?[\d.]+|-inf)", end)
        lufs = float(loud[1]) if loud else -70.0
        top = float(peak[1]) if peak else -99.0
        silent = lufs < -60
        judge(silent_ok if silent else abs(lufs + 14) <= 0.7, f"loudness {lufs:.1f} LUFS (want -14)")
        judge(top <= -1.0, f"highest peak {top:.1f} dBFS (want -1 or less)")

    def where_is(a, b):
        ids = [s["id"] for s in shots if s["from"] <= b and s["to"] > a]
        return f"{a}-{b}" + (f" ({', '.join(ids[:3])})" if ids else "")

    def wanted(a, b, allowed):
        return any(x - 3 <= a and b <= y + 3 for x, y in allowed)

    light, at, ends = [], 0, {"YMIN": 255, "YMAX": 0, "UMIN": 255, "UMAX": 0, "VMIN": 255, "VMAX": 0}
    for line in walk.stdout.split("\n"):
        t = re.search(r"pts_time:([\d.]+)", line)
        if t:
            at = round(float(t[1]) * FPS)
        end = re.search(r"\.([YUV]M(?:IN|AX))=([\d.]+)", line)
        if end:
            ends[end[1]] = (min if end[1][2] == "I" else max)(ends[end[1]], float(end[2]))
        y = re.search(r"\.YAVG=([\d.]+)", line)
        if y:
            # a film's black is 16 and its white 235: back to 0 to 255
            light.append((at, (float(y[1]) - 16) * 255 / 219))
    dark = []
    for f, y in light:
        if y < 12:
            if dark and f - dark[-1][1] <= 3:
                dark[-1][1] = f
            else:
                dark.append([f, f])
    bad = [where_is(a, b) for a, b in dark if not wanted(a, b, dark_ok)]
    darkest = min((y for _, y in light), default=0)
    judge(
        not bad and bool(light),
        f"dark places: {'; '.join(bad[:8]) or 'none'} (the darkest picture {darkest:.0f} of 255)",
    )
    # captions are white with a dark edge. A range squeezed twice turns this white into 218 and black into 30, and no colour
    # leaves 30 to 226: everything looks flat
    low, high = ends["YMIN"], ends["YMAX"]
    pale = min(ends["UMIN"], ends["VMIN"]) >= 26 and max(ends["UMAX"], ends["VMAX"]) <= 230
    flat = low >= 24 and 208 <= high <= 226 and pale
    judge(not flat, f"black and white: from {low:.0f} to {high:.0f} (black is 16, white 235)")
    starts = [float(x) for x in re.findall(r"freeze_start: ([\d.]+)", walk.stderr)]
    ends = [float(x) for x in re.findall(r"freeze_end: ([\d.]+)", walk.stderr)]
    still = [(round(a * FPS), round(b * FPS)) for a, b in zip(starts, ends + [n / FPS] * (len(starts) - len(ends)))]
    bad = [where_is(a, b) for a, b in still if not wanted(a, b, still_ok)]
    judge(not bad, f"stands still: {'; '.join(bad[:8]) or 'nowhere'}")
    return faults


def tool(argv):
    dark, still = spans(argv, "--dark-ok"), spans(argv, "--still-ok")
    plan = value(argv, "--plan")
    frames = value(argv, "--frames")
    uhd, free, silent = flag(argv, "--uhd"), flag(argv, "--any-size"), flag(argv, "--silent-ok")
    if len(argv) != 1:
        raise Fault(f"one film, please; not understood: {argv[1:]}")
    p = read_json(plan) if plan else {}
    want = (2160, 3840) if uhd else (1080, 1920)
    if p.get("format") == "wide":
        want = (2560, 1440) if uhd else (1920, 1080)
    faults = check(
        argv[0],
        int(frames) if frames else p.get("frames"),
        None if free else want,
        dark,
        still,
        p.get("shots") or (),
        silent,
    )
    print("ALL GOOD" if not faults else f"{len(faults)} FAULTS")
    return bool(faults)


if __name__ == "__main__":
    main(tool)
