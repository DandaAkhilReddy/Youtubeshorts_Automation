"""finish_small.py <film> <lang>: the 1080 copy of a finished 4K film.

Phones, chats and most uploads want 1080x1920. Coding a whole film again takes minutes and its pictures lose a little;
so every PIECE of the film gets its own small copy once, and the small film is joined from them like the large one,
without coding again. After a repair of one piece only that piece is made small again.

Uses:   the pieces of the kit (<kit work>/pieces/<film>-<lang>-uhd/), small ones already made in small/ (a rented
        computer that draws can make them on the way), and the sound of the joined 4K film, copied.
Makes:  WORK/<workshop>/data/<film>/<lang>/out/<film>-<lang>-1080.mp4
When the pieces are gone, the copy is made from the whole 4K film: the same look, only slower.

Needs: ffmpeg, node, news/kit. Free. finish_film.py calls it."""

import os

from finish_lib import Fault, header, join, main, make_small, packets, pieces, read_json, small_of, the_film


def make(f):
    big, out = f["big"], f["small"]
    if not os.path.exists(big):
        raise Fault(f"the 4K film is not joined yet: {big}")
    plan = read_json(f["plan"])
    wide = plan.get("format") == "wide"
    try:
        made = from_pieces(f, wide)
    except Fault as why:
        print(f"not from pieces ({why}); the whole film is made small, that takes longer")
        make_small(big, out, wide, sound=True)
        made = f"1080 copy made from the whole film, {packets(out)} pictures"
    if packets(out) != packets(big):
        raise Fault(f"the 1080 copy has {packets(out)} pictures, the 4K film {packets(big)}")
    print(made)
    return out


def from_pieces(f, wide):
    new, files = 0, []
    listed = pieces(f)
    gone = [p["id"] for p in listed if not p["there"] and not os.path.exists(small_of(p["file"]))]
    if gone:
        raise Fault(f"{len(gone)} of {len(listed)} pieces are not there: {', '.join(gone[:8])}")
    for p in listed:
        small, want = small_of(p["file"]), p["to"] - p["from"]
        if not os.path.exists(small) or packets(small) != want:
            if not p["there"]:
                raise Fault(f"the small piece {p['id']} is not whole and its large one is gone")
            make_small(p["file"], small, wide)
            new += 1
        if packets(small) != want:
            raise Fault(f"piece {p['id']} has {packets(small)} pictures instead of {want}")
        files.append(small)
    kinds = {}
    for x in files:
        kinds.setdefault(header(x), []).append(x)
    if len(kinds) > 1:
        # pieces from a computer with another ffmpeg: the few that differ are made again here
        for x in sorted(kinds.values(), key=len)[:-1]:
            for small in x:
                p = next(p for p in listed if small_of(p["file"]) == small)
                if not p["there"]:
                    raise Fault("the small pieces were coded in different ways")
                make_small(p["file"], small, wide)
                new += 1
    n = join(files, f["small"], f["big"], copy_sound=True)
    # small copies of pieces that no longer belong to this film
    folder = os.path.dirname(files[0])
    for x in os.listdir(folder):
        if os.path.join(folder, x) not in files:
            os.remove(os.path.join(folder, x))
    return f"1080 copy joined from {len(files)} pieces ({new} made small now), {n} pictures, not coded again"


def tool(argv):
    if len(argv) != 2:
        raise Fault("give the film and the language: finish_small.py <film> <lang>")
    print(make(the_film(*argv)))


if __name__ == "__main__":
    main(tool)
