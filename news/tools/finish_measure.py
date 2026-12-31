"""finish_measure.py <film> <lang>: everything a program can know about a film for the ten checks of RULES.md, with its times.

Best BEFORE the film is drawn (after "plan"), when every repair is free; once more when it is finished. It reads the plan, the
words, film.json and the papers of the story, never the pictures. Lines with LOOK name what is not as RULES.md asks; all the
rest is there so that nobody has to guess a second. It judges nothing that needs eyes or ears: whether the first face is the
famous one, whether a hit is true, whether a title lies on somebody's chin.

What it knows (the numbers are the checks of RULES.md, section 19):
  1, 2   what stands in picture 0; the first title (the hit, at most 5 words, no question); the two first sentences; what is
         said and written until second 10, and whether there is a date in it; the first real post or page (before second 15)
  4      the real seconds, counted strictly: by what a piece is, and an effect by its label. Drawings and maps that we drew count
         as ours; the cards of the last clip do not count at all
  5      is the presenter on the screen at the limit of the story and at the condition of the hit (faces.json)?
  6      pictures over 5 (an effect 7) and under 2 seconds; how many places a minute; two pages in a row; videos that run out and
         then stand still; how much of ONE video is shown (at most 8 pieces, 20 seconds, 6 seconds in one go; the loop is no
         piece); and from the what-if question on every picture that the film has shown before, also another second of the same
         take. How calm the finished picture is says motion.py
  9      captions under 8 pictures; calls of an older ending in the voice, titles, notes and labels (pattern.py)
  10     length; the effects: how many seconds, in the opening, at how many more moments; the title of the what-if question; the
         last clip; the cards in the order of news/config.json; the buttons; the loop; is the voice always on top (the mix of the
         film: kit mix)?

A film without "upper": 60 was begun when films were cut faster and the presenter had half of the screen: its pictures are held
to 3 and 1.2 seconds, its effects to 30 to 45 seconds. How far its voice stands over the rest is only told: its mix is the older one.

Makes: WORK/<workshop>/data/<film>/<lang>/out/measured.md, the same text with a table of every picture. Exit code 0 also with
LOOK lines: they are for a person or for the team that grades. Needs nothing but Python. Free, one second."""

import os
import re
import sys

import finish_lib as lib
import last_line
import pattern
import story as st
from finish_lib import FPS, Fault, main

DATE = re.compile(
    r"\b(?:january|february|march|april|may(?= \d)|(?<=\d )may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun"
    r"|jul|aug|sept?|oct|nov|dec|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b"
    r"|జనవరి|ఫిబ్రవరి|మార్చి|ఏప్రిల్|జూన్|జూలై|ఆగస్టు|సెప్టెంబర్|అక్టోబర్|నవంబర్|డిసెంబర్",
    re.I,
)
REAL = ("clip", "photo", "still", "chart", "page", "post", "screenshot", "set")
OURS_SAID = re.compile(r"drawing|illustration|\bmap\b|బొమ్మ|మ్యాప్", re.I)
REAL_SAID = re.compile(
    r"video|photo|letter|post|page|headline|film|archive|satellite|వీడియో|ఫోటో|లేఖ|పోస్ట్|పేజీ", re.I
)
PIECES, SECONDS, ONE_GO = 8, 20.0, 6.0
LONGEST, SHORTEST, EFFECT = 5, 2, 7  # seconds of a picture, and of a place that an effect moves gently all the time
PLACES = 24 / 78  # places a second: more, and nobody can listen beside looking
LEAD, TIGHTEST, APART = 17, 9, 0.95  # dB of the voice over all the rest, also in its tightest 5 percent; seconds between two sounds

extra = lambda s: s.get("extra") or {}
long = lambda s: (s["to"] - s["from"]) / FPS
is_effect = lambda s: ".vfx-" in str(s.get("plate"))
at = lambda frame: f"{frame / FPS:.1f}"
PAGE = re.compile(r"post|letter|page|headline|పోస్ట్|లేఖ|పేజీ", re.I)
# the label of an effect names what is real in it
is_page = lambda s: s["use"] == "post" or is_effect(s) and bool(PAGE.search(str(extra(s).get("label"))))


