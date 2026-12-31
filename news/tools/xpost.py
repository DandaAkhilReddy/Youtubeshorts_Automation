"""xpost.py: one real public post of X -> a folder with everything a film can show of it. Free.

  python3 news/tools/xpost.py <address or number of the post> <material folder of the story> <nn-name> [--again]
  python3 news/tools/xpost.py read <address or number>      only looks: who, when, text, what is in it; writes nothing

WHY. A post is the strongest proof that somebody said something, but only when it is the real one: never draw a post,
never copy its words by hand. No login and no cookies are used: only what X shows to every website through its own page
for that (platform.twitter.com/embed). The rights stay with the author: show it as a short quotation under your own
explanation, with the source on the picture, and look up what the law of your country and X's terms say.

Addresses: x.com, twitter.com, mobile., /i/status/, /video/1, ?s=20, and t.co links that lead to a post.
Writes <material folder>/<nn-name>/:
  post.json    asked, id, url, name, handle, date (UTC), text, text_cut (true: X shows only the beginning to visitors),
               likes, replies, views (null = not told), reply_to, quotes, link, videos, photos, notes, card {"size",
               "text_to": down to here is the post without its picture, for a "crop" when it is tall}
  clip.mp4     the video, silent, at most 1080 lines, its first 60 seconds (a second one: clip-2.mp4, cuts-2.json, ...)
  cuts.json    [{"from", "to", "shows": "", "motion"}]: pieces of 2 to 5 s that change at the video's own cuts, the
               liveliest first; no black, no standing pictures
  sheet.jpg    the video with its seconds; "#2" = this picture lies in the second piece of cuts.json. Look at it and
               write into "shows" what is really seen
  photo-1.jpg  ... every photograph in full size
  card.png     the real post as a clean picture (3 px a point, without the buttons); words.json: the place of every word
               on it, for the marker pen
  credit.json  {"what", "url", "author", "date", "license", "credit"}, for the source line and the posting text. "what"
               is only the text of the post: write there what the picture truly shows
Media of a quoted or answered post belong to somebody else: they are not taken; the command that fetches them (own
folder, own credit) is printed. Asked for several posts at once, it takes them one after the other, 3 seconds apart.

Exit code: 0 all there | 2 called wrongly | 3 this address is no post | 4 network trouble or a part is missing (it says
which) | 5 X does not show it without a login.
Needs ffmpeg, curl, Node and the packages of the repository (npm install). The browser: "programs.browser" in
news/config.json, else the one that draws the films (npm run news -- setup).
"""

import fcntl, html, json, math, os, re, shutil, subprocess, sys, tempfile, time
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # also with "python3 -I"
import where  # noqa: E402

CHROME = (where.CONFIG.get("programs") or {}).get("browser") or os.environ.get("NEWS_BROWSER") or ""
CA = next(
    (f for f in (os.environ.get("SSL_CERT_FILE"), os.environ.get("CURL_CA_BUNDLE")) if f and os.path.isfile(f)), None
)
LONGEST, PAUSE = 60, 3  # seconds of a long video; seconds between two posts
QUICK, SLOW = 2, 5  # seconds of a piece: as long as a picture stands in a film (RULES.md, section 5)
LICENSE = (
    "All rights reserved; used only as a short quotation under our own explanation, with the source on the picture"
)
FREE = re.compile(r"public domain|cc0|cc[- ]by|creative commons|nasa|godl|government open data", re.I)


class Stop(Exception):
    def __init__(self, code, text):
        super().__init__(text)
        self.code = code


def run(cmd, **k):
    return subprocess.run(cmd, capture_output=True, **k)


# ---- which post?
SHORT = re.compile(r"^(?:https?://)?(t\.co|pic\.x\.com|pic\.twitter\.com)/(\w+)", re.I)
POST = re.compile(r"^/(?:i/web|i|@?(\w{1,20}))/status(?:es)?/(\d{1,20})(?=$|\D)", re.I)
PLACES = [
    (r"^/(search|hashtag)\b", "a search"),
    (r"^/(explore|i/trending|i/trends|i/events|i/moments)\b", "a trend page (it opens only with a login)"),
    (r"^/i/spaces\b", "a space (live talk)"),
    (r"^/i/broadcasts\b", "a live broadcast"),
    (r"^/(i/communities|\w+/communities)\b", "a community"),
    (r"^/(i/lists|\w+/lists)\b", "a list"),
    (r"^/(i/article|\w+/article)\b", "a long article, not a post"),
    (r"^/(home|i|login|intent|settings|share|notifications|messages|compose)\b", "a page of X itself"),
    (r"^/@?\w{1,20}/(with_replies|media|likes|highlights|articles)\b", "a part of a profile"),
    (r"^/@?\w{1,20}/status", "the address of a post, but its number is missing or broken"),
    (r"^/@?\w{1,20}/?$", "a profile"),
    (r"^/?$", "the front page"),
]


