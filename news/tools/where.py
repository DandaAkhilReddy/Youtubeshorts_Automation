"""where.py: the one place that knows where everything lies. Every Python tool of news/ asks here, none of them has a path of its own.

NEWS       news/ itself                          ROOT       the repository
WORK       everything that is made (config "folders.work", or $NEWS_WORK, or news/work; git never sees it)
FAST       for big files that live only for minutes (config "folders.fast", or $NEWS_FAST, or /dev/shm/news, or the temp folder)
DAYS       WORK/days/<date>/<story>/             the stories: story.json, proof.md, PICTURES.md, posting/
VOICES     WORK/voices/<story>/<lang>/           the recorded voice and the times of its words
CLIPS      WORK/clips/<set>/<work>/              the presenter's clips from the graphics card (job.json, clips/, voice/)
PRESENTER  WORK/presenter/<config "presenter">/  your own face: portrait, outfits, finished lines
FILMS      WORK/films.json                       every film: its name, date, languages and workshop
shop(n)    WORK/<n>/                             a workshop: the films' data (data/<film>/film.json) and its kit.local.json
"""

import json
import os
import subprocess
import sys
import tempfile

NEWS = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
ROOT = os.path.dirname(NEWS)


def _config():
    for name in ("config.json", "config.example.json"):
        path = os.path.join(NEWS, name)
        if os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                return json.load(f)
    return {}


CONFIG = _config()
_folders = CONFIG.get("folders") or {}
WORK = os.path.abspath(os.environ.get("NEWS_WORK") or _folders.get("work") or os.path.join(NEWS, "work"))
FAST = os.path.abspath(
    os.environ.get("NEWS_FAST")
    or _folders.get("fast")
    or ("/dev/shm/news" if os.path.isdir("/dev/shm") else os.path.join(tempfile.gettempdir(), "news"))
)
DAYS = os.path.join(WORK, "days")
VOICES = os.path.join(WORK, "voices")
CLIPS = os.path.join(WORK, "clips")
PRESENTER = os.path.join(WORK, "presenter", CONFIG.get("presenter") or "me")
FILMS = os.path.join(WORK, "films.json")
LANGUAGES = CONFIG.get("languages") or ["en"]
KIT = os.path.join(NEWS, "kit")


def python():
    """The Python that has the packages of requirements.txt: the venv that `npm run news -- setup` makes, else this one."""
    own = (CONFIG.get("programs") or {}).get("python") or os.environ.get("NEWS_PYTHON")
    venv = os.path.join(WORK, "venv", "Scripts" if os.name == "nt" else "bin", "python")
    return own or (venv if os.path.exists(venv) else sys.executable)


def again(missing):
    """A package is missing: the same program once more with the Python of setup, which has it, else a plain word.

    So "python3 news/..." works by hand too, whatever python3 is on this computer."""
    own = python()
    if os.path.abspath(own) != os.path.abspath(sys.executable) and not os.environ.get("NEWS_AGAIN"):
        os.environ["NEWS_AGAIN"] = "1"
        try:
            os.execvp(own, [own, "-B", *sys.argv])
        except OSError:
            pass
    more = "" if missing in ("numpy", "scipy", "cv2", "PIL") else " face"
    sys.exit(f"the Python package {missing} is not installed: npm run news -- setup{more}")


def shop(name):
    return os.path.join(WORK, name)


def films():
    if not os.path.exists(FILMS):
        return {}
    with open(FILMS, encoding="utf-8") as f:
        return json.load(f)


def kit(name, *args, **more):
    """Runs the film kit for one workshop: kit('w1', 'plan', 'my-film', 'en')."""
    env = {**os.environ, "KIT_CONFIG": os.path.join(shop(name), "kit.local.json"), **more.pop("env", {})}
    return subprocess.run(["node", os.path.join(KIT, "kit.mjs"), *args], cwd=ROOT, env=env, **more)


if __name__ == "__main__":  # `python where.py WORK` prints one of them: for the shell scripts
    print(
        globals()[sys.argv[1]]
        if len(sys.argv) > 1
        else json.dumps(
            {
                k: globals()[k]
                for k in ("NEWS", "ROOT", "WORK", "FAST", "DAYS", "VOICES", "CLIPS", "PRESENTER", "FILMS")
            },
            indent=1,
        )
    )
