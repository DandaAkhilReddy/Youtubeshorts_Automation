"""new_story.py: begins a story: the folder with everything you have to fill in, and its entry in films.json. Free.

  python3 news/tools/new_story.py <date> <slug> --title "What it is about" [--name "1 Short Name"] [--script text.txt]
  python3 news/tools/new_story.py draft <date>/<slug> [--again]

  <date>   2026-01-31       <slug>   small letters, digits, dashes: robot-washes-dishes
  --name   how the finished file is called (usual: the title)
  --script your text; without it an empty script.txt waits for you. Then write it and call "draft"

"draft" cuts script.txt into story.json: a paragraph becomes a scene, a marker {like_this} stands before every sentence
and, in a sentence of more than five seconds, inside it too. It also writes the empty rows of PICTURES.md, one for each
marker. The words are never changed; only a call to comment, follow or share is left out, and named. Read the result and
move what does not fit: a marker belongs before the word at which the picture should change. The other languages stay
empty until you write them, with the SAME markers in each scene. --again writes over a story.json that is there already.

A good script: 160 to 220 English words (65 to 90 seconds, never over 176). It begins with two short sentences, the hit and
then the famous name with the proven fact (RULES.md section 4), says one thing at a time, writes every number the way it is
spoken, and ends with one what-if question. No call to comment, to follow or to share: verbatim.py leaves such sentences out.
The last scene is "outro" with the marker {end}: the sentence that is the same in every film ("Thank you for subscribing to
<your channel>!"), so that the presenter's clip for it is made only once. "draft" writes it from the title of your channel;
other words of yours: "thanks" in news/config.json (tools/story.py says which markers it needs).
"""

import datetime
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # also with "python3 -I"
import pattern  # noqa: E402
import story as st  # noqa: E402
import where  # noqa: E402

LONG = 4.4  # seconds of voice after which a new picture is due (5 at most; other languages are often slower, and a pause follows)
LETTERS = 17.0  # letters a second, as in whole.py
SMALL = set("the and but for you your are was with that this from they them its it's has have not all who how".split())


def option(args, name):
    if name not in args:
        return None
    i = args.index(name)
    if i + 1 >= len(args):
        sys.exit(__doc__)
    value = args[i + 1]
    del args[i : i + 2]
    return value


def marker_name(words, used):
    """A name that says what is heard there: the first word of some weight."""
    plain = [re.sub(r"[^a-z0-9]", "", w.lower()) for w in words]
    name = next((w for w in plain if len(w) > 2 and w not in SMALL and w[0].isalpha()), None) or "beat"
    name = name[:12]
    n, base = 2, name
    while name in used:
        name, n = f"{base}{n}", n + 1
    used.add(name)
    return name


def with_markers(text):
    """One scene: a marker before every sentence, and inside a sentence where more than LONG seconds would pass."""
    words = text.split()
    used, out, start = set(), [], 0
    begins = [0]
    seconds = lambda a, b: sum(len(w) + 1 for w in words[a:b]) / LETTERS
    for i in range(1, len(words) + 1):
        if i < len(words) and not st.ends_sentence(words[i - 1]):
            continue
        # one sentence from start to i: cut it, best after a comma, into parts of 2 to LONG seconds
        a = start
        while seconds(a, i) > LONG + 0.1:
            fit = [k for k in range(a + 1, i) if 2 <= seconds(a, k) <= LONG and seconds(k, i) >= 2]
            if not fit:
                break
            comma = [k for k in fit if words[k - 1][-1] in ",;:"]
            a = (comma or fit)[-1]
            begins.append(a)
        if i < len(words):
            begins.append(i)
        start = i
    marks = set(begins)
    for i, w in enumerate(words):
        out.append((f"{{{marker_name(words[i:i + 6], used)}}}" if i in marks else "") + w)
    return " ".join(out)


def scenes_of(script):
    """Paragraphs become scenes; a text without paragraphs is cut after every third sentence."""
    parts = [" ".join(p.split()) for p in re.split(r"\n\s*\n", script) if p.strip()]
    if len(parts) == 1:
        sentences, now = [], []
        for w in parts[0].split():
            now.append(w)
            if st.ends_sentence(w):
                sentences.append(" ".join(now))
                now = []
        if now:
            sentences.append(" ".join(now))
        parts = [" ".join(sentences[i : i + 3]) for i in range(0, len(sentences), 3)]
    scenes = []
    for n, text in enumerate(parts):
        name = "wow" if n == 0 else "whatif" if n == len(parts) - 1 and "?" in text else f"part{n + 1}"
        scenes.append({"id": name, "narration": {x: with_markers(text) if x == st.LEAD else "" for x in st.LANGUAGES}})
    return scenes


