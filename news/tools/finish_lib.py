"""finish_lib.py: what all finish_*.py tools share. It is not called by hand.

A film is drawn in PIECES (a scene, cut where the presenter comes or goes). Every piece is a small video in its final
coding, so a film is joined, taken apart and repaired by copying: no picture is ever coded twice. Three things have to be
right for that, and this file watches over them:
  1. every piece begins with a key picture (each piece was a file of its own, so it does);
  2. all pieces were coded in the same way (`header`): a player that meets two kinds in one file shows rubbish;
  3. the number of pictures is counted after every step (`packets`): a missing picture moves the lips for the whole rest.

Needs: ffmpeg and ffprobe. Nothing else (no Python package).
"""

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from contextlib import contextmanager

import where

FPS = 30  # the kit draws every film with 30 pictures a second
TOOLS = os.path.dirname(os.path.abspath(__file__))

# How the 1080 copy is coded. Every small piece has to be made with exactly these words, on a rented computer as here:
# only then do the pieces fit together without coding again. (Another "-crf" or "-bf" changes the header of the stream.)
SMALL_CODE = (
    "-c:v libx264 -preset fast -crf 15 -pix_fmt yuv420p -profile:v high -level 4.2 -g 60 -bf 2 "
    "-colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -video_track_timescale 15360"
).split()
# The sound of a finished film.
SOUND_CODE = "-c:a aac -b:a 256k -ar 48000 -ac 2".split()

INSTALL = {
    "ffmpeg": 'ffmpeg is not installed: "sudo apt install ffmpeg" (Linux, WSL) or "brew install ffmpeg" (macOS)',
    "ffprobe": "ffprobe is not installed: it comes with ffmpeg",
    "node": "Node.js is not installed: version 22.12 or newer, https://nodejs.org",
}


class Fault(SystemExit):
    """A reason to stop, said in plain words, exit code 1."""


def need(*programs):
    for name in programs:
        if not shutil.which(name):
            raise Fault(INSTALL.get(name, f"{name} is not installed"))


def run(*command, **more):
    """Runs a program and gives back what it said. A failure stops the tool with the last lines of the program."""
    need(str(command[0])) if str(command[0]) in INSTALL else None
    r = subprocess.run([str(c) for c in command], capture_output=True, text=True, stdin=subprocess.DEVNULL, **more)
    if r.returncode:
        raise Fault(f"{os.path.basename(str(command[0]))} failed: {(r.stderr or r.stdout).strip()[-700:]}")
    return r.stdout


def ffmpeg(*args):
    return run("ffmpeg", "-v", "error", "-y", *args)


def read_json(path):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        raise Fault(f"not there: {path}") from None
    except json.JSONDecodeError as e:
        raise Fault(f"{path} is not valid JSON: {e}") from None