def which(text, hops=0):
    """-> (id, the name in the address or None)"""
    t = html.unescape(str(text)).strip().strip("<>()[]\"'").rstrip(".,;")
    if re.fullmatch(r"\d{1,20}", t):
        return t, None
    m = SHORT.match(t)
    if m:
        if hops > 1:
            raise Stop(3, f"{text}: a short link that leads only to other short links")
        r = run(
            [
                "curl",
                "-sS",
                "-m",
                "20",
                "-o",
                "/dev/null",
                "-w",
                "%{http_code} %{redirect_url}",
                f"https://{m[1].lower()}/{m[2]}",
            ],
            text=True,
        )
        code, _, to = r.stdout.partition(" ")
        if not to:
            raise Stop(
                4 if r.returncode else 3,
                f'{t}: the short link leads nowhere ({r.stderr.strip()[:120] or "answer " + code})',
            )
        try:
            return which(to, hops + 1)
        except Stop as e:
            raise Stop(e.code, f"{t} leads to: {e}")
    m = re.match(r"^(?:https?://)?(?:www\.|mobile\.|m\.)?(x|twitter)\.com(/[^?#\s]*)?(?=$|[?#\s])", t, re.I)
    if not m:
        raise Stop(3, f"{t[:200]}: this is not an address of X")
    path = m[2] or "/"
    p = POST.match(path)
    if p:
        return p[2], None if (p[1] or "").lower() in ("", "i") else p[1]
    raise Stop(
        3,
        f'{t[:200]}: this is {next((say for r, say in PLACES if re.search(r, path, re.I)), "a page of X, but no post")}. No post can be taken from it: the exact address of the post (.../status/<number>) is needed',
    )


# ---- the official page for websites: the data that it gets, and its picture
PAGE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "xpost_page.mjs")


def embed(num, tmp, pic):
    out = os.path.join(tmp, "page.json")
    for go in (1, 2):
        try:
            r = run(
                ["node", PAGE, num, out, *([pic] if pic else [])],
                text=True,
                timeout=150,
                env={**os.environ, "XPOST_BROWSER": CHROME},
            )
            if r.returncode == 9:
                raise Stop(
                    4,
                    "Playwright is not installed: npm install, in the folder of the repository, brings it (playwright-core)",
                )
            d = (
                json.load(open(out, encoding="utf8"))
                if os.path.isfile(out)
                else {"status": 0, "error": r.stderr.strip()[-300:]}
            )
        except subprocess.TimeoutExpired:
            d = {"status": 0, "error": "the page took longer than 150 seconds"}
        if d["status"] in (404, 401, 403, 429) or (
            d["status"] == 200 and (not pic or d.get("card") or not (d.get("data") or {}).get("id_str"))
        ):
            break
        if go == 1:
            time.sleep(5)  # only the network failed: once more, not oftener
    return d


def clean(t):
    """The text as people read it: the links written out, the link of the own picture away."""
    s = t.get("text") or ""
    ent = t.get("entities") or {}
    for m in [*(ent.get("media") or []), *(t.get("mediaDetails") or [])]:
        if m.get("url"):
            s = s.replace(m["url"], "")
    for u in ent.get("urls") or []:
        s = s.replace(u.get("url") or "\0", u.get("expanded_url") or "")
    return html.unescape(s).strip()


def brief(t):
    if not isinstance(t, dict) or not t.get("id_str"):
        return None
    u = (t.get("user") or {}).get("screen_name") or "i"
    kinds = [m.get("type") for m in t.get("mediaDetails") or []]
    return {
        "url": f'https://x.com/{u}/status/{t["id_str"]}',
        "name": (t.get("user") or {}).get("name"),
        "handle": u,
        "date": (t.get("created_at") or "")[:10],
        "text": clean(t),
        "videos": sum(k in ("video", "animated_gif") for k in kinds),
        "photos": kinds.count("photo"),
    }


