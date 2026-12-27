"""finish_deliver.py: finished films into one tidy folder, and a check of that folder from outside.

  finish_deliver.py <film> <lang> [--ending <ending>]     lays the film into WORK/finished/<date>/<lang>/
  finish_deliver.py check [<date> ...]                    opens every delivered film again and says what is missing or broken

For every film (<name> is "name" in films.json; it must not hold a "/"):
  <name> - 4K.mp4                2160x3840, for YouTube (not there when the film was only drawn in 1080)
  <name>.mp4                     1080x1920, for everything else
  <name>.srt                     subtitles, compared with the spoken text (finish_subtitles.py)
  <name> - text for posting.md   titles, descriptions, tags. "Length 0:00" in it becomes the real length
  <name> - cover.jpg             the cover
  delivery.json                  size, pictures and SHA-256 of every file: after an upload you can compare
With --ending the folder is WORK/finished/<date>/<lang>-<ending>/.

The text and the cover are looked for in the story's folder, WORK/days/<date>/<film>/posting/, as <lang>.md and <lang>.jpg
(or "<name> - <lang> - text for posting.md" and "<name> - <lang> - cover.jpg", there or in WORK/days/<date>/posting/;
for an ending first <lang>-<ending>.md and .jpg). When one is missing the film is delivered, and the tool says what is
missing and ends with exit code 1.

"check" does not trust what the tools before it said: it counts the pictures, measures the loudness, decodes every
picture and compares the checksums. One look from outside has found more than all checks inside together.

Nothing is uploaded and nothing is deleted. To send the folder on: your own way, or rclone (https://rclone.org, MIT).
Needs: ffmpeg. Free."""

import datetime
import hashlib
import os
import re

import finish_check
import finish_ending
import finish_lib as lib
import finish_subtitles
import where
from finish_check import value
from finish_lib import FPS, Fault, main

FINISHED = os.path.join(where.WORK, "finished")


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while block := f.read(1 << 22):
            h.update(block)
    return h.hexdigest()


def posting(f, what, end):
    """The text ("md") or the cover ("jpg") of this film and language."""
    day = os.path.dirname(f["story"])
    long = {"md": "text for posting.md", "jpg": "cover.jpg"}[what]
    names = [f"{f['lang']}-{end}.{what}"] if end else []
    names += [f"{f['lang']}.{what}", f"{f['name']} - {f['lang']} - {long}"]
    for folder in (os.path.join(f["story"], "posting"), os.path.join(day, "posting")):
        for name in names if folder.startswith(f["story"]) else names[-1:]:
            if os.path.exists(os.path.join(folder, name)):
                return os.path.join(folder, name)
    return None


def subtitles(f, v, out):
    """Compared with the spoken text; the version with another ending takes its last lines from the ending."""
    if v is f:
        return finish_subtitles.make(f["plan"], finish_subtitles.story_of(f), f["lang"], out)
    whole = os.path.join(v["folder"], "first.srt")
    said = finish_subtitles.make(f["plan"], finish_subtitles.story_of(f), f["lang"], whole)
    os.remove(whole)
    plan, new = lib.read_json(f["plan"]), lib.read_json(v["plan"])
    cut = plan["moments"][-1]["from"]
    story = finish_subtitles.story_of(f)
    film = os.path.join(os.path.dirname(f["data"]), "film.json")
    rules = (
        ((lib.read_json(film).get("captions") or {}).get(f["lang"]) or {}).get("write") or {}
        if os.path.exists(film)
        else {}
    )
    if story:
        first, _ = finish_subtitles.lines_of(plan, finish_subtitles.spoken(lib.read_json(story), f["lang"], rules))
    else:
        first = [(c["from"], min(c["to"], plan["frames"]), c["text"]) for c in plan["cards"]]
    last = [(c["from"], c["to"], c["text"]) for c in new["cards"] if c["from"] >= cut]
    finish_subtitles.write([x for x in first if x[0] < cut - 1] + last, out)
    return said + ", with the other ending"


