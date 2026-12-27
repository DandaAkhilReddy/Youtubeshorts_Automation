"""finish_repair.py: a small change in a finished film without drawing the whole film again.

  finish_repair.py what  <film> <lang>              which pieces your change touches (after you changed the film's data)
  finish_repair.py back  <film> <lang>              the finished film is taken apart into its pieces again
  finish_repair.py keep  <film> <lang> <ids|all>    these pieces look the same although their name changed: do not draw them
  finish_repair.py clear <film> <lang>              deletes the pieces (a finished film needs them only for a repair)
  finish_repair.py swap  <film.mp4> <out.mp4> <from>-<to>=<piece.mp4> [...]     any finished video: these stretches are
                         replaced, everything else and the sound is copied and compared bit for bit

A repair, step by step:
  1. change film.json of the film (a label, a crop, another picture)
  2. finish_repair.py what <film> <lang>     says: two pieces, 143 pictures
  3. finish_repair.py back <film> <lang>     only when the pieces are gone (after "clear", or on another computer)
  4. finish_film.py <film> <lang>            draws the two pieces, joins all, checks again. A film that was
                                             drawn with --hd: finish_film.py <film> <lang> --hd

How "back" works: a film was joined by copying, so it can be cut again exactly where the pieces met, also by copying. The
cuts come from repair/pieces.json, which finish_film.py wrote when the film was joined.
"keep" is for a piece whose NAME changed though its picture did not: the kit names a piece after the contents of
everything it is drawn from, so a new version of the kit gives new names. Use it only when you know why the name changed;
a piece that really changed and is kept stays wrong in the film.

Needs: ffmpeg, node, news/kit. Free."""

import json
import os
import re
import shutil

import finish_lib as lib
import where
from finish_lib import Fault, main


def saved(f):
    place = os.path.join(f["repair"], "pieces.json")
    if not os.path.exists(place):
        raise Fault(f"{f['film']} {f['lang']} is not finished yet: npm run news -- finish {f['film']} {f['lang']}")
    return lib.read_json(place)


def in_1080(listed):
    """Was this film drawn with --hd? The folder of its pieces says so."""
    return not listed[0]["folder"].endswith("-uhd")


def touched(old, new, listed):
    """Pieces whose captions, moments, shots or rooms are different between two plans -> {id: [reasons]}, other changes."""

    def key(x):
        return json.dumps(x, sort_keys=True, ensure_ascii=False)

    hit = {}
    for name in ("cards", "moments", "shots"):
        before, after = {key(x) for x in old.get(name) or []}, {key(x) for x in new.get(name) or []}
        for side, other, plan in (("before", after, old), ("now", before, new)):
            for x in plan.get(name) or []:
                if key(x) in other:
                    continue
                for p in listed:
                    if p["to"] > x["from"] and p["from"] < x["to"]:
                        what = x.get("id") or x.get("text") or ""
                        hit.setdefault(p["id"], []).append(f"{side}: {name[:-1]} {what} {x['from']}-{x['to']}")
    # these are on every picture or change where everything lies
    whole = [k for k in ("frames", "gold", "clock") if old.get(k) != new.get(k)]
    sound = [k for k in ("sounds", "rooms", "hushes", "music", "lines") if old.get(k) != new.get(k)]
    return hit, whole, sound


def what(f):
    old = saved(f)
    if where.kit(f["shop"], "plan", f["film"], f["lang"]).returncode:
        raise Fault("the new plan has problems (see above)")
    hd = in_1080(old)
    new = lib.pieces(f, hd=hd)
    hit, whole, sound = touched(lib.read_json(os.path.join(f["repair"], "plan.json")), lib.read_json(f["plan"]), new)
    names = {os.path.basename(p["file"]) for p in old}
    draw = [p for p in new if os.path.basename(p["file"]) not in names]
    for p in draw:
        why = (
            "; ".join(hit.get(p["id"], []))
            or "the plan is the same: a picture, the code or the presenter's clip changed"
        )
        print(f"{p['id']:5s} {p['scene']:12s} {p['from']}-{p['to']} ({p['to'] - p['from']} pictures)  {why[:200]}")
    for k in whole:
        print(f"ALSO DIFFERENT, on every picture: {k}")
    if sound:
        print(f"the sound is mixed again ({', '.join(sound)}): nothing to draw for that")
    print(f"to draw: {len(draw)} of {len(new)} pieces, {sum(p['to'] - p['from'] for p in draw)} pictures")
    there = [p for p in new if p["there"]]
    if len(there) + len(draw) < len(new):
        print(
            f"{len(new) - len(there) - len(draw)} pieces that stay are not on this computer. First: "
            f"npm run news -- repair back {f['film']} {f['lang']}"
        )
    print(f"then: npm run news -- finish {f['film']} {f['lang']}{' --hd' if hd else ''}")


