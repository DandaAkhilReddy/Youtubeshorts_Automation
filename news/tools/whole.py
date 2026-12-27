"""whole.py: when is the presenter on the screen? It looks at the whole film and chooses the blocks, once, the same
ones in every language.

  python3 news/tools/whole.py check <story folder | date/slug> [--share 40] [--faces <file>] [--look B]
      BEFORE anything is recorded (free, no voice needed). Does every sentence begin with a marker, are the markers the
      same in every language, does the picture change every 3 seconds, is the film short enough, do the wishes of
      faces.json name places that exist? Then it shows the blocks as they will about lie, from estimated times, with
      what they cost on the graphics card. Exit code 0 = it may be recorded.

  python3 news/tools/whole.py choose <workshop> <film> [--share 40] [--faces <file>] [--look B] [--again]
      AFTER the recording (begin_film.py calls it). Needs film.json and words.json of every language. Writes the blocks
      S1, S2, ... into film.json and the orders of the clips into <film>/<lang>/early-moments.json. Free.
      --again: also when the film has shots already. Only for a test copy: other blocks = clips paid twice.

WHY BLOCKS. The presenter's face is made by a model on a graphics card, about three seconds of film at a time (a
"piece"), and every piece costs money and minutes. A face that is there all the time also hides the pictures. So they
are on the screen for about 40 percent of the time: from the first picture, at the turning points, and from the closing
question to the end, in 7 to 10 blocks. Every block goes from the beginning of a sentence to the beginning of another
one, because a face that leaves in the middle of a sentence looks like a mistake. All languages get the same blocks, so
one plan of pictures serves them all.

THE LIMITS, in every language at the same time: the share +-2 percent; the first block 4 to 7 seconds (it carries the
first sentences), the others 3.5 to 8.5; between two blocks 3 to 13 seconds. Among the ways that keep them it takes the
best wishes for the fewest pieces. What cannot be kept is said (LOOK: ...), with what to change.

faces.json, the wishes of the writer, best first, 10 to 14 of them; without them questions, turning points and "you"
are looked for in the text:
  {"from": "scene.marker", "to": "scene.marker where the next sentence begins", "why": "...", "weight": 1 to 3}
      "big": true  when the presenter could stand alone there with one big line: then exactly this block is preferred,
                   as long as it lasts 3.5 to 4.5 seconds in every language
  {"point": "scene.marker", "why": "..."}
      the presenter may come or go here although it is inside a sentence: at a comma or a breath of a long sentence.
      It has to be one in every language
  {"only": true}
      choose nothing: take exactly the wishes of this file

THE LAST BLOCK is the scene "outro", the sentence that is the same in every film. When the presenter has it as a
finished line (news/presenter, "lines") it costs nothing; otherwise a clip is ordered for it like for any other block.

THE LOOK. Each block is written as "style": "split": the presenter below, a picture above. The director may change the
style later without another clip: "alone" with a big line for a short block, or a layer in front of the map. Never id,
from and to: they are paid. --look B writes "form": "reel": there the pictures fill the whole screen between the
blocks, and "split" is the only style.
"""

import glob
import math
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # also with "python3 -I"
import story as st  # noqa: E402
import where  # noqa: E402

# ---- what a clip is made of

# So many pictures of a clip lie before its block and are never shown. The model blinks in its first 5 pictures, and its
# lips come 2 pictures (of 25 a second) before the sound, so the clip is shown a little later than it was made. The end
# of the sentence before may be heard there. The first clip of a film begins at -12: make.py puts silence there.
HIDE = 12
CENTS = float(where.CONFIG.get("piece_cents") or 9.5)  # one piece on a rented H100, as we measured it in December 2026


def pieces(frames):
    """The pieces of the graphics card for so many pictures of the film.

    The model draws 81 pictures at 25 a second in one go; the first 8 are silence, and each further piece shares 9 with
    the one before it, so it brings 72 new ones. news/presenter/make.py counts in the same way.
    """
    return math.ceil(max(math.ceil(frames * 5 / 6 - 1e-9) - 1, 1) / 72)


def clip(a, b, end=None):
    """The clip for the pictures a to b of the film: its first picture, its end, its pieces."""
    first = a - HIDE
    k = pieces(b - first)
    last = b + 3 if end is None else min(b + 3, end)
    while last > b and pieces(last - first) > k:
        last -= 1  # three pictures more, so that a cut may still move a little; but they never cost a piece
    return first, last, k


# ---- the limits, in pictures (30 a second)

BLOCK, FIRST, GAP = (105, 255), (120, 210), (90, 390)
ALONE = 135  # the longest block for the presenter alone with a big line
MOST = 176  # seconds; the recorder and YouTube's Shorts end a little later


