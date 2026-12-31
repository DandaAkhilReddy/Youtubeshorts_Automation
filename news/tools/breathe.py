"""breathe.py: longer pauses in a film's recorded voice, so that every sentence can be understood before the next one begins. Free.

  python3 news/tools/breathe.py <film> [<lang> ...] [--to 24] [--most 88] [--comma <scene>.<marker>=6 ...] [--check]

begin_film.py does it by itself for every new film of the usual look, directly after the words are found and BEFORE the
presenter's blocks are chosen: then their clips are ordered for the longer pauses and breathe with them. By hand it is only
for a film that was begun before this tool was there. --check only says what would happen.

WHY. A made voice leaves 9 to 15 pictures (0.3 to 0.5 seconds) between two sentences. With calm pictures that feels hurried: the
viewer still looks at the last thing while the next one is told. A pause of 24 pictures (0.8 seconds) gives time to look.

WHAT IT DOES. The pause after every sentence becomes --to pictures long, after a colon 16; no pause grows by more than 14.
--comma puts that many pictures before the word of a marker: for a list (plates, {cups}cups, {forks}forks). A film never gets
longer than --most seconds: then every pause becomes a little shorter until it fits, or stays as recorded (a film may last 90,
RULES.md section 4).

HOW IT STAYS UNHEARD. Only silence is laid in, on whole pictures, at the quietest place between two words. No word changes, sample
for sample. Where two words touch loudly the pause stays, and it says so.

PAID CLIPS STAY RIGHT. In a film with clips (<lang>/host/) a pause inside a block of the presenter stays as it is: their mouth would
go on in the silence. At the end of a block it grows only by the spare pictures of its clip, usually 3. words.json notes
everything that moved ("moved"), so the kit finds every clip on its word again. The same counts for a finished last sentence.

"breath" in words.json lists every pause that grew; a film that has it is left as it is. The state before lies in before-breath/
of the film. Afterwards: npm run news -- plan <film>. Needs numpy.
"""

import copy
import math
import os
import re
import shutil
import sys
import wave

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # also with "python3 -I"
import order  # noqa: E402
import story as st  # noqa: E402
import where  # noqa: E402

TO, MOST = 24, 88.0
LEAST = 14  # a pause as recorded; below it nothing would grow any more
COLON, GROWS, TOUCHING = 16, 14, 8  # two words that nearly touch get less: a long hole between them sounds like a cut
QUIET = 700  # of 32768, the loudness in the 20 ms round the place


def read_voice(path):
    """-> samples x channels"""
    np = st.need_numpy()
    with wave.open(path) as f:
        if (f.getsampwidth(), f.getframerate()) != (2, st.FPS * st.SPF):
            sys.exit(f"{path} has to be 16 bit, 48,000 a second")
        return np.frombuffer(f.readframes(f.getnframes()), "<i2").reshape(-1, f.getnchannels()).copy()


def write_voice(path, x):
    with wave.open(path + ".new", "wb") as f:
        f.setparams((x.shape[1], 2, st.FPS * st.SPF, 0, "NONE", ""))
        f.writeframes(x.astype("<i2").tobytes())
    os.replace(path + ".new", path)


def loud(voice, frame):
    """How loud it is round the beginning of this picture."""
    piece = voice[max(0, frame * st.SPF - 480) : frame * st.SPF + 480].astype(float)
    return float((piece**2).mean() ** 0.5) if len(piece) else 0.0


def paid_blocks(plan, host):
    """[(first picture, end, spare pictures behind it)] of the presenter's blocks in the film as it is planned now."""
    out = []
    for m in plan.get("moments") or []:
        h, spare = host.get(m["id"]) or {}, 0
        if not m.get("line") and "clip" in h:
            spare = max(0, h["frames"] - (order.raw(plan, m["from"]) - h["clip"]) - (m["to"] - m["from"]))
        out.append((m["from"], m["to"], spare))
    return out


