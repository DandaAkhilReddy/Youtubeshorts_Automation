"""last_line.py: the end of a film. The finished "Thank you for subscribing", the cards with your accounts, the way back. Free.

  python3 news/tools/last_line.py <film> [--dry] [--shop <workshop>]
      Puts the end of a begun film right, as often as you like, also when it has its shots:
      1. a finished last sentence that was not ready when the film was begun is laid into voice, words and film
      2. over it stand the cards of "accounts" in news/config.json: one to three, in the order they are given there
      3. the loop: the last picture is the first piece of the film again and ends exactly where picture 0 begins. When the
         director has made one, only its beginning ("from") is set; when there is none, it is made from the first shot
      A scene "outro" without words gets them. --shop: the film is not in films.json (the example).
      --dry only says what it would do. Afterwards: npm run news -- plan <film>
  python3 news/tools/last_line.py take <slug> <lang>
      lays the finished sentence behind a voice that was recorded without it. pauses.py calls it.

WHY THE LAST SENTENCE IS NOT RECORDED WITH EVERY STORY. It is the same in every film, and its lips are the best ones you have
(news/presenter/README.md, part 6). Recorded again it costs credits, and never sounds like the finished clip.

THE MARKERS of the scene "outro": {end} the clip begins, {follow} and {sub} the buttons are pressed (the third card a moment
after the second), {name} a marker runs under the names, {last} the loop begins, 14 pictures later or a little earlier. When a slow voice would leave the cards there for more than 4 seconds, it begins at {name}.
THE LOOP. Many people see a film twice when they do not notice its end. So the last 28 to 46 pictures run towards picture 0:
"from" of the loop = "from" of the first shot - pictures x speed / 30. For that the first shot must not begin at the very
beginning of its piece: about 1.5 seconds of the piece have to lie before it.
A story of before, with the marker {sub} alone, keeps its end as it was; so does a film whose pictures over the last sentence
somebody made otherwise.
"""

import copy
import os
import re
import sys
import wave

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # also with "python3 -I"
import breathe  # noqa: E402
import story as st  # noqa: E402
import where  # noqa: E402

PAUSE = 18  # pictures of silence before the last sentence, as in pauses.py
AFTER = 14  # the loop begins so many pictures after {last}
LOOP = (28, 46)  # pictures of the loop
CARDS = 118  # pictures: longer than 4 seconds the kit lets no picture stand
LEAD_IN = 2  # without "after" the kit cuts 2 pictures before the word
MARKERS = ("end", "follow", "sub", "name", "last")
say = lambda text: st.MARKER.sub("", st.TONE.sub(" ", text)).split()


def own(value, lang):
    """A field that may differ by language: {"en": ..., "te": ...}"""
    return value.get(lang) if isinstance(value, dict) and set(value) <= set(st.LANGUAGES) else value


# ---- 2 the cards


def cards():
    """The finished shot over the last sentence, with the accounts of news/config.json; None when there are none."""
    accounts = st.accounts()[:3]
    if not accounts:
        return None
    press = [{"at": "follow", "after": 2}, {"at": "sub", "after": 2}, {"at": "sub", "after": 11}]
    if len(accounts) == 1:
        press = press[1:2]
    taps = [{"at": p["at"], "act": "tap", "n": n, "after": p["after"]} for n, p in enumerate(press[: len(accounts)], 1)]
    for a in accounts:  # one name for all languages is written as one name
        if isinstance(a["name"], dict):
            names = {x: a["name"].get(x) or next(iter(a["name"].values())) for x in st.LANGUAGES}
            a["name"] = names if len(set(names.values())) > 1 else names[st.LEAD]
    return {
        "at": "@start",
        "use": "follow",
        "plate": "desk",
        "about": "where people find the presenter: the buttons are pressed one after the other, then a marker runs under the names",
        "title": "FOLLOW + SUBSCRIBE",
        "accounts": accounts,
        "keep": "none",
        "do": [*taps, {"at": "name", "act": "mark", "after": 8}],
    }