def draft(folder, again=False):
    script = st.text(os.path.join(folder, "script.txt")).strip()
    if not script:
        sys.exit(f"{folder}/script.txt is empty: write your text into it first, then draft again")
    parts = []
    for part in re.split(r"\n\s*\n", script):
        kept = [x for x in pattern.sentences(part) if not pattern.call(x)]
        for x, what in pattern.calls(part):
            print(f'left out ({what}): "{x}"')
        parts += [" ".join(kept)] if kept else []
    script = "\n\n".join(parts)
    target = os.path.join(folder, "story.json")
    old = st.read(target, {})
    if old.get("scenes") and not again:
        sys.exit(f"{target} has scenes already: --again writes over them")
    data = {
        # version 2 and "short3" are what the voice recorder of this repository (src/tts) asks for: up to 179 seconds
        "schemaVersion": 2,
        "format": "short3",
        "topicId": os.path.basename(folder),
        "title": old.get("title") or os.path.basename(folder),
        "scenes": [*scenes_of(script), {"id": "outro", "narration": {x: st.thanks(x) for x in st.LANGUAGES}}],
    }
    st.write(target, data)
    rows = []
    for s in data["scenes"]:
        for mark, text in re.findall(r"\{([^}]*)\}([^{]*)", s["narration"][st.LEAD]):
            rows.append(f"| {len(rows) + 1} | {s['id']}.{mark} | {text.strip()} | | | |")
    write_pictures(folder, data["title"], rows)
    print(f"{target}: {len(data['scenes'])} scenes, {len(rows)} markers")
    others = [x for x in st.LANGUAGES if x != st.LEAD]
    more = f"write the other languages ({', '.join(others)}), " if others else ""
    day = os.path.basename(os.path.dirname(folder))
    print(f"read it, {more}fill in PICTURES.md, then: npm run news -- check {day}/{os.path.basename(folder)}")


def write_pictures(folder, title, rows):
    path = os.path.join(folder, "PICTURES.md")
    if rows and os.path.exists(path) and "(no rows yet)" not in st.text(path):
        path = os.path.join(folder, "PICTURES.new.md")
        print(f"PICTURES.md is kept as it is; the new rows are in {path}")
    text = f"""# Pictures: {title}

One row for each picture: a new one every 2.5 to 5 seconds, one place and one event for a sentence, about 24 in a film of 78
seconds. A picture may stand over several markers. "where" is
- with: with the presenter below. The thing has to be large in the upper 60 percent of the screen
- alone: the picture has the whole screen: choose the upright part of it that is seen
- effect: our effects over the real picture (the opening, the real post, four to six more moments, the way back at the end)
- either

Most of the seconds should be real: videos, photographs, documents and posts of the story itself, and the flight over
the real map. The rest are your own drawings, and they say so on the picture.

| nr | marker | words | what is shown | piece (folder in material/) | where |
|---|---|---|---|---|---|
{chr(10).join(rows) or "(no rows yet)"}

## The face or thing that everybody knows (first picture and cover), and its source

## The real post or headline (large on the screen before second 15)

## The first picture: three ideas, and why this one
1.
2.
3.

## Rules for the director (what must not be said or shown)
-

REAL: .. percent of the seconds (goal 90, under 75 look for more real pieces)
"""
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


def new(date, slug, title, name, script):
    try:
        datetime.date.fromisoformat(date)
    except ValueError:
        sys.exit(f'"{date}" is not a date like 2026-01-31')
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", slug):
        sys.exit(f'"{slug}": only small letters, digits and single dashes, like robot-washes-dishes')
    films = where.films()
    if slug in films:
        sys.exit(f'there is a film "{slug}" already, of {films[slug].get("date")}: take another slug')
    folder = os.path.join(where.DAYS, date, slug)
    if os.path.exists(os.path.join(folder, "script.txt")):
        sys.exit(f"{folder} is there already")
    text = ""
    if script:
        if not os.path.exists(script):
            sys.exit(f"there is no file {script}")
        text = st.text(script).strip() + "\n"
    os.makedirs(os.path.join(folder, "material"), exist_ok=True)
    with open(os.path.join(folder, "script.txt"), "w", encoding="utf-8") as f:
        f.write(text)
    st.write(os.path.join(folder, "story.json"), {"topicId": slug, "title": title, "scenes": []})
    st.write(os.path.join(folder, "faces.json"), [])
    with open(os.path.join(folder, "proof.md"), "w", encoding="utf-8") as f:
        f.write(
            f"# Proof: {title}\n\nEvery fact of the script, from a page you opened yourself: the first-hand page "
            "(the study, the company, the office), its date and its exact words.\nA second source for everything "
            'that sounds unbelievable. What nobody has proven is called "says" or "claims" in the film.\n\n'
            "| sentence | true? | page | its exact words | date |\n|---|---|---|---|---|\n"
        )
    write_pictures(folder, title, [])
    films[slug] = {"kind": "news", "home": "", "name": name or title, "title": title, "date": date}
    st.write(where.FILMS, films)
    print(f"{folder}: script.txt, story.json, faces.json, PICTURES.md, proof.md, material/")
    if text:
        draft(folder)
    else:
        print(f"write your text into script.txt, then: npm run news -- draft {date}/{slug}")


def main(args):
    again = "--again" in args
    args = [x for x in args if x != "--again"]
    if len(args) == 2 and args[0] == "draft":
        return draft(st.folder(args[1]), again)
    title, name, script = option(args, "--title"), option(args, "--name"), option(args, "--script")
    if len(args) != 2 or not title:
        sys.exit(__doc__)
    if "/" in (name or title):
        sys.exit('no "/" in --name (it becomes the name of a file); give --name when the title has one')
    new(args[0], args[1], title, name, script)


if __name__ == "__main__":
    main(sys.argv[1:])
