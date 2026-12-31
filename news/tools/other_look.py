"""other_look.py: a film of the older look (A, wide pieces as cards) goes into another workshop, to be made again in the look of the
whole screen (B, "form": "reel", "upper": 60). Free. The finished film in its old workshop is never touched.

  python3 news/tools/other_look.py <film> <new workshop>

Voice, words, the presenter's paid clips, the real pieces and the maps are copied, so nothing is recorded, made or fetched again.
In film.json every block of the presenter becomes "split", the only style of look B: a layer in front of the map or "alone" with a
big line stood for the same clip. A block under 3.3 seconds is named: it is too short there, let it end at a later marker or take
it out. From now on the film's name stands for the new one ("home" in films.json); the older data stay where they are.
Then you direct: every picture needs its upright cut ("crop"), pieces that are too small need a larger copy ("plan" names them).
"""

import os
import shutil
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # also with "python3 -I"
import story as st  # noqa: E402
import where  # noqa: E402

STAY = ("hostfit", "hostshadow", "out", "sheets", "repair", "endings", "before-*", "__pycache__")
SHORTEST = 99  # pictures


def merge(source, target):
    """File by file: the new workshop may hold a part of it already."""
    n = 0
    for folder, _, files in os.walk(source):
        for name in files:
            a = os.path.join(folder, name)
            b = os.path.join(target, os.path.relpath(a, source))
            if not os.path.exists(b) or os.path.getsize(a) != os.path.getsize(b):
                os.makedirs(os.path.dirname(b), exist_ok=True)
                shutil.copy2(a, b + ".new")
                os.replace(b + ".new", b)
                n += 1
    return n


def go(name, workshop):
    films = where.films()
    old = (films.get(name) or {}).get("home")
    a, b = (os.path.join(where.shop(x or "-"), "data") for x in (old, workshop))
    if not old or not os.path.exists(f"{a}/{name}/film.json"):
        sys.exit(f'there is no film "{name}" in a workshop')
    if old == workshop or not os.path.isdir(b):
        sys.exit(f"<new workshop> has to be another one that is there already: npm run news -- shop {workshop}")
    if os.path.exists(f"{b}/{name}"):
        sys.exit(f"{b}/{name} is there already: nothing was copied")
    film = st.read(f"{a}/{name}/film.json")
    if st.look_of(film) == "B":
        sys.exit(f"{name} is made in the look of the whole screen already")
    # a finished sentence is only linked in the film: its link goes along
    shutil.copytree(f"{a}/{name}", f"{b}/{name}", ignore=shutil.ignore_patterns(*STAY), symlinks=True)
    pieces = sum(
        merge(f"{a}/public/{x}/{name}", f"{b}/public/{x}/{name}")
        for x in (os.listdir(a + "/public") if os.path.isdir(a + "/public") else [])
    )
    maps = merge(a + "/public/maps", b + "/public/maps") if os.path.isdir(a + "/public/maps") else 0
    # the kit makes its list of photographs anew and finds the real pieces by itself; only the maps it cannot see
    mine, theirs = st.read(a + "/photos.json", {}), st.read(b + "/photos.json", {})
    for k, v in (mine.get("plates") or {}).items():
        if v.get("map"):
            theirs.setdefault("plates", {}).setdefault(k, v)
    if theirs:
        st.write(b + "/photos.json", theirs)
    done = where.kit(workshop, "photos", "--build", capture_output=True, text=True)
    if done.returncode:
        print("LOOK: the list of photographs could not be made: " + (done.stdout + done.stderr).strip()[-300:])
    film.update(form="reel", upper=60)  # every picture gets a new cut here anyway
    short = []
    for s in film["scenes"]:
        for m in s.get("moments") or []:
            m["style"] = "split"
            m.pop("big", None)
            m.setdefault("room", (where.CONFIG.get("rooms") or ["desk"])[0])
            for x in st.spoken_languages(film["scenes"]):
                plan = st.read(f"{a}/{name}/{x}/plan.json", {})
                was = next((y for y in plan.get("moments") or [] if y["id"] == m["id"]), None)
                if was and not m.get("line") and was["to"] - was["from"] < SHORTEST:
                    short.append(f'{m["id"]} ({x}, {(was["to"] - was["from"]) / st.FPS:.1f} s)')
    st.write(f"{b}/{name}/film.json", film)
    films[name]["home"] = workshop
    st.write(where.FILMS, films)
    print(
        f"{name}: in {workshop} now, look B; {pieces} files of its pieces, {maps} of maps. The older film stays in {old}"
    )
    if short:
        print("LOOK: too short for look B: " + ", ".join(short))
    print(f"now every picture needs its upright cut: npm run news -- plan {name}")


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1].startswith("-"):
        sys.exit(__doc__)
    go(*sys.argv[1:])
