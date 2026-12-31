"""finish_film.py <film> <lang> [options]: from the film's data to the finished film: drawn, joined, checked, ready to look at.

  --hd         draw in 1080x1920 only (four times fewer points: for a weaker computer, or for a first look). A repair of
               such a film is called with --hd again: without it the whole film is drawn in 4K
  --no-draw    stop when a piece is not drawn yet (when another computer draws them: news/cloud)
  --tabs <n>   how many browser tabs draw at the same time (the kit's own number: 3; each needs about 1 GB of memory in 4K)
  --no-lips    without the measuring of the lips (a drawn presenter: only a real face is found)
  --status     only says what is drawn and what is missing
  --dark-ok 1311-1506, --still-ok 300-420    pictures that are dark, or stand still, on purpose: somebody LOOKED at them.
               May be given several times; it is remembered for this film (repair/looked-at.json) and for its delivery

What happens, in this order; every step is skipped when its result is there already:
  1. plan     the data is planned anew; a problem in it stops everything
  2. draw     first the sound (16 seconds, so that a fault in it is known before the hours of drawing), then only the
              pieces that changed or are missing, then all is joined without coding a picture twice (the kit)
  3. gate     the kit's own check of the joined film: length, colours, loudness, the place of the voice, black, frozen
  4. small    the 1080 copy, from the pieces (finish_small.py)
  5. check    the 1080 copy once more from outside (finish_check.py)
  6. sheets   one picture a second on sheets: LOOK AT ALL OF THEM (finish_sheets.py)
  7. lips     the lips against the voice (finish_lips.py), when mediapipe and its model are there
  8. words    words that must not stand in a picture (finish_read_words.py), when news/config.json has "neverInPictures"

Makes, in WORK/<workshop>/data/<film>/<lang>/:
  out/<film>-<lang>-uhd.mp4   the 4K film      out/<film>-<lang>-1080.mp4   the smaller copy      out/sheets/   the sheets
  repair/                     the plan and the pieces of exactly this film: a later repair begins there (finish_repair.py);
                              seal.json: the sums of the finished films, so that finish_deliver.py takes only what was checked

Why pieces: a film of two minutes in 4K takes a normal computer an hour or more. A wrong word on one label is then one
piece of three seconds, and the rest is only copied. Two films are never joined at the same moment: they wait in turn.

Afterwards: look at the sheets, then finish_watch.py and finish_measure.py for the ten checks, then finish_deliver.py.
Needs: ffmpeg, node, news/kit. Free. Nothing is uploaded anywhere."""

import os
import shutil

import finish_check
import finish_lib as lib
import finish_sheets
import finish_small
import where
from finish_lib import Fault, main


def kit(f, *args):
    lib.need("node")
    return where.kit(f["shop"], *args).returncode


def remember(f, hd):
    """What a repair needs to know about this film as it was joined: its plan and its pieces with their names."""
    joined = f["small"] if hd else f["big"]
    if not os.path.exists(joined):
        return
    listed = lib.pieces(f, hd=hd)
    if sum(p["to"] - p["from"] for p in listed) != lib.packets(joined):
        raise Fault("the plan and the joined film do not have the same length")
    shutil.copyfile(f["plan"], os.path.join(folder(f["repair"]), "plan.json"))
    lib.write_json(os.path.join(f["repair"], "pieces.json"), listed)


def folder(path):
    os.makedirs(path, exist_ok=True)
    return path


def looked_at(f, dark=(), still=()):
    """Places that are dark or still on purpose, the ones of before and the new ones."""
    place = os.path.join(f["repair"], "looked-at.json")
    book = lib.read_json(place) if os.path.exists(place) else {"dark": [], "still": []}
    new = {"dark": [list(x) for x in dark], "still": [list(x) for x in still]}
    if any(x not in book[k] for k in book for x in new[k]):
        book = {k: book[k] + [x for x in new[k] if x not in book[k]] for k in book}
        lib.write_json(place, book)
    return book


def gate(f, size):
    """The kit's check of the joined film. Dark places that somebody looked at are judged by finish_check.py, which knows them."""
    r = where.kit(f["shop"], "verify", f["film"], f["lang"], *size, capture_output=True, text=True)
    print((r.stdout + r.stderr).strip(), flush=True)
    faults = [x for x in r.stdout.split("\n") if x.startswith("FAIL")]
    book = looked_at(f)
    if r.returncode and not faults:
        raise Fault("the gate itself did not work (see above)")
    if [x for x in faults if not (book["dark"] and "black frames" in x) and not (book["still"] and "frozen" in x)]:
        raise Fault("the gate says no (FAIL above)")


def up_to_date(joined, plan, listed):
    """Is the joined film the one of this plan and of these pieces? A new clip of the presenter changes a piece and not the plan:
    then the film is older than what it is made of. When no piece is there at all, they were cleared: the film stands for itself.
    """
    if os.path.getmtime(joined) < os.path.getmtime(plan):
        return False
    there = [p for p in listed if p["there"]]
    newer = [p for p in there if os.path.getmtime(p["file"]) > os.path.getmtime(joined)]
    return not there or len(there) == len(listed) and not newer


