"""story.py: what the tools from the story to the film share. It is imported, there is nothing to run here.

A story is a folder, WORK/days/<date>/<slug>/, with
  script.txt         the text as you wrote it: the truth about the words (verbatim.py compares with it)
  story.json         the same words cut into scenes, with markers, in every language of news/config.json
  faces.json         the sentences where the presenter should be on the screen (whole.py), may be []
  corrections.json   only when a sentence of the script turned out to be wrong (verbatim.py)
  write.json         only when the captions must write a word in another way than it is spoken:
                     {"en": {"four hundred": "400"}}
  PICTURES.md        what is shown at every marker
  proof.md           where every fact comes from

What stands inside a narration:
  {marker}   a small letter first, then letters, digits, _ or - (at most 24): a place in the text. It is never spoken. A picture changes there, and the
             presenter comes or goes there. That is why every sentence has to begin with one.
  [excited]  a tone for the voice (curious, thoughtful, excited, warmly, pause, long pause). Never spoken either.
"""

import json
import os
import re
import sys

import where

FPS = 30
SPF = 1600  # samples of one picture: 48,000 a second / 30
LANGUAGES = where.LANGUAGES
LEAD = "en" if "en" in LANGUAGES else LANGUAGES[0]  # the language the story is written in; the others are told after it
MARKER = re.compile(r"\{([^}]*)\}")
TONE = re.compile(r"\[[^\]]*\]")
QUOTES = "\"'”’»)]"


