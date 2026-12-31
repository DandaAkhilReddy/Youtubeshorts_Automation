"""verbatim.py: is the narration of story.json really the script, word for word? Free; run it before every recording.

  python3 news/tools/verbatim.py <story folder | date/slug>        exit code 0 = word for word

WHY. While a script is cut into scenes, gets its markers and is looked over by several people or agents, words change:
"smoothed", left out, made stronger. Nobody notices, and then it is recorded and paid. This tool compares the words of
the first language with script.txt and prints every difference.

{markers} and [tones] do not count, and neither does the last scene ("outro"), which is the show's own sentence.

ALLOWED: numbers, units and abbreviations written the way they are spoken. The VALUE has to be the same: "83" may be
"eighty-three", never "thirty-eight". (These rules are for English. In another first language the words themselves are
compared, and a number has to be written in script.txt as it is spoken.)

LEFT OUT BY ITSELF: a sentence of the script that asks the viewer to comment, follow, share, save or name the next topic, or
that thanks for subscribing (pattern.py knows them). The film ends with its what-if question and the finished last sentence.
When the story says such a sentence all the same, it has to be the script's, word for word.

A sentence that turned out to be FALSE is spoken with its smallest correction, and the correction is written down in
corrections.json, so that it is never a secret:
  [{"original": "the words of the script", "spoken": "the words said instead", "why": "...", "source": "https://..."}]
"original" has to stand exactly once in the script (name more words when it stands twice).
The same file holds a new opening: "original" is the first sentence of the script, or its first two, "spoken" the hit and the
famous name with the fact (RULES.md section 4).
"""

import difflib
import html
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # also with "python3 -I"
import pattern  # noqa: E402
import story as st  # noqa: E402

ONE = (
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen "
    "eighteen nineteen"
).split()
TEN = "- - twenty thirty forty fifty sixty seventy eighty ninety".split()
BIG = ((10**12, "trillion"), (10**9, "billion"), (10**6, "million"), (1000, "thousand"), (100, "hundred"))
ORDINAL = {
    "one": "first",
    "two": "second",
    "three": "third",
    "five": "fifth",
    "eight": "eighth",
    "nine": "ninth",
    "twelve": "twelfth",
}
MONTHS = "january february march april may june july august september october november december".split()
MONEY = {"$": "dollars", "€": "euros", "£": "pounds", "₹": "rupees"}
SCALE = {
    "k": "thousand",
    "m": "million",
    "bn": "billion",
    "b": "billion",
    "t": "trillion",
    "tn": "trillion",
}
UNIT = {
    "km/h": "kilometers per hour",
    "kmh": "kilometers per hour",
    "kph": "kilometers per hour",
    "mph": "miles per hour",
    "m/s": "meters per second",
    "km": "kilometers",
    "cm": "centimeters",
    "mm": "millimeters",
    "nm": "nanometers",
    "kg": "kilograms",
    "mg": "milligrams",
    "ft": "feet",
    "lbs": "pounds",
    "lb": "pounds",
    "mi": "miles",
    "ms": "milliseconds",
    "gb": "gigabytes",
    "tb": "terabytes",
    "mb": "megabytes",
    "kw": "kilowatts",
    "mw": "megawatts",
    "gw": "gigawatts",
    "°c": "degrees celsius",
    "°f": "degrees fahrenheit",
    "°": "degrees",
}
SHORT = {
    "dr": "doctor",
    "mr": "mister",
    "vs": "versus",
    "st": "saint",
    "prof": "professor",
    "dec": "december",
    "jan": "january",
    "feb": "february",
    "aug": "august",
    "sept": "september",
    "oct": "october",
    "nov": "november",
    "approx": "approximately",
}
# a letter behind a number: 2.5x, 5M, 100K, 10 g
AFTER = {
    "x": ("times", "ex", "by"),
    "g": ("grams",),
    "m": ("million", "meters"),
    "k": ("thousand",),
    "b": ("billion",),
    "t": ("trillion",),
}
FRACTIONS = {
    "1/2": "one half",
    "1/3": "one third",
    "2/3": "two thirds",
    "1/4": "one quarter",
    "3/4": "three quarters",
}
PLURALS = (
    "dollars euros pounds rupees kilometers meters miles kilograms centimeters millimeters grams degrees"
).split()
NUMBER = r"(\d[\d,]*(?:\.\d+)?)"


