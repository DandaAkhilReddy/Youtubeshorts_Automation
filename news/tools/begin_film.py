"""begin_film.py: from the recorded voice to a film that can be directed. Free: it writes files and orders.

  python3 news/tools/begin_film.py <workshop> <date/slug | slug> [--outfit blazer] [--short name] [--set 2026-01-31]
                                   [--clock "Sat 31 Jan 10:14"] [--share 40] [--look A] [--breath 24] [--faces <file>]
                                   [--anyway]

What it does, for every language that is written:
  1. film.json   the story in the kit's form, still without pictures (the director writes the "shots")
  2. words.json  every word with the picture at which it is really heard; a finished last line is laid into the voice. Then
                 the voice gets longer pauses after its sentences (breathe.py): the viewer needs time to look
  3. the blocks  whole.py chooses when the presenter is on the screen, the same blocks in every language
  4. the ending  the finished cards with your accounts over the last sentence (last_line.py)
  5. the orders  WORK/clips/<set>/<short><lang>/: what the graphics card has to make (news/presenter/make.py new)

--short  the name of the work, small letters and digits, at most 9; every film of a set needs another one
--outfit the clothes (news/presenter, "outfits"); usual: those of the workshop, because its last sentence is spoken in them
--set    one folder for all clips that are made together (usual: the date of the story)
--clock  the time that drawn telephones and screens show (usual: the date of the story, 10:14)
--look   B, the usual one: the pictures fill the whole screen, and the upper 60 percent of it above the presenter ("form": "reel",
         "upper": 60). A: the look of before, wide pieces as cards (see whole.py; "look" in news/config.json changes the usual
         one). It can still be changed later with the same command, as long as no shot is directed: a film never changes its
         look after that. Blocks and clips are the same in both
--breath how many pictures the pause after a sentence gets (24 = 0.8 seconds, usual in look B). 0: as it was recorded, usual in look A

WHEN A LIMIT CANNOT BE KEPT (a line "LOOK:") no clip is ordered (exit code 3): change a wish in faces.json or a marker
in story.json, in every language, and give the same command again. --anyway orders the blocks as they are. Markers never
change the voice, so nothing is recorded again; a changed WORD does.
Called again it changes nothing once clips are ordered: other blocks would be clips paid twice. Only an order that is
missing is made.

THE FIRST CLIP begins 12 pictures before the film does ("from": -12), because the model blinks in its first pictures and
they must not be seen. make.py puts silence there.
WITHOUT A PORTRAIT OF YOURS everything but the orders is made; the same command makes them later, also when the film has its
shots by then.

WITH THE TRIAL VOICE (record.py --pretend) everything but the orders is made: a clip follows its voice, so one that is ordered
for a murmur would be paid for nothing. When the real voice is there, the same command once more takes its times and chooses
the blocks anew. Your shots stay, and a block that stays between the same two markers keeps what you gave it. Until then a
film with a trial voice may be begun again as often as you like. <workshop>/data/<film>/pretend.json says that it has one.

MUSIC. A quiet bed is laid under every new film: "news", and "soft" for the last sentence. Change or delete "music" in film.json.

Needs record.py first, Node, the packages of the repository, and Python with numpy
and scipy: npm run news -- setup.
"""

import datetime
import os
import re
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # also with "python3 -I"
import breathe  # noqa: E402
import last_line  # noqa: E402
import order as clips  # noqa: E402
import story as st  # noqa: E402
import where  # noqa: E402
import whole  # noqa: E402

MAKE = os.path.join(where.NEWS, "presenter", "make.py")


def kit(workshop, *args, tail=3):
    done = where.kit(workshop, *args, capture_output=True, text=True)
    lines = (done.stdout + done.stderr).strip().split("\n")
    print("\n".join("  " + x[:300] for x in lines[-tail:]), flush=True)
    if done.returncode:
        sys.exit(f"the kit stopped: kit.mjs {' '.join(args)}\n" + "\n".join(lines[-12:]))