def deliver(film, lang, ending):
    f = lib.the_film(film, lang)
    if not f["date"]:
        raise Fault(f'the film has no "date" in {where.FILMS}')
    if "/" in f["name"] or "\\" in f["name"]:
        raise Fault(f'"{f["name"]}" cannot be the name of a file: change "name" in {where.FILMS}')
    v = finish_ending.with_ending(f, ending) if ending else f
    if not os.path.exists(v["small"]):
        raise Fault(f"not finished yet: {v['small']}")
    plan, folder, name = lib.read_json(v["plan"]), v["finished"], f["name"]
    for x in (v["big"], v["small"]):
        if os.path.exists(x) and lib.packets(x) != plan["frames"]:
            raise Fault(f"{x} has {lib.packets(x)} pictures, the plan {plan['frames']}: finish the film again")
    os.makedirs(folder, exist_ok=True)
    files, missing = {}, []
    if os.path.exists(v["big"]):
        lib.link(v["big"], os.path.join(folder, f"{name} - 4K.mp4"))
        files[f"{name} - 4K.mp4"] = plan["frames"]
    else:
        missing.append("4K film (drawn in 1080 only)")
    lib.link(v["small"], os.path.join(folder, f"{name}.mp4"))
    files[f"{name}.mp4"] = plan["frames"]
    print(subtitles(f, v, os.path.join(folder, f"{name}.srt")))
    files[f"{name}.srt"] = None
    seconds = plan["frames"] / FPS
    length = f"{int(seconds // 60)}:{int(seconds % 60):02d}"
    text = posting(f, "md", ending)
    if text:
        with open(text, encoding="utf-8") as t:
            new = re.sub(r"(\bLength:? )(about )?\d+:\d\d", lambda m: m[1] + length, t.read())
        with open(os.path.join(folder, f"{name} - text for posting.md"), "w", encoding="utf-8") as t:
            t.write(new)
        files[f"{name} - text for posting.md"] = None
    else:
        missing.append(f"text for posting ({os.path.join(f['story'], 'posting', lang + '.md')})")
    cover = posting(f, "jpg", ending)
    if cover:
        target = os.path.join(folder, f"{name} - cover.jpg")
        with open(cover, "rb") as a, open(target, "wb") as b:
            b.write(a.read())
        files[f"{name} - cover.jpg"] = None
    else:
        missing.append(f"cover ({os.path.join(f['story'], 'posting', lang + '.jpg')})")
    if lib.is_trial(f):
        missing.append("the voice: this film has the trial voice, do not publish it (record --go, begin, finish)")
    book = os.path.join(folder, "delivery.json")
    all_films = lib.read_json(book) if os.path.exists(book) else {}
    looked = os.path.join(f["repair"], "looked-at.json")
    looked = lib.read_json(looked) if os.path.exists(looked) else {"dark": [], "still": []}
    all_films[film] = {
        "name": name,
        "delivered": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "length": length,
        "files": {
            x: {"bytes": os.path.getsize(os.path.join(folder, x)), "sha256": sha256(os.path.join(folder, x))}
            | ({"pictures": n} if n else {})
            for x, n in files.items()
        },
        "silent": not plan.get("voice"),
        **{k + "Ok": x for k, x in looked.items()},
    }
    lib.write_json(book, all_films)
    print(f"{folder}: {len(files)} files, {length}")
    for x in missing:
        print("MISSING: " + x)
    return bool([x for x in missing if not x.startswith("4K")])


def check(dates):
    folders = []
    for d in sorted(os.listdir(FINISHED)) if os.path.isdir(FINISHED) else []:
        if not dates or d in dates:
            folders += [os.path.join(FINISHED, d, x) for x in sorted(os.listdir(os.path.join(FINISHED, d)))]
    if not folders:
        raise Fault(f"nothing is delivered in {FINISHED}" + (f" for {', '.join(dates)}" if dates else ""))
    good = bad = 0
    for folder in folders:
        book = os.path.join(folder, "delivery.json")
        if not os.path.exists(book):
            continue
        known = {"delivery.json"}
        for film, x in lib.read_json(book).items():
            wrong = []
            for name, want in x["files"].items():
                known.add(name)
                path = os.path.join(folder, name)
                if not os.path.exists(path):
                    wrong.append(f"missing: {name}")
                    continue
                if sha256(path) != want["sha256"]:
                    wrong.append(f"not the file that was delivered: {name}")
                if name.endswith(".mp4"):
                    w, h = lib.size(path)
                    large = (2560, 1440) if w > h else (2160, 3840)
                    size = large if name.endswith(" - 4K.mp4") else (1920, 1080) if w > h else (1080, 1920)
                    quiet = []
                    faults = finish_check.check(
                        path, want["pictures"], size, x["darkOk"], x["stillOk"], silent_ok=x["silent"], say=quiet.append
                    )
                    wrong += [f"{name}: {y}" for y in faults]
                elif os.path.getsize(path) < 40:
                    wrong.append(f"nearly empty: {name}")
            for part in ("text for posting.md", "cover.jpg"):
                if f"{x['name']} - {part}" not in x["files"]:
                    wrong.append(f"never delivered: {part}")
            good, bad = good + (not wrong), bad + bool(wrong)
            print(f"{'complete' if not wrong else 'WRONG   '} {os.path.relpath(folder, FINISHED)}: {x['name']}")
            for y in wrong:
                print(f"    {y}")
        more = [x for x in os.listdir(folder) if x not in known]
        if more:
            print(f"not expected in {folder}: {', '.join(more)}")
    print(f"{good} films complete, {bad} not")
    return bad > 0


def tool(argv):
    ending = value(argv, "--ending")
    if argv[0] == "check":
        return check(argv[1:])
    if len(argv) != 2:
        raise Fault("give <film> <lang>, or check [<date>]")
    return deliver(*argv, ending)


if __name__ == "__main__":
    main(tool)
