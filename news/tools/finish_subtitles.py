"""finish_subtitles.py: the subtitles (.srt) of a film: every word that is spoken, in its order.

  finish_subtitles.py <film> <lang> [<out.srt>]
  finish_subtitles.py <plan.json> <story.json> <lang> <out.srt>

The captions in the film already say most of it. But where one large line fills the screen there is no caption, and these
words would be missing in the subtitles. They are put in from the story, at the time of the large line.

It is also a check: the text of story.json (what was recorded) and the captions (what is seen) have to be the same, word
for word. When a caption says something that is not spoken, or something is spoken that is written nowhere, it stops and
names the words. RUN IT BEFORE THE FILM IS DRAWN: found afterwards, a wrong caption costs a second drawing.
Words that the film writes in another way than they are spoken ("four hundred" -> "400") stand in film.json under
captions.<lang>.write; they are written that way here too.

Makes: <out.srt>, else data/<film>/<lang>/out/<film>-<lang>.srt. Needs: nothing but Python. Free."""

import difflib
import os
import re

import finish_lib as lib
import where
from finish_lib import FPS, Fault, main


def plain(word):
    return re.sub(r"[^\w]", "", word.lower())


def spoken(story, lang, write):
    """The words of the story as the film writes them."""
    text = " ".join((s.get("narration") or {}).get(lang) or "" for s in story["scenes"])
    text = re.sub(r"\{[^}]*\}|\[[^\]]*\]", "", text)  # {markers} and [tones] are not spoken
    rules = sorted(write.items(), key=lambda x: -len(x[0]))
    # at the beginning of a sentence the same words have a capital letter ("Four hundred")
    rules += [(a[0].upper() + a[1:], b) for a, b in rules if a[:1].upper() != a[:1]]
    for a, b in rules:
        text = re.sub(r"(?<![\w-])" + re.escape(a) + r"(?![\w-])", lambda _, b=b: b, text)
    return [w for w in text.split() if plain(w)]


def lines_of(plan, said):
    """[(from, to, text)] in pictures."""
    cards = [(c["from"], min(c["to"], plan["frames"]), c["text"].split()) for c in plan["cards"]]
    flat = [plain(w) for _, _, words in cards for w in words if plain(w)]
    changes = difflib.SequenceMatcher(None, flat, [plain(w) for w in said], autojunk=False).get_opcodes()
    wrong = [
        f"{' '.join(flat[a:b])!r} | {' '.join(said[c:d])!r}" for t, a, b, c, d in changes if t in ("delete", "replace")
    ]
    if wrong:
        raise Fault("a caption says what is not spoken (caption | spoken): " + "; ".join(wrong[:6]))
    begins, n = [], 0
    for _, _, words in cards:
        begins.append(n)
        n += sum(1 for w in words if plain(w))
    large = [m for m in plan["moments"] if m.get("big")]
    extra = []
    for kind, at, _, c, d in changes:
        if kind != "insert":
            continue
        after = next((x for x, b in zip(cards, begins) if b >= at), None)
        before = [x for x, b in zip(cards, begins) if b < at]
        lo, hi = before[-1][1] if before else 0, after[0] if after else plan["frames"]
        m = next((m for m in large if m["from"] < hi + 4 and m["to"] > lo - 4), None)
        if not m:
            raise Fault(f"spoken, but in no caption and no large line: {' '.join(said[c:d])!r}")
        first = min(w["frame"] for row in m["big"]["rows"] for w in row) - 2
        lo = max(lo, min(first, hi - 20))
        # one subtitle for each sentence, its time by its share of the letters
        parts, now = [], []
        for w in said[c:d]:
            now.append(w)
            if re.search(r"[.?!…।][\"”')]?$", w):
                parts.append(now)
                now = []
        if now:
            parts.append(now)
        whole, start = sum(len(" ".join(x)) for x in parts), lo
        for x in parts:
            end = start + (hi - lo) * len(" ".join(x)) / whole
            extra.append((round(start), round(end), x))
            start = end
    out = sorted(cards + extra, key=lambda x: (x[0], x[1]))
    out = [(a, min(b, out[i + 1][0]) if i + 1 < len(out) else b, words) for i, (a, b, words) in enumerate(out)]
    short = [" ".join(w) for a, b, w in out if b - a < 4]
    if short:
        raise Fault(f"shorter than 4 pictures, nobody can read it: {short[:5]}")
    if [plain(w) for _, _, words in out for w in words if plain(w)] != [plain(w) for w in said]:
        raise Fault("the words do not come out in their order")
    return [(a, b, " ".join(words)) for a, b, words in out], len(extra)


def stamp(frame):
    ms = round(frame * 1000 / FPS)
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


def write(lines, out):
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    with open(out, "w", encoding="utf-8") as f:
        for i, (a, b, text) in enumerate(lines, 1):
            f.write(f"{i}\n{stamp(a)} --> {stamp(b)}\n{text}\n\n")


def story_of(f):
    """What is spoken: the text beside the film's own voice when a sentence was cut out of it (cut_words.py), the script beside the
    voice, with the finished last sentence that was laid behind it, else the story of the day; None when none is there.
    """
    places = [
        os.path.join(f["data"], "spoken.json"),
        os.path.join(where.VOICES, f["film"], "cut-" + f["lang"], "script.json"),
        os.path.join(where.VOICES, f["film"], f["lang"], "script.json"),
        os.path.join(f["story"], "story.json"),
    ]
    return next((p for p in places if os.path.exists(p)), None)


def make(plan_file, story_file, lang, out):
    plan = lib.read_json(plan_file)
    film = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(plan_file))), "film.json")
    rules = (
        ((lib.read_json(film).get("captions") or {}).get(lang) or {}).get("write") or {} if os.path.exists(film) else {}
    )
    if story_file:
        lines, extra = lines_of(plan, spoken(lib.read_json(story_file), lang, rules))
        said = f"{len(lines)} subtitles, the whole spoken text in its order ({extra} from large lines)"
    else:
        lines = [(c["from"], min(c["to"], plan["frames"]), c["text"]) for c in plan["cards"]]
        said = f"{len(lines)} subtitles from the captions; NOT compared with the spoken text: no story.json was found"
    write(lines, out)
    return said


def tool(argv):
    if len(argv) == 4:
        print(make(*argv))
        return
    if len(argv) not in (2, 3):
        raise Fault("give <film> <lang> [<out.srt>], or <plan.json> <story.json> <lang> <out.srt>")
    f = lib.the_film(*argv[:2])
    out = argv[2] if len(argv) == 3 else os.path.join(f["data"], "out", f"{f['film']}-{f['lang']}.srt")
    print(f"{make(f['plan'], story_of(f), f['lang'], out)}: {out}")


if __name__ == "__main__":
    main(tool)