# ---- the files
def fetch(url, to, most=None):
    """A public file of X's own media servers; `most`: only so many bytes from its beginning."""
    if not re.match(r"^https://(video|pbs)\.twimg\.com/", url):
        return "the address is not on the media servers of X"
    r = run(
        [
            "curl",
            "-sS",
            "-f",
            "-m",
            "300",
            "--retry",
            "2",
            "--retry-delay",
            "3",
            *(["--cacert", CA] if CA else []),
            *(["-r", f"0-{most}"] if most else []),
            "-o",
            to,
            url,
        ],
        text=True,
    )
    time.sleep(1)
    return r.stderr.strip()[-200:] or f"curl {r.returncode}" if r.returncode else None


def probe(f):
    r = run(
        [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height:format=duration",
            "-of",
            "json",
            f,
        ],
        text=True,
    )
    try:
        d = json.loads(r.stdout)
        return d["streams"][0]["width"], d["streams"][0]["height"], float(d["format"]["duration"])
    except (ValueError, KeyError, IndexError):
        return None


def video(m, tmp, name):
    """-> (what is told in post.json, or None; why not)"""
    v = m.get("video_info") or {}
    long = (v.get("duration_millis") or 0) / 1000
    all_ = []
    for x in v.get("variants") or []:
        if x.get("content_type") != "video/mp4":
            continue
        s = re.search(r"/(\d+)x(\d+)/", x["url"])
        all_.append((min(map(int, s.groups())) if s else 0, x.get("bitrate") or 0, x["url"]))
    if not all_:
        return None, "X names no mp4 file for it"
    small = [x for x in all_ if x[0] <= 1080]
    lines, rate, url = max(small) if small else min(all_)
    raw, out = os.path.join(tmp, "raw.mp4"), os.path.join(tmp, name)
    most = int(rate / 8 * LONGEST * 1.4) + 3_000_000 if long > LONGEST + 1 and rate else None
    for go in (1, 2):
        why = fetch(url, raw, most)
        if why:
            return None, why
        r = run(
            [
                "ffmpeg",
                "-v",
                "error",
                "-y",
                "-protocol_whitelist",
                "file",
                "-i",
                raw,
                "-map",
                "0:v:0",
                "-t",
                str(LONGEST),
                "-c",
                "copy",
                "-an",
                "-sn",
                "-dn",
                "-map_metadata",
                "-1",
                "-movflags",
                "+faststart",
                out,
            ],
            text=True,
        )
        p = probe(out) if os.path.isfile(out) else None
        if p and p[2] >= min(long or p[2], LONGEST) - 1.5:
            break
        if not most:
            return None, "the file cannot be read: " + r.stderr.strip()[-150:]
        most = None  # the beginning was not enough (its rate jumps, or its index stands at the end): the whole file
    os.remove(raw)
    if not p:
        return None, "the file cannot be read"
    return {
        "file": name,
        "size": [p[0], p[1]],
        "seconds": round(p[2], 2),
        "whole": round(long or p[2], 2),
        "kind": "gif" if m.get("type") == "animated_gif" else "video",
        "address": url,
    }, None


RATE, W, H = 10, 48, 27