def order(film_folder, works, short, lang, outfit):
    """The order of one language: <works>/<short><lang>/job.json, by news/presenter/make.py. -> made or there"""
    work = os.path.join(works, short + lang)
    if os.path.exists(os.path.join(work, "job.json")):
        print(f"  {short}{lang}: ordered already")
        return True
    if not os.path.exists(os.path.join(where.PRESENTER, "portrait.png")):
        print(
            f"  {short}{lang}: no clip is ordered, you have no presenter of your own yet (news/presenter/README.md).\n"
            "    The film can be directed: a grey figure stands there. Later give this command again, or let a drawn\n"
            f"    figure speak: npm run news -- figure {os.path.basename(film_folder)} {lang}"
        )
        return True
    os.makedirs(works, exist_ok=True)
    moments = st.read(os.path.join(film_folder, lang, "early-moments.json"))["moments"]
    voice, orders = os.path.join(film_folder, lang, "voice.wav"), work + ".orders.json"
    # its place in the recorded voice: that one never changes, whatever is laid in or cut out later
    words = st.read(os.path.join(film_folder, lang, "words.json"))
    # counted from the block's first picture: a clip begins whole.HIDE before it, often inside a pause that was laid in, and
    # such a place does not exist in the recorded voice
    moments = [{**m, "raw": clips.raw(words, m["from"] + whole.HIDE) - whole.HIDE} for m in moments]
    st.write(orders, {"moments": moments})
    if not os.path.exists(MAKE):
        print(f"  {work}.orders.json is written, but {MAKE} is missing: no work folder was made")
        return False
    more = ["--outfit", outfit] if outfit else []
    done = subprocess.run(
        [where.python(), MAKE, "new", short + lang, voice, orders, work, *more], capture_output=True, text=True
    )
    text = (done.stdout + done.stderr).strip().split("\n")
    print(f"  {short}{lang}: " + "\n    ".join(x[:300] for x in text[-3:]))
    return not done.returncode