def off(n, limit):
    """How far n lies outside a limit; two pictures do not count."""
    x = max(0, limit[0] - n, n - limit[1])
    return x if x > 2 else 0


def catchy(text, first):
    """Without wishes: how much does an English sentence ask for a face?"""
    turning = (
        r"\W*(but|and no|no,|wait|yes,|okay|to be fair|still|here's|guess|think|remember|sounds|crazy|imagine|honestly"
        r"|or )\b"
    )
    return (
        0.5 * ("?" in text)
        + 0.35 * ("!" in text)
        + 0.8 * bool(re.match(turning, text, re.I))
        + 0.3 * bool(re.search(r"\b(you|your|we|our|me|my|I)\b", text))
        + 0.2 * first
    )


# ---- the choice

# A point is the beginning of a sentence that has the same marker in every language:
#   {'id': 'scene.marker', 'all': every name of this place, 'cut': {'en': picture, 'te': picture}, 'text': the words up
#    to the next point, in the lead language}


def choose(points, frames, wishes, share, big=frozenset(), wide=False):
    """The best blocks. points: the last one is where the outro begins. frames: all pictures of each language.

    wishes: [(first point, end point, value, name)]; big: the (first, end) pairs that could stand alone.
    -> (pictures beyond the limits, [(first point, end point), ...])

    It walks through the film once and keeps, for every place, the best way to every number of blocks and every sum of
    seconds (in steps of 24 pictures). So it sees all ways without trying each one.
    """
    langs = list(frames)
    lead = langs[0]
    last = len(points) - 1
    cut = [p["cut"] for p in points]
    outro = {x: frames[x] - cut[-1][x] for x in langs}
    seconds = max(frames.values()) / 30
    least = min(7, int((share / 100 * seconds - 3.5) / 5.5))
    scene = lambda i: points[i]["id"].split(".")[0]
    rule = [catchy(p["text"], i == 0 or scene(i) != scene(i - 1)) for i, p in enumerate(points[:-1])]
    # the closing question: the last block has to hold it, and what is asked right before it belongs to it
    ask = [i for i in range(last) if "?" in points[i]["text"]]
    question = begins = ask[-1] if ask and cut[-1][lead] - cut[ask[-1]][lead] < 450 else last - 1
    while begins - 1 in ask and max(cut[-1][x] - cut[begins - 1][x] for x in langs) <= BLOCK[1]:
        begins -= 1

    def value(i, j):
        v = (0.08 if wishes else 0.45) * sum(rule[i:j])
        for x, y, weight, _ in wishes:
            both = min(cut[j][lead], cut[y][lead]) - max(cut[i][lead], cut[x][lead])
            if both <= 0:
                continue
            if (i, j) == (x, y) in big and max(cut[j][z] - cut[i][z] for z in langs) <= ALONE:
                v += 1.5
            if i <= x and y <= j:
                v += weight * (1 + 0.1 * (x == i))
            elif x == i:
                v += weight * 0.5 * both / (cut[y][lead] - cut[x][lead])
        return v

    possible = {}
    for i in range(last):
        for j in range(i + 1, last + 1):
            n = {x: cut[j][x] - cut[i][x] for x in langs}
            if min(n.values()) > (510 if wide else 400):
                break
            if min(n.values()) < 45:
                continue
            beyond = sum(off(x, BLOCK if i else FIRST) for x in n.values())
            beyond += 0 if j < last or i <= question else 90
            cost = sum(clip(cut[i][x], cut[j][x])[2] for x in langs) - value(i, j)
            cost += 0.7 if j == last and i > begins else 0
            if beyond <= (520 if wide else 180):
                possible.setdefault(i, []).append((j, n, beyond, cost))

    def number_and_share(k, on):
        away = sum(math.ceil(max(0, abs(100 * on[x] / frames[x] - share) - 2) * frames[x] / 100) for x in langs)
        return 90 * max(0, least - k, k - 10) + away

    ways = [{} for _ in range(last + 1)]  # ways[p]: the ways whose last block ended at point p

    def go(i, way):
        (beyond, cost), on, blocks = way
        for j, n, more, price in possible.get(i, ()):
            now = {x: on[x] + n[x] for x in langs}
            if max(100 * now[x] / frames[x] for x in langs) > share + 8:
                continue
            new = ((beyond + more, cost + price), now, blocks + [(i, j)])
            key = (len(blocks) + 1, *(round(now[x] / 24) for x in langs))
            if key not in ways[j] or new[0] < ways[j][key][0]:
                ways[j][key] = new

    go(0, ((0, 0), dict(outro), []))
    for p in range(1, last):
        here = list(ways[p].values())
        for i in range(p + 1, last):
            gap = {x: cut[i][x] - cut[p][x] for x in langs}
            if min(gap.values()) < 60:
                continue
            if min(gap.values()) > (900 if wide else 480):
                break
            beyond = sum(off(x, GAP) for x in gap.values())
            for (o, c), on, blocks in here:
                if len(blocks) < 11:
                    go(i, ((o + beyond, c), on, blocks))
    best = None
    for (beyond, cost), on, blocks in ways[last].values():
        x = (
            beyond + number_and_share(len(blocks), on),
            cost + sum(abs(100 * on[x] / frames[x] - share) for x in langs) * 0.05,
        )
        if best is None or x < best[0]:
            best = (x, blocks)
    if best:
        return best[0][0], best[1]
    # far beyond the limits only when there is no other way: it takes ten times as long
    return (None, []) if wide else choose(points, frames, wishes, share, big, True)