def put_cards(film):
    """Lays the cards into the scene "outro" when it is one of ours. -> was anything changed?"""
    outro, new = film["scenes"][-1], cards()
    said = [set(st.MARKER.findall(x)) for x in (outro.get("narration") or {}).values() if x]
    if not new or outro["id"] != "outro" or not said or not all(set(MARKERS) <= x for x in said):
        return False
    shots = outro.get("shots") or []
    others = [x for x in shots if x.get("use") != "follow"]
    if others and own(others[0].get("at"), st.LEAD) == "@start":
        return False  # somebody has put a picture of their own there
    if shots == [new, *others]:
        return False
    outro["shots"] = [new, *others]
    return True


# ---- 3 the loop


def first_shot(film):
    return next(x for s in film["scenes"] for x in s.get("shots") or [])


def loop(film, words):
    """Sets the last picture so that it runs into picture 0. words: {lang: words.json}. -> what was done, in plain words"""
    outro, first = film["scenes"][-1], first_shot(film)
    if first.get("use") != "clip" or ".vfx-" in str(own(first.get("plate"), st.LEAD)):
        return [
            "the first picture is no plain video: the way back into it is made by hand (KIT.md, or a piece with effects)"
        ]
    rest = [x for x in outro["shots"] if x.get("use") != "follow"]
    if len(rest) > 1:
        return [
            "LOOK: more than one picture stands behind the cards: the last sentence carries only the cards and the loop"
        ]
    out, new = [], not rest
    if new:
        keep = ("use", "plate", "crop", "speed", "fill", "label", "source", "when")
        last = {"at": "last", **{k: copy.deepcopy(first[k]) for k in keep if k in first}, "move": "hold"}
        last["about"] = "back to the first picture: the film begins again"
    else:
        last = rest[0]
        if own(last.get("at"), st.LEAD) not in ("last", "name") or ".vfx-" in str(own(last.get("plate"), st.LEAD)):
            return ["the last picture is a director's own: it stays as it is"]
        if any(own(last.get("plate"), x) != own(first.get("plate"), x) for x in words):
            return ["LOOK: the last picture is another piece than the first one: that is no loop"]
    scene = {x: next(s for s in w["scenes"] if s["id"] == "outro") for x, w in words.items()}
    long = lambda mark, after: {x: w["frames"] - scene[x]["cues"][mark] - after for x, w in words.items()}
    first_word = {x: min(s["cues"].values()) - LEAD_IN for x, s in scene.items()}

    def fits(mark, after, most):
        frames = long(mark, after)
        shown = max(w["frames"] - frames[x] - first_word[x] for x, w in words.items())
        return min(frames.values()) >= LOOP[0] and max(frames.values()) <= most and shown <= CARDS

    # best at {last}; a slow voice would leave the cards there longer than the kit allows: then the loop begins at {name}
    order = (*range(AFTER, 0, -1), *range(AFTER + 1, 40))
    ways = [(m, a) for m, most in (("last", LOOP[1]), ("last", 999), ("name", 999)) for a in order if fits(m, a, most)]
    now = (own(last["at"], st.LEAD), last.get("after"))
    last["at"], last["after"] = (
        now if now in ways[:1] or now in ways and fits(*now, LOOP[1]) else (ways or [("last", 1)])[0]
    )
    begins, frames = {}, long(last["at"], last["after"])
    for x, n in frames.items():
        speed = own(last.get("speed"), x) or 1
        begins[x] = round(float(own(first.get("from"), x) or 0) - n * speed / st.FPS, 3)
        if n < LOOP[0] or n > LOOP[1] and last["at"] == "last":
            out.append(f"LOOK: {x}: the loop has {n} pictures, {LOOP[0]} to {LOOP[1]} are right")
    if min(begins.values()) < 0:
        need = max(n * (own(last.get("speed"), x) or 1) / st.FPS for x, n in frames.items())
        out.append(
            f'LOOK: no loop: the first shot has to begin at least {need:.1f} s after the beginning of its piece ("from": '
            f"{need:.1f}), so that the last picture can run into it"
        )
        return out
    last["from"] = begins if len(set(begins.values())) > 1 else next(iter(begins.values()))
    if new:
        outro["shots"].append(last)
    size = " / ".join(f"{x} {n} pictures from {begins[x]:g} s" for x, n in frames.items())
    return [*out, ("the loop is made: " if new else "the loop runs into picture 0: ") + size]