def main(args):
    def option(name, usual=None):
        if name not in args:
            return usual
        i = args.index(name)
        if i + 1 >= len(args):
            sys.exit(__doc__)
        value = args[i + 1]
        del args[i : i + 2]
        return value

    look, faces, breath = option("--look"), option("--faces"), option("--breath")
    share, clock = float(option("--share", 40)), option("--clock")
    outfit = option("--outfit")
    short, group = option("--short"), option("--set")
    anyway = "--anyway" in args
    args = [x for x in args if x != "--anyway"]
    if len(args) != 2 or look not in (None, "A", "B"):
        sys.exit(__doc__)
    st.need_numpy()
    workshop, folder = args[0], st.folder(args[1])
    slug, date = os.path.basename(folder), os.path.basename(os.path.dirname(folder))
    short = short or re.sub(r"[^a-z0-9]", "", slug)[:9]
    if not re.fullmatch(r"[a-z0-9]{1,9}", short):
        sys.exit(f'--short "{short}": small letters and digits, at most 9')
    works = os.path.join(where.CLIPS, group or date)
    if not os.path.exists(os.path.join(where.shop(workshop), "kit.local.json")):
        sys.exit(f'there is no workshop "{workshop}" yet: npm run news -- shop {workshop}')
    lines = st.read(os.path.join(where.shop(workshop), "kit.local.json")).get("lines")
    dressed = st.outfit_of(lines)  # None: the portrait the presenter began with
    outfit = outfit or dressed
    if outfit != dressed and lines and os.path.isdir(lines):
        print(
            f"LOOK: the last sentences of {workshop} are spoken in {dressed or 'the clothes of the portrait'}, not in {outfit}"
        )
    story = st.read(os.path.join(folder, "story.json"))
    langs = st.spoken_languages(story["scenes"])
    takes = {x: os.path.join(where.VOICES, slug, "cut-" + x) for x in langs}
    gone = [x for x in langs if not os.path.exists(os.path.join(takes[x], "voice.wav"))]
    name = f"{date}/{slug}"
    if not langs:
        sys.exit(f"{slug}: story.json is in no language of news/config.json complete: every scene has to be written")
    if gone:
        sys.exit(
            f"{slug}: no voice yet in {', '.join(gone)}. First: npm run news -- record {name}\n"
            f"No account yet? npm run news -- record {name} --pretend   makes a trial voice, free: the whole film can be "
            "tried with it"
        )
    changed = [x for x in langs if whole_text(story, x) != whole_text(st.read(takes[x] + "/script.json"), x)]
    if changed:
        sys.exit(
            f"{slug}: the words of story.json are not the recorded ones any more ({', '.join(changed)}): "
            f"npm run news -- record {name}"
        )

    film_folder = os.path.join(where.shop(workshop), "data", slug)
    film_file = os.path.join(film_folder, "film.json")
    if not os.path.exists(film_file):
        kit(workshop, "new", slug, "--script", os.path.join(folder, "story.json"))
        fresh = st.read(film_file)
        st.write(film_file, {**fresh, "music": fresh.get("music") or usual_music()})
    film = st.read(film_file)
    directed = st.directed(film)
    # nothing is paid for a film with a trial voice: it may be begun again, also with its shots
    trial, note = [x for x in langs if st.read(takes[x] + "/timing.json").get("pretend")], film_folder + "/pretend.json"
    was_trial = os.path.exists(note)
    ordered = [x for x in langs if os.path.exists(os.path.join(works, short + x, "job.json"))]
    if ordered:
        # ordered already: only the look may change, and only an order that is missing is made
        if look and st.look_of(film) != look:
            if directed:
                sys.exit(f"{slug}: the film is being directed in the other look: nothing was changed")
            st.give_look(film, look)
            st.write(film_file, film)
            print(f"{slug}: from now on look {look}; blocks and clips stay")
        print(f"{slug}: clips are ordered already, the blocks stay as they are")
        return 0 if all([order(film_folder, works, short, x, outfit) for x in langs]) else 1
    if directed and not was_trial and not trial:
        # directed before there was a portrait: the blocks stand, only the orders are missing
        if all(os.path.exists(os.path.join(film_folder, x, "early-moments.json")) for x in langs):
            print(f"{slug}: the film has shots already, the blocks stay as they are")
            return 0 if all([order(film_folder, works, short, x, outfit) for x in langs]) else 1
        sys.exit(f"{slug}: the film has shots already: nothing was changed")

    known = {s["id"]: s["narration"] for s in story["scenes"]}
    if [s["id"] for s in film["scenes"]] != list(known):
        sys.exit(
            f"{slug}: film.json has other scenes than story.json: delete {film_file} (it has no shots) and call again"
        )
    # the director may have set more markers in film.json: as long as the words are the same, those narrations stay
    if not directed or any(whole_text(film, x) != whole_text(story, x) for x in langs):
        for s in film["scenes"]:
            s["narration"] = {x: known[s["id"]][x] for x in langs}
    film.update(format="news", clock=clock or usual_clock(date))
    if story.get("ending"):
        film["ending"] = story["ending"]
    spelled = st.read(os.path.join(folder, "write.json"), {})
    for x in langs:
        film.setdefault("captions", {}).setdefault(x, {}).setdefault("write", {}).update(spelled.get(x, {}))
    # the last sentence: its finished line is laid into the words, so it has to stand here before the words are made
    finished = whole.finished_lines(film, langs, lines)
    names = st.ending_line(film)
    before = {(m["from"], m["to"]): m for s in film["scenes"] for m in s.get("moments") or []}
    for s in film["scenes"]:
        s["moments"] = []
    for x in langs:
        if not finished[x]:
            print(
                f'{slug} {x}: the last sentence "{names[x]}" is {st.line_fault(lines, x, names[x])}: it gets a clip of its own'
            )
    if any(finished.values()):
        line = {x: names[x] for x in langs if finished[x]}
        last = {"id": "S99", "from": st.ending_marker(film["scenes"]), "to": "@end", "style": "split", "line": line}
        film["scenes"][-1]["moments"] = [last]
    st.write(film_file, film)
    st.write(note, trial) if trial else None
    print(f"{slug}: the words, from the sound", flush=True)
    for x in langs:
        kit(workshop, "words", slug, x, "--take", takes[x])
    faces = faces or os.path.join(folder, "faces.json")
    look = st.look_of(film) if directed else look or st.usual_look()
    # before the blocks are chosen: their clips are ordered for these pauses
    pause = int(breath) if breath is not None else breathe.TO if look == "B" else 0
    if pause:
        print(f"{slug}: longer pauses after the sentences")
        print("\n".join("  " + x[:300] for x in breathe.film(film_folder, langs, pause)), flush=True)
    right = whole.choose_film(workshop, slug, share, look, faces if os.path.exists(faces) else None, directed)
    if directed:
        keep_directed(film_file, before)
    film = st.read(film_file)
    if last_line.put_cards(film):
        st.write(film_file, film)
    if not right and not anyway and not trial:  # with a trial voice nothing is ordered, so nothing is lost
        print(
            f"NO CLIP WAS ORDERED: change a wish in {folder}/faces.json or a marker in story.json (every language) and "
            "give the same command again; --anyway orders the blocks as they are"
        )
        return 3
    if was_trial and not trial:
        os.remove(note)
        print(
            f"{slug} has its real voice now. Your shots stayed; the cuts have moved: npm run news -- plan {slug}\n"
            f"A drawn presenter has to be drawn once more: npm run news -- figure {slug} <language>"
        )
    films = where.films()
    if slug in films:
        films[slug]["home"] = workshop
        st.write(where.FILMS, films)
    if trial:
        print(
            f"{slug}: a trial voice ({', '.join(trial)}), so no clip is ordered. Try the film: write the shots into\n"
            f"  {film_file}\n"
            f"then npm run news -- plan {slug}, and npm run news -- figure {slug} {langs[0]} draws a presenter. "
            f"After the real recording\n(npm run news -- record {name} --go) give this command again"
        )
        return 0
    print(f"{slug}: the orders for the graphics card, in {works}")
    if not all([order(film_folder, works, short, x, outfit) for x in langs]):
        return 1
    print(
        f"{slug} is ready: the shots go into {film_file}, then npm run news -- plan {slug}. The clips can be made at the "
        "same time: npm run news -- order ..."
    )
    return 0