def read(path, default=None):
    if default is not None and not os.path.exists(path):
        return default
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def text(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def write(path, data):
    """Written beside the file and then renamed: a stopped program never leaves half a file."""
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write("\n")
    os.replace(path + ".tmp", path)


def folder(name):
    """The folder of a story: a path, or <date>/<slug>, or only <slug> (then the newest date that has it)."""
    name = name.rstrip("/")
    if name.endswith("story.json"):
        name = os.path.dirname(name) or "."
    if os.path.isdir(name):
        return os.path.abspath(name)
    if os.path.isdir(os.path.join(where.DAYS, name)):
        return os.path.join(where.DAYS, name)
    if os.path.isdir(where.DAYS):
        for day in sorted(os.listdir(where.DAYS), reverse=True):
            if "/" not in name and os.path.isdir(os.path.join(where.DAYS, day, name)):
                return os.path.join(where.DAYS, day, name)
    sys.exit(f'there is no story "{name}" in {where.DAYS}: npm run news -- new makes one')


def spoken_languages(scenes):
    """The languages of news/config.json in which every scene is written, the lead language first."""
    order = [LEAD, *(x for x in LANGUAGES if x != LEAD)]
    return [x for x in order if all((s.get("narration") or {}).get(x, "").strip() for s in scenes)]


def ends_sentence(word):
    """Does a sentence end with this word? "3 p.m." and "Dr." do not end one."""
    word = word.rstrip(QUOTES)
    return word[-1:] in tuple(".?!…।") and not re.fullmatch(r"(?:[A-Za-z]\.)+|(?:Dr|Mr|Mrs|Ms|St|vs|No|Prof)\.", word)


# ---- the last sentence: one finished recording for every film (news/presenter/README.md, part 6)

# The words of the last clip with their markers, the same ones in every language. {{end}} begins the clip, at {{follow}} and
# {{sub}} the buttons are pressed, at {{name}} a marker runs under the names, at {{last}} the film goes back to its first picture.
THANKS = {
    "en": "{{end}}Thank you {{follow}}for {{sub}}subscribing to {{name}}{title}!",
    "te": "{{end}}{title} channel {{follow}}ని {{sub}}subscribe చేసుకున్న {{name}}అందరికీ thank you {{last}}so much!",
}


def thanks(lang):
    """The last sentence of this language, with the title of its channel in it; "" when nobody has written one yet.
    Your own words: "thanks" in news/config.json, {"en": "...", ...}, with these markers and {title}."""
    title = ((where.CONFIG.get("channel") or {}).get(lang) or {}).get("title") or "this channel"
    own = (where.CONFIG.get("thanks") or {}).get(lang)
    if own:
        return own.replace("{title}", title)
    if lang not in THANKS:
        return ""
    if lang == "en":  # the title stands at the end: the way back begins at its last word
        *first, last = title.split()
        title = " ".join([*first, "{last}" + last])
    return THANKS[lang].format(title=title)


def ending_line(film):
    """The name of the finished last sentence of each language ("ending" in story.json, usually "thanks").

    A finished line is a sentence of the presenter that is made once and used in every film: <lines>/<lang>/<name>/.
    A story of before, whose last scene has no marker {end}, still asks for the line of before: "subscribe".
    """
    said = ((film.get("scenes") or [{}])[-1].get("narration") or {}).values()
    own = film.get("ending") or ("subscribe" if any(said) and not any("{end}" in x for x in said) else "thanks")
    return own if isinstance(own, dict) else {x: own for x in LANGUAGES}


def ending_marker(scenes):
    """The marker at which the last sentence begins: the first one of the scene "outro" (None: it does not begin with one)."""
    narration = (scenes[-1].get("narration") or {}) if scenes else {}
    first = lambda text: MARKER.match(TONE.sub(" ", text).strip())
    found = {m[1] if m else None for m in map(first, filter(None, narration.values()))}
    return found.pop() if len(found) == 1 else None


def line_fault(folder, lang, name):
    """Why the finished line <folder>/<lang>/<name> cannot be used in a film; None: it is ready.

    line.json alone is only begun. Its pictures have to be there, all of them, and nobody may have refused it
    (news/presenter/ending.py no)."""
    place = os.path.join(folder or "", lang, str(name))
    if not name or not os.path.exists(os.path.join(place, "line.json")):
        return "not recorded yet"
    line = read(os.path.join(place, "line.json"))
    if not os.path.isdir(os.path.join(place, "cut")):
        return "no finished clip yet"
    have = len([f for f in os.listdir(os.path.join(place, "cut")) if f.startswith("f-")])
    if have != line.get("frames", have):
        return f"{have} of {line['frames']} cut-out pictures"
    if line.get("refused"):
        return f"refused: {line['refused']}"
    return None


def lines_folder(outfit=None):
    """Where the finished lines of an outfit lie; without an outfit of its own: the presenter's own ones."""
    own = os.path.join(where.PRESENTER, "outfits", outfit or "-", "lines")
    return own if os.path.isdir(os.path.dirname(own)) else os.path.join(where.PRESENTER, "lines")


def outfit_of(lines):
    """The outfit whose lines a workshop was given (the other way round); None: the clothes of the portrait."""
    parts = os.path.normpath(lines or "").split(os.sep)
    return parts[-2] if len(parts) > 2 and parts[-3] == "outfits" else None


def accounts(lang=None):
    """The accounts on the cards of the last clip, "accounts" of news/config.json in the order they are given:
    [{"on": "YouTube", "name": "yourchannel" or {"en": "...", "te": "..."}}, ...]. lang: with the names of this language.

    The older way to write them, {"linkedin": "yourname", "instagram": "yourname"}, still counts, in its own order."""
    own = where.CONFIG.get("accounts") or []
    if isinstance(own, dict):
        signs = {"youtube": "YouTube", "instagram": "Instagram", "linkedin": "LinkedIn"}
        own = [{"on": signs.get(k.lower(), k), "name": v} for k, v in own.items()]
    own = [{"on": a["on"], "name": a["name"]} for a in own if a.get("name")]
    if lang:
        one = lambda v: v.get(lang) or next(iter(v.values())) if isinstance(v, dict) else v
        own = [{**a, "name": one(a["name"])} for a in own]
    return own


def usual_look():
    """The look that new films get: B, the whole screen; "look": "A" in news/config.json takes the older one."""
    look = str(where.CONFIG.get("look") or "B").upper()
    if look not in ("A", "B"):
        sys.exit(f'"look" in news/config.json is "A" or "B", not "{look}"')
    return look


def look_of(film):
    return "B" if film.get("form") == "reel" else "A"


def give_look(film, look):
    """Writes the look into film.json. In look B the story has the upper 60 percent of the screen above the presenter
    ("upper": 60). A film that has shots already keeps the place in which its pictures were cut."""
    sixty = film.get("upper") == 60 or not directed(film)
    film.pop("form", None)
    film.pop("upper", None)
    if look == "B":
        film.update(form="reel", **({"upper": 60} if sixty else {}))


def directed(film):
    """Has a director begun? The finished cards over the last sentence are nobody's work: last_line.py lays them."""
    return any(x.get("use") != "follow" for s in film["scenes"] for x in s.get("shots") or [])


def need_numpy():
    """numpy, or the same program once more with the Python of `npm run news -- setup`, or a plain word."""
    try:
        import numpy

        return numpy
    except ImportError:
        return where.again("numpy")