# ---- 1 a sentence that became ready after the film was begun


def lay(workshop, slug, film, langs):
    """-> the languages in which the finished sentence is laid in now, and what stands in the way in the others"""
    folder, outro = os.path.join(where.shop(workshop), "data", slug), film["scenes"][-1]
    moment = (outro.get("moments") or [None])[-1]
    if not moment:
        return [], ["the film has no block of the presenter at its end: npm run news -- begin comes first"]
    lines, names = st.read(os.path.join(where.shop(workshop), "kit.local.json")).get("lines"), st.ending_line(film)
    line = moment.get("line") or {}
    line = dict(line) if isinstance(line, dict) else {x: line for x in langs}
    new, out = [], []
    for x in langs:
        if line.get(x):
            continue
        fault = st.line_fault(lines, x, names.get(x))
        if fault:
            out.append(f'{x}: the last sentence "{names.get(x)}" is {fault}')
        elif os.path.isdir(os.path.join(folder, "before-cut")):
            out.append(f"{x}: sentences were cut out of this film: its voice cannot be laid anew")
        elif say(outro["narration"][x]) != [
            w["text"] for w in st.read(os.path.join(lines, x, names[x], "line.json"))["words"]
        ]:
            out.append(f'{x}: the finished sentence "{names[x]}" has other words than the scene "outro"')
        else:
            new.append(x)
    if new:
        moment["line"] = {**line, **{x: names[x] for x in new}}
    return new, out


def put_right(slug, dry=False, workshop=None):
    workshop = workshop or (where.films().get(slug) or {}).get("home")
    folder = os.path.join(where.shop(workshop or "-"), "data", slug)
    if not workshop or not os.path.exists(folder + "/film.json"):
        sys.exit(f'there is no begun film "{slug}": npm run news -- begin <workshop> <date>/{slug}')
    film = st.read(folder + "/film.json")
    before, outro = copy.deepcopy(film), film["scenes"][-1]
    if outro["id"] != "outro":
        sys.exit('the last scene is not "outro"')
    if any(".vfx-" in str(x.get("plate")) for s in film["scenes"] for x in s.get("shots") or []):
        sys.exit(
            f"the effects are laid in: npm run news -- vfx off {slug} first, else the ordinary film keeps its old end"
        )
    said = []
    langs = [x for x, text in (film["scenes"][0].get("narration") or {}).items() if text]
    for x in langs:
        if not outro.setdefault("narration", {}).get(x) and st.thanks(x):
            outro["narration"][x] = st.thanks(x)
            said.append(f'{x}: the last sentence: "{" ".join(say(st.thanks(x)))}"')
    heard = {x: st.read(f"{folder}/{x}/words.json", {}) for x in langs}
    # times that are only estimated from the text: there is no voice into which a sentence could be laid
    new, more = lay(workshop, slug, film, [x for x, w in heard.items() if w and not w.get("estimated")])
    said += more + [f"{x}: the finished sentence is laid in" for x in new]
    if put_cards(film):
        said.append("the cards: " + ", ".join(a["on"] for a in outro["shots"][0]["accounts"]))
    if new and not dry:  # the words and the voice, before the loop is measured on them
        st.write(folder + "/film.json", film)
        for x in new:
            take = os.path.join(where.VOICES, slug, "cut-" + x)
            done = where.kit(workshop, "words", slug, x, "--take", take, capture_output=True, text=True)
            if done.returncode:
                st.write(folder + "/film.json", before)
                sys.exit((done.stdout + done.stderr).strip()[-600:])
            if heard[x].get("breath"):  # the voice comes from the recording again: with the same longer pauses as before
                breathe.again(folder, x, heard[x]["breath"])
            heard[x] = st.read(f"{folder}/{x}/words.json")
    heard = {x: w for x, w in heard.items() if w and "last" in (w["scenes"][-1].get("cues") or {})}
    if heard and (outro.get("shots") or [{}])[0].get("use") == "follow" and st.directed(film):
        said += loop(film, heard)
    changed = film != before
    if changed and not dry:
        st.write(folder + "/film.json", film)
    print("\n".join(f"{slug}: {x}" for x in said) or f"{slug}: the end is as it should be")
    if changed:
        print("--dry: nothing was written" if dry else f"then: npm run news -- plan {slug}")