class Film:
    def __init__(self, f):
        self.f, self.lang, self.plan = f, f["lang"], lib.read_json(f["plan"])
        folder = os.path.dirname(f["data"])
        read = lambda path, usual: lib.read_json(path) if os.path.exists(path) else usual
        self.words = [
            (w["start"], w["end"], w["text"]) for w in read(f["data"] + "/words.json", {"words": []})["words"]
        ]
        self.cues = {
            f'{s["id"]}.{k}': v
            for s in read(f["data"] + "/words.json", {"scenes": []})["scenes"]
            for k, v in (s.get("cues") or {}).items()
        }
        self.story = read(f["story"] + "/story.json", {"scenes": []})
        self.faces = read(f["story"] + "/faces.json", [])
        pieces = read(f["story"] + "/material.json", [])
        pieces = pieces.get("items", []) if isinstance(pieces, dict) else pieces
        self.material = {x["id"]: x for x in pieces if isinstance(x, dict) and "id" in x}
        self.plates = read(os.path.dirname(folder) + "/photos.json", {}).get("plates") or {}
        # an effect stands for the ordinary cut of the same shot: the film as it was before the effects were laid in
        self.cuts = {}
        for s in read(folder + "/film.plain.json", {"scenes": []})["scenes"]:
            for n, x in enumerate(s.get("shots") or []):
                own = {k: last_line.own(v, self.lang) for k, v in x.items()}
                self.cuts[x.get("id") or f'{s["id"]}.{n + 1}'] = own
        self.shots = self.plan["shots"]
        self.blocks = [(m["from"], m["to"], m["id"]) for m in self.plan["moments"]]
        data = read(folder + "/film.json", {})
        self.reel = "reel" in (self.plan.get("form"), data.get("form"))
        self.slow = 60 in (self.plan.get("upper"), data.get("upper"))
        self.mix = read(f["data"] + "/mix.json", None)

    def cut(self, s):
        """The ordinary cut that an effect stands for; the shot itself when it is none."""
        return (
            self.cuts.get(re.sub(f"-{self.lang}$", "", s["id"])) or {}
            if is_effect(s)
            else {**extra(s), "plate": s.get("plate")}
        )

    def title(self, s):
        """The hard spaces that hold the rows of a title apart are no words."""
        return " ".join(str(extra(s).get("title") or self.cut(s).get("title") or "").split()) or None

    def block(self, frame):
        return next((i for a, b, i in self.blocks if a <= frame < b), None)

    def kind(self, s):
        """True: real, False: ours, None: it does not count (the cards of the last clip)"""
        if s["use"] in ("follow", "endcard"):
            return None
        label = str(extra(s).get("label") or "")
        if is_effect(s):
            return not OURS_SAID.search(label) and (bool(REAL_SAID.search(label)) or self.of(self.cut(s)) in REAL)
        if s["use"] == "map":
            return True  # the flight over real satellite pictures
        return s["use"] in ("clip", "picture", "post") and self.of(s) in REAL and not OURS_SAID.search(label)

    def of(self, x):
        """What the piece of a shot truly is: clip, photo, drawing ..."""
        return ((self.plates.get(str(x.get("plate"))) or {}).get("real") or {}).get("is")

    def take(self, s):
        """(file, first second, last second) of the real video that is seen; a photograph: the same without seconds; None: ours"""
        own = self.cut(s)
        x = self.material.get(str(own.get("plate") or "").split(".")[-1])
        if not x or not x.get("file") or x.get("kind") in ("drawing", "illustration"):
            return None
        if not str(x["file"]).endswith((".mp4", ".webm", ".mov", ".mkv")):
            return x["file"], 0, 0
        a = float(x.get("from") or 0) + float(own.get("from") or 0)
        return x["file"], a, a + long(s) * float(own.get("speed") or 1)


def percent(a, b):
    return 100 * a / max(b, 1e-9)