def cuts(f, long):
    """Pieces of 2 to 5 s. Cuts by ffmpeg; darkness, standing pictures and life from small grey pictures, ten a second."""
    r = run(
        [
            "ffmpeg",
            "-v",
            "info",
            "-hide_banner",
            "-nostats",
            "-threads",
            "2",
            "-i",
            f,
            "-vf",
            r"scale=320:-2,select='gt(scene,0.26)',showinfo",
            "-an",
            "-f",
            "null",
            "-",
        ],
        text=True,
    )
    at = [float(x) for x in re.findall(r"pts_time:([\d.]+)", r.stderr)]
    raw = run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-threads",
            "2",
            "-i",
            f,
            "-vf",
            f"fps={RATE},scale={W}:{H}:flags=area,format=gray",
            "-f",
            "rawvideo",
            "-",
        ]
    ).stdout
    n = W * H
    pics = [raw[i : i + n] for i in range(0, len(raw) - n + 1, n)]
    dead, move = [], [0.0]
    for i, p in enumerate(pics):
        mean = sum(p) / n
        dead.append(mean < 14 or sum(abs(x - mean) for x in p) / n < 4)  # black, or one plain colour
        if i:
            move.append(sum(abs(x - y) for x, y in zip(p, pics[i - 1])) / n)
    # a run of 0.8 s and more in which nothing changes is standing
    i = 1
    while i < len(move):
        j = i
        while j < len(move) and move[j] < 0.12:
            j += 1
        if j - i >= 0.8 * RATE:
            dead[i:j] = [True] * (j - i)
        i = max(j, i + 1)
    # good stretches between two dead ones, and in them the video's own shots
    parts, i = [], 0
    while i < len(dead):
        j = i
        while j < len(dead) and dead[j] == dead[i]:
            j += 1
        if not dead[i]:
            parts.append((i / RATE, min(j / RATE, long)))
        i = j
    made = []
    for a, z in parts:
        inner = [c for c in at if a + 0.05 < c < z - 0.05]
        edge = [a, *inner, z]
        shots = [[p + (0.04 if p in at else 0), q - (0.06 if q in at else 0)] for p, q in zip(edge, edge[1:])]
        run_ = []  # shots that are too short: neighbours together until it is enough
        for s in shots + [None]:
            if s and s[1] - s[0] < QUICK:
                if run_ and s[1] - run_[0] > SLOW:
                    if run_[1] - run_[0] >= QUICK:
                        made.append(run_)
                    run_ = list(s)
                else:
                    run_ = [run_[0], s[1]] if run_ else list(s)
                continue
            if run_ and run_[1] - run_[0] >= QUICK:
                made.append(run_)
            run_ = []
            if s:
                k = max(1, math.ceil((s[1] - s[0]) / SLOW - 1e-6))
                step = (s[1] - s[0]) / k
                made += [[s[0] + step * x, s[0] + step * (x + 1)] for x in range(k)]
    out = []
    for a, z in made:
        life = [
            v
            for i, v in enumerate(move)
            if a + 0.1 <= i / RATE <= z - 0.02 and not any(abs(i / RATE - c) < 0.11 for c in at)
        ]
        m = sum(life) / len(life) if life else 0
        a, z = math.ceil(a * 100 - 1e-6) / 100, math.floor(z * 100 + 1e-6) / 100
        if m >= 0.25 and z - a >= QUICK - 0.01:
            out.append({"from": a, "to": min(z, round(a + SLOW, 2)), "shows": "", "motion": round(m, 1)})
    return sorted(out, key=lambda x: -x["motion"])


def sheet(f, size, long, good, out):
    """At most 60 pictures with their seconds."""
    step = next(s for s in (0.25, 0.5, 1, 2) if long / s <= 61)
    n = max(1, int((long - 0.05) / step) + 1)
    tall = size[0] < size[1]
    cols = min(n, 12 if tall else 8)
    wide = 1920 // max(cols, 6) // 2 * 2
    high = round(wide * size[1] / size[0] / 2) * 2
    draw = [
        f"fps={1 / step}:start_time=0:round=up",
        f"scale={wide}:{high}",
        f"pad={wide}:{high + 26}:0:0:black",
        "setpts=N/TB",
    ]
    for i in range(n):
        k = next((j for j, c in enumerate(good, 1) if c["from"] <= i * step < c["to"]), None)
        say = f"{i * step:.2f}".rstrip("0").rstrip(".") + " s" + (f"  #{k}" if k else "")
        draw.append(
            f"drawtext=text='{say}':x=4:y={high + 4}:fontsize=18:fontcolor={'yellow' if k else 'gray'}:enable='eq(n,{i})'"
        )
    draw.append(f"tile={cols}x{math.ceil(n / cols)}:padding=4")
    r = run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-y",
            "-threads",
            "2",
            "-i",
            f,
            "-vf",
            ",".join(draw),
            "-frames:v",
            "1",
            "-q:v",
            "3",
            "-update",
            "1",
            out,
        ],
        text=True,
    )
    return None if not r.returncode and os.path.isfile(out) else r.stderr.strip()[-200:]


def dump(path, d):
    with open(path, "w", encoding="utf8") as f:
        f.write(json.dumps(d, ensure_ascii=False, indent=1) + "\n")