# ---- the voice without its last sentence


def ready_voice(lang, story):
    """The folder of the finished sentence of this language, when its voice is there and says what the scene "outro" says."""
    place = os.path.join(where.PRESENTER, "lines", lang, str(st.ending_line(story).get(lang)))
    if not all(os.path.exists(os.path.join(place, x)) for x in ("line.json", "voice.wav")):
        return None
    said = [w["text"] for w in st.read(os.path.join(place, "line.json")).get("words") or []]
    return place if said and said == say(story["scenes"][-1]["narration"][lang]) else None


def take(slug, lang, folder):
    """Behind the last word of WORK/voices/<slug>/cut-<lang>/ comes the pause and the finished sentence. May run again."""
    d = os.path.join(where.VOICES, slug, "cut-" + lang)
    story = st.read(os.path.join(folder, "story.json"))
    timing, script = st.read(d + "/timing.json"), st.read(d + "/script.json")
    scenes, outro = timing["timing"]["scenes"], story["scenes"][-1]
    if script["scenes"][-1]["id"] == "outro":
        return print(f"{slug} {lang}: the last sentence is in this voice already")
    place = ready_voice(lang, story)
    if not place:
        sys.exit(
            f"{slug} {lang}: the voice has no last sentence, and none is finished in {where.PRESENTER}/lines/{lang}"
        )
    line = st.read(place + "/line.json")
    with wave.open(d + "/voice.wav") as f:
        channels, sound = f.getnchannels(), f.readframes(f.getnframes())
    size = st.SPF * 2 * channels  # bytes of one picture
    words = line["words"]
    at = round(scenes[-1]["words"][-1]["end"] * st.FPS) + PAUSE - round(words[0]["start"] * st.FPS)
    at = max(at, -(-len(sound) // size))
    with wave.open(place + "/voice.wav") as f:
        if (f.getnchannels(), f.getsampwidth(), f.getframerate()) != (1, 2, st.FPS * st.SPF):
            sys.exit(f"{place}/voice.wav has to be mono, 16 bit, 48,000 a second")
        last = f.readframes(line["frames"] * st.SPF)
    last = b"".join(last[i : i + 2] * channels for i in range(0, len(last), 2)) if channels > 1 else last
    words = [{"text": w["text"], "start": at / st.FPS + w["start"], "end": at / st.FPS + w["end"]} for w in words]
    cues, n = {}, 0
    for x in re.split(r"(\{[^}]*\})", outro["narration"][lang]):
        if x.startswith("{"):
            cues[x[1:-1]] = words[n]["start"]
        else:
            n += len(x.split())
    scenes.append({"start": words[0]["start"], "end": words[-1]["end"], "cueTimes": cues, "words": words})
    script["scenes"].append(outro)
    timing["frames"] = at + line["frames"]
    timing["seconds"] = timing["frames"] / st.FPS
    with wave.open(d + "/voice.new.wav", "wb") as f:
        f.setparams((channels, 2, st.FPS * st.SPF, 0, "NONE", ""))
        f.writeframes(sound.ljust(at * size, b"\0") + last.ljust(line["frames"] * size, b"\0"))
    os.replace(d + "/voice.new.wav", d + "/voice.wav")
    st.write(d + "/script.json", script)
    st.write(d + "/timing.json", timing)
    print(f"{slug} {lang}: the finished last sentence lies behind the voice: {timing['seconds']:.1f} s together")


def main(args):
    dry = "--dry" in args
    args, workshop = [x for x in args if x != "--dry"], None
    if "--shop" in args[:-1]:
        i = args.index("--shop")
        workshop = args[i + 1]
        del args[i : i + 2]
    if len(args) == 3 and args[0] == "take":
        return take(args[1], args[2], st.folder(args[1]))
    if len(args) != 1 or args[0].startswith("-"):
        sys.exit(__doc__)
    put_right(args[0], dry, workshop)


if __name__ == "__main__":
    main(sys.argv[1:])