def together(places, words):
    """The points that every language has, in the same order. places: {'en': [place, ...], ...}"""
    langs = list(places)
    lead = langs[0]
    at = {x: {f'{c["scene"]}.{k}': c for c in places[x] if c["full"] for k in {c["cue"], *c["all"]}} for x in langs}
    points = []
    for c in places[lead]:
        if not c["full"]:
            continue
        names = [f'{c["scene"]}.{m}' for m in [c["cue"], *c["all"]]]
        k = next((k for k in names if all(k in at[x] for x in langs)), None)
        if k:
            points.append(
                {
                    "id": k,
                    "scene": c["scene"],
                    "all": {*names, *([] if c["cut"] else [f'{c["scene"]}.@start'])},
                    "cut": {x: at[x][k]["cut"] for x in langs},
                    "word": {x: at[x][k]["word"] for x in langs},
                }
            )
    # where a language has two sentences the other way round, no block may begin or end at one of them:
    # the longest row that rises in every language stays
    run = [[p] for p in points]
    for i in range(len(points)):
        for j in range(i):
            rises = all(points[j]["cut"][x] < points[i]["cut"][x] for x in langs)
            if rises and len(run[j]) + 1 > len(run[i]):
                run[i] = run[j] + [points[i]]
    points = run[-1] if run else []
    for p, q in zip(points, points[1:] + [None]):
        p["text"] = " ".join(words[p["word"][lead] : q["word"][lead]]) if q else ""
    return points


def wished(points, faces):
    """faces.json -> [(first point, end point, value, name)], the pairs with "big", and what is wrong with it."""
    result, bad, big = [], [], set()
    at = {k: i for i, p in enumerate(points) for k in p["all"] | {p["id"]}}
    at["outro.sub"] = len(points) - 1
    faces = [w for w in faces if w.get("from")]
    for n, w in enumerate(faces):
        x, y = at.get(w.get("from")), at.get(w.get("to"))
        name, weight = f'{w.get("from")} to {w.get("to")}', w.get("weight", 1)
        if x is None or y is None:
            lost = [str(w.get(k)) for k, v in (("from", x), ("to", y)) if v is None]
            bad.append(
                f'{name}: {" and ".join(lost)} is no marker that begins a sentence at the same place in every language'
            )
        elif y <= x:
            bad.append(f"{name}: ends before it begins")
        elif weight not in (1, 2, 3):
            bad.append(f"{name}: weight is 1, 2 or 3")
        else:
            if w.get("big") is True:
                big.add((x, y))
            result.append((x, y, 0.8 * weight * (1.1 - 0.2 * n / max(1, len(faces) - 1)), name))
    return result, big, bad


# ---- what is printed


def sparse(points):
    """The stretches in which no block could begin or end."""
    longest = lambda p, q: max(q["cut"][x] - p["cut"][x] for x in p["cut"])
    found = [
        f'{p["id"]} to {q["id"]} {longest(p, q) / 30:.0f} s'
        for p, q in zip(points, points[1:])
        if longest(p, q) > BLOCK[1]
    ]
    return " | ".join(found) or "nowhere"


