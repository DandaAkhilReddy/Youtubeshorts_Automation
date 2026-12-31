"""order.py: tells a film where the presenter's finished clips begin.

  python3 news/tools/order.py place <orders.json> <workshop>/data/<film>/<lang>/host

Call it after `make.py cut` has laid the presenter's pictures into the film, and after every new cut. <orders.json> is
the order the clips were made from (begin_film.py wrote it: WORK/clips/<set>/<work>.orders.json). It writes the first
picture of every clip ("clip") into host.json. Free.

WHY. A clip begins some pictures before its block (whole.py: the model blinks at the beginning), so the kit has to know
which picture of the clip belongs to which picture of the film. And the kit counts in pictures of the RECORDED voice:
where a finished line was laid into the film, the film's own voice is a few pictures longer or shorter from there on
("moved" in plan.json). Without this sum the lips were up to 6 pictures wrong; with it 30 of 30 clips were right.
An order knows this place itself ("raw", begin_film.py): when a sentence is cut out or a pause gets longer afterwards
(cut_words.py, breathe.py), the numbers of the order no longer belong to the film, but the recorded voice stays as it was.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # also with "python3 -I"
import story as st  # noqa: E402


def raw(plan, frame):
    """A picture of the film -> the same place in the recorded voice (as rawOf in the kit's render/host.mjs)."""
    at = frame
    for x in plan.get("moved") or []:
        if frame >= x["at"] + (frame - at) + x["by"]:
            at -= x["by"]
    return at


def place(orders, host):
    folder = host.rstrip("/")
    for path in (orders, folder + "/host.json", os.path.dirname(folder) + "/plan.json"):
        if not os.path.exists(path):
            sys.exit(
                f"there is no {path} yet: first npm run news -- plan <film>, then npm run news -- lay ... (it cuts the clips out)"
            )
    there = st.read(folder + "/host.json")
    plan = st.read(os.path.dirname(folder) + "/plan.json")
    ordered = {m["id"]: m for m in st.read(orders)["moments"]}
    for k, h in there.items():
        m = ordered.get(k)
        if not m or m.get("line"):
            continue
        if h["frames"] != m["frames"]:
            sys.exit(f"{k}: the clip has {h['frames']} pictures, {m['frames']} were ordered: this is another order")
        h["clip"] = m["raw"] if "raw" in m else raw(plan, m["from"])
    st.write(folder + "/host.json", there)
    return {k: h.get("clip") for k, h in there.items()}


if __name__ == "__main__":
    if len(sys.argv) != 4 or sys.argv[1] != "place":
        sys.exit(__doc__)
    print(place(*sys.argv[2:]))
