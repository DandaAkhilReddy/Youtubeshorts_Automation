"""cut_words.py: takes spoken sentences out of a film without a new recording, in every language. Free.

  python3 news/tools/cut_words.py <film> <scene>.<marker>[-<marker>] [...] [--check] [--pause 24]

  proof.maybe            everything from {maybe} to the end of the scene "proof"
  proof.maybe-numbers    only from {maybe} up to the word before {numbers}
Several cuts in one call. A scene of which nothing is left goes away. --check only says what would happen.

WHEN. A sentence turned out to be wrong or grew old after the recording, or the film is too long. A new recording costs credits,
sounds a little different, and every clip of the presenter behind it would have to be ordered again.

HOW IT STAYS UNHEARD. A cut lies on whole pictures, in the silence before the first word and before the next word that stays, at
the quietest place there. The longer one of the two pauses stays (at least 13 pictures, --pause at most). Nothing else of the
voice changes, sample for sample: the paid clips stay right, because words.json notes by how much everything behind the cut
moved ("moved"), as for a finished sentence.

IN film.json go away: the words, the markers, the shots and actions at a marker that is gone. A block of the presenter that begins
there goes too (it is said); one that ends there ends at the next marker that stays, and never gets longer than its clip. One
that reaches over the cut ends at the cut: its clip would go on with the sentence that is gone.
Afterwards: "plan"; put a picture where one is missing, and look at the seam in "stills". The state before lies in before-cut/ of
the film: copy it back when you do not like the result. Sentences that are not recorded yet are simply taken out of story.json.
"""

import copy
import math
import os
import re
import shutil
import sys
import wave

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # also with "python3 -I"
import story as st  # noqa: E402
import where  # noqa: E402

FRAME = st.SPF


def read_voice(path):
    np = st.need_numpy()
    with wave.open(path) as f:
        if (f.getnchannels(), f.getsampwidth(), f.getframerate()) != (1, 2, st.FPS * FRAME):
            sys.exit(f"{path} has to be mono, 16 bit, 48,000 a second")
        return np.frombuffer(f.readframes(f.getnframes()), "<i2").copy()


def write_voice(path, x):
    with wave.open(path + ".new", "wb") as f:
        f.setparams((1, 2, st.FPS * FRAME, 0, "NONE", ""))
        f.writeframes(x.astype("<i2").tobytes())
    os.replace(path + ".new", path)


def loud(x, frame):
    piece = x[max(0, frame) * FRAME : (frame + 1) * FRAME].astype(float)
    return float((piece**2).mean() ** 0.5) if len(piece) else 0.0