def beginning(m):
    first, out = m.shots[0], []
    out.append(
        f'1 picture 0 is {first["id"]}: {first["use"]}, label "{extra(first).get("label")}", {first.get("about", "")}. The next picture comes at {at(first["to"])} s'
    )
    if first["use"] in ("post", "map", "follow"):
        out.append(f'LOOK: a film does not begin with a {first["use"]}')
    title = m.title(first)
    if title:
        words = len(str(title).split())
        out.append(
            f'2 the first title: "{title}" ({words} words), under it "{" ".join(str(extra(first).get("note") or m.cut(first).get("note") or "-").split())}"'
        )
        if words > 5:
            out.append("LOOK: the first title has more than 5 words")
        if "?" in str(title):
            out.append("LOOK: the first title asks: it has to tell")
    else:
        out.append(
            "LOOK: the plan names no title in picture 0"
            + (": read the letters of the effect" if is_effect(first) else "")
        )
    said = pattern.sentences(" ".join(w for _, _, w in m.words))
    if len(said) > 1:
        n = len(" ".join(said[:2]).split())
        end = m.words[min(n, len(m.words)) - 1][1]
        out.append(f'2 the first two sentences ({m.words[0][0]:.1f} to {end:.1f} s): "{said[0]}" | "{said[1]}"')
        out += [f"LOOK: the hit: {x}" for x in pattern.hit(said[0], m.lang)]
        if not 3.5 <= end <= 7:
            out.append("LOOK: the opening takes 4 to 6.5 seconds")
    early = [s for s in m.shots if s["from"] < 10 * FPS]
    written = [str(x) for s in early for x in (m.title(s), " ".join(str(extra(s).get("note") or "").split())) if x]
    heard = " ".join(w for a, _, w in m.words if a < 10)
    out.append(
        f'2 until second 10 the voice says "{heard}"; written: {" | ".join(dict.fromkeys(written)) or "nothing"}'
    )
    if not DATE.search(heard + " " + " ".join(written)):
        out.append(
            "LOOK: no date in the first 10 seconds (what happened, who did it, when; a date in the source line alone does not count)"
        )
    post = next((s for s in m.shots if is_page(s)), None)
    out.append(
        f'10 the first real post or page: {post["id"]} at {at(post["from"])} s, {post.get("about", "")}'
        if post
        else "LOOK: there is no real post, headline or page in this film"
    )
    if post and post["from"] >= 15 * FPS:
        out.append("LOOK: the first real post or page comes after second 15")
    return out


def real_share(m):
    count = [s for s in m.shots if m.kind(s) is not None]
    real = sum(long(s) for s in count if m.kind(s))
    share = percent(real, sum(map(long, count)))
    ours = "; ".join(f'{s["id"]} {long(s):.1f} s ({extra(s).get("label") or s["use"]})' for s in count if not m.kind(s))
    out = [f"4 real, counted strictly: {share:.0f} percent of the seconds. Ours: {ours or 'nothing'}"]
    if share < 90:
        out.append(
            f"LOOK: {share:.0f} percent real: 90 is the goal, "
            + ("under 75 is wrong" if share < 75 else "75 to 90 needs a written reason")
        )
    silent = lambda s: not re.search(f"{OURS_SAID.pattern}|{REAL_SAID.pattern}", str(extra(s).get("label")), re.I)
    unsaid = [s["id"] for s in count if is_effect(s) and silent(s)]
    if unsaid:
        out.append(f'LOOK: the label of these effects does not say what is real in them: {", ".join(unsaid)}')
    return out


def on_the_screen(m):
    out, names = [], {"limit": "the limit of the story", "condition": "the condition of the hit"}
    for x in m.faces:
        for kind, name in names.items():
            if x.get("no" + kind):
                out.append(f'5 {name}: there is none: {x["no" + kind]}')
            if x.get(kind) is not True or x.get("from") not in m.cues:
                continue
            a, b = m.cues[x["from"]], m.cues.get(x.get("to"), m.cues[x["from"]] + 60)
            seen = percent(sum(1 for f in range(a, b) if m.block(f)), b - a)
            said = " ".join(w for s, _, w in m.words if a - 6 <= s * FPS < b - 3)
            out.append(
                f'{"5" if seen > 95 else "LOOK:"} {name} ("{said}", {at(a)} to {at(b)} s): the presenter is on the screen {seen:.0f} percent of it'
            )
    said = {k for x in m.faces for k in names if x.get(k) or x.get("no" + k)}
    out += [
        f'LOOK: faces.json names no sentence for {names[k]} ("{k}": true, or {{"no{k}": "why"}})'
        for k in names
        if k not in said
    ]
    return out


