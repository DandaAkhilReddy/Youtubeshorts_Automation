"""outfit_of_day.py: what the presenter wears on a day. Free, it only reads.

  python3 news/tools/outfit_of_day.py [2026-01-31]      this day (usual: today and tomorrow)
  python3 news/tools/outfit_of_day.py --list            the next 16 days

"outfits" in news/config.json is a list. With "first_day" beside it (a date) the first outfit is worn on that day, the
second one on the next, and after the last one it begins again. An outfit whose last clip is not finished in every
language is jumped over: the film would end in other clothes, or the last sentence would have to be made and paid again.
When no outfit is finished yet, the days go through the ones that have a portrait.

WITHOUT "first_day" nothing changes from day to day: the first outfit of the list is the usual one.

new_workshop.py asks here, so a workshop is one day and has one outfit; whole.py asks here what a story will cost.
"--outfit" of these tools always wins. What is missing for an outfit: python3 news/presenter/ending.py ready
"""

import datetime
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # also with "python3 -I"
import story as st  # noqa: E402
import where  # noqa: E402


def faults(outfit, name="thanks"):
    """{language: why the last clip of this outfit is not finished}; empty: it is ready"""
    own = st.lines_folder(outfit)
    made = os.path.isdir(os.path.join(where.PRESENTER, "outfits", outfit))
    found = {x: "no portrait in these clothes" if not made else st.line_fault(own, x, name) for x in st.LANGUAGES}
    return {x: why for x, why in found.items() if why}


def outfit_of(date):
    """The outfit of a day (a date, or its text; anything else: today); None when the settings name none."""
    outfits, first = where.CONFIG.get("outfits") or [], where.CONFIG.get("first_day")
    if not outfits:
        return None
    if not first:
        return outfits[0]
    try:
        begin = datetime.date.fromisoformat(str(first))
    except ValueError:
        sys.exit(f'"first_day" in news/config.json is a date like 2026-01-31, not "{first}"')
    try:
        day = date if isinstance(date, datetime.date) else datetime.date.fromisoformat(str(date))
    except ValueError:
        day = datetime.date.today()
    made = [x for x in outfits if os.path.isdir(os.path.join(where.PRESENTER, "outfits", x))]
    worn = [x for x in made if not faults(x)] or made or outfits
    return worn[(day - begin).days % len(worn)]


def main(args):
    today = datetime.date.today()
    many = 16 if "--list" in args else 2
    args = [x for x in args if x != "--list"]
    if len(args) > 1 or args and args[0].startswith("-"):
        sys.exit(__doc__)
    try:
        days = [datetime.date.fromisoformat(args[0])] if args else [today + datetime.timedelta(n) for n in range(many)]
    except ValueError:
        sys.exit(f'"{args[0]}" is not a date like 2026-01-31')
    for day in days:
        outfit = outfit_of(day)
        lost = faults(outfit) if outfit else {"": 'news/config.json has no "outfits"'}
        said = "; ".join(f"{x} {why}".strip() for x, why in lost.items())
        print(f"{day}  {outfit or '-':16} " + (f"the last clip is not finished: {said}" if lost else "ready"))
    waiting = [x for x in where.CONFIG.get("outfits") or [] if faults(x)]
    if waiting and where.CONFIG.get("first_day"):
        print("jumped over, the last clip is not finished: " + ", ".join(waiting))


if __name__ == "__main__":
    main(sys.argv[1:])