def cut(words, voice, scene, first_mark, until, pause, tight, lang):
    """One cut in one language. tight: a block of the presenter ends here and must not become longer than its clip.

    -> (words.json, the voice, what was done)"""
    np = st.need_numpy()
    own = next((s for s in words["scenes"] if s["id"] == scene), None)
    if not own or first_mark not in own["cues"] or until and until not in own["cues"]:
        sys.exit(f'{lang}: there is no "{scene}.{first_mark}{"-" + until if until else ""}" in the words of this film')
    row, begin = words["words"], own["cues"][first_mark]
    at = lambda f: next(k for k in range(own["firstWord"], own["lastWord"] + 1) if row[k]["frame"] >= f - 3)
    first, last = at(begin), at(own["cues"][until]) - 1 if until else own["lastWord"]
    after = last + 1
    if first == 0 or after >= len(row) or last < first:
        sys.exit(f"{lang} {scene}.{first_mark}: the first and the last sentence of a film cannot be cut out")
    before_end, begins = row[first - 1]["end"] * 30, row[first]["start"] * 30
    ends, next_begins = row[last]["end"] * 30, row[after]["start"] * 30
    silences = begins - before_end, next_begins - ends
    want = min(max(*silences, 13), pause)
    best = None
    for a in range(math.ceil(before_end), max(math.ceil(before_end), int(begins) - 1) + 1):
        for b in range(math.ceil(ends), math.ceil(next_begins)):
            if b > row[after]["frame"] - 1 or tight and a + row[after]["frame"] - b > begin:
                continue
            stays = (a - before_end) + (next_begins - b)
            level = loud(voice, a - 1) + loud(voice, a) + loud(voice, b - 1) + loud(voice, b)
            score = level + 40 * abs(stays - want)
            if best is None or score < best[0]:
                best = (score, a, b, stays)
    if not best:
        sys.exit(
            f"{lang} {scene}.{first_mark}: there is no pause to cut in ({silences[0]:.0f} and {silences[1]:.0f} pictures)"
        )
    _, a, b, stays = best
    n, gone = b - a, last - first + 1
    head, tail = voice[: a * FRAME].astype(float), voice[b * FRAME :].astype(float)
    head[-240:] *= np.linspace(1, 0, 240)
    tail[:240] *= np.linspace(0, 1, 240)
    sound = np.concatenate([head, tail]).round()
    new = copy.deepcopy(words)
    new["words"] = row[:first] + [
        {
            **w,
            "frame": w["frame"] - n,
            **{k: round(w[k] - n / 30, 6) for k in ("start", "end", "recorded") if isinstance(w.get(k), (int, float))},
            **({"i": w["i"] - gone} if "i" in w else {}),
            **({"w": w["w"] - gone} if "w" in w and w.get("scene") == scene else {}),
        }
        for w in row[after:]
    ]
    scenes, behind = [], False
    for s in copy.deepcopy(words["scenes"]):
        if s["id"] == scene:
            behind = True
            if first == s["firstWord"] and last == s["lastWord"]:
                continue
            stay = {k: f for k, f in s["cues"].items() if f < begin or until and f >= s["cues"][until]}
            s["cues"] = {k: f if f < begin else f - n for k, f in stay.items()}
            s["lastWord"] -= gone
        elif behind:
            s["firstWord"] -= gone
            s["lastWord"] -= gone
            s["cues"] = {k: f - n for k, f in s["cues"].items()}
        scenes.append(s)
    new["scenes"] = scenes
    new["frames"] = words["frames"] - n
    new["seconds"] = new["frames"] / 30
    if words.get("lines"):
        new["lines"] = [{**x, "at": x["at"] - n} if x["at"] >= a else x for x in words["lines"]]
    new["moved"] = [{"at": b, "by": -n}, *(words.get("moved") or [])]
    said = " ".join(w["text"] for w in row[first:after])
    return (
        new,
        sound,
        f'{lang} {scene}.{first_mark}: out "{said}", {n / 30:.2f} s; the pause there is now {stays / 30:.2f} s',
    )


def own(cue, lang):
    """A cue may say something else for each language: {"en": "@end", "te": "tell"}."""
    return cue.get(lang) if isinstance(cue, dict) else cue


class Order:
    """The markers of a film in the order in which ONE language speaks them, and which of them the cuts take away."""

    def __init__(self, film, cuts, lang):
        self.lang, self.marks, self.scenes, self.lost = lang, [], {}, set()
        for s in film["scenes"]:
            own_marks = [(s["id"], k) for k in st.MARKER.findall(s["narration"][lang])]
            self.scenes[s["id"]] = len(self.marks), len(self.marks) + len(own_marks)
            self.marks += own_marks
        for scene, first, until in cuts:
            a, b = self.scenes[scene]
            mine = self.marks[a:b]
            self.lost |= set(mine[mine.index((scene, first)) : mine.index((scene, until)) if until else len(mine)])

    def reached(self, cue, scene, ends):
        """A place between the markers: 3 = before marker 3. ends: the marker at which a block ends still belongs to it."""
        scene, _, mark = cue.rpartition(".") if "." in cue else (scene, "", cue)
        if mark in ("@start", "@end"):
            return self.scenes[scene][mark == "@end"]
        return self.marks.index((scene, mark)) + ends

    def into(self, block, scene):
        """The first lost marker that a block of the presenter reaches in this language, or None."""
        begin, end = own(block.get("from"), self.lang), own(block.get("to"), self.lang)
        if begin is None or end is None:
            return None  # the block is not there in this language
        a, b = self.reached(begin, scene, False), self.reached(end, scene, True)
        while begin.endswith("@start") and a < b and self.marks[a] in self.lost:
            a += 1  # the first sentence goes: the clip begins later, its place is found through "moved"
        if self.marks[a : a + 1] and self.marks[a] in self.lost:
            return None  # it begins in the cut and goes away as a whole
        return next((x for x in self.marks[a:b] if x in self.lost), None)