def usual_music():
    """A quiet bed for a film that has none: far under the voice, softer from the last sentence on."""
    return {
        "bpm": 100,
        "level": -20,
        "parts": [
            {"from": "@start", "to": "outro.@start", "mood": "news", "leave": "ring"},
            {"from": "outro.@start", "to": "@end", "mood": "soft", "leave": "ring"},
        ],
    }


def keep_directed(film_file, before):
    """Blocks were chosen anew for a film with shots: one between the same markers as before keeps its style, room, big line."""
    film = st.read(film_file)
    for s in film["scenes"]:
        s["moments"] = [
            {
                **before.get((m["from"], m["to"]), {}),
                **{k: v for k, v in m.items() if k in OWN or (m["from"], m["to"]) not in before},
            }
            for m in s["moments"]
        ]
    st.write(film_file, film)


# of a block these belong to the choice, everything else to the director
OWN = ("id", "from", "to", "line")


def whole_text(story, lang):
    """The spoken words alone: a marker may change after the recording, a word may not."""
    text = " ".join(s["narration"].get(lang, "") for s in story["scenes"])
    return " ".join(st.MARKER.sub("", st.TONE.sub(" ", text)).split())


def usual_clock(date):
    try:
        return f"{datetime.date.fromisoformat(date):%a %-d %b} 10:14"
    except ValueError:
        return "10:14"


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