def places(words, voice, to=TO, commas=None, blocks=()):
    """Where silence belongs: [{"at": picture, "by": pictures, "i": number of the next word, "after", "before", "was"}], what stays."""
    row, found, stays, commas = words["words"], [], [], commas or {}
    marks = {}
    for s in words["scenes"]:
        for k, f in (s.get("cues") or {}).items():
            marks.setdefault(f, []).append(f"{s['id']}.{k}")
    lines = [(x["at"], x["at"] + x["frames"]) for x in words.get("lines") or []]
    for i, (a, b) in enumerate(zip(row, row[1:]), 1):
        gap = (b["start"] - a["end"]) * st.FPS
        own = next((commas[k] for k in marks.get(b["frame"], []) if k in commas), None)
        want = to if st.ends_sentence(a["text"]) else COLON if a["text"].rstrip(st.QUOTES)[-1:] == ":" else 0
        by = own if own is not None else min(GROWS, int(want - gap + 1e-6))
        if gap < 3:
            by = min(by, TOUCHING)
        if by < 3:
            continue
        said = f'"{a["text"]} | {b["text"]}"'
        # the kit cuts 2 pictures before a word: this is where a block begins or ends
        cut = b["frame"] - 2
        if any(x <= a["frame"] and b["frame"] < y for x, y in lines):
            stays.append(f"{said}: inside the finished last sentence")
            continue
        block = next(((x, y, spare) for x, y, spare in blocks if x < cut <= y), None)
        if block and cut < block[1]:
            stays.append(f"{said}: inside a block of the presenter")
            continue
        if block:
            by = min(by, block[2])
        if by < 1:
            continue
        # never behind the beginning of a paid clip or of a finished sentence: it would play into the silence, and its lips would
        # come too early by the whole pause
        last = min([cut if blocks else b["frame"], *(x for x, _ in lines if a["frame"] < x <= b["frame"])])
        first = min(math.ceil(a["end"] * st.FPS), last) - (3 if gap < 3 else 0)
        middle = (first + last) / 2
        at = min(range(first, last + 1), key=lambda f: loud(voice, f) + 2 * abs(f - middle))
        if loud(voice, at) > QUIET:
            stays.append(f"{said}: no silence there ({loud(voice, at):.0f})")
            continue
        found.append({"at": at, "by": by, "i": i, "after": a["text"], "before": b["text"], "was": round(gap)})
    return found, stays


def lay_in(words, voice, breath):
    """The silence at these places. -> (words.json, the voice)"""
    np = st.need_numpy()
    new = copy.deepcopy(words)
    # from the end to the beginning: every place is still where it was read
    for x in sorted(breath, key=lambda x: -x["at"]):
        at, by = x["at"], x["by"]
        head, tail = voice[: at * st.SPF].astype(float), voice[at * st.SPF :].astype(float)
        head[-240:] *= np.linspace(1, 0, 240)[-len(head[-240:]) :, None]
        tail[:240] *= np.linspace(0, 1, 240)[: len(tail[:240]), None]
        voice = np.concatenate([head, np.zeros((by * st.SPF, voice.shape[1])), tail]).round().astype("<i2")
        begins = new["words"][x["i"]]["frame"]
        for w in new["words"][x["i"] :]:
            w["frame"] += by
            w.update({k: round(w[k] + by / 30, 6) for k in ("start", "end", "recorded") if w.get(k) is not None})
        for s in new["scenes"]:
            if s.get("cues"):
                s["cues"] = {k: f + by if f >= begins else f for k, f in s["cues"].items()}
        if new.get("lines"):
            new["lines"] = [{**y, "at": y["at"] + by} if y["at"] >= at else y for y in new["lines"]]
        new["frames"] += by
        new["moved"] = [{"at": at, "by": by}, *(new.get("moved") or [])]
    new["seconds"] = new["frames"] / 30
    new["breath"] = sorted(breath, key=lambda x: x["at"])
    return new, voice


def one(folder, lang, to=TO, most=MOST, commas=None):
    """One language of a film. -> (words.json, the voice) or None, what was done"""
    d = os.path.join(folder, lang)
    words = st.read(d + "/words.json")
    if "breath" in words:
        return None, [f"{lang}: it breathes already"]
    if words.get("estimated") or not os.path.exists(d + "/voice.wav"):
        return None, [f"{lang}: no recorded voice yet"]
    host, plan = st.read(d + "/host/host.json", {}), st.read(d + "/plan.json", {})
    blocks = paid_blocks(plan, host) if host else []
    voice, now = read_voice(d + "/voice.wav"), to
    for now in range(to, min(to, LEAST) - 1, -1):
        found, stays = places(words, voice, now, commas, blocks)
        if (words["frames"] + sum(x["by"] for x in found)) / 30 <= most:
            break
    else:  # too long without any longer pause
        found = []
    said = [f"{lang}: stays, {x}" for x in stays]
    new, sound = lay_in(words, voice, found)
    if now < to:
        instead = f"pauses of {now} pictures, not {to}" if found else "LOOK: the pauses stay as they were recorded"
        said.append(f"{lang}: {instead}: the film would become longer than {most:g} s")
    said.append(
        f"{lang}: {words['frames'] / 30:.1f} -> {new['seconds']:.1f} s, {len(found)} pauses are longer: "
        + (", ".join(f'"{x["after"]}" {x["was"]}+{x["by"]}' for x in new["breath"]) or "none")
    )
    return (new, sound), said