def out_of_film(film, cuts, langs):
    """Words, markers, shots, actions, blocks and music of film.json. -> (the film, what was said)"""
    film, said, lead = copy.deepcopy(film), [], langs[0]
    orders = {x: Order(film, cuts, x) for x in langs}
    order, lost = orders[lead].marks, orders[lead].lost
    for scene, first, until in cuts:
        s = next(x for x in film["scenes"] if x["id"] == scene)
        for x in langs:
            text = s["narration"][x]
            a, b = text.index("{" + first + "}"), text.index("{" + until + "}") if until else len(text)
            s["narration"][x] = (text[:a].rstrip() + " " + text[b:]).strip()
    bare = lambda s: st.MARKER.sub("", st.TONE.sub("", s["narration"][lead])).strip()
    film["scenes"] = [s for s in film["scenes"] if bare(s)]
    left = {s["id"] for s in film["scenes"]}

    def place(cue, scene):
        return tuple(cue.split(".", 1)) if "." in cue else (scene, cue)

    def stays(cue, scene):
        if isinstance(cue, dict):
            return all(stays(x, scene) for x in cue.values())
        return not isinstance(cue, str) or cue.startswith("@") or place(cue, scene) not in lost

    def later(cue, scene, of=orders[lead]):
        """The next marker that is still there."""
        behind = of.marks[of.marks.index(place(cue, scene)) :]
        scene, mark = next(x for x in behind if x not in of.lost and x[0] in left)
        return f"{scene}.{mark}"

    for s in film["scenes"]:
        shots = s.get("shots") or []
        keep = [x for x in shots if stays(x.get("at", "@start"), s["id"])]
        for x in keep:
            if x.get("do"):
                x["do"] = [y for y in x["do"] if stays(y.get("at"), s["id"]) and stays(y.get("until"), s["id"])]
        if shots and not keep:
            keep = shots[:1]
        if keep and keep[0] is not shots[0]:
            keep[0]["at"] = "@start"
        if "shots" in s:
            s["shots"] = keep
            if len(keep) < len(shots):
                said.append(f'{s["id"]}: {len(shots) - len(keep)} shots went away with their markers')
        blocks = []
        for m in s.get("moments") or []:
            if not stays(m["from"], s["id"]):
                said.append(f'the block {m["id"]} of the presenter is out: it began at {m["from"]}')
                continue
            to = {x: own(m["to"], x) for x in langs if own(m["to"], x)}
            for x in to:
                if k := orders[x].into(m, s["id"]):
                    to[x] = later(".".join(k), s["id"], orders[x])
            for x, cue in to.items():
                at, _, mark = cue.partition(".")
                if mark.startswith("@") and at not in left:  # that whole scene is gone: the next one that stays
                    names = list(orders[x].scenes)
                    to[x] = next((f"{n}.@start" for n in names[names.index(at) :] if n in left), "@end")
            to = to if isinstance(m["to"], dict) or len(set(to.values())) > 1 else next(iter(to.values()))
            if to != m["to"]:
                said.append(f'the block {m["id"]} ends at {to} now, not at {m["to"]}')
                m["to"] = to
            blocks.append(m)
        if "moments" in s:
            s["moments"] = blocks
    for p in (film.get("music") or {}).get("parts") or []:
        for k in ("from", "to"):
            cue = p.get(k)
            if not isinstance(cue, str) or cue.startswith("@"):
                continue
            scene, _, mark = cue.rpartition(".")
            scene = scene or next((a for a, b in order if b == mark), "")
            if mark.startswith("@"):
                if scene not in left:
                    behind = next(
                        (a for a, _ in order[next(i for i, o in enumerate(order) if o[0] == scene) :] if a in left), ""
                    )
                    p[k] = f"{behind}.@start" if behind else "@end"
            elif not stays(cue, scene):
                p[k] = later(cue, scene)
    return film, said