def table(points, frames, blocks, wishes, share, finished, look="A", guess=False):
    """Prints the blocks, what is beyond the limits and what to do about it."""
    langs = list(frames)
    last = len(points) - 1
    sums = {x: 0 for x in langs}
    on = {x: frames[x] - points[-1]["cut"][x] for x in langs}
    notes, before = [], None
    seconds = lambda n: f"{n / 30:4.1f}"
    every = lambda d, f=str: " / ".join(f(d[x]) for x in langs)

    def why(i, j):
        own = [w[3].split(" to ")[0] for w in wishes if i <= w[0] and w[1] <= j]
        return " + ".join(own) or ("first sentences" if not i else "closing question" if j == last else "no wish")

    print(
        f'  {"block":6}{"from":18}{"to":18}{"without":>12} {"seconds":>12} {"pieces":>7}   words  [wish]   ({" / ".join(langs)})'
    )
    for n, (i, j) in enumerate(blocks, 1):
        p, q = points[i]["cut"], points[j]["cut"]
        long = {x: q[x] - p[x] for x in langs}
        gap = {x: p[x] - before[x] for x in langs} if before else None
        cost = {x: clip(p[x], q[x])[2] for x in langs}
        text = " ".join(x["text"] for x in points[i:j]).split()
        before, mark = q, ""
        for x in langs:
            sums[x] += cost[x]
            on[x] += long[x]
        if any(off(long[x], BLOCK if i else FIRST) for x in langs):
            mark = "  <"
            notes.append(
                f'S{n} is {every(long, seconds)} s long, not {"3.5 to 8.5" if i else "4 to 7"}: '
                + (
                    "the sentences there are too long or too short: another wish near it, or a marker before a "
                    "sentence inside it, the same one in every language"
                    if i
                    else "the first sentence decides it"
                )
            )
        if gap and any(off(x, GAP) for x in gap.values()):
            mark = "  <"
            notes.append(
                f"{every(gap, seconds)} s without the presenter before S{n}, not 3 to 13: "
                + ("a wish" if max(gap.values()) > GAP[1] else "no two wishes so close,")
                + f' between {points[blocks[n - 2][1]]["id"]} and {points[i]["id"]}'
            )
        print(
            f'  S{n:<5}{points[i]["id"] if i else "@start":18}{points[j]["id"]:18}'
            f'{every(gap, seconds) if gap else "":>12} {every(long, seconds):>12} {every(cost):>7}   '
            f'{" ".join(text[:5])} ... {" ".join(text[-3:])}  [{why(i, j)}]{mark}'
        )
    end = {x: frames[x] - points[-1]["cut"][x] for x in langs}
    cost = {x: 0 if finished.get(x) else clip(points[-1]["cut"][x], frames[x], frames[x])[2] for x in langs}
    for x in langs:
        sums[x] += cost[x]
    print(
        f'  S{len(blocks) + 1:<5}{points[-1]["id"]:18}{"@end":18}{"":12} {every(end, seconds):>12} {every(cost):>7}   '
        + every({x: "the finished line" if finished.get(x) else "a clip of its own" for x in langs})
    )
    percent = {x: 100 * on[x] / frames[x] for x in langs}
    total = sum(sums.values())
    print(
        f"  SUM {len(blocks)} blocks | on the screen {every(on, seconds)} of {every(frames, seconds)} s = "
        f'{every(percent, lambda x: f"{x:.1f}")} percent | pieces {every(sums)} = {total} = about '
        f"{total * CENTS / 100:.2f} dollars" + (" (estimated times: 5 percent wrong at most)" if guess else "")
    )
    for x in langs:
        if abs(percent[x] - share) > 2.05:
            notes.append(
                f"{x}: {percent[x]:.1f} percent instead of {share - 2:.0f} to {share + 2:.0f}: "
                + ("more wishes of 5 or 8 seconds" if percent[x] < share else "shorter wishes: 3.5 to 5.3 seconds")
            )
    if len(blocks) > 10 or len(blocks) < min(7, int((share / 100 * max(frames.values()) / 30 - 3.5) / 5.5)):
        notes.append(f"{len(blocks)} blocks, not 7 to 10")
    left = []
    for x, y, _, name in wishes:
        if any(i <= x and y <= j for i, j in blocks):
            continue
        long = [points[y]["cut"][z] - points[x]["cut"][z] for z in langs]
        if max(long) > BLOCK[1]:
            name += f" ({max(long) / 30:.1f} s: too long for one block)"
        elif min(long) < BLOCK[0] - 2:
            name += f" ({min(long) / 30:.1f} s: too short for a block of its own, 3.5 at least)"
        left.append(name)
    if left:
        print("  wishes without a block: " + " | ".join(left))
    if look == "B":
        print(
            "  look B: the presenter stands below in every block; between the blocks the pictures have the whole screen"
        )
    else:
        short = [
            f"S{n}"
            for n, (i, j) in enumerate(blocks, 1)
            if i and max(points[j]["cut"][x] - points[i]["cut"][x] for x in langs) <= ALONE
        ]
        print("  short enough for the presenter alone with a big line (4.5 s at most): " + (", ".join(short) or "none"))
    if notes and sparse(points) != "nowhere":
        notes.append(f"no sentence begins with a marker of every language for more than 8.5 s: {sparse(points)}")
    for x in notes:
        print("  LOOK: " + x)