def back(f):
    listed = saved(f)
    name = f["name"]
    cuts, want = [p["from"] - listed[0]["from"] for p in listed[1:]], [p["to"] - p["from"] for p in listed]
    # beside the film's data, else in the folder of finished films
    big = [f["big"], os.path.join(f["finished"], f"{name} - 4K.mp4")]
    small = [f["small"], os.path.join(f["finished"], f"{name}.mp4")]
    folder, hd = listed[0]["folder"], in_1080(listed)
    done = 0
    for kind, places in (("1080", small),) if hd else (("4K", big), ("1080", small)):
        src = next((x for x in places if os.path.exists(x)), None)
        if not src:
            print(f"no {kind} film ({' or '.join(places)})")
            continue
        if lib.packets(src) != sum(want):
            raise Fault(f"{src} has {lib.packets(src)} pictures, the saved list {sum(want)}: it is another version")
        lib.wait_for_room(disk=os.path.getsize(src) // 1_000_000 + 500, memory=500)
        tmp = os.path.join(folder, "back")
        files = lib.split(src, cuts, tmp)
        if [lib.packets(x) for x in files] != want:
            raise Fault(f"{src} was not joined from these pieces")
        for x, p in zip(files, listed):
            piece = os.path.join(folder, os.path.basename(p["file"]))
            target = piece if hd or kind == "4K" else lib.small_of(piece)
            os.makedirs(os.path.dirname(target), exist_ok=True)
            if os.path.exists(target):
                os.remove(x)
            else:
                shutil.move(x, target)
        shutil.rmtree(tmp, ignore_errors=True)
        done += hd or kind == "4K"
        print(f"{kind}: {len(listed)} pieces, {sum(want)} pictures, back in {folder}")
    if not done:
        raise Fault("without the finished film there is nothing to repair with")


def keep(f, ids):
    listed = saved(f)
    old = {(p["id"], p["from"], p["to"]): p for p in listed}
    new = lib.pieces(f, hd=in_1080(listed))
    changed, _, _ = touched(lib.read_json(os.path.join(f["repair"], "plan.json")), lib.read_json(f["plan"]), new)
    unknown = [i for i in ids if i != "all" and i not in [p["id"] for p in new]]
    if unknown:
        raise Fault(f"no such piece: {', '.join(unknown)}")
    kept, draw = [], []
    for p in new:
        if p["there"]:
            continue
        before = old.get((p["id"], p["from"], p["to"]))
        named = p["id"] in ids or ("all" in ids and p["id"] not in changed)
        source = before and os.path.join(before["folder"], os.path.basename(before["file"]))
        if not named or not source or not os.path.exists(source):
            draw.append(p)
            continue
        if p["id"] in changed:
            raise Fault(f"piece {p['id']} is different in the plan ({changed[p['id']][0]}): it has to be drawn")
        lib.link(source, p["file"])
        if os.path.exists(lib.small_of(source)):
            lib.link(lib.small_of(source), lib.small_of(p["file"]))
        kept.append(p["id"])
    print(
        f"kept under their new names: {', '.join(kept) or 'none'}; to draw: {', '.join(p['id'] for p in draw) or 'none'}"
    )


def clear(f):
    listed = saved(f)
    joined, name = (f["small"], f["name"]) if in_1080(listed) else (f["big"], f"{f['name']} - 4K")
    if not any(os.path.exists(x) for x in (joined, os.path.join(f["finished"], f"{name}.mp4"))):
        raise Fault("the finished film is not there: without it the pieces cannot be made again without drawing")
    shutil.rmtree(listed[0]["folder"], ignore_errors=True)
    print(
        f"the pieces of {f['film']} {f['lang']} are gone; npm run news -- repair back {f['film']} {f['lang']} brings them again"
    )


def swap(argv):
    film, out, new = argv[0], argv[1], {}
    for x in argv[2:]:
        m = re.fullmatch(r"(\d+)-(\d+)=(.+)", x)
        if not m:
            raise Fault(f'"{x}" is not <from>-<to>=<piece.mp4>')
        new[(int(m[1]), int(m[2]))] = [m[3]]
    if not new:
        raise Fault("no piece given")
    if os.path.abspath(film) == os.path.abspath(out):
        raise Fault("write to another file: the old film is what you go back to when the new one is wrong")
    n, same = lib.replace_pieces(film, new, out)
    print(f"{out}: {n} pictures, {same} of them taken over bit for bit, {n - same} new, the sound copied")


def tool(argv):
    if argv[0] == "swap" and len(argv) > 3:
        return swap(argv[1:])
    if len(argv) < 3:
        raise Fault("give what | back | keep | clear, the film and the language")
    f = lib.the_film(argv[1], argv[2])
    if argv[0] == "keep":
        if len(argv) < 4:
            raise Fault("name the pieces, or all")
        return keep(f, [i for x in argv[3:] for i in x.split(",")])
    if argv[0] not in ("what", "back", "clear") or len(argv) != 3:
        raise Fault(f'"{" ".join(argv)}" is not understood')
    return {"what": what, "back": back, "clear": clear}[argv[0]](f)


if __name__ == "__main__":
    main(tool)