def old(folder, name, default):
    try:
        return json.load(open(os.path.join(folder, name), encoding="utf8"))
    except (OSError, ValueError):
        return default


def shut(num, d):
    """X answered, but shows no post: why, in one line."""
    t = d.get("data") or {}
    stone = ((t.get("tombstone") or {}).get("text") or {}).get("text") or ""
    code = d.get("status")
    if code == 404:
        why = "it does not exist any more (deleted), its account is closed or protected, or the number is wrong"
    elif stone:
        why = f'X says: "{re.sub(r" *Learn more$", "", stone)}"'
    elif code == 200:
        why = f'X shows it to nobody without a login (kind of answer: {t.get("__typename") or "empty"}; the page says: {(d.get("seen") or "nothing")[:120]!r})'
    else:
        raise Stop(
            4,
            f'post {num}: no answer from X (status {code}; {d.get("error") or d.get("body") or "nothing"}). It is not known whether the post is there: try later, once',
        )
    known = clean(t) if t.get("text") else ""
    raise Stop(
        5,
        f"post {num} cannot be had without a login: {why}. Nothing was written"
        + (f"\nIts text: {known}" if known else ""),
    )


def main(argv):
    again = "--again" in argv
    a = [x for x in argv if x != "--again"]
    look = bool(a) and a[0] == "read"
    for tool in ("node", "curl", "ffmpeg", "ffprobe"):
        if not shutil.which(tool):
            raise Stop(4, f"{tool} is not installed")
    if len(a) != (2 if look else 3):
        print(__doc__)
        return 2
    if not look and not re.fullmatch(r"\d\d-[a-z0-9-]+", a[2]):
        raise Stop(2, f"{a[2]!r}: the folder is called like 03-church-video (two digits, small letters, dashes)")
    num, said = which(a[1] if look else a[0])
    if (
        len(num) > 14 and ((int(num) >> 22) + 1288834974657) / 1000 > time.time() + 86400
    ):  # the number of a post holds its time
        raise Stop(
            3,
            f"{num}: a post with this number cannot exist yet (its time would lie in the future): the address was invented or copied wrongly",
        )
    if len(set(re.findall(r"/status(?:es)?/(\d+)", a[1] if look else a[0]))) > 1:
        print(
            f"note: more than one post stands in what you gave: only the first one ({num}) is taken; call once for each"
        )
    home = None if look else os.path.join(os.path.abspath(a[1]), a[2])
    if home and os.path.exists(home) and os.listdir(home):
        was = old(home, "post.json", {})
        if num not in (was.get("id"), was.get("asked")):
            raise Stop(2, f'{home} holds something else already ({was.get("url") or "no post"}): take another name')
        if not again and not was.get("missing"):
            print(f'{home}: as it was ({was["url"]}); --again fetches it anew')
            return 0
    base = where.FAST
    os.makedirs(base, exist_ok=True)
    with open(os.path.join(base, "xpost.lock"), "a") as lock, tempfile.TemporaryDirectory(
        prefix="xpost-", dir=base
    ) as tmp:
        fcntl.flock(lock, fcntl.LOCK_EX)  # one after the other, with a pause, also when several teams call
        time.sleep(max(0, min(PAUSE, PAUSE - (time.time() - os.fstat(lock.fileno()).st_mtime))))
        try:
            return take(num, said, home, tmp, a[1] if look else a[0])
        finally:
            os.utime(lock.fileno())


