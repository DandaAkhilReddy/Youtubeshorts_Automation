"""new_workshop.py: a workshop, the place where the films of one day are made. Free.

  python3 news/tools/new_workshop.py <name> [--day 2026-01-31] [--outfit blazer]        for example w1

A workshop is WORK/<name>/ with
  data/              one folder for each film: film.json, words, plan, the presenter's pictures, the drawn pieces
  kit.local.json     what the kit (news/kit) has to know here: paths, channel names, where the finished lines lie
The kit itself is never copied. One workshop a day is a good size, and ONE OUTFIT for each workshop: the finished last
line has to be spoken in the same clothes as the film, and the workshop says which ones ("lines").

The kit writes the settings from news/config.json; this tool only puts the lines of the outfit in. Without --outfit it
takes the outfit of the day (outfit_of_day.py; --day: usual is today): the next one of "outfits" in news/config.json when
"first_day" stands there, else always the first one. When it has no lines yet, the last sentence is made as a clip like every
other one, and nothing is wrong.
"""

import datetime
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # also with "python3 -I"
import outfit_of_day  # noqa: E402
import story as st  # noqa: E402
import where  # noqa: E402

RESERVED = {"models", "faces", "days", "voices", "clips", "presenter", "takes", "takes-tempo", "venv", "photos"}


def make(name, outfit=None, day=None):
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", name) or name in RESERVED:
        sys.exit(f'"{name}" cannot be the name of a workshop: small letters, digits, dashes, like w1')
    folder = where.shop(name)
    settings = os.path.join(folder, "kit.local.json")
    if os.path.exists(settings):
        print(f"{folder} is there already: nothing was changed")
        return folder
    os.makedirs(os.path.join(folder, "data", "public"), exist_ok=True)
    try:
        done = where.kit(name, "types", capture_output=True, text=True)
    except FileNotFoundError:
        sys.exit("Node.js is not installed: https://nodejs.org, version 22.12 or newer")
    if done.returncode or not os.path.exists(settings):
        text = (done.stdout + done.stderr).strip()[-800:]
        sys.exit(f"the kit does not start (npm install in the repository?):\n{text}")
    outfit = outfit or outfit_of_day.outfit_of(day)
    data = st.read(settings)
    data["lines"] = st.lines_folder(outfit)
    st.write(settings, data)
    there = os.path.isdir(data["lines"])
    print(
        f"workshop {folder}, outfit {outfit}: "
        + ("finished lines in " if there else "no finished lines yet in ")
        + data["lines"]
    )
    return folder


if __name__ == "__main__":
    a, given = sys.argv[1:], {}
    for option in ("--outfit", "--day"):
        if option in a[:-1]:
            i = a.index(option)
            given[option[2:]] = a[i + 1]
            del a[i : i + 2]
    if len(a) != 1 or a[0].startswith("-"):
        sys.exit(__doc__)
    if "day" in given:
        try:
            datetime.date.fromisoformat(given["day"])
        except ValueError:
            sys.exit(f'--day "{given["day"]}" is not a date like 2026-01-31')
    make(a[0], **given)
