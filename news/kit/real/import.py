"""Checked pieces of other people (videos, photographs, posts, pages) -> what the kit's shots "clip", "picture" and "post" show.

  <python> -I news/kit/real/import.py <folder with material.json> [ids...] [--film <name>] [--data <data folder>] [--again]

material.json: {"film": "robots", "items": [...]} (or only the list, then --film); "ground" beside "film" counts for every piece without its own. An item:
  {"id": "rover", "kind": what it truly is: clip (a real video) | photo | post | page | still (a picture out of a real video) | chart (a company's)
             | drawing (ours, or say whose in "label") | screenshot | illustration (our own picture that looks like a photograph).
             It decides the label on the picture ("Real video, still", "Company chart", "Our drawing"). A photo, still, chart, drawing ... that
             we made into a video file keeps its true kind and is shown by "clip"
   "file": "rover/rover.mp4", "size": [1920, 1080], "seconds": 4.5,
   "credit": "rover/credit.json" (or the object itself; without it: credit.json beside the file),
   "from": 1.5                      a clip: begin here, and take "seconds" from there
   "blur": [[x, y, w, h], {"box": [x, y, w, h], "from": 0.5, "to": 2}, {"follow": [[second, x, y, w, h], ...]}]   px of the file
   "crop": [x, y, w, h]             only this part of it
   "words": "rover/words.json"      posts and pages: the place of every word (page.mjs writes it); without it they are read (OCR, English)
   "ground": "hall"                 behind the cards stands this other piece of the list, out of focus and dark; "own": this piece itself;
                                    {"of": "hall", "x": 0.6, "light": 74}: the part it is cut from (0 left, 1 right), how bright (30 to 110);
                                    "#1C2740": a colour. Without it: a dark plain of its own colours
   "marks": [[x, y, w, h], ...]     px of the file: a watermark, a logo, a date in the picture: the source line never lies on it
   "label": "Chart of the study"    the label of this piece, when that of its kind does not fit; it and "source" may be {"en": ..., "te": ...}}
  {"id": "delhi", "kind": "set", "of": ["delhi-1989", "delhi-2018"]}      before and after, or posts one after the other: one name for all
The list of a story as its team wrote it (news/work/days/<date>/<slug>, with "shows", "use", "url" ...) is read too: import.py <that folder> <ids> --film <slug>.
Writes <data>/public/real/<film>/<id>/ and index.json, and the names "<film>.<id>" into <data>/photos.json, where the kit
finds photographs. Every file is made once; the same item again changes nothing. Faces and names are made unreadable in the files.
"""

import filecmp, hashlib, json, os, re, shutil, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.realpath(__file__))
try:
    import cv2
    import numpy as np
except ImportError as gone:  # called by hand with another Python than the one of "npm run news -- setup"
    sys.path.insert(0, os.path.join(HERE, "..", "..", "tools"))
    import where

    where.again(gone.name)
FPS = 30
VERSION = 5  # another number: everything is made again
STAGE = 2160  # px across of an upright 4K picture
WIDTH = {
    "clip": 2160,
    "tallclip": 1620,
    "photo": 3240,
    "post": 2400,
}  # no larger than this: closer shots included
LONG = {"free": 20, "other": 6}  # seconds of one piece
QUALITY = int(os.environ.get("KIT_CLIP_QUALITY", 80))  # of the pictures of a video; 95 for effects with fine letters
KINDS = ("clip", "photo", "post", "page", "still", "chart", "drawing", "screenshot", "illustration", "set")
VIDEO = re.compile(r"\.(mp4|m4v|mov|webm|mkv|avi)$", re.I)
KNOWN = {
    "id",
    "kind",
    "file",
    "size",
    "seconds",
    "from",
    "credit",
    "blur",
    "crop",
    "words",
    "ground",
    "of",
    "note",
    "source",
    "width",
    "marks",
    "label",
}
FREE = re.compile(r"public domain|cc0|cc[- ]by|creative commons|nasa|godl|government open data", re.I)
STORY = {
    "height",
    "shows",
    "license",
    "url",
    "date",
    "use",
}  # what the story teams write beside it for people (material.json of news/work/days/<date>/<slug>)
said = []


def say(item, text, bad=False):
    said.append(bad)
    print(f'{"PROBLEM" if bad else "note"} {item}: {text}', flush=True)


class Bad(Exception):
    pass


def numbers(v, n):
    return (
        isinstance(v, list)
        and len(v) == n
        and all(isinstance(x, (int, float)) and not isinstance(x, bool) and np.isfinite(x) for x in v)
    )


def inside(root, name):
    p = os.path.realpath(os.path.join(root, str(name)))
    if not p.startswith(os.path.realpath(root) + os.sep):
        raise Bad(f"the file {name} is not in the folder of the material")
    if not os.path.isfile(p):
        raise Bad(f"there is no file {name}")
    return p