def words_of(text):
    """The words of a text in small letters; signs that are spoken ($, %, km) become words."""
    t = html.unescape(re.sub(r"\{[^}]*\}|\[[^\]]*\]", " ", text))
    t = re.sub("[’‘]", "'", t.lower())
    if st.LEAD != "en":
        words = [w.strip(".,;:!?…।()\"'“”„«»–—-") for w in t.split()]
        return [w for w in words if w]

    def money(m):
        return f'{m[2]} {SCALE.get(m[3], m[4] or "")} {MONEY[m[1]]} '

    t = re.sub(
        r"([$€£₹])\s*" + NUMBER + r"(?:\s*(bn|tn|[kmbt])\b|\s*(thousand|million|billion|trillion|crore|lakh)\b)?",
        money,
        t,
    )
    units = "|".join(re.escape(u) for u in sorted(UNIT, key=len, reverse=True))
    t = re.sub(rf"(?<![\w.]){NUMBER}\s?-?({units})(?![\w/])", lambda m: f"{m[1]} {UNIT[m[2]]} ", t)
    t = re.sub(r"(?:\bno\. ?|#)(?=\d)", " number ", t)
    t = re.sub(r"(\d)\+", r"\1 optplus ", t)
    t = re.sub(r"(\d)\s*[-–]\s*(?=\d)", r"\1 optto ", t)
    t = t.replace("%", " percent ").replace("&", " and ")
    t = re.sub(r"\bper cent\b", "percent", t)
    for sign, spoken in FRACTIONS.items():
        t = re.sub(rf"(?<![\d/]){sign}(?![\d/])", spoken, t)
    out = []
    for w in re.findall(r"[a-z0-9]+(?:[.:,][0-9]+)*(?:'[a-z]+)?", t):
        whole = re.fullmatch(r"\d[\d.,:]*(st|nd|rd|th|s|x|)|q[1-4]|[a-z']+", w)
        out += [w] if whole else re.findall(r"\d+(?:[.:,]\d+)*|[a-z']+", w)
    return out


