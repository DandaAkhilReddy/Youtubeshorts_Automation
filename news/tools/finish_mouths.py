"""finish_mouths.py: every picture of one moment of the presenter, the mouth large, with the word spoken then.

  finish_mouths.py <film> <lang> <moment> [--box w,h,x,y] [--out <file.jpg>]
  finish_mouths.py <video.mp4> <plan.json> <moment> --out <file.jpg> [--box w,h,x,y] [--begins <picture>]

<moment> is an id from the plan: M0, M4 ... (sentences where the presenter is on the screen).
--begins   for a single drawn piece: the picture of the film with which this file begins
--box      width, height, left, top of the mouth in a 1080 film, when the usual place does not fit your presenter

What to look for: at every m, b and p the lips have to be CLOSED for at least two pictures; at "oh" and "ah" they are
wide; when nobody speaks they rest. Judge with your eyes on this sheet: a number (finish_lips.py) sees a shift of the
whole sentence, it does not see one open m.
Why every picture: a closed mouth lasts 60 to 100 ms, two or three pictures. A look at every tenth picture misses it.

Makes: out/mouths/<moment>.jpg beside the film, twelve pictures in a row. Needs: ffmpeg, Pillow. Free."""

import os

import finish_lib as lib
from finish_check import value
from finish_lib import FPS, Fault, main

# where the mouth is in a 1080 x 1920 film, for each way the presenter is shown: (width, height, left, top)
BOX = {"alone": (420, 360, 330, 820), "split": (290, 250, 400, 1290)}
LAYER = (420, 360, 330, 1170)


def tool(argv):
    out, box, begins = value(argv, "--out"), value(argv, "--box"), int(value(argv, "--begins") or 0)
    if len(argv) != 3:
        raise Fault("give <film> <lang> <moment>, or <video.mp4> <plan.json> <moment>")
    if lib.is_film(argv[0]):
        f = lib.the_film(argv[0], argv[1])
        video, plan = next((x for x in (f["small"], f["big"]) if os.path.exists(x)), f["small"]), f["plan"]
        out = out or os.path.join(f["data"], "out", "mouths", argv[2] + ".jpg")
    else:
        video, plan = argv[:2]
        out = out or f"{argv[2]}.jpg"
    Image = lib.package("PIL.Image", "pillow")
    Draw = lib.package("PIL.ImageDraw", "pillow")
    p = lib.read_json(plan)
    m = next((x for x in p["moments"] if x["id"] == argv[2]), None)
    if not m:
        raise Fault(f'no moment "{argv[2]}": {", ".join(x["id"] for x in p["moments"])}')
    k = lib.size(video)[0] / 1080
    w, h, x, y = [int(v * k) for v in (map(int, box.split(",")) if box else BOX.get(m.get("style"), LAYER))]
    W, H, cols, a, n = 200, round(200 * h / w / 2) * 2, 12, m["from"], m["to"] - m["from"]
    page = Image.new("RGB", (cols * W, (n + cols - 1) // cols * (H + 24)), (20, 20, 20))
    draw = Draw.Draw(page)
    frames = range(a - begins, a - begins + n)
    for i, (_, data) in enumerate(lib.grab(video, frames, W, H, f"crop={w}:{h}:{x}:{y}")):
        X, Y = i % cols * W, i // cols * (H + 24)
        page.paste(Image.frombytes("RGB", (W, H), data), (X, Y + 22))
        word = " ".join(z["text"] for z in m.get("words", []) if z["start"] - 0.01 <= i / FPS < z["end"])
        draw.text((X + 4, Y + 3), str(a + i), fill=(255, 230, 80), font=lib.letters("", 14))
        lib.label(draw, (X + 48, Y + 2), word, 15, (255, 230, 80))
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    page.save(out, quality=88)
    print(f"{out}: {n} pictures | {m.get('says', '')[:140]}")


if __name__ == "__main__":
    main(tool)
