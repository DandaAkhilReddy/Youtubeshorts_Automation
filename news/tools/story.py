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


def ending_line(film):
    """The name of the finished last sentence of each language ("ending" in story.json, usually "subscribe").

    A finished line is a sentence of the presenter that is made once and used in every film: <lines>/<lang>/<name>/.
    """
    own = film.get("ending") or "subscribe"
    return own if isinstance(own, dict) else {x: own for x in LANGUAGES}


def lines_folder(outfit=None):
    """Where the finished lines of an outfit lie; without an outfit of its own: the presenter's own ones."""
    own = os.path.join(where.PRESENTER, "outfits", outfit or "-", "lines")
    return own if os.path.isdir(os.path.dirname(own)) else os.path.join(where.PRESENTER, "lines")


def need_numpy():
    """numpy, or the same program once more with the Python of `npm run news -- setup`, or a plain word."""
    try:
        import numpy

        return numpy
    except ImportError:
        return where.again("numpy")