def credit_of(root, it, file):
    c = it.get("credit")
    if c is None or (isinstance(c, str) and c.endswith(".json")):
        p = inside(root, c) if c else os.path.join(os.path.dirname(file), "credit.json")
        if not os.path.isfile(p):
            raise Bad('it has no credit.json: {"what", "url", "author", "date", "license", "credit"}')
        c = json.load(open(p, encoding="utf8"))
    if isinstance(c, str):
        c = {"credit": c}
    lack = [k for k in ("what", "url", "author", "date", "license", "credit") if not str(c.get(k) or "").strip()]
    if lack:
        raise Bad(f'credit.json does not say: {", ".join(lack)}')
    return {k: str(c[k]).strip() for k in ("what", "url", "author", "date", "license", "credit")}


# ---------------------------------------------------------------- made unreadable


def where(b, t):
    """The box of one blur at second t of the clip, or None."""
    if isinstance(b, list):
        return b
    if "follow" in b:
        k = b["follow"]
        if t < k[0][0] - 0.2 or t > k[-1][0] + 0.2:
            return None
        return [float(np.interp(t, [q[0] for q in k], [q[i] for q in k])) for i in range(1, 5)]
    return b["box"] if b.get("from", -1) <= t <= b.get("to", 1e9) else None


def check_blur(blur):
    for b in blur:
        ok = numbers(b, 4) or (
            isinstance(b, dict)
            and (
                numbers(b.get("box"), 4)
                or (
                    isinstance(b.get("follow"), list)
                    and len(b["follow"]) > 1
                    and all(numbers(q, 5) for q in b["follow"])
                )
            )
        )
        if not ok:
            raise Bad(
                f'"blur" is a list of [x, y, w, h], {{"box", "from", "to"}} or {{"follow": [[second, x, y, w, h], ...]}}, not {json.dumps(b)[:80]}'
            )


def hide(img, box):
    """Averages over a few large cells (5 across a face, 1 row over a line of text), then smooth: nothing of it can be brought back."""
    H, W = img.shape[:2]
    x, y, w, h = box
    x0, y0, x1, y1 = [int(round(v)) for v in (max(0, x), max(0, y), min(W, x + w), min(H, y + h))]
    if x1 - x0 < 2 or y1 - y0 < 2:
        return
    part = img[y0:y1, x0:x1].astype(np.float32)
    long, short = max(x1 - x0, y1 - y0), min(x1 - x0, y1 - y0)
    cell = max(long / 5, short / 1.4) if long > 2.2 * short else long / 5
    small = cv2.resize(
        part, (max(1, round((x1 - x0) / cell)), max(1, round((y1 - y0) / cell))), interpolation=cv2.INTER_AREA
    )
    # steps of 8 shades: no fine difference is left either
    small = np.round(small / 8) * 8
    img[y0:y1, x0:x1] = np.clip(cv2.resize(small, (x1 - x0, y1 - y0), interpolation=cv2.INTER_CUBIC), 0, 255).astype(
        np.uint8
    )
    # the edge of the patch goes over softly, outside of it: inside nothing comes back
    e = max(2, int(min(x1 - x0, y1 - y0) * 0.06))
    a0, b0, a1, b1 = max(0, x0 - e), max(0, y0 - e), min(W, x1 + e), min(H, y1 + e)
    mask = np.zeros((b1 - b0, a1 - a0), np.float32)
    mask[y0 - b0 : y1 - b0, x0 - a0 : x1 - a0] = 1
    ring = cv2.GaussianBlur(mask, (0, 0), e / 2.2) * 2
    soft = cv2.GaussianBlur(img[b0:b1, a0:a1], (0, 0), max(1.0, e / 1.5))
    m = np.where(mask > 0, 0, np.clip(ring, 0, 1))[..., None]
    img[b0:b1, a0:a1] = (img[b0:b1, a0:a1] * (1 - m) + soft * m).astype(np.uint8)


# ---------------------------------------------------------------- pictures


def shrink(img, wide):
    h, w = img.shape[:2]
    return img if w <= wide else cv2.resize(img, (wide, round(h * wide / w)), interpolation=cv2.INTER_AREA)


def put(path, img, q):
    ok, data = cv2.imencode(".webp", img, [cv2.IMWRITE_WEBP_QUALITY, q])
    if not ok:
        raise Bad("the picture could not be written")
    with open(path, "wb") as f:
        f.write(data)
    return len(data)