def rhythm(m):
    out = []
    cards = lambda s: s["use"] == "follow"
    loop = m.shots[-1] if m.shots[-1]["scene"] == "outro" and not cards(m.shots[-1]) else None
    most, least = (LONGEST, SHORTEST) if m.slow else (3, 1.2)
    may = lambda s: EFFECT if s["use"] == "map" or m.slow and is_effect(s) else most
    slow = [s for s in m.shots if long(s) > may(s) + 0.05 and not cards(s)]
    quick = [s for s in m.shots if long(s) < least - 0.05 and s is not loop]
    named = lambda row: ", ".join(
        f'{s["id"]} {long(s):.1f} s'
        + (f" (an effect: does something new come in it every {least:g} to {most} s?)" if is_effect(s) else "")
        for s in row
    )
    if slow:
        out.append(f"LOOK: over {most} s{f' (an effect {EFFECT})' if m.slow else ''}: " + named(slow))
    if quick:
        out.append(f"LOOK: under {least:g} s: " + named(quick))
    # "closer" is the same place; the last clip with its cards and the loop is as it is
    count = [s for s in m.shots if s["scene"] != "outro" and s.get("enter") != "closer"]
    seconds = max([s["to"] for s in count], default=0) / FPS
    if m.slow and len(count) > PLACES * seconds + 1:
        out.append(
            f"LOOK: {len(count)} places in {seconds:.0f} s before the last clip: about {PLACES * seconds:.0f} at most, or nobody can listen"
        )
    for a, b in zip(m.shots, m.shots[1:]):
        if is_page(a) and is_page(b) and a.get("plate") != b.get("plate"):
            out.append(f'LOOK: {a["id"]} and {b["id"]} are two pages in a row: a real video belongs between them')
    for s in m.shots:
        real = (m.plates.get(str(s.get("plate"))) or {}).get("real") or {}
        if s["use"] != "clip" or not real.get("frames"):
            continue
        speed = float(extra(s).get("speed") or 1)
        beyond = float(extra(s).get("from") or 0) + long(s) * speed - real["frames"] / (real.get("fps") or FPS)
        if beyond > 0.05:
            out.append(
                f'LOOK: {s["id"]}: its video runs out and stands still for the last {beyond / speed:.1f} of {long(s):.1f} s'
            )
    # one video of somebody else: "closer" pictures of the same cut belong to one piece
    videos, run = {}, None
    for s in [*m.shots, None]:
        take = m.take(s) if s else None
        name = take[0] if take and take[2] else None
        if run and (name != run[0]):
            if run[2] > ONE_GO + 0.05:
                out.append(f'LOOK: {run[2]:.1f} s in one go from {run[0]} ({" ".join(run[1])}), {ONE_GO:.0f} at most')
            run = None
        if not name:
            continue
        v = videos.setdefault(name, {"ids": [], "seconds": 0, "last": None})
        v["seconds"] += long(s)
        goes_on = s.get("enter") == "closer" and v["last"] == s.get("plate")
        if s is not loop and not goes_on:
            v["ids"].append(s["id"])
        v["last"] = s.get("plate")
        run = [name, [*run[1], s["id"]], run[2] + long(s)] if run else [name, [s["id"]], long(s)]
    for name, v in videos.items():
        if len(v["ids"]) > PIECES or v["seconds"] > SECONDS:
            out.append(
                f'LOOK: {len(v["ids"])} pieces and {v["seconds"]:.0f} s from {name}: {PIECES} and {SECONDS:.0f} at most ({" ".join(v["ids"])})'
            )
    most = sorted(videos.items(), key=lambda x: -len(x[1]["ids"]))[:3]
    if most:
        out.append(
            "6 most shown videos: " + "; ".join(f'{k} {len(v["ids"])} pieces, {v["seconds"]:.1f} s' for k, v in most)
        )
    # from the question on only new pictures
    ask = next((i for i, s in enumerate(m.shots) if s["scene"] == "whatif"), None)
    if ask is None:
        return [*out, 'LOOK: there is no scene "whatif": nobody can say from where on the pictures have to be new']
    for i in range(ask, len(m.shots)):
        s = m.shots[i]
        if cards(s) or s is loop or not m.take(s):
            continue
        file, a, b = m.take(s)
        for o in m.shots[:i]:
            before = m.take(o)
            if not before or before[0] != file or is_effect(s) and o.get("plate") == s.get("plate"):
                continue
            same = not b or before[1] < b + 2.5 and a < before[2] + 2.5
            out.append(
                f'LOOK: {s["id"]}, after the question, '
                + (
                    f'was seen before: {o["id"]}'
                    if same
                    else f'is another second of the video of {o["id"]}: is it one unbroken take?'
                )
                + f" ({file})"
            )
            break
    first = m.shots[ask]
    if first["use"] != "clip":
        out.append(
            f'LOOK: the picture of the what-if question is a {first["use"]}: a strong moving one belongs there, never a page or a post'
        )
    return out