def draw(f, hd, no_draw, tabs):
    """The joined film, made by the kit when it is missing or older than the plan."""
    film, lang, out = f["film"], f["lang"], f["small"] if hd else f["big"]
    kits = os.path.join(f["data"], "out", f"{film}-{lang}.mp4") if hd else f["big"]
    size = [] if hd else ["--uhd"]
    if hd and os.path.exists(f["big"]):
        raise Fault(f"there is a 4K film already ({f['big']}): run this without --hd, or delete it first")
    old = os.path.exists(kits)
    if old and up_to_date(kits, f["plan"], lib.pieces(f, hd=hd)):
        print("the film is joined already, plan and pieces have not changed: only the gate")
        return gate(f, size)
    if not hd:
        listed = lib.pieces(f)
        todo = [p for p in listed if not p["there"]]
        if todo:
            pictures = sum(p["to"] - p["from"] for p in todo)
            print(
                f"to draw: {len(todo)} of {len(listed)} pieces, {pictures} pictures: {', '.join(p['id'] for p in todo)}"
            )
            if no_draw:
                raise Fault("--no-draw: not all pieces are there")
            if old and len(todo) == len(listed):
                raise Fault(
                    "this film was finished before and its pieces are gone; everything would be drawn again.\n"
                    f"  npm run news -- repair back {film} {lang}   takes the finished film apart: then only what changed is drawn\n"
                    f"  or delete {kits} to draw all of it"
                )
    lib.wait_for_room()
    print("the sound", flush=True)
    if kit(f, "mix", film, lang, "--check"):
        raise Fault("the sound is not right (see above): nothing was drawn")
    more, start = ["--concurrency", str(tabs)] if tabs else [], os.path.getmtime(kits) if old else 0
    bad = kit(f, "render", film, lang, *size, *more)
    if not os.path.exists(kits) or os.path.getmtime(kits) <= start:
        raise Fault("the film was not joined (see above)")
    if hd:
        lib.link(kits, out)
    if bad:
        gate(f, size)


def tool(argv):
    hd, no_draw = finish_check.flag(argv, "--hd"), finish_check.flag(argv, "--no-draw")
    no_lips, status = finish_check.flag(argv, "--no-lips"), finish_check.flag(argv, "--status")
    tabs = finish_check.value(argv, "--tabs")
    dark, still = finish_check.spans(argv, "--dark-ok"), finish_check.spans(argv, "--still-ok")
    if len(argv) != 2:
        raise Fault("give the film and the language: npm run news -- finish <film> <lang>")
    f = lib.the_film(*argv)
    film, lang = argv
    if not os.path.exists(f["config"]):
        raise Fault(f"the workshop has no {f['config']}")
    book = looked_at(f, dark, still)
    print(f"== plan: {film} {lang}", flush=True)
    if kit(f, "plan", film, lang):
        raise Fault("the plan has problems (see above): put them right first")
    if status:
        return kit(f, "render", film, lang, "--status", *([] if hd else ["--uhd"]))
    os.makedirs(os.path.join(f["data"], "out"), exist_ok=True)
    print("== draw and join", flush=True)
    with lib.turn():
        draw(f, hd, no_draw, tabs)
        plan = lib.read_json(f["plan"])
        if not hd:
            print("== the 1080 copy", flush=True)
            small = f["small"]
            if os.path.exists(small) and os.path.getmtime(small) >= os.path.getmtime(f["big"]):
                print("is there already")
            else:
                finish_small.make(f)
        remember(f, hd)
    print("== check of the 1080 copy", flush=True)
    size = (1920, 1080) if plan.get("format") == "wide" else (1080, 1920)
    silent = not plan.get("voice")
    faults = finish_check.check(f["small"], plan["frames"], size, book["dark"], book["still"], plan["shots"], silent)
    print("== sheets", flush=True)
    sheets = finish_sheets.whole(f["small"], f["sheets"], f"{film}-{lang}")
    print("\n".join(sheets))
    unproven = []
    if plan["moments"] and not no_lips and plan.get("voice"):
        print("== lips", flush=True)
        import finish_lips

        try:
            if lib.only_drawn(f, plan):
                print("a drawn presenter: nothing to measure")
            elif finish_lips.lips(f["small"], f["plan"], os.path.join(f["data"], plan["voice"])):
                faults.append("the lips: look at them with finish_mouths.py")
        except Fault as why:
            unproven.append(f"the lips were not measured: {why}")
    if where.CONFIG.get("neverInPictures"):
        print("== words in the pictures", flush=True)
        import finish_read_words

        try:
            never = where.CONFIG["neverInPictures"]
            hits = finish_read_words.read(f["small"], finish_read_words.pictures_of(plan), never, shots=plan["shots"])
            faults += [f'"{word}" is written in picture {n} ({shot})' for n, shot, _, word in hits]
        except Fault as why:
            unproven.append(f"the pictures were not read: {why}")
    lib.seal(f)
    for x in unproven:
        print("NOT CHECKED: " + x)
    for x in faults:
        print("FAULT: " + x)
    if faults:
        return 1
    print(
        f"READY: {film} {lang}. Look at the sheets, then: npm run news -- watch {film} {lang}, "
        f"npm run news -- deliver {film} {lang}"
    )
    if lib.is_trial(f):
        print("It has the trial voice: a film to look at, not to publish")


if __name__ == "__main__":
    main(tool)