def picture_ground(img, path, x=0.5, light=74):
    """The ground from a picture of the film: an upright part of it, far out of focus and dark, its bright places held down. True: the file is new."""
    h, w = img.shape[:2]
    cw, ch = (round(h * 9 / 16), h) if w * 16 > h * 9 else (w, round(w * 16 / 9))
    x0, y0 = round(min(max(0, x * w - cw / 2), w - cw)), (h - ch) // 2
    g = cv2.resize(
        img[y0 : y0 + ch, x0 : x0 + cw], (720, 1280), interpolation=cv2.INTER_AREA if ch > 1280 else cv2.INTER_CUBIC
    ).astype(np.float32)
    g = cv2.GaussianBlur(g, (0, 0), 20)
    g = g * 0.8 + g.mean(2, keepdims=True) * 0.2
    g *= light / max(1.0, float(g.mean()))
    g = np.minimum(g, 150 + (g - 150) * 0.2)
    g += np.random.default_rng(7).normal(0, 1.1, g.shape[:2])[..., None]
    part = f"{path}.{os.getpid()}.webp"
    put(part, np.clip(g, 0, 255).astype(np.uint8), 92)
    return settle(part, path)


def settle(part, path):
    """The new file takes its place only when it is another one: a new date alone would make every finished picture of the film old."""
    if os.path.isfile(path) and filecmp.cmp(part, path, shallow=False):
        os.remove(part)
        return False
    os.replace(part, path)
    return True