def words(m):
    out = []
    quick = [c["text"] for c in m.plan["cards"] if c["to"] - c["from"] < 8]
    if quick:
        out.append(f"LOOK: captions under 8 pictures: {quick}")
    outro = next((s["from"] for s in m.shots if s["scene"] == "outro"), m.plan["frames"])
    said = " ".join(w for a, _, w in m.words if a * FPS < outro - 2)
    found = [("spoken", x, what) for x, what in pattern.calls(said)]
    for s in m.shots:
        if s["use"] == "follow":
            continue
        for k in ("title", "label"):
            text = str((m.title(s) if k == "title" else extra(s).get(k)) or "")
            if text and pattern.call(text):
                found.append((f'{k} of {s["id"]}', text, pattern.call(text)))
        if any(c.get("act") == "share" for c in s.get("acts") or []):
            found.append((f'{s["id"]}', "the share arrow", "share"))
    return out + [f'LOOK: {place}: "{text}" belongs to an older ending ({what})' for place, text, what in found]


def end(m):
    out, total = [], m.plan["frames"] / FPS
    out.append(f"10 length: {total:.1f} s")
    if m.reel:
        out.append(
            "10 the presenter has the lower 40 percent of the screen"
            if m.slow
            else '10 begun in the older way, half and half: a new film has "upper": 60'
        )
    if not 65 <= total <= 90:
        out.append("LOOK: 65 to 90 seconds are asked for, 65 to 80 are best")
    effects = {}
    for s in m.shots:
        if is_effect(s):
            effects.setdefault(s["plate"], []).append(s)
    seconds = sum(long(s) for row in effects.values() for s in row)
    opening = [s for s in m.shots if s["scene"] == m.shots[0]["scene"]]
    more = [k for k, row in effects.items() if row[0] not in opening and row[-1] is not m.shots[-1]]
    out.append(
        f"10 effects: {len(effects)} pieces, {seconds:.1f} s together; {len(more)} moments beside the opening and the loop"
    )
    if not effects:
        out.append("LOOK: no effects are laid in yet")
    else:
        if m.slow and seconds < 43:
            out.append("LOOK: 45 to 60 seconds of effects are asked for (more is no fault when the film is calm: motion.py)")
        if not m.slow and not 28 <= seconds <= 47:
            out.append("LOOK: 30 to 45 seconds of effects are asked for")
        if not all(map(is_effect, opening)):
            out.append(
                "LOOK: not all of the opening is an effect: " + ", ".join(s["id"] for s in opening if not is_effect(s))
            )
        if len(more) < 4:
            out.append("LOOK: effects at fewer than four more moments")
    order = list(dict.fromkeys(s["scene"] for s in m.shots))[-2:]
    if order != ["whatif", "outro"]:
        out.append(f'LOOK: the last two scenes are {order}, not "whatif" and "outro"')
    asked = [str(m.title(s)) for s in m.shots if s["scene"] == "whatif" and m.title(s)]
    out.append(f"10 the title of the what-if question: {' | '.join(asked) or 'none in the plan'}")
    if not asked or not any("?" in x and len(x.split()) <= 5 for x in asked):
        out.append(
            "LOOK: the what-if question stands there in at most 5 words, with its question mark"
            + (
                " (or in the letters of the effect: read them)"
                if any(is_effect(s) for s in m.shots if s["scene"] == "whatif")
                else ""
            )
        )
    last = m.plan["moments"][-1] if m.plan["moments"] else {}
    out.append(
        f'10 the last clip: {last.get("line") or "a clip of its own, no finished line"}, spoken "{last.get("says", "")}"'
    )
    outro = [s for s in m.shots if s["scene"] == "outro"]
    cards = [s for s in outro if s["use"] == "follow"]
    want = [(a["on"], a["name"]) for a in st.accounts(m.lang)[:3]]
    if want and not cards:
        out.append("LOOK: the cards with your accounts are missing: python3 news/tools/last_line.py " + m.f["film"])
    for s in cards:
        there = [(a["on"], last_line.own(a["name"], m.lang)) for a in extra(s).get("accounts") or []]
        out.append("10 the cards: " + ", ".join(" ".join(x) for x in there))
        if there != want:
            out.append(
                "LOOK: news/config.json names other accounts, or another order: " + ", ".join(" ".join(x) for x in want)
            )
        acts = [c.get("act") for c in s.get("acts") or []]
        if acts.count("tap") < len(there) or "mark" not in acts:
            out.append("LOOK: not every button is pressed, or no marker runs under the names")
    if not outro or outro[-1]["use"] == "follow":
        out.append("LOOK: the loop is missing: python3 news/tools/last_line.py " + m.f["film"])
    elif not last_line.LOOP[0] <= outro[-1]["to"] - outro[-1]["from"] <= last_line.LOOP[1]:
        out.append(
            f'LOOK: the loop has {outro[-1]["to"] - outro[-1]["from"]} pictures, {last_line.LOOP[0]} to {last_line.LOOP[1]} are right'
        )
    return out


