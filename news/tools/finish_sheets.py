"""finish_sheets.py: a finished film as sheets of pictures, to look at quickly.

  finish_sheets.py <film> <lang> [--step 30]        the whole film, one picture a second
  finish_sheets.py <video.mp4> --out <folder>       the same for any video
  finish_sheets.py <film> <lang> --frames 12,480,481,2250-2260 [--out <file.jpg>]
                                                    exactly these pictures side by side, larger

Under every picture stands its number: with it you find the place in plan.json, and other tools take it.
Makes: out/sheets/<film>-<lang>-1.jpg ... beside the film (8 x 4 pictures a sheet).
Look at EVERY sheet before a film goes out. What to look for: news/RULES.md.

Needs: ffmpeg, Pillow. Free."""

import os

import finish_lib as lib
from finish_check import value
from finish_lib import Fault, main


def sheet(film, frames, out, cols, width):
    Image = lib.package("PIL.Image", "pillow")
    Draw = lib.package("PIL.ImageDraw", "pillow")
    w, h = lib.size(film)
    high = width * h // w
    rows = (len(frames) + cols - 1) // cols
    page = Image.new("RGB", (cols * (width + 4), rows * (high + 20)), (16, 16, 16))
    draw, font = Draw.Draw(page), lib.letters("", 14)
    for i, (n, data) in enumerate(lib.grab(film, frames, width, high)):
        x, y = i % cols * (width + 4), i // cols * (high + 20)
        page.paste(Image.frombytes("RGB", (width, high), data), (x, y))
        draw.text((x + 4, y + high + 2), f"{n}   {n / lib.FPS:.1f} s", fill=(255, 230, 80), font=font)
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    page.save(out, quality=88)
    return out


def whole(film, folder, name, step=30):
    """One picture every `step` pictures: 32 on a sheet."""
    total = lib.packets(film)
    frames = list(range(0, total, step))
    if total - 1 - frames[-1] > 4:
        frames.append(total - 1)
    if os.path.isdir(folder):
        for old in os.listdir(folder):
            if old.startswith(name + "-") and old[len(name) + 1 : -4].isdigit():
                os.remove(os.path.join(folder, old))
    made = []
    for i in range(0, len(frames), 32):
        made.append(sheet(film, frames[i : i + 32], os.path.join(folder, f"{name}-{i // 32 + 1}.jpg"), 8, 200))
    return made


def numbers(text):
    out = []
    for x in text.split(","):
        a, _, b = x.partition("-")
        out += range(int(a), int(b or a) + 1)
    return out


def tool(argv):
    step, out, frames = value(argv, "--step"), value(argv, "--out"), value(argv, "--frames")
    if lib.is_film(argv[0]):
        if len(argv) != 2:
            raise Fault("give the film and the language, or the path of a video")
        f = lib.the_film(*argv)
        film, name, folder = (
            next((x for x in (f["small"], f["big"]) if os.path.exists(x)), None),
            "-".join(argv),
            f["sheets"],
        )
        if not film:
            raise Fault(f"this film is not finished yet: {f['small']}")
    else:
        film, name, folder = (
            argv[0],
            os.path.splitext(os.path.basename(argv[0]))[0],
            out or os.path.dirname(os.path.abspath(argv[0])),
        )
    if frames:
        n = sorted(set(numbers(frames)))
        print(
            sheet(
                film,
                n,
                out if out and out.endswith(".jpg") else os.path.join(folder, f"{name}-frames.jpg"),
                min(7, len(n)),
                300,
            )
        )
        return
    for x in whole(film, out or folder, name, int(step or 30)):
        print(x)


if __name__ == "__main__":
    main(tool)