def hard(imgs):
    """How hard white letters are to read on each part of a picture: rows of 16 hex digits, 0 dark and calm to f bright or busy."""
    h, w = imgs[0].shape[:2]
    rows = max(2, round(16 * h / w))
    worst = np.zeros((rows, 16), np.float32)
    for img in imgs:
        g = cv2.cvtColor(
            cv2.resize(img, (16 * 12, rows * 12), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY
        ).astype(np.float32)
        c = g.reshape(rows, 12, 16, 12).transpose(0, 2, 1, 3).reshape(rows, 16, -1)
        worst = np.maximum(worst, np.maximum(np.percentile(c, 75, axis=2) / 17, c.std(2) / 4.3))
    return ["".join("%x" % int(v) for v in row) for row in np.clip(worst, 0, 15)]


def ground(img, path, tint=None):
    """The quiet ground: its own colours, far out of focus, dark, with a hair of grain so that no steps are seen."""
    s = cv2.resize(img, (90, 160), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    s = cv2.GaussianBlur(s, (0, 0), 20, borderType=cv2.BORDER_REPLICATE)
    if tint:
        rgb = [int(tint[i : i + 2], 16) / 255 for i in (5, 3, 1)]
        s = s * 0 + np.array(rgb, np.float32)
    lum = s @ np.array([0.114, 0.587, 0.299], np.float32)
    colour = s / np.maximum(lum[..., None], 0.04)
    sat = float(np.mean(np.max(colour, 2) - np.min(colour, 2)))
    night = np.array([1.62, 1.02, 0.78], np.float32)  # a deep blue, where the picture has hardly a colour of its own
    own = np.clip((sat - 0.08) / 0.35, 0, 1) * 0.8
    colour = np.clip(1 + (colour - 1) * 1.15, 0.25, 2.2) * own + night * (1 - own)
    light = 0.085 + 0.13 * (lum / max(0.05, float(lum.mean())))
    s = colour * light[..., None]
    big = cv2.resize(s, (720, 1280), interpolation=cv2.INTER_CUBIC) * 255
    big += np.random.default_rng(7).normal(0, 1.1, big.shape[:2])[..., None]
    put(path, np.clip(big, 0, 255).astype(np.uint8), 92)


def read(img, item):
    """Words and their places with OCR (rapidocr, English and numbers). Folder: $KIT_OCR, or "ocr" in kit.local.json."""
    own = os.environ.get("KIT_OCR") or config().get("ocr")
    if own:
        sys.path.append(own)
    try:
        from rapidocr_onnxruntime import RapidOCR
    except ImportError:
        say(item, 'nobody has read its words (no words.json, no OCR here): the marker needs a "box", not "words"')
        return []
    k = min(1.0, 1600 / max(img.shape[:2]))
    lines, _ = RapidOCR(rec_batch_num=1)(
        cv2.resize(img, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1 else img, return_word_box=False
    )
    out = []
    for quad, text, sure in lines or []:
        if float(sure) < 0.6:
            continue
        xs, ys = [q[0] / k for q in quad], [q[1] / k for q in quad]
        x, y, w, h = min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys)
        # a line has one box: its words share it by how wide letters are
        size = lambda s: sum(
            0.5 if c in "iljtfI.,:;'!| ()" else 1.45 if c in "mwMW@" else 1.2 if c.isupper() else 1 for c in s
        )
        ink = img[int(y) : int(y + h) + 1, int(x) : int(x + w) + 1]
        words, whole, at = text.split(), size(text), 0.0
        cuts = gaps(ink, len(words))
        for i, t in enumerate(words):
            a, b = at / whole, (at + size(t)) / whole
            if cuts:
                a, b = cuts[i]
            out.append({"t": t, "b": [round(x + a * w), round(y), round((b - a) * w), round(h)]})
            at += size(t) + size(" ")
    say(item, f"read {len(out)} words; look whether a marker lies right")
    return out


def gaps(ink, n):
    """The n words of a line by the n - 1 widest empty places between its letters, as shares of its width; None when that is not clear."""
    if n < 1 or ink.size == 0:
        return None
    g = cv2.cvtColor(ink, cv2.COLOR_BGR2GRAY).astype(np.float32)
    col = np.abs(g - np.median(g)).max(0) > 60
    on = np.flatnonzero(col)
    if len(on) < n:
        return None
    runs, a = [], on[0]
    for p, q in zip(on, on[1:]):
        if q - p > 1:
            runs.append((q - p, p, q))
    best = sorted(sorted(runs, reverse=True)[: n - 1], key=lambda r: r[1])
    if len(best) < n - 1:
        return None
    out = []
    for _, p, q in best:
        out.append((a / len(col), (p + 1) / len(col)))
        a = q
    out.append((a / len(col), (on[-1] + 1) / len(col)))
    return out


# ---------------------------------------------------------------- one item


def probe(file):
    r = subprocess.run(
        [
            "ffprobe",
            "-v",
            "error",
            "-protocol_whitelist",
            "file",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height,avg_frame_rate,sample_aspect_ratio:stream_side_data=rotation:format=duration",
            "-of",
            "json",
            file,
        ],
        capture_output=True,
        text=True,
    )
    try:
        d = json.loads(r.stdout)
        s = d["streams"][0]
        a, b = s["avg_frame_rate"].split("/")
        return s["width"], s["height"], float(a) / max(1.0, float(b)), float(d["format"]["duration"]), s
    except (KeyError, IndexError, ValueError):
        raise Bad("this is not a video that can be read")


def from_piece(it):
    """Its ground is a picture of the film: {"of", "x", "light"}, or None (a colour, or its own plain)."""
    g = it.get("ground")
    if g is None or (isinstance(g, str) and g.startswith("#")):
        return None
    g = {"of": g} if isinstance(g, str) else g
    if (
        not isinstance(g, dict)
        or set(g) - {"of", "x", "light"}
        or not isinstance(g.get("of", "own"), str)
        or not 0 <= g.get("x", 0.5) <= 1
        or not 30 <= g.get("light", 74) <= 110
    ):
        raise Bad(
            '"ground" is the id of another piece, "own", {"of": id, "x": 0 to 1, "light": 30 to 110}, or a colour like "#1C2740"'
        )
    return {"x": 0.5, "light": 74, **g, "of": it["id"] if g.get("of", "own") == "own" else g["of"]}


def scenes(d):
    """The pictures at which a video goes over to another scene. d[i]: how much picture i differs from the one before it (mean of 0 to 255, small). A hard cut stands alone; a pan, a run past the camera or a flash do not. Slow fades are not found."""
    return [
        i
        for i in range(1, len(d))
        if d[i] > 16 and d[i] > 2.5 * max([d[j] for j in range(max(1, i - 4), min(len(d), i + 5)) if j != i] or [0])
    ]


def clip(it, file, out, credit):
    if not VIDEO.search(file):
        raise Bad('"clip" is a video file (mp4, mov, webm). One picture out of a real video is "still"')
    w, h, rate, length, s = probe(file)
    if any(abs(int(float(x.get("rotation", 0)))) % 180 == 90 for x in s.get("side_data_list", [])):
        w, h = h, w
    if s.get("sample_aspect_ratio") not in (None, "1:1", "0:1", "N/A"):
        num, den = map(int, s["sample_aspect_ratio"].split(":"))
        w = round(w * num / den / 2) * 2
    start = float(it.get("from", 0))
    n = min(float(it.get("seconds", 1e9)), length - start)
    if n <= 0.3:
        raise Bad(f'nothing is left of it: the file has {length:.1f} s, "from" is {start}')
    free = bool(FREE.search(credit["license"] + " " + credit["credit"]))
    most = LONG["free" if free else "other"]
    if str(it.get("id", "")).startswith("vfx-"):
        # one flight of our own effects through several pictures: how long each source is in it, its maker counts
        most = LONG["free"]
    if n > most + 0.05:
        raise Bad(
            f'{n:.1f} s: {"a piece" if free else "a piece of somebody else (its license is not a free one)"} is {most} s at most. Give "from" and "seconds"'
        )
    if rate < 23:
        say(
            it["id"],
            f"the video has only {rate:.0f} pictures a second: movement jumps. Play it slowly only for a detail",
        )
    crop = [int(round(v)) for v in it["crop"]] if it.get("crop") else [0, 0, w, h]
    cw, ch = crop[2], crop[3]
    wide = int(it.get("width") or WIDTH["tallclip" if cw / ch < 0.72 else "clip"])
    cmd = [
        "ffmpeg",
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-ss",
        f"{start:.4f}",
        "-i",
        file,
        "-an",
        "-sn",
        "-dn",
        "-map",
        "0:v:0",
        "-vf",
        f"scale={w}:{h}:flags=accurate_rnd+full_chroma_int,setsar=1,fps={FPS}",
        "-frames:v",
        str(int(n * FPS + 1e-3)),
        "-pix_fmt",
        "bgr24",
        "-f",
        "rawvideo",
        "-",
    ]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE)
    files, size, bytes_, last, first, some = [], None, 0, None, None, []
    blur = it.get("blur") or []
    tiny, differ = None, []
    with ThreadPoolExecutor(3) as pool:
        waits = []
        while True:
            raw = p.stdout.read(w * h * 3)
            if len(raw) < w * h * 3:
                break
            img = np.frombuffer(raw, np.uint8).reshape(h, w, 3).copy()
            for b in blur:
                q = where(b, len(files) / FPS)
                if q:
                    hide(img, q)
            img = shrink(img[crop[1] : crop[1] + ch, crop[0] : crop[0] + cw], wide)
            size = [img.shape[1], img.shape[0]]
            was, tiny = tiny, cv2.resize(img, (64, 64), interpolation=cv2.INTER_AREA).astype(np.int16)
            differ.append(0.0 if was is None else float(np.abs(tiny - was).mean()))
            name = f"f-{len(files):04d}.webp"
            files.append(name)
            first = img if first is None else first
            last = img
            if len(files) % 12 == 1:
                some.append(
                    cv2.resize(
                        img, (384, max(2, round(384 * img.shape[0] / img.shape[1]))), interpolation=cv2.INTER_AREA
                    )
                )
            waits.append(pool.submit(put, os.path.join(out, name), img, QUALITY))
            if len(waits) > 8:
                bytes_ += waits.pop(0).result()
        bytes_ += sum(x.result() for x in waits)
    if p.wait() or not files:
        raise Bad("the video could not be read to its end")
    if not from_piece(it):
        ground(cv2.addWeighted(first, 0.5, last, 0.5, 0), os.path.join(out, "ground.webp"), it.get("ground"))
    cuts = scenes(differ)
    if cuts:
        say(
            it["id"],
            f'the video changes to another scene at second {", ".join(f"{c / FPS:.1f}" for c in cuts)}: a stretch that runs over it shows two scenes. Let a shot end there, or begin after it ("from")',
        )
    return size, files, crop, first, bytes_, hard(some), cuts


def still(it, file, out):
    img = cv2.imread(
        file, cv2.IMREAD_COLOR
    )  # turns a photograph upright by its own mark; everything else that was written into the file is left behind
    if img is None:
        raise Bad("this is not a picture that can be read (jpg, png, webp)")
    H, W = img.shape[:2]
    for b in it.get("blur") or []:
        q = where(b, 0)
        if q:
            hide(img, q)
    x, y, w, h = [int(round(v)) for v in it["crop"]] if it.get("crop") else (0, 0, W, H)
    img = img[y : y + h, x : x + w]
    page = it["kind"] in ("post", "page", "screenshot")
    small = shrink(img, int(it.get("width") or WIDTH["post" if page else "photo"]))
    k = small.shape[1] / w
    n = put(os.path.join(out, "photo.webp"), small, 90 if it["kind"] in ("photo", "still", "illustration") else 96)
    if not from_piece(it):
        ground(img, os.path.join(out, "ground.webp"), it.get("ground"))
    return img, small, k, (x, y, w, h), n


def words_of(root, it, file, img, k, crop, shape):
    x, y, w, h = crop
    own = it.get("words")
    beside = os.path.join(os.path.dirname(file), "words.json")
    if own is None and os.path.isfile(beside):
        own = os.path.relpath(beside, root)
    if own is None:
        return [{"t": q["t"], "b": [round(v * k) for v in q["b"]]} for q in read(img, it["id"])]
    if isinstance(own, str):
        d = json.load(open(inside(root, own), encoding="utf8"))
        own = d["words"] if isinstance(d, dict) else d
        if isinstance(d, dict) and d.get("size") and abs(d["size"][0] - shape[1]) > 3:
            raise Bad(f'words.json belongs to a picture {d["size"][0]} px wide, the file has {shape[1]}')
    out = []
    for q in own:
        bx, by, bw, bh = q["b"]
        cx, cy = bx + bw / 2, by + bh / 2
        if not (x <= cx <= x + w and y <= cy <= y + h) or any(
            b[0] <= cx <= b[0] + b[2] and b[1] <= cy <= b[1] + b[3]
            for b in (where(b, 0) for b in it.get("blur") or [])
            if b
        ):
            continue  # cut away, or made unreadable: then it is not in the data either
        out.append(
            {"t": str(q["t"])[:60], "b": [round((bx - x) * k), round((by - y) * k), round(bw * k), round(bh * k)]}
        )
    return out


def look(it, kind, cut):
    """Is there enough of it? `cut`: px that are really there. Said in the words of the finished 4K picture."""
    w, h = cut
    tall = w / h < 0.72
    k = STAGE / w if kind != "post" else STAGE * 0.92 / w
    what = f"{w} x {h} px"
    if kind == "clip" and tall:
        k = max(k, 2 * STAGE * 8 / 9 / h)
    if k > 3.4:
        say(
            it["id"],
            f'{what} is too small for the whole width: there it is enlarged {k:.1f} times in 4K. Look for a larger one, or show it small: in a card, above the seam, in "fields" (the plan measures it where it stands)',
        )
    elif k > (2.2 if kind == "clip" else 1.7):
        say(
            it["id"],
            f'{what}: a little soft in 4K ({k:.1f} times enlarged over the width). Do not go closer than "screen"',
        )


def from_story(it):
    """An item of a story's own list (width and height of the file, what it shows, what it is good for) as an item for here. Every hidden box stays; a "crop" in words is only advice."""
    if not set(it) & STORY:
        return it
    n = {k: v for k, v in it.items() if k not in STORY and k != "width" and v is not None}
    if isinstance(n.get("credit"), str) and not n["credit"].endswith(".json"):
        del n["credit"]  # the whole credit.json lies beside the file
    if isinstance(n.get("crop"), str):
        say(
            it["id"],
            f'its "crop" is written in words and was not used; give it to the shot as a box, in the px printed here, not of the file: {n.pop("crop")[:120]}',
        )
    if isinstance(n.get("blur"), list):
        n["blur"] = [
            c
            for b in n["blur"]
            for c in (
                [{**{k: v for k, v in b.items() if k != "boxes"}, "box": x} for x in b["boxes"]]
                if isinstance(b, dict) and "boxes" in b
                else [b]
            )
        ]
    if isinstance(n.get("marks"), list):
        n["marks"] = [m[:4] if isinstance(m, list) else m for m in n["marks"]]
    return n


def make(root, film, it, pub, again):
    it = from_story(it)
    bad = set(it) - KNOWN
    if bad:
        raise Bad(f'unknown field {", ".join(sorted(bad))} (known: {", ".join(sorted(KNOWN))})')
    file = inside(root, it["file"])
    credit = credit_of(root, it, file)
    blur = it.get("blur") or []
    check_blur(blur)
    if it.get("crop") is not None and not (
        numbers(it["crop"], 4) and min(it["crop"][2:]) >= 40 and min(it["crop"][:2]) >= 0
    ):
        raise Bad('"crop" is [x, y, width, height] in the px of the file')
    if str(it.get("ground", "")).startswith("#") and not re.fullmatch(r"#[0-9A-Fa-f]{6}", it["ground"]):
        raise Bad('"ground" is a colour like "#1C2740"')
    from_piece(it)
    if it.get("marks") is not None and not (isinstance(it["marks"], list) and all(numbers(m, 4) for m in it["marks"])):
        raise Bad('"marks" is a list of [x, y, width, height] in the px of the file')
    for k in ("label", "source"):
        v = it.get(k)
        if v is not None and not (
            isinstance(v, str)
            or (isinstance(v, dict) and set(v) == {"en", "te"} and all(isinstance(x, str) for x in v.values()))
        ):
            raise Bad(f'"{k}" is a text, or one for each language: {{"en": ..., "te": ...}}')
    # how it is shown: a video file plays whatever is on it, a page is a card with words, the rest are pictures
    kind = (
        "clip"
        if it["kind"] == "clip" or VIDEO.search(file)
        else "post" if it["kind"] in ("post", "page", "screenshot") else "photo"
    )
    st = os.stat(file)
    beside = os.path.join(os.path.dirname(file), "words.json") if kind == "post" else ""
    mark = hashlib.sha256(
        json.dumps(
            [
                VERSION,
                it,
                credit,
                st.st_size,
                int(st.st_mtime),
                os.path.getmtime(beside) if os.path.isfile(beside) else 0,
            ],
            sort_keys=True,
        ).encode()
    ).hexdigest()[:12]
    at = f'real/{film}/{it["id"]}'
    out = os.path.join(pub, at)
    index = os.path.join(out, "index.json")
    if not again and os.path.isfile(index):
        old = json.load(open(index, encoding="utf8"))
        if old.pop("mark", old["real"].get("made")) == mark and all(
            os.path.isfile(os.path.join(pub, f)) for f in [old["photo"], *old["real"].get("files", [])]
        ):
            print(f'{film}.{it["id"]}: as it was')
            return old
    tmp = f"{out}.{os.getpid()}"
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    try:
        real = {"film": film, "id": it["id"], "kind": kind, "is": it["kind"], "made": mark}
        if kind == "clip":
            size, files, crop, first, n, light, cuts = clip(it, file, tmp, credit)
            cut, k = crop[2:], size[0] / crop[2]
            photo = f"{at}/{files[0]}"
            real.update(fps=FPS, frames=len(files), files=[f"{at}/{f}" for f in files])
            if cuts:
                real["cuts"] = cuts
            grey = first
        else:
            img, small, k, crop, n = still(it, file, tmp)
            size, cut, photo, grey, light = (
                [small.shape[1], small.shape[0]],
                list(crop[2:]),
                f"{at}/photo.webp",
                small,
                hard([small]),
            )
            if kind == "post":
                full = cv2.imread(file).shape
                real["words"] = words_of(root, it, file, img, k, crop, full)
        look(it, kind, cut)
        real.update(
            ground=f"{at}/ground.webp",
            dark=bool(cv2.cvtColor(shrink(grey, 200), cv2.COLOR_BGR2GRAY).mean() < 90),
            was=cut,
            credit=credit,
            hard=light,
        )
        own = it.get("source") or re.sub(
            r"^\s*((source|photo|picture|image|video)s?:\s*)+", "", credit["credit"], flags=re.I
        )  # the word comes by itself
        real.update(
            source=own if isinstance(own, str) else own["en"],
            **({} if isinstance(own, str) else {"sources": own}),
            **({"label": it["label"]} if it.get("label") else {}),
        )
        marks = [[(m[0] - crop[0]) * k, (m[1] - crop[1]) * k, m[2] * k, m[3] * k] for m in it.get("marks") or []]
        marks = [
            [round(v) for v in m]
            for m in marks
            if m[0] < size[0] and m[1] < size[1] and m[0] + m[2] > 0 and m[1] + m[3] > 0
        ]
        if marks:
            real["marks"] = marks
        entry = {
            "size": size,
            "photo": photo,
            "fg": None,
            "screens": {},
            "points": {},
            "paper": {},
            "pieces": {},
            "room": "desk",
            "real": real,
        }
        entry = keep(entry, tmp, out)
        with open(os.path.join(tmp, "index.json"), "w", encoding="utf8") as f:
            json.dump({**entry, "mark": mark}, f, ensure_ascii=False)
        shutil.rmtree(out, ignore_errors=True)
        os.rename(tmp, out)
    except BaseException:
        shutil.rmtree(tmp, ignore_errors=True)
        raise
    more = (
        f", {len(files)} pictures ({len(files) / FPS:.1f} s)"
        if kind == "clip"
        else f', {len(real["words"])} words' if kind == "post" else ""
    )
    print(f'{film}.{it["id"]}: {it["kind"]}, {size[0]} x {size[1]}{more}, {n / 1e6:.1f} MB')
    return entry


def keep(entry, tmp, out):
    """Files with the same bytes as last time keep their date, and an entry that says the same stays as it was: finished pictures of the film stay good."""
    same = os.path.isfile(os.path.join(out, "index.json"))
    for f in os.listdir(tmp):
        old = os.path.join(out, f)
        if os.path.isfile(old) and filecmp.cmp(old, os.path.join(tmp, f), shallow=False):
            st = os.stat(old)
            os.utime(os.path.join(tmp, f), ns=(st.st_atime_ns, st.st_mtime_ns))
        else:
            same = False
    if os.path.isfile(os.path.join(out, "ground.webp")) and not os.path.isfile(os.path.join(tmp, "ground.webp")):
        shutil.copy2(
            os.path.join(out, "ground.webp"), os.path.join(tmp, "ground.webp")
        )  # grounds() looks at it afterwards
    if same:
        was = json.load(open(os.path.join(out, "index.json"), encoding="utf8"))
        was.pop("mark", None)
        if {**entry, "real": {**entry["real"], "made": was["real"].get("made")}} == was:
            return was
    return entry


def grounds(items, made, pub):
    """The grounds that are a picture of the film, once all pieces are there."""
    n = 0
    for it in items:
        g = from_piece(it) if it.get("id") in made and it["kind"] != "set" else None
        if not g:
            continue
        to = os.path.join(pub, made[it["id"]]["real"]["ground"])
        src = made.get(g["of"])
        if src is None or src["real"].get("of"):
            say(
                it["id"],
                f'"ground": there is no single piece "{g["of"]}" in this list (there: {", ".join(k for k, v in made.items() if not v["real"].get("of"))})',
                bad=True,
            )
            src = made[it["id"]]
        files = src["real"].get("files")
        img = cv2.imread(os.path.join(pub, files[len(files) // 2] if files else src["photo"]))
        n += picture_ground(img, to, g["x"], g["light"])
        made[it["id"]]["real"]["groundOf"] = g["of"]  # not a plain colour: the plan has nothing to say about it
    if n:
        print(f"{n} new grounds")


def group(film, it, made):
    of = it.get("of")
    if not isinstance(of, list) or not 2 <= len(of) <= 4 or any(x not in made for x in of):
        raise Bad(f'"of" names two to four pieces of this list that are there (there: {", ".join(made)})')
    kinds = {made[x]["real"]["kind"] for x in of}
    if len(kinds) > 1 or kinds & {"clip"}:
        raise Bad("a set is made of photographs, or of posts and pages")
    first = made[of[0]]
    # everything of its pieces stands in the entry itself: news/cloud/farm takes the files that are named in it
    return {
        **first,
        "real": {
            **first["real"],
            "id": it["id"],
            "of": [{"size": made[x]["size"], "photo": made[x]["photo"], "real": made[x]["real"]} for x in of],
        },
    }


def settings():
    """The settings of the workshop: $KIT_CONFIG, else the kit's own one (as render/config.mjs)."""
    sys.path.insert(0, os.path.join(HERE, "../../tools"))
    import where as places

    return os.environ.get("KIT_CONFIG") or os.path.join(places.WORK, "kit", "kit.local.json")


def config():
    f = settings()
    return json.load(open(f, encoding="utf8")) if os.path.isfile(f) else {}


def save(path, data):
    write(path, json.dumps(data, ensure_ascii=False, indent=1) + "\n")


def write(path, text):
    if os.path.isfile(path) and open(path, encoding="utf8").read() == text:
        return
    with open(f"{path}.{os.getpid()}", "w", encoding="utf8") as f:
        f.write(text)
    os.replace(f"{path}.{os.getpid()}", path)


def main(argv):
    opt, names = {}, []
    a = iter(argv)
    for x in a:
        if x == "--again":
            opt["again"] = True
        elif x.startswith("--"):
            opt[x[2:]] = next(a, None)
        else:
            names.append(x)
    if not names:
        print(__doc__)
        return 1
    cv2.setNumThreads(2)
    path = os.path.realpath(names[0])
    path = os.path.join(path, "material.json") if os.path.isdir(path) else path
    root = os.path.dirname(path)
    d = json.load(open(path, encoding="utf8"))
    items = d if isinstance(d, list) else d.get("items", [])
    film = opt.get("film") or (d.get("film") if isinstance(d, dict) else None)
    if not re.fullmatch(r"[a-z0-9-]+", film or ""):
        print('PROBLEM: which film? "film" in material.json or --film, small letters, digits and dashes')
        return 1
    where_ = opt.get("data") or os.path.join(
        os.path.dirname(os.path.realpath(settings())),
        config().get("data") or "data",
    )
    photos = os.path.join(where_, "photos.json")
    if not os.path.isfile(photos):
        print(
            f"PROBLEM: {photos} is not there: kit.mjs photos --build first (npm run news -- kit <workshop> photos --build)"
        )
        return 1
    pub = os.path.join(where_, "public")
    os.makedirs(os.path.join(pub, "real", film), exist_ok=True)
    made, only = {}, names[1:]
    index = os.path.join(pub, "real", film, "index.json")
    old = json.load(open(index, encoding="utf8")) if os.path.isfile(index) else {}
    if isinstance(d, dict) and d.get("ground"):
        items = [it if it.get("kind") == "set" or it.get("ground") else {**it, "ground": d["ground"]} for it in items]
    ids = [str(it.get("id")) for it in items]
    for it in items:
        i = str(it.get("id"))
        try:
            if not re.fullmatch(r"[a-z0-9-]+", i) or ids.count(i) > 1:
                raise Bad('"id" is one word of small letters, digits and dashes, once in the list')
            if it.get("kind") not in KINDS:
                raise Bad(f'"kind" is {", ".join(KINDS)}, not {it.get("kind")!r}')
            if only and i not in only and f"{film}.{i}" in old:
                made[i] = old[f"{film}.{i}"]
            else:
                made[i] = group(film, it, made) if it["kind"] == "set" else make(root, film, it, pub, opt.get("again"))
        except (Bad, KeyError, TypeError, ValueError, json.JSONDecodeError) as e:
            say(i, str(e) if isinstance(e, Bad) else f"something in it is written wrong: {e!r}", bad=True)
    grounds(items, made, pub)
    entries = {f"{film}.{k}": v for k, v in made.items()}
    # what is not in the list any more goes
    for x in os.listdir(os.path.join(pub, "real", film)):
        if x != "index.json" and x not in ids:
            shutil.rmtree(os.path.join(pub, "real", film, x), ignore_errors=True)
    save(index, entries)
    all_ = json.load(open(photos, encoding="utf8"))
    all_["plates"] = {
        **{
            k: v
            for k, v in all_["plates"].items()
            if not (isinstance(v.get("real"), dict) and v["real"].get("film") == film)
        },
        **entries,
    }
    save(photos, all_)
    seen = {}
    for v in entries.values():
        for x in v["real"].get("of") or [v]:
            c = x["real"]["credit"]
            seen[c["url"]] = f'{c["what"]}: {c["credit"]} ({c["license"]}) {c["url"]}'
    write(os.path.join(pub, "real", film, "credits.txt"), "\n".join(seen.values()) + "\n")
    print(f"{len(entries)} pieces: {index}; credits for the posting text: credits.txt beside it")
    return 1 if any(said) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