def voice(m):
    """The voice is always on top: counted by the kit's mix, before the film is drawn."""
    if not m.mix:
        return ["10 there is no mix yet: news.mjs kit <workshop> mix <film> <lang> says how far the voice stands over the rest"]
    lead = (m.mix.get("report") or m.mix).get("voiceLeadDb")
    if not lead:
        return []
    middle, tight = lead["median"], lead["lowest5percent"]
    if not m.slow:  # its mix is the older one, which lets the effects come nearer: nothing could bring it to these numbers
        return [f"10 the voice stands {middle:g} dB over everything else in the middle, {tight:g} in its tightest 5 percent"]
    out = [
        f"{'10' if middle >= LEAD and tight >= TIGHTEST else 'LOOK: the effects are too loud:'} the voice stands {middle:g} dB over "
        f"everything else in the middle ({LEAD} are asked for), {tight:g} in its tightest 5 percent ({TIGHTEST})"
    ]
    heard = sorted(x["frame"] for x in m.mix.get("sounds") or [] if "frame" in x)
    close = [at(b) for a, b in zip(heard, heard[1:]) if 0 < b - a < APART * FPS - 1]
    if m.slow and close:
        out.append(f"LOOK: two sounds within {APART} s, at " + ", ".join(close[:12]) + " s")
    return out


def table(m):
    rows = [
        "| shot | from-to s | s | kind | real | label | title | presenter | words |",
        "|---|---|---|---|---|---|---|---|---|",
    ]
    for s in m.shots:
        kind = {True: "real", False: "ours", None: "-"}[m.kind(s)]
        cells = (
            s["id"],
            f'{at(s["from"])}-{at(s["to"])}',
            f"{long(s):.1f}",
            "effect" if is_effect(s) else s["use"],
            kind,
        )
        cells += (extra(s).get("label"), m.title(s), m.block((s["from"] + s["to"]) // 2), s.get("words"))
        rows.append("| " + " | ".join(str(x or "-").replace("|", "/") for x in cells) + " |")
    return rows


def measure(f):
    """-> (the lines, the table)"""
    m = Film(f)
    if not m.shots or not m.words:
        raise Fault("the film has no shots or no words yet: npm run news -- plan comes first")
    return [x for part in (beginning, real_share, on_the_screen, rhythm, words, end, voice) for x in part(m)], table(m)


def tool(argv):
    if len(argv) != 2:
        raise Fault("give <film> <lang>")
    f = lib.the_film(*argv)
    lines, rows = measure(f)
    out = os.path.join(f["data"], "out", "measured.md")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w", encoding="utf-8") as t:
        t.write(
            f"# Measured: {f['name']} ({f['lang']})\n\n"
            + "\n".join(f"- {x}" for x in lines)
            + "\n\n"
            + "\n".join(rows)
            + "\n"
        )
    print("\n".join(lines))
    print(f"{sum(x.startswith('LOOK') for x in lines)} lines LOOK; with a table of all pictures: {out}")


if __name__ == "__main__":
    sys.dont_write_bytecode = True
    main(tool)