# ---- before the recording

PACE = {"en": 17.0, "te": 14.9}  # letters with spaces a second between the pauses, from 12 recorded films


def pace_of(lang):
    """Your own voice as soon as it has recorded a film (right to about 5 percent), before that the numbers of ours."""
    own = []
    for path in glob.glob(os.path.join(where.VOICES, "*", "cut-" + lang, "timing.json")):
        if st.read(path).get("pretend"):
            continue  # the trial voice says nothing about yours
        words = [w for s in st.read(path)["timing"]["scenes"] for w in s["words"]]
        added = sum((st.read(path).get("edited") or {}).get("added", {}).values()) / 30
        spoken = words[-1]["end"] - words[0]["start"] - added - 0.15 * sum(st.ends_sentence(w["text"]) for w in words)
        own.append(sum(len(w["text"]) + 1 for w in words) / spoken)
    own.sort()
    return own[len(own) // 2] if own else PACE.get(lang, 14.9)


def estimate(scenes, lang, commas):
    """The markers of one language with the second at which each will about be spoken."""
    pace = pace_of(lang)
    at, new, after_comma = 0.0, True, False
    marks, naked, seen = [], [], {}
    for s in scenes:
        ready, seen[s["id"]] = None, []
        for x in re.split(r"(\{[^}]*\})", st.TONE.sub(" ", s["narration"][lang])):
            if x.startswith("{"):
                seen[s["id"]].append(x[1:-1])
                ready = (ready or []) + [f'{s["id"]}.{x[1:-1]}']
                continue
            for w in x.split():
                spoken = re.search(r"\w", w)
                if spoken:
                    if ready:
                        full = new or after_comma and any(r in commas for r in ready)
                        marks.append({"at": at, "names": ready, "full": full})
                    elif new:
                        naked.append((s["id"], w))
                    ready, new = None, False
                at += (len(w) + 1) / pace
                if spoken:
                    after_comma = w.rstrip(st.QUOTES)[-1:] in tuple(",;:—–-")
                if st.ends_sentence(w):
                    new = True
                    at += 0.15
    return marks, at, naked, seen


def check(folder, share, look="A", faces_file=None):
    """-> how many things are wrong"""
    story = st.read(os.path.join(folder, "story.json"))
    scenes = story["scenes"]
    faces_file = faces_file or os.path.join(folder, "faces.json")
    bad = 0
    try:
        faces = st.read(faces_file, []) or []
        assert isinstance(faces, list) and all(isinstance(w, dict) for w in faces)
    except (ValueError, AssertionError) as e:
        faces, bad = [], 1
        print(f"  WRONG: faces.json cannot be read as a list of wishes: {e}")
    if (
        not scenes
        or scenes[-1]["id"] != "outro"
        or not all("{sub}" in s for s in (scenes[-1].get("narration") or {}).values() if s)
    ):
        print('  WRONG: the last scene has to be "outro" and has to hold the marker {sub}')
        return bad + 1
    ids = [s["id"] for s in scenes]
    if len(set(ids)) < len(ids):
        bad += 1
        print("  WRONG: two scenes have the same id: " + ", ".join(sorted({x for x in ids if ids.count(x) > 1})))
    commas = {w["point"] for w in faces if w.get("point")}
    written = st.spoken_languages(scenes)
    for x in [st.LEAD, *(x for x in st.LANGUAGES if x != st.LEAD)]:
        if x not in written:
            print(f"{x}: not written yet")
    if st.LEAD not in written:
        print("NOT RIGHT YET")
        return bad + 1
    times, sets = {}, {}
    for x in written:
        marks, end, naked, seen = estimate(scenes, x, commas)
        times[x] = (marks, end)
        sets[x] = {k: sorted(v) for k, v in seen.items()}
        at = [m["at"] for m in marks] + [end]
        lengths = [(m["names"][0], b - a) for m, a, b in zip(marks, at, at[1:])]
        long = [(k, n) for k, n in lengths if n > 3.4 and not k.startswith("outro.")]
        tiny = [k for k, n in lengths if n < 1.2]
        double = [f"{k}.{m}" for k, v in seen.items() for m in sorted(set(v)) if v.count(m) > 1]
        odd = [f"{k}.{m}" for k, v in seen.items() for m in v if not re.fullmatch(r"[a-z][a-z0-9_-]{0,23}", m)]
        print(f"{x}: about {end:.0f} s, {len(marks)} markers ({len(marks) / max(end, 1) * 60:.0f} a minute)")
        problems = (
            (
                naked,
                f"{len(naked)} sentences begin without a marker: " + " | ".join(f'{k}: "{w} ..."' for k, w in naked),
            ),
            (
                long,
                "no marker for more than 3 seconds, one more is needed inside: "
                + " | ".join(f"{k} {n:.1f} s" for k, n in long),
            ),
            (double, "a marker stands twice in one scene: " + ", ".join(double)),
            (odd, "a marker begins with a small letter and has only small letters, digits, _ and -: " + ", ".join(odd)),
            (end > MOST, f"longer than {MOST} s: no film can be made"),
        )
        for wrong, text in problems:
            if wrong:
                bad += 1
                print("  WRONG: " + text)
        if end < 60:
            print("  note: under 60 s; the films this setup was made for last 75 to 150 s")
        if tiny:
            print(
                f"  note: {len(tiny)} markers stand under 1.2 s: they get no picture of their own, the one before or "
                f'after them goes on: {", ".join(tiny)}'
            )
    for x in written[1:]:
        for k in sets[st.LEAD]:
            if sets[st.LEAD][k] != sets[x][k]:
                bad += 1
                print(f"  WRONG: scene {k}: the markers differ: {st.LEAD} {sets[st.LEAD][k]}, {x} {sets[x][k]}")
    bad += preview(scenes, times, faces, share, look, story, not bad)
    print("RIGHT: it may be recorded" if not bad else "NOT RIGHT YET")
    return bad


def preview(scenes, times, faces, share, look, story, right):
    """The wishes of a story that is not recorded yet, and its blocks from estimated times. -> what is wrong"""
    places, frames = {}, {}
    for x, (marks, end) in times.items():
        places[x], frames[x] = [], round(end * 30) + 6
        for k, m in enumerate(marks):
            names = [n.split(".", 1)[1] for n in m["names"]]
            scene = m["names"][0].split(".", 1)[0]
            place = {
                "scene": scene,
                "cue": names[0],
                "all": names,
                "full": m["full"],
                "cut": round(m["at"] * 30),
                "word": k,
            }
            if scene == "outro":
                places[x].append({**place, "full": True})
                break
            places[x].append(place)
    lead = next(iter(times))
    texts = [
        x.strip()
        for s in scenes
        for x in re.split(r"\{[^}]*\}", st.TONE.sub(" ", s["narration"][lead]))[1:]
        if x.strip()
    ]
    if len(texts) != len(times[lead][0]):
        texts = [m["names"][0] for m in times[lead][0]]
    points = together(places, texts)
    wishes, big, bad = wished(points, faces)
    if bad:
        print("  WRONG: faces.json: " + " | ".join(bad))
    asked = [w for w in faces if w.get("from")]
    if asked and not 10 <= len(asked) <= 14:
        print(f"  note: faces.json has {len(asked)} wishes, 10 to 14 are asked for")
    longest = lambda w: max(points[w[1]]["cut"][x] - points[w[0]]["cut"][x] for x in frames)
    long = [f"{w[3]} {longest(w) / 30:.1f} s" for w in wishes if longest(w) > BLOCK[1] + 10]
    if long:
        print(
            "  WRONG: faces.json: longer than one block (8.5 s), end them at an earlier sentence: " + " | ".join(long)
        )
        bad += long
    if right and not bad and len(points) > 1 and points[-1]["scene"] == "outro":
        print(
            f'the presenter on the screen, {", ".join(frames)}:'
            + ("" if len(frames) == len(st.LANGUAGES) else " (a first guess: not every language is written)")
            + ("" if asked else " (no wishes in faces.json: only the rules)")
        )
        blocks = choice(points, frames, wishes, share, big, faces)[1]
        if blocks:
            table(
                points,
                frames,
                blocks,
                wishes,
                share,
                finished_lines(story, frames, st.lines_folder(outfit())),
                look,
                True,
            )
        else:
            print(f"  LOOK: no way was found; no sentence begins with a marker for more than 8.5 s: {sparse(points)}")
    return len(bad)


def choice(points, frames, wishes, share, big, faces):
    """{"only": true} in faces.json: exactly the wishes; the table still says what is beyond the limits."""
    if any(w.get("only") for w in faces):
        return 0, sorted((x, y) for x, y, _, _ in wishes)
    return choose(points, frames, wishes, share, big)


def outfit():
    return (where.CONFIG.get("outfits") or [None])[0]


def finished_lines(film, langs, folder):
    """Which languages have the last sentence ready. line.json alone is only begun: its pictures (cut/) have to be there."""
    names = st.ending_line(film)
    place = lambda x: os.path.join(folder or "", x, str(names.get(x)))
    return {
        x: bool(names.get(x)) and all(os.path.exists(os.path.join(place(x), y)) for y in ("line.json", "cut"))
        for x in langs
    }


# ---- after the recording

LEAD_IN = 2  # the kit cuts 2 pictures before the word: a cut exactly on it is felt as late


def places_of(film, lang, words_file, commas):
    """Every place of a recorded language where a cut may lie: the markers of film.json as they are NOW.

    A marker may have been added since the words were made: it never changes the voice, so nothing is recorded again.
    """
    words = words_file["words"]
    scenes = {s["id"]: s for s in words_file["scenes"]}

    def cues(s):
        """marker -> number of its word in the film; None when the text is not the recorded one"""
        found, n = {}, scenes[s["id"]]["firstWord"]
        for x in re.split(r"(\{[^}]*\})", st.TONE.sub(" ", s["narration"][lang])):
            if x.startswith("{"):
                found[x[1:-1]] = n
            else:
                n += sum(bool(re.search(r"\w", w)) for w in x.split())
        return found if n == scenes[s["id"]]["lastWord"] + 1 else None

    begins = lambda i: i == 0 or st.ends_sentence(words[i - 1]["text"])

    def breath(i):
        gap = words[i]["start"] - words[i - 1]["end"]
        return gap > 0.1 or words[i - 1]["text"].rstrip(st.QUOTES)[-1:] in tuple(",;:—–-")

    first_scene = film["scenes"][0]["id"]
    places = [{"scene": first_scene, "cue": "@start", "word": 0, "cut": 0, "full": True, "all": []}]
    naked, marked = [], {}
    for s in film["scenes"]:
        if s["id"] == "outro":
            break
        a, b = scenes[s["id"]]["firstWord"], scenes[s["id"]]["lastWord"]
        c = cues(s)
        if c is None:
            print(
                f'note: {s["id"]}: film.json has another number of words than words.json: the markers of words.json count'
            )
            c = {
                k: next(i for i, w in enumerate(words) if w["frame"] >= f - 1)
                for k, f in scenes[s["id"]]["cues"].items()
            }
        for k, i in sorted(c.items(), key=lambda x: x[1]):
            if not i:
                places[0]["all"].append(k)
            elif i in marked:
                marked[i]["all"].append(k)
            elif i <= b:
                full = begins(i) or f'{s["id"]}.{k}' in commas and breath(i)
                cut = words[i]["frame"] - LEAD_IN
                marked[i] = {"scene": s["id"], "cue": k, "word": i, "cut": cut, "full": full, "all": [k]}
                places.append(marked[i])
        for i in range(a, b + 1):
            if i and begins(i) and i not in marked:
                naked.append(f'{words[i]["text"]} {words[min(i + 1, len(words) - 1)]["text"]}')
    outro = film["scenes"][-1]
    first = scenes["outro"]["firstWord"]
    names = [k for k, i in (cues(outro) or {}).items() if i == first]
    end = words[first]["frame"] - LEAD_IN
    places.append(
        {"scene": "outro", "cue": (names or ["@start"])[0], "word": first, "cut": end, "full": True, "all": names}
    )
    return places, naked, end


def choose_film(workshop, name, share, look="A", faces_file=None, again=False):
    """Writes the blocks and the orders. -> True when every limit is kept"""
    folder = os.path.join(where.shop(workshop), "data", name)
    film_file = os.path.join(folder, "film.json")
    if not os.path.exists(film_file):
        sys.exit(f"there is no {film_file}: npm run news -- begin makes it")
    film = st.read(film_file)
    if any(s.get("shots") for s in film["scenes"]) and not again:
        sys.exit(f"{name}: the film has shots already, its blocks stay as they are (--again only for a test copy)")
    if film["scenes"][-1]["id"] != "outro":
        sys.exit(f'{name}: the last scene has to be "outro"')
    if not faces_file:
        found = sorted(glob.glob(os.path.join(where.DAYS, "*", name, "faces.json")), reverse=True)
        faces_file = found[0] if found else None
    faces = st.read(faces_file) if faces_file else []
    commas = {w["point"] for w in faces if w.get("point")}
    langs = st.spoken_languages(film["scenes"])
    if not langs:
        sys.exit(f"{name}: no language of news/config.json is written in every scene")
    files, places, naked, ends = {}, {}, {}, {}
    for x in langs:
        path = os.path.join(folder, x, "words.json")
        if not os.path.exists(path):
            sys.exit(f"{name} {x}: there is no {path}: npm run news -- begin makes it from the recorded voice")
        files[x] = st.read(path)
        if files[x].get("estimated"):
            sys.exit(f"{name} {x}: the words are only estimated: first the voice (npm run news -- record, then begin)")
        places[x], naked[x], ends[x] = places_of(film, x, files[x], commas)
    points = together(places, [w["text"] for w in files[langs[0]]["words"]])
    frames = {x: files[x]["frames"] for x in langs}
    wishes, big, bad = wished(points, faces)
    print(
        f'{name}: wishes: {faces_file or "no faces.json: turning points, questions and you are looked for in the text"}'
    )
    if bad:
        print("  LOOK: wishes that do not count: " + " | ".join(bad))
    beyond, blocks = choice(points, frames, wishes, share, big, faces)
    if any(a[1] > b[0] for a, b in zip(blocks, blocks[1:])) or blocks and blocks[0][0]:
        sys.exit(f"{name}: the wishes chosen by hand overlap, or the first one does not begin with the film")
    if not blocks:
        sys.exit(
            f"{name}: no blocks were found (nothing was written); no sentence begins with a marker of every language "
            f"for more than 8.5 s: {sparse(points)}"
        )
    settings = st.read(os.path.join(where.shop(workshop), "kit.local.json"), {})
    finished = finished_lines(film, langs, settings.get("lines"))
    table(points, frames, blocks, wishes, share, finished, look)
    if beyond:
        print(
            f"  THE LIMITS CANNOT ALL BE KEPT (together {beyond / 30:.1f} s beyond them): see LOOK. A marker before a "
            "sentence goes into story.json, in every language (markers never change the voice), a wish into faces.json; "
            'then "begin" again'
        )
    write_blocks(film, points, blocks, langs, finished, share, look)
    st.write(film_file, film)
    last = f"S{len(blocks) + 1}"
    for x in langs:
        orders = []
        for n, (i, j) in enumerate(blocks, 1):
            a, b, _ = clip(points[i]["cut"][x], points[j]["cut"][x])
            orders.append({"id": f"S{n}", "from": a, "to": b, "frames": b - a})
        if not finished[x]:
            a, b, _ = clip(ends[x], frames[x], frames[x])
            orders.append({"id": last, "from": a, "to": b, "frames": b - a})
        laid = files[x].get("lines") or []
        for y in laid:
            if y["at"] >= ends[x] - 3:
                y["moment"] = last
        st.write(os.path.join(folder, x, "words.json"), files[x])
        st.write(os.path.join(folder, x, "early-moments.json"), {"moments": orders})
        if finished[x] and not any(y.get("moment") == last for y in laid):
            print(f"  note: {x}: the finished line is not laid into the voice yet: kit words once more")
        if naked[x]:
            print(
                f"  note: {x}: {len(naked[x])} sentences begin without a marker, no block can begin or end there: "
                + " | ".join(naked[x][:8])
            )
    return not beyond


def write_blocks(film, points, blocks, langs, finished, share, look):
    """The blocks into film.json. The rooms behind the presenter ("rooms" in news/config.json: names of the kit's photographs) are used in turn."""
    rooms = where.CONFIG.get("rooms") or ["desk", "developer_monitors"]
    room = lambda n: {"room": rooms[n % len(rooms)]}
    by = {s["id"]: [] for s in film["scenes"]}
    for n, (i, j) in enumerate(blocks):
        begin = points[i]["id"].split(".", 1)[1] if i else "@start"
        by[points[i]["scene"]].append(
            {"id": f"S{n + 1}", "from": begin, "to": points[j]["id"], "style": "split", **room(n)}
        )
    names = st.ending_line(film)
    line = {x: names[x] for x in langs if finished[x]}
    by["outro"] = [
        {
            "id": f"S{len(blocks) + 1}",
            "from": points[-1]["id"].split(".", 1)[1],
            "to": "@end",
            **({"line": line} if line else {}),
            "style": "split",
            **room(len(blocks)),
        }
    ]
    for s in film["scenes"]:
        s["moments"] = by[s["id"]]
    film.pop("form", None)
    film.update(version=2, format="news", share=int(share) if share == int(share) else share)
    if look == "B":
        film["form"] = "reel"


def main(args):
    def option(name):
        if name not in args:
            return None
        i = args.index(name)
        if i + 1 >= len(args):
            sys.exit(__doc__)
        value = args[i + 1]
        del args[i : i + 2]
        return value

    share, faces, look = float(option("--share") or 40), option("--faces"), option("--look") or "A"
    again = "--again" in args
    args = [x for x in args if x != "--again"]
    if look not in ("A", "B"):
        sys.exit(f"--look is A or B, not {look}")
    if len(args) == 2 and args[0] == "check":
        return 1 if check(st.folder(args[1]), share, look, faces) else 0
    if len(args) == 3 and args[0] == "choose":
        return 0 if choose_film(args[1], args[2], share, look, faces, again) else 3
    sys.exit(__doc__)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