def main(args):
    check = "--check" in args
    args = [x for x in args if x != "--check"]
    pause = 24
    if "--pause" in args[:-1]:
        i = args.index("--pause")
        pause = int(args[i + 1])
        del args[i : i + 2]
    if len(args) < 2 or any(not re.fullmatch(r"[\w-]+\.[a-z][a-z0-9_]*(-[a-z][a-z0-9_]*)?", x) for x in args[1:]):
        sys.exit(__doc__)
    name, home = args[0], (where.films().get(args[0]) or {}).get("home")
    folder = os.path.join(where.shop(home or "-"), "data", name)
    if not home or not os.path.exists(folder + "/film.json"):
        sys.exit(f'there is no begun film "{name}"')
    keep = folder + "/before-cut"
    if os.path.exists(keep) and not check:
        sys.exit(f"{keep} is there: something was cut out of this film already. Name that folder otherwise first")
    film = st.read(folder + "/film.json")
    if any(".vfx-" in str(x.get("plate")) for s in film["scenes"] for x in s.get("shots") or []):
        sys.exit(f"the effects are laid in: npm run news -- vfx off {name} first")
    langs = st.spoken_languages(film["scenes"])
    cuts = []
    for x in args[1:]:
        scene, marks = x.split(".", 1)
        first, _, until = marks.partition("-")
        there = next((st.MARKER.findall(s["narration"][langs[0]]) for s in film["scenes"] if s["id"] == scene), [])
        if first not in there or until and (until not in there or there.index(until) <= there.index(first)):
            sys.exit(f'"{x}": scene {scene} has the markers {", ".join(there) or "of no such scene"}')
        cuts.append((scene, first, until or None))

    def tight(c, lang):
        """Does a block of the presenter run into this cut?"""
        order = Order(film, [c], lang)
        return any(
            order.into(m, s["id"]) for s in film["scenes"] for m in s.get("moments") or []
        )

    results = {}
    for x in langs:
        words, voice = st.read(f"{folder}/{x}/words.json"), read_voice(f"{folder}/{x}/voice.wav")
        before = words["frames"] / 30
        for c in cuts:
            words, voice, said = cut(words, voice, *c, pause, tight(c, x), x)
            print(said)
        results[x] = words, voice
        print(f'{x}: {before:.1f} -> {words["frames"] / 30:.1f} s')
    new, said = out_of_film(film, cuts, langs)
    print("\n".join(said) or "no shot and no block was touched")
    if check:
        return print("--check: nothing was written")
    os.makedirs(keep)
    for x in (
        "film.json",
        *(f"{x}/{y}" for x in langs for y in ("voice.wav", "words.json", "plan.json", "spoken.json")),
    ):
        if os.path.exists(f"{folder}/{x}"):
            os.makedirs(os.path.dirname(f"{keep}/{x}"), exist_ok=True)
            shutil.copy2(f"{folder}/{x}", f"{keep}/{x}")
    st.write(folder + "/film.json", new)
    for x, (words, voice) in results.items():
        st.write(f"{folder}/{x}/words.json", words)
        write_voice(f"{folder}/{x}/voice.wav", voice)
        # what is spoken now, for the subtitles: the recording's own text still has the sentence
        st.write(
            f"{folder}/{x}/spoken.json",
            {"scenes": [{"id": s["id"], "narration": s["narration"]} for s in new["scenes"]]},
        )
    print(f"done; the state before lies in {keep}. Then: npm run news -- plan {name}")


if __name__ == "__main__":
    main(sys.argv[1:])