def cardinal(n):
    """Every way to say a whole number: 1200 = one thousand two hundred, a thousand and two hundred, ..."""
    if n < 20:
        return [[ONE[n]]]
    if n < 100:
        return [[TEN[n // 10]] + ([ONE[n % 10]] if n % 10 else [])]
    for value, name in BIG:
        if n >= value:
            heads = [h + [name] for h in cardinal(n // value)]
            if n // value == 1:
                heads.append(["a", name])
            rests = cardinal(n % value) if n % value else [[]]
            return [
                h + link + rest
                for h in heads
                for rest in rests
                for link in (([], ["and"]) if rest and n % value < 100 else ([],))
            ][:40]


def ordinal(words):
    last = words[-1]
    return words[:-1] + [ORDINAL.get(last) or (last[:-1] + "ieth" if last.endswith("y") else last + "th")]


def clock(s):
    hours, *rest = s.split(":")
    minutes = []
    for q in rest:
        if int(q) == 0 and len(rest) == 1:
            continue
        minutes += ["oh", ONE[int(q)]] if int(q) < 10 else cardinal(int(q))[0]
    ways = [h + m for h in cardinal(int(hours)) for m in (minutes, [])]
    return ways + ([h + ["o'clock"] for h in cardinal(int(hours))] if rest == ["00"] else [])


def number(w, before):
    """Every way to say a number with what hangs on it: 1st, 90s, 3x, 14:30, 0.5, 2026."""
    m = re.fullmatch(r"([\d.,:]*\d)(st|nd|rd|th|s|x|)", w)
    s, end = m[1], m[2]
    forms = [[w]]
    if ":" in s:
        return forms + clock(s)
    s = re.sub(r",(?=\d{3}(?!\d))", "", s)
    if re.fullmatch(r"\d+", s):
        n = int(s)
        ways = cardinal(n) if n < 10**15 else []
        ways = ways + [[ONE[int(c)] for c in s], ["oh" if c == "0" else ONE[int(c)] for c in s]]
        if n == 1:
            ways.append(["a"])
        if len(s) in (3, 4) and not s.startswith("0"):  # years: twenty twenty-six, nineteen oh five
            high, low = int(s[:-2]), int(s[-2:])
            tail = ["hundred"] if low == 0 else ["oh", ONE[low]] if low < 10 else cardinal(low)[0]
            ways.append(cardinal(high)[0] + tail)
            if low:
                ways += [cardinal(high)[0] + ["hundred"] + x + cardinal(low)[0] for x in ([], ["and"])]
    elif re.fullmatch(r"\d+\.\d+", s):
        a, b = s.split(".")
        heads = cardinal(int(a)) + ([[]] if int(a) == 0 else [])
        tails = ([ONE[int(c)] for c in b], ["oh" if c == "0" else ONE[int(c)] for c in b], cardinal(int(b))[0])
        ways = [h + ["point"] + x for h in heads for x in tails]
        if b == "5":
            half = [h + ["and", "a", "half"] for h in cardinal(int(a))]
            ways += half if int(a) else [["half"], ["half", "a"], ["one", "half"]]
    else:
        ways = [sum((cardinal(int(q))[0] for q in re.split("[.,]", s)), [])]
    if end in ("st", "nd", "rd", "th"):
        return forms + [ordinal(c) for c in ways]
    if end == "s":
        return forms + [c[:-1] + [c[-1][:-1] + "ies" if c[-1].endswith("y") else c[-1] + "s"] for c in ways]
    if end == "x":
        return forms + [c + [t] for c in ways for t in ("times", "x", "ex")]
    if before in MONTHS:
        ways = ways + [ordinal(c) for c in ways] + [["the"] + ordinal(c) for c in ways]
    return forms + ways


def forms_of(words, i):
    """Every way in which the word i of the script may be spoken."""
    w = words[i]
    before = words[i - 1] if i else ""
    if st.LEAD != "en":
        return [[w]]
    if w == "optplus":
        return [[], ["plus"], ["or", "more"], [w]]
    if w == "optto":
        return [[], ["to"], [w]]
    if w in AFTER and before[:1].isdigit():
        return [[w]] + [[x] for x in AFTER[w]]
    if w[0].isdigit():
        return number(w, SHORT.get(before, before))
    if re.fullmatch("q[1-4]", w):
        n = ONE[int(w[1])]
        return [[w], ["q", w[1]], ["q", n], [ordinal([n])[0], "quarter"]]
    forms = [[w]] + ([[SHORT[w]]] if w in SHORT else [])
    if w in PLURALS:
        return forms + [[w[:-1]]]
    return forms + [["foot"]] if w == "feet" else forms


def same(a, b):
    """Can the script a be spoken as b? -> (True or False, how far the two go together)"""
    todo, seen, far = [(0, 0)], {(0, 0)}, (0, 0)
    while todo:
        i, j = todo.pop()
        far = max(far, (i, j))
        if i == len(a):
            if j == len(b):
                return True, far
            continue
        after = [(i + 1, j + len(f)) for f in forms_of(a, i) if b[j : j + len(f)] == f]
        # fmri -> f m r i, and co founder -> cofounder
        after += [(i + 1, j + k) for k in range(2, 7) if "".join(b[j : j + k]) == a[i]]
        after += [
            (i + k, j + 1) for k in range(2, 7) if j < len(b) and i + k <= len(a) and "".join(a[i : i + k]) == b[j]
        ]
        for q in after:
            if q not in seen and q[1] <= len(b):
                seen.add(q)
                todo.append(q)
    return False, far


def compare(script_text, scenes, corrections=()):
    """Prints every difference. -> how many there are"""
    said = words_of(" ".join(s["narration"][st.LEAD] for s in scenes if s["id"] != "outro"))
    # the calls of an older ending are left out, unless the story says them
    row = lambda words: " " + " ".join(words) + " "
    out = [x for x, _ in pattern.calls(script_text) if row(words_of(x)) not in row(said)]
    kept = [x for x in pattern.sentences(script_text) if x not in out]
    script = words_of(" ".join(kept) if out else script_text)
    for x in out:
        print(f'left out, as always: "{x}"')
    if not script:
        print("the script is empty: there is nothing to compare with")
        return 1
    bad, places, wanted = 0, [], list(script)
    for c in corrections:
        old, new = words_of(c["original"]), words_of(c["spoken"])
        hit = [i for i in range(len(script) - len(old) + 1) if old and script[i : i + len(old)] == old]
        if len(hit) != 1:
            bad += 1
            print(
                f'CORRECTION WITHOUT A CLEAR PLACE: "{c["original"]}" stands {len(hit)} times in the script; '
                "name the exact words, more of them when it stands twice"
            )
        else:
            places.append((hit[0], len(old), new))
    for i, n, new in sorted(places, key=lambda p: p[0], reverse=True):
        wanted[i : i + n] = new
    differ = [
        x[1:] for x in difflib.SequenceMatcher(None, wanted, said, autojunk=False).get_opcodes() if x[0] != "equal"
    ]
    around = lambda i, j: f'{" ".join(wanted[max(0, i - 3):i])} [{" ".join(wanted[i:j])}] {" ".join(wanted[j:j + 2])}'
    right, (i, j) = same(wanted, said)
    wrong = []
    for a, b, c, d in differ:
        if same(wanted[a:b], said[c:d])[0]:
            print(f'spoken form           script: {around(a, b)}   said: [{" ".join(said[c:d])}]')
        else:
            wrong.append((a, b, c, d))
    if not right:
        wrong = wrong or [(i, i + 1, j, j + 1)]
        bad += len(wrong)
        for a, b, c, d in wrong:
            print(f'NOT THE SCRIPT\'S WORDS script: {around(a, b)}   said: [{" ".join(said[c:d])}]')
    for c in corrections:
        print(f'CORRECTION: "{c["original"]}" -> "{c["spoken"]}"   why: {c.get("why", "")}   {c.get("source", "")}')
    print(
        f"{len(script)} words in the script, {len(said)} said, {len(corrections)} corrections; "
        + ("WORD FOR WORD" if not bad else f"{bad} PLACES DIFFER")
    )
    return bad


def check(folder):
    scenes = st.read(os.path.join(folder, "story.json"))["scenes"]
    script = os.path.join(folder, "script.txt")
    if not os.path.exists(script):
        sys.exit(f"{script} is missing: the text as you wrote it")
    if not scenes or any(st.LEAD not in (s.get("narration") or {}) for s in scenes):
        sys.exit(f"{folder}/story.json has no {st.LEAD} narration in every scene yet")
    with open(script, encoding="utf-8") as f:
        text = f.read()
    return compare(text, scenes, st.read(os.path.join(folder, "corrections.json"), []) or [])


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    sys.exit(1 if check(st.folder(sys.argv[1])) else 0)