def take(num, said, home, tmp, asked):
    new = os.path.join(tmp, "new")
    os.makedirs(new)
    d = embed(num, tmp, os.path.join(new, "card.png") if home else None)
    t = d.get("data") or {}
    if not t.get("id_str"):
        shut(num, d)
    u, notes, missing = t.get("user") or {}, [], []
    who, day = u.get("screen_name") or said or "i", datetime.fromisoformat(t["created_at"].replace("Z", "+00:00"))
    url, when = f'https://x.com/{who}/status/{t["id_str"]}', f"{day.day} {day:%b %Y}"
    if t["id_str"] != num:
        notes.append(f'asked for {num}, X gives {t["id_str"]}: another version of the same post (it was edited)')
    elif t.get("isEdited"):
        notes.append("the post was edited after it was sent")
    if said and said.lower() != who.lower():
        notes.append(
            f"the address says @{said}, but the post is by @{who}: the number counts, look whether it is the right one"
        )
    if t.get("possibly_sensitive"):
        notes.append("X marks it as possibly sensitive: look twice")
    if any("birdwatch" in k.lower() for k in t):
        notes.append("readers of X have added a correction (community note) to this post: read it on card.png")
    text = clean(t)
    cut = bool(t.get("note_tweet"))
    if cut:
        notes.append('the text goes on ("Show more"): the rest is shown only on X itself. Quote only what stands here')
    if FREE.search(f"@{who}"):
        notes.append(
            f'news/kit/real/import.py will take "@{who}" for a free source because of its letters: still never more than 6 s of it in one piece, unless it truly is free'
        )
    card = t.get("card") or {}
    link = next(
        (x.get("expanded_url") for x in (t.get("entities") or {}).get("urls") or [] if x.get("expanded_url")), None
    )
    if t.get("article"):
        notes.append(f'it carries a long article: "{(t["article"] or {}).get("title", "")}"')
    media = t.get("mediaDetails") or []
    vids, pics = [m for m in media if m.get("type") in ("video", "animated_gif")], [
        m for m in media if m.get("type") == "photo"
    ]
    quoted, above = brief(t.get("quoted_tweet")), brief(t.get("parent"))
    reply = t.get("in_reply_to_status_id_str")
    post = {
        "asked": num,
        "id": t["id_str"],
        "url": url,
        "name": u.get("name"),
        "handle": f"@{who}",
        "verified": bool(u.get("is_blue_verified") or u.get("verified") or u.get("verified_type")),
        "date": f"{day:%Y-%m-%dT%H:%M:%SZ}",
        "lang": t.get("lang"),
        "text": text,
        "text_cut": cut,
        "likes": t.get("favorite_count"),
        "replies": t.get("conversation_count"),
        "views": (t.get("video") or {}).get("viewCount") or None,
        "reply_to": above
        or ({"url": f'https://x.com/{t.get("in_reply_to_screen_name") or "i"}/status/{reply}'} if reply else None),
        "quotes": quoted,
        "link": link,
        "link_card": card.get("name"),
        "videos": [],
        "photos": [],
        "card": None,
    }
    print(
        f'{url}\n{post["name"]} @{who}, {day:%d %b %Y %H:%M} UTC | likes {post["likes"]}, replies {post["replies"]}, views {post["views"] or "not told"} | {len(vids)} video, {len(pics)} photo'
        f'{" | quotes " + quoted["url"] if quoted else ""}{" | answers " + post["reply_to"]["url"] if reply else ""}\n{text}'
    )
    for q, word in ((quoted, "quoted"), (above, "answered")):
        if q and (q["videos"] or q["photos"]):
            notes.append(
                f'the {word} post of @{q["handle"]} has {q["videos"]} video, {q["photos"]} photo of its own: xpost.py {q["url"]} <material folder> <nn-name>'
            )
    if quoted is None and t.get("quoted_tweet"):
        notes.append("the quoted post is not shown any more")
    if not home:
        for m in vids:
            print(f'  video, {(m.get("video_info") or {}).get("duration_millis", 0) / 1000:.1f} s')
        print("\n".join(f"note: {x}" for x in notes))
        return 0
    # the card
    if d.get("card") and os.path.isfile(os.path.join(new, "card.png")):
        p = probe_png(os.path.join(new, "card.png"))
        post["card"] = {"size": p, "text_to": d["card"]["textTo"]}
        dump(os.path.join(new, "words.json"), {"size": p, "words": d["card"]["words"]})
        if d.get("lack"):
            notes.append("a picture on card.png did not come: look at it")
    else:
        missing.append(f'card.png ({d.get("error") or "the page did not draw it"})')
    # the media, one after the other
    for i, m in enumerate(vids, 1):
        s = "" if i == 1 else f"-{i}"
        got, why = (
            video(m, new, f"clip{s}.mp4")
            if (m.get("ext_media_availability") or {}).get("status", "Available").lower() == "available"
            else (None, "X says it is not available")
        )
        if not got:
            missing.append(f"video {i} ({why})")
            continue
        f = os.path.join(new, got["file"])
        good = cuts(f, got["seconds"])
        # what the checker wrote stays
        for g in good:
            g["shows"] = next(
                (
                    x.get("shows") or ""
                    for x in old(home, f"cuts{s}.json", [])
                    if abs(x["from"] - g["from"]) < 0.05 and abs(x["to"] - g["to"]) < 0.05
                ),
                "",
            )
        dump(os.path.join(new, f"cuts{s}.json"), good)
        why = sheet(f, got["size"], got["seconds"], good, os.path.join(new, f"sheet{s}.jpg"))
        if why:
            missing.append(f"sheet{s}.jpg ({why})")
        post["videos"].append(got)
        if got["whole"] > got["seconds"] + 1:
            notes.append(
                f'{got["file"]}: the video is {got["whole"]:.0f} s long, only its first {got["seconds"]:.0f} s are here. Three seconds from later on: ffmpeg -v error -ss <second> -t 3 -i "{got["address"]}" -an -threads 2 -c:v libx264 -crf 16 -pix_fmt yuv420p <new file>.mp4'
            )
        if not good:
            notes.append(
                f'{got["file"]}: no lively piece of {QUICK} s in it (it stands still or is too short): show one picture of it, kind "still"'
            )
        if min(got["size"]) < 480:
            notes.append(f'{got["file"]}: only {got["size"][0]} x {got["size"][1]} px: soft on the picture')
    for i, m in enumerate(pics, 1):
        src, ext = m["media_url_https"].rsplit(".", 1)
        raw = os.path.join(new, f"raw.{ext}")
        out = os.path.join(new, f"photo-{i}.jpg")
        why = fetch(f"{src}?format={ext}&name=orig", raw)
        if not why:
            if ext in ("jpg", "jpeg"):
                os.rename(raw, out)
            else:
                run(
                    [
                        "ffmpeg",
                        "-v",
                        "error",
                        "-y",
                        "-i",
                        raw,
                        "-frames:v",
                        "1",
                        "-q:v",
                        "1",
                        "-pix_fmt",
                        "yuvj444p",
                        "-update",
                        "1",
                        out,
                    ]
                )
                os.remove(raw)
            p = probe_any(out)
            why = None if p else "the file cannot be read"
        if why:
            missing.append(f"photo {i} ({why})")
        else:
            post["photos"].append({"file": f"photo-{i}.jpg", "size": p, "alt": m.get("ext_alt_text") or ""})
    short = " ".join(text.split())
    credit = {
        "what": f'Post of {post["name"]} (@{who}) on X'
        + (f': "{short[:100]}{"..." if len(short) > 100 or cut else ""}"' if short else ""),
        "url": url,
        "author": f'{post["name"]} (@{who}) on X',
        "date": f"{day:%Y-%m-%d}",
        "license": LICENSE,
        "credit": f"Source: @{who}, X, {when}",
    }
    before = old(home, "credit.json", {}).get("what")
    if before and not before.startswith("Post of "):
        credit["what"] = before
    dump(os.path.join(new, "credit.json"), credit)
    post.update(notes=notes, missing=missing)
    dump(os.path.join(new, "post.json"), post)
    os.makedirs(home, exist_ok=True)
    for f in os.listdir(new):
        shutil.copyfile(os.path.join(new, f), os.path.join(home, f + ".part"))
        os.replace(os.path.join(home, f + ".part"), os.path.join(home, f))
    print(f'-> {home}: {", ".join(sorted(os.listdir(home)))}')
    for v in post["videos"]:
        c = old(home, v["file"].replace("clip", "cuts").replace(".mp4", ".json"), [])
        print(
            f'  {v["file"]}: {v["size"][0]} x {v["size"][1]}, {v["seconds"]} s of {v["whole"]} s, {len(c)} pieces; the liveliest: {", ".join(f"""{x["from"]} to {x["to"]}""" for x in c[:3]) or "none"}'
        )
    print("\n".join([*(f"note: {x}" for x in notes), *(f"MISSING: {x}" for x in missing)]))
    return 4 if missing else 0


def probe_any(f):
    r = run(
        [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "v:0",
            "-show_entries",
            "stream=width,height",
            "-of",
            "csv=p=0",
            f,
        ],
        text=True,
    )
    m = re.match(r"(\d+),(\d+)", r.stdout)
    return [int(m[1]), int(m[2])] if m else None


probe_png = probe_any

if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except Stop as e:
        print(e)
        sys.exit(e.code)