def keep(folder, lang, new, sound):
    """The state before goes to before-breath/, then the new one is written."""
    before = os.path.join(folder, "before-breath", lang)
    os.makedirs(before, exist_ok=True)
    for x in ("voice.wav", "words.json", "plan.json"):
        if os.path.exists(os.path.join(folder, lang, x)):
            shutil.copy2(os.path.join(folder, lang, x), os.path.join(before, x))
    write_voice(os.path.join(folder, lang, "voice.wav"), sound)
    st.write(os.path.join(folder, lang, "words.json"), new)


def film(folder, langs, to=TO, most=MOST, commas=None, check=False):
    """Every language of a film. -> what was done, in plain words"""
    ready, said = {}, []
    for x in langs:
        done, lines = one(folder, x, to, most, commas)
        said += lines
        if done:
            ready[x] = done
    for x, (new, sound) in ready.items():
        if not check:
            keep(folder, x, new, sound)
    return said


def again(folder, lang, breath):
    """The words were made anew from the recording, with another last sentence (last_line.py): exactly the same pauses once more, so
    that everything before it stands where it stood."""
    d = os.path.join(folder, lang)
    words = st.read(d + "/words.json")
    first = words["scenes"][-1]["firstWord"]
    begins = [x["at"] for x in words.get("lines") or []]
    same = [{**x, "at": min([x["at"], *begins]) if x["i"] == first else x["at"]} for x in breath if x["i"] <= first]
    new, sound = lay_in(words, read_voice(d + "/voice.wav"), same)
    write_voice(d + "/voice.wav", sound)
    st.write(d + "/words.json", new)


def main(args):
    def option(name, usual):
        if name not in args:
            return usual
        i = args.index(name)
        try:
            value = float(args[i + 1])
        except (IndexError, ValueError):
            sys.exit(__doc__)
        del args[i : i + 2]
        return value

    check, commas = "--check" in args, {}
    args = [x for x in args if x != "--check"]
    to, most = int(option("--to", TO)), option("--most", MOST)
    if "--comma" in args:
        i = args.index("--comma")
        j = i + 1
        while j < len(args) and re.fullmatch(r"[\w-]+\.[\w-]+=\d+", args[j]):
            k, n = args[j].split("=")
            commas[k] = int(n)
            j += 1
        del args[i:j]
    if not args or args[0].startswith("-"):
        sys.exit(__doc__)
    st.need_numpy()
    slug, *langs = args
    home = (where.films().get(slug) or {}).get("home")
    folder = os.path.join(where.shop(home or "-"), "data", slug)
    if not home or not os.path.exists(folder + "/film.json"):
        sys.exit(f'there is no begun film "{slug}": npm run news -- begin <workshop> <date>/{slug} comes first')
    data = st.read(folder + "/film.json")
    if any(".vfx-" in str(x.get("plate")) for s in data["scenes"] for x in s.get("shots") or []):
        sys.exit(f"the effects are laid in: npm run news -- vfx off {slug} first; afterwards their cuts are new")
    langs = langs or [x for x in st.LANGUAGES if os.path.exists(f"{folder}/{x}/words.json")]
    for x in langs:
        host = st.read(f"{folder}/{x}/host/host.json", {})
        if os.path.exists(f"{folder}/{x}/early-moments.json") and not any("clip" in h for h in host.values()):
            sys.exit(
                f"{slug} {x}: the presenter's blocks are chosen, but no clip is laid in: nobody can say what is ordered. "
                f"Clips ordered: first lay them in. None ordered and no shots yet: give begin once more, it breathes by itself"
            )
        if host and not os.path.exists(f"{folder}/{x}/plan.json"):
            sys.exit(f"{slug} {x}: npm run news -- plan {slug} comes first: it says where the blocks lie")
    print("\n".join(film(folder, langs, to, most, commas, check)))
    print(
        "--check: nothing was written" if check else f"then listen to the voice once, and npm run news -- plan {slug}"
    )


if __name__ == "__main__":
    main(sys.argv[1:])