def write_json(path, data):
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    with open(path + ".part", "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    os.replace(path + ".part", path)


# ------------------------------------------------------------------------------------------------ measuring a video


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while block := f.read(1 << 22):
            h.update(block)
    return h.hexdigest()


def seal(f):
    """Writes down what the finished films are, bit for bit. "ffmpeg -i *.mp4" in the wrong folder takes the second film for its
    output and writes over it; what is delivered has to be the film that was checked."""
    there = [x for x in (f["big"], f["small"]) if os.path.exists(x)]
    write_json(os.path.join(f["repair"], "seal.json"), {os.path.basename(x): sha256(x) for x in there})


def sealed(f):
    """Stops when a finished film is not the one that finish_film.py checked. A film from before the seal has none: it may pass."""
    note = os.path.join(f["repair"], "seal.json")
    for name, was in (read_json(note) if os.path.exists(note) else {}).items():
        path = next((x for x in (f["big"], f["small"]) if os.path.basename(x) == name), None)
        if path and os.path.exists(path) and sha256(path) != was:
            raise Fault(
                f"{path} is not the film that was checked: a program wrote over it, or it was joined anew. Delete it when it is "
                "broken, then finish once more: it is joined from its pieces, nothing is drawn again"
            )


def probe(path, entries, *more):
    if not os.path.exists(path):
        raise Fault(f"not there: {path}")
    return run(
        "ffprobe", "-v", "error", "-select_streams", "v:0", *more, "-show_entries", entries, "-of", "csv=p=0", path
    )


def packets(path):
    """The number of pictures, really counted (the number a file says about itself can be wrong)."""
    said = probe(path, "stream=nb_read_packets", "-count_packets").strip().strip(",").split("\n")[0]
    return int(said or 0)


def header(path):
    """How a video is coded: only files with the same header can be joined without coding again."""
    return probe(path, "stream=extradata_hash,width,height,pix_fmt", "-show_data_hash", "md5").strip()


def size(path):
    w, h = probe(path, "stream=width,height").strip().strip(",").split(",")[:2]
    return int(w), int(h)


def begins_with_key(path):
    first = probe(path, "packet=flags", "-read_intervals", "%+#1").split()
    return bool(first) and first[0].startswith("K")


def picture_md5(path):
    """A fingerprint of the coded pictures: the same number = not one bit is different. Compare only what went the same way
    (a stretch cut out of the film before, and after): joining writes the header of a piece once more into its stream.
    """
    return run("ffmpeg", "-v", "error", "-i", path, "-map", "0:v:0", "-c", "copy", "-f", "md5", "-").strip()


# ---------------------------------------------------------------------------------------- cutting and joining, by copy


def split(video, cuts, folder):
    """The pictures of a joined film cut at these pictures (`cuts`), copied, without sound -> the files in their order.
    A cut has to be a place where two pieces were laid together; anywhere else there is no key picture, and it stops."""
    shutil.rmtree(folder, ignore_errors=True)
    os.makedirs(folder)
    total = packets(video)
    cuts = sorted({c for c in cuts if 0 < c < total})
    if not cuts:
        whole = os.path.join(folder, "000.mp4")
        ffmpeg("-i", video, "-map", "0:v:0", "-c", "copy", "-video_track_timescale", "15360", whole)
        return [whole]
    ffmpeg(
        *("-i", video, "-map", "0:v:0", "-c", "copy", "-f", "segment", "-segment_frames", ",".join(map(str, cuts))),
        *("-reset_timestamps", "1", "-segment_format", "mp4"),
        *("-segment_format_options", "video_track_timescale=15360", os.path.join(folder, "%03d.mp4")),
    )
    files = [os.path.join(folder, x) for x in sorted(os.listdir(folder))]
    edges = [0, *cuts, total]
    want = [b - a for a, b in zip(edges, edges[1:])]
    got = [packets(f) for f in files]
    if got != want:
        wrong = next((a for a, w, g in zip(edges, want, got) if w != g), edges[-2])
        raise Fault(f"{os.path.basename(video)} cannot be cut at picture {wrong}: no piece begins there")
    for f, a in zip(files, edges):
        if not begins_with_key(f):
            raise Fault(f"{os.path.basename(video)}: picture {a} is not a key picture, no piece begins there")
    return files


def join(files, out, sound=None, seconds=None, copy_sound=False):
    """Lays pieces end to end without coding their pictures again. `sound`: a sound file or a film; with copy_sound its
    sound is copied as it is, else it is coded once, filled up or cut to exactly `seconds`."""
    kinds = {header(f) for f in files}
    if len(kinds) != 1:
        raise Fault(
            f"these pieces were coded in {len(kinds)} ways, they cannot be joined without coding again: {sorted(kinds)}"
        )
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    listed, part = out + ".list.txt", out + ".part.mp4"
    counts = [packets(f) for f in files]
    with open(listed, "w", encoding="utf-8") as f:
        for x, n in zip(files, counts):
            path = os.path.abspath(x).replace("'", "'\\''")
            # with its exact length: since ffmpeg 8 a file says it only in whole milliseconds, and the next piece would
            # begin a hair too early
            f.write(f"file '{path}'\nduration {n / FPS:.6f}\n")
    more, code = [], ["-map", "0:v:0"]
    if sound:
        more = ["-i", sound]
        code += ["-map", "1:a:0"]
        if copy_sound:
            code += ["-c:a", "copy"]
        else:
            code += ["-af", f"apad=whole_dur={seconds:.6f},atrim=0:{seconds:.6f}", *SOUND_CODE]
    try:
        ffmpeg(
            *("-f", "concat", "-safe", "0", "-i", listed, *more, *code, "-c:v", "copy"),
            *("-video_track_timescale", "15360", "-movflags", "+faststart", part),
        )
        want, got = sum(counts), packets(part)
        if want != got:
            raise Fault(f"not joined: {got} pictures instead of {want}")
        os.replace(part, out)
    finally:
        for x in (listed, part):
            if os.path.exists(x):
                os.remove(x)
    return want


def replace_pieces(video, new, out, sound=None, tmp=None):
    """A finished film with some stretches replaced; everything else is taken over bit for bit, and that is proved.

    new: {(from, to): [files]} in pictures of the film. A stretch in the middle has to keep its length; the last one may
    be longer or shorter (another ending), then `sound` has to be the new sound of the whole film (a wav file).
    Without `sound` the film keeps its own sound, copied. Gives back (pictures now, pictures taken over)."""
    total = packets(video)
    for (a, b), files in new.items():
        if not 0 <= a < b <= total:
            raise Fault(f"{a}-{b} is not a stretch of this film ({total} pictures)")
        have = sum(packets(f) for f in files)
        if have != b - a and b != total:
            raise Fault(
                f"the new piece for {a}-{b} has {have} pictures instead of {b - a}: everything behind it would move"
            )
        if have != b - a and not sound:
            raise Fault("another length needs another sound: give the new sound of the whole film")
        if {header(f) for f in files} != {header(video)}:
            raise Fault(
                f"the new piece for {a}-{b} is coded in another way than the film ({header(files[0])} | {header(video)})"
            )
    tmp = tmp or os.path.join(where.FAST, f"replace-{os.getpid()}")
    try:
        edges = sorted({0, total} | {x for stretch in new for x in stretch})
        parts, kept, at = [], [], 0
        for f, a, b in zip(split(video, edges[1:-1], os.path.join(tmp, "a")), edges, edges[1:]):
            if any(x <= a and b <= y for x, y in new):
                if (a, b) not in new:
                    raise Fault("two of the new stretches lie over each other")
                parts += new[(a, b)]
                at += sum(packets(x) for x in new[(a, b)])
                continue
            kept.append((at, at + b - a, picture_md5(f)))
            parts.append(f)
            at += b - a
        n = join(parts, out, sound or video, at / FPS, copy_sound=not sound)
        # the proof: the finished file is cut again, and what should be the same is compared
        inside = {}
        cuts = sorted({x for a, b, _ in kept for x in (a, b)})
        files = split(out, cuts, os.path.join(tmp, "b"))
        edges = sorted({0, n} | set(cuts))
        for f, a, b in zip(files, edges, edges[1:]):
            inside[(a, b)] = picture_md5(f)
        if any(inside.get((a, b)) != m for a, b, m in kept):
            os.remove(out)
            raise Fault("a part that should stay the same is not the same any more: nothing was kept")
        return n, sum(b - a for a, b, _ in kept)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


# ------------------------------------------------------------------------------------------------------- films and places


def the_film(film, lang):
    """Where a film lies: a dict with film, lang, name, date, shop, data (its data folder), out (its folder for results).
    From WORK/films.json; a film that is not in that list is looked for in the workshops."""
    known = where.films().get(film) or {}
    shop = known.get("shop") or known.get("workshop") or known.get("home")
    if not shop:
        import glob

        found = glob.glob(os.path.join(where.WORK, "*", "data", film, "film.json"))
        if not found:
            raise Fault(f'no film "{film}": neither in {where.FILMS} nor in a workshop of {where.WORK}')
        shop = os.path.relpath(found[0], where.WORK).split(os.sep)[0]
    config = os.path.join(where.shop(shop), "kit.local.json")
    kit_config = read_json(config) if os.path.exists(config) else {}
    folder = os.path.join(where.shop(shop), kit_config.get("data") or "data")
    data = os.path.join(folder, film, lang)
    return {
        "film": film,
        "lang": lang,
        "shop": shop,
        "name": known.get("name") or known.get("title") or film,
        "date": known.get("date"),
        "config": config,
        "data": data,
        "plan": os.path.join(data, "plan.json"),
        "big": os.path.join(data, "out", f"{film}-{lang}-uhd.mp4"),
        "small": os.path.join(data, "out", f"{film}-{lang}-1080.mp4"),
        "sheets": os.path.join(data, "out", "sheets"),
        "repair": os.path.join(data, "repair"),
        "story": os.path.join(where.DAYS, str(known.get("date")), known.get("story") or film),
        "finished": os.path.join(where.WORK, "finished", str(known.get("date") or "no-date"), lang),
    }


def pieces(f, names=True, hd=False):
    """The pieces of a film as its plan stands now: [{id, scene, moment, from, to, file, there}]. With names=False only
    the ids and pictures (quick; it needs no picture of the presenter). hd: the pieces of the film in 1080 instead of those in 4K.
    """
    need("node")
    out = os.path.join(where.FAST, f"pieces-{f['film']}-{f['lang']}-{os.getpid()}.json")
    os.makedirs(where.FAST, exist_ok=True)
    try:
        run(
            "node",
            os.path.join(TOOLS, "finish_pieces.mjs"),
            f["shop"],
            f["film"],
            f["lang"],
            out,
            *([] if names else ["--plain"]),
            *(["--hd"] if hd else []),
        )
        return read_json(out)
    finally:
        if os.path.exists(out):
            os.remove(out)


def small_of(piece_file):
    """The 1080 copy of a piece lies beside it in small/, under the same name."""
    return os.path.join(os.path.dirname(piece_file), "small", os.path.basename(piece_file))


def make_small(src, out, wide=False, sound=False):
    """The 1080 copy of a piece (or of a whole film, with its sound)."""
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    part = f"{out}.{os.getpid()}.part.mp4"
    scale = "scale=1920:1080:flags=lanczos" if wide else "scale=1080:1920:flags=lanczos"
    voice = ["-map", "0:v:0", "-map", "0:a:0?", "-c:a", "copy", "-movflags", "+faststart"] if sound else ["-an"]
    try:
        ffmpeg("-i", src, "-vf", scale, *SMALL_CODE, *voice, part)
        os.replace(part, out)
    finally:
        if os.path.exists(part):
            os.remove(part)


def link(src, dst):
    """The same file under a second name, without using room; a copy where that is not possible."""
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    if os.path.exists(dst):
        os.remove(dst)
    try:
        os.link(src, dst)
    except OSError:
        shutil.copy2(src, dst)


# -------------------------------------------------------------------------------------------------- pictures to look at


def any_of(tests):
    """Several tests of an ffmpeg expression, one of which has to be true. Written as a tree: ffmpeg 8 and newer refuse a
    sum of more than 99 parts in a row."""
    if len(tests) == 1:
        return tests[0]
    half = len(tests) // 2
    return f"({any_of(tests[:half])}+{any_of(tests[half:])})"


def grab(video, frames, w, h, vf=""):
    """These pictures of a film, w x h large, as (number, bytes of RGB), in one walk through the film."""
    need("ffmpeg")
    frames = sorted(set(frames))
    # neighbours are written as one stretch, and the expression stays short enough for ffmpeg
    stretches = []
    for n in frames:
        if stretches and n == stretches[-1][1] + 1:
            stretches[-1][1] = n
        else:
            stretches.append([n, n])
    chosen = any_of([f"between(n\\,{a}\\,{b})" for a, b in stretches])
    chain = ",".join(x for x in (f"select='{chosen}'", vf, f"scale={w}:{h}:flags=area") if x)
    reader = subprocess.Popen(
        ["ffmpeg", "-v", "error", "-i", video, "-vf", chain, "-fps_mode", "passthrough"]
        + ["-frames:v", str(len(frames)), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        stdin=subprocess.DEVNULL,
    )
    for n in frames:
        data = reader.stdout.read(w * h * 3)
        if len(data) < w * h * 3:
            said = reader.stderr.read().decode(errors="replace").strip()
            raise Fault(f"{os.path.basename(video)} has no picture {n}. {said[-300:]}")
        yield n, data
    reader.communicate()


# script -> (first and last letter, language for fontconfig, font package of this repository)
SCRIPTS = [
    ("\u0900", "\u097f", "hi", "anek-devanagari"),
    ("\u0c00", "\u0c7f", "te", "anek-telugu"),
    ("\u0b80", "\u0bff", "ta", "anek-tamil"),
    ("\u0600", "\u06ff", "ar", ""),
    ("\u4e00", "\u9fff", "zh", ""),
]


def letters(text, size):
    """A font that has the letters of this text (Pillow's own font knows only Latin letters)."""
    import glob

    fonts = package("PIL.ImageFont", "pillow")
    for first, last, lang, own in SCRIPTS:
        if not any(first <= c <= last for c in text):
            continue
        found = glob.glob(
            os.path.join(where.ROOT, "node_modules/@fontsource", own, "files", f"{own}-*-600-normal.woff")
        )
        found = [f for f in found if "latin" not in f] if own else []
        if not found and shutil.which("fc-match"):
            found = [run("fc-match", "-f", "%{file}", f":lang={lang}")]
        for f in found:
            try:
                return fonts.truetype(f, size)
            except OSError:
                continue
    return fonts.load_default(size)


def label(draw, xy, text, size, fill):
    """Writes a line in which scripts are mixed ("ఈ study"): a font for Telugu has no Latin letters, and the other way."""
    x, y = xy

    def script(c):
        return next((i for i, s in enumerate(SCRIPTS) if s[0] <= c <= s[1]), None)

    runs = []
    for c in text:
        kind = script(c)
        if runs and (runs[-1][0] == kind or c == " "):
            runs[-1][1] += c
        else:
            runs.append([kind, c])
    for _, part in runs:
        font = letters(part, size)
        draw.text((x, y + size), part, font=font, fill=fill, anchor="ls")
        x += draw.textlength(part, font=font)


def is_film(text):
    """A tool that takes "<film> <lang>" also takes the path of a video."""
    return not re.search(r"\.(mp4|mov|mkv|webm)$", text, re.I)


# ------------------------------------------------------------------------------------------------------ room and turns


def free_mb(folder):
    while not os.path.exists(folder):
        folder = os.path.dirname(folder)
    return shutil.disk_usage(folder).free // 1_000_000


def free_memory_mb():
    """What programs can still take; None where the system does not say it (macOS)."""
    try:
        with open("/proc/meminfo", encoding="ascii") as f:
            return int(re.search(r"MemAvailable:\s+(\d+)", f.read())[1]) // 1024
    except (OSError, TypeError):
        return None


def wait_for_room(disk=1500, memory=1500, minutes=30):
    """Waits until there is room. A full disk does not always give an error: it also makes films with empty pictures."""
    end = time.time() + minutes * 60
    while True:
        d, m = free_mb(where.WORK), free_memory_mb()
        if d >= disk and (m is None or m >= memory):
            return
        if time.time() > end:
            raise Fault(f"no room: {d} MB on the disk (want {disk}), {m} MB of memory (want {memory})")
        time.sleep(6)


@contextmanager
def turn(name="finish"):
    """Heavy steps one after the other: a second film waits here until the first one is joined. The lock belongs to the
    process: when it dies, the turn is free again. (Waiting with "pgrep -f <pattern>" does not work: it finds itself.)
    """
    os.makedirs(where.FAST, exist_ok=True)
    with open(os.path.join(where.FAST, name + ".lock"), "w", encoding="ascii") as f:
        try:
            import fcntl

            fcntl.flock(f, fcntl.LOCK_EX)
        except ImportError:
            pass  # Windows without WSL: no turns
        yield


def face_model():
    """MediaPipe's model that finds the points of a face. You download it yourself, once (Apache 2.0, Google)."""
    places = [
        os.environ.get("NEWS_FACE_MODEL"),
        os.path.join(where.WORK, "models", "face_landmarker.task"),
    ]
    for p in places:
        if p and os.path.exists(p):
            return p
    raise Fault(
        'the face model is missing. "npm run news -- setup face" fetches it once and checks its sum '
        f"(it belongs here: {places[1]})"
    )


def package(name, pip=None):
    """Imports a Python package, or says how to get it."""
    import importlib

    try:
        return importlib.import_module(name)
    except ImportError:
        raise Fault(
            f'the Python package "{pip or name}" is missing: "npm run news -- setup face" installs it (or '
            f'"{where.python()} -m pip install {pip or name}", and run this tool with that Python)'
        ) from None


def is_trial(f):
    """Does this film still have the trial voice (record.py --pretend)? begin_film.py writes the note."""
    return os.path.exists(os.path.join(os.path.dirname(f["data"]), "pretend.json"))


def only_drawn(f, plan):
    """Is every moment of the presenter a drawn figure ("npm run news -- figure")? make.py cut takes real clips out of the note."""
    note = os.path.join(f["data"], "host", "drawn")
    return os.path.exists(note) and {m["id"] for m in plan["moments"]} <= set(read_json(note))


def main(function):
    """Runs a tool: help without arguments, faults in plain words."""
    doc = sys.modules["__main__"].__doc__
    if len(sys.argv) < 2 or sys.argv[1] in ("-h", "--help", "help"):
        print(doc.strip())
        sys.exit(0 if len(sys.argv) > 1 else 2)
    try:
        sys.exit(function(sys.argv[1:]) or 0)
    except Fault as e:
        print(f"STOPPED: {e}", file=sys.stderr)
        sys.exit(1)
