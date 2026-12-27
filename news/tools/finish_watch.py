"""finish_watch.py: a finished film for eyes that see pictures only (an agent, or you without sound).

  finish_watch.py <film> <lang>                                 the whole film
  finish_watch.py <film> <lang> --from 12.5 --to 16 [--step 3]  a stretch (seconds), every 3rd picture, larger
  finish_watch.py <video.mp4> <plan.json> <folder> [...]        the same for any film with its plan

The whole film: one picture for every caption (its middle), two for every shot (just after its cut and just before its
end), and the first and last pictures. A sheet with one picture a second misses what goes wrong between: a caption that
covers a face, a shot that shows one wrong picture at its cut. Over every picture stand its number, its time and the words
that are spoken then: so one can judge whether picture and words belong together.

Makes: out/watch/01.jpg ... (6 x 3 pictures) and out/watch/watch.txt (the list), beside the film.
The team of last viewers (news/team) works with these sheets. Needs: ffmpeg, Pillow. Free."""

import os

import finish_lib as lib
from finish_check import value
from finish_lib import FPS, Fault, main


def chosen(plan):
    want = {0, 4, plan["frames"] - 2}
    for c in plan["cards"]:
        want.add((c["from"] + c["to"]) // 2)
    for s in plan["shots"]:
        # ten pictures after a cut every entrance is over; the last five often hold the next thing already
        want |= {s["from"] + min(10, (s["to"] - s["from"]) // 3), max(s["from"], s["to"] - 5)}
    out = []
    for f in sorted(x for x in want if 0 <= x < plan["frames"]):
        if not out or f - out[-1] >= 6:
            out.append(f)
    return out


def watch(video, plan, out, first=None, last=None, step=3):
    Image = lib.package("PIL.Image", "pillow")
    Draw = lib.package("PIL.ImageDraw", "pillow")
    near = first is not None
    if near:
        end = last if last is not None else first + 3
        frames = list(range(int(first * FPS), min(plan["frames"], int(end * FPS) + 1), step))
    else:
        frames = chosen(plan)
    if not frames:
        raise Fault("no picture lies in that stretch")
    words = [
        (m["from"] + w["start"] * FPS, m["from"] + w["end"] * FPS, w["text"])
        for m in plan["moments"]
        for w in m.get("words", [])
    ]

    def said(f):
        card = next((c for c in plan["cards"] if c["from"] <= f < c["to"]), None)
        return card["text"] if card else " ".join(t for a, b, t in words if a - 12 <= f <= b + 12)

    w0, h0 = lib.size(video)
    cols, rows, width = (4, 2, 600) if near else (6, 3, 400)
    high, line = width * h0 // w0, 30
    os.makedirs(out, exist_ok=True)
    for old in os.listdir(out):
        if old.endswith(".jpg"):
            os.remove(os.path.join(out, old))
    page = draw = None
    listed, number = [], 0

    def keep():
        page.save(os.path.join(out, f"{number:02d}.jpg"), quality=88)

    for i, (f, data) in enumerate(lib.grab(video, frames, width, high)):
        k = i % (cols * rows)
        if k == 0:
            if page:
                keep()
            number += 1
            page = Image.new("RGB", (cols * width, rows * (high + line)), (14, 16, 22))
            draw = Draw.Draw(page)
        x, y, text = k % cols * width, k // cols * (high + line), said(f)
        page.paste(Image.frombytes("RGB", (width, high), data), (x, y + line))
        draw.text((x + 6, y + 5), f"{f}  {f / FPS:.2f}s", font=lib.letters("", 17), fill=(245, 214, 60))
        lib.label(draw, (x + 140, y + 3), text[:34], 19, (225, 225, 225))
        listed.append(f"{number:02d}.jpg  {f:5d}  {f / FPS:7.2f}s  {text}")
    keep()
    with open(os.path.join(out, "watch.txt"), "w", encoding="utf-8") as t:
        t.write("\n".join(listed) + "\n")
    print(f"{len(frames)} pictures on {number} sheets in {out} | the film has {plan['frames']} pictures")


def tool(argv):
    first, last, step = value(argv, "--from"), value(argv, "--to"), value(argv, "--step")
    if lib.is_film(argv[0]) and len(argv) == 2:
        f = lib.the_film(*argv)
        video, plan = next((x for x in (f["small"], f["big"]) if os.path.exists(x)), f["small"]), f["plan"]
        out = os.path.join(f["data"], "out", "watch" if first is None else "watch-near")
    elif len(argv) == 3:
        video, plan, out = argv
    else:
        raise Fault("give <film> <lang>, or <video.mp4> <plan.json> <folder>")
    watch(video, lib.read_json(plan), out, first and float(first), last and float(last), int(step or 3))


if __name__ == "__main__":
    main(tool)
