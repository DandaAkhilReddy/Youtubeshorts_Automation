"""finish_cover_faces.py <out folder> <folder of cut-out pictures> [<folder> ...] [--many 8]: faces for the covers, taken
from the presenter's own pictures.

Why not a picture model: a face that a model paints for a cover looks like somebody's cousin, and the people who know you
see it at once. The films hold hundreds of good pictures of you already, cut out, in the clothes of the day. This tool
finds the liveliest ones; nothing is painted, they are only made larger and a little sharper.

A folder is one sentence of the presenter: pictures with a transparent background (.webp or .png), in their order; for
example WORK/<workshop>/data/<film>/<lang>/host/S1 or the finished lines in WORK/presenter/<you>/.
In the usual look the pictures of a film are made smaller at once (kit host --slim) and the lower body is gone: on a cover a
straight edge would be seen. The tool says so; take the finished lines of the outfit then, they are always whole.
Chosen: eyes open, no blink, a lively mouth (open or smiling), brows up, no bared teeth; at most two of one folder,
because twelve pictures later the face is still the same.

Makes: <out>/face-1.png ... (1.7 times larger, transparent), <out>/faces.jpg (all with their numbers, to choose from) and
<out>/faces.json (which picture each one was). LOOK at faces.jpg: the numbers like a face that is just about to blink.

Needs: numpy, Pillow, mediapipe (Apache 2.0) and its face model, which you download once. Free, 10 seconds a folder."""

import glob
import os

import finish_lib as lib
from finish_check import value
from finish_lib import Fault, main


def worth(s):
    """How good a face is for a cover, from MediaPipe's 52 measures of a face (0 to 1 each)."""

    def mean(*names):
        return sum(s[n] for n in names) / len(names)

    blink = mean("eyeBlinkLeft", "eyeBlinkRight")
    if blink > 0.3:
        return None
    return (
        1.5 * (1 - 2 * blink)
        + 0.8 * min(s["jawOpen"], 0.4) / 0.4
        + mean("mouthSmileLeft", "mouthSmileRight")
        + 0.5 * mean("browOuterUpLeft", "browOuterUpRight")
        + mean("eyeWideLeft", "eyeWideRight")
        - 0.7 * mean("mouthUpperUpLeft", "mouthUpperUpRight")
        - 0.5 * mean("eyeSquintLeft", "eyeSquintRight")
        - 0.5 * s["browInnerUp"]
    )


def tool(argv):
    many = int(value(argv, "--many") or 8)
    if len(argv) < 2:
        raise Fault("give the folder for the faces and at least one folder of cut-out pictures")
    out, folders = argv[0], argv[1:]
    np = lib.package("numpy")
    Image = lib.package("PIL.Image", "pillow")
    Draw = lib.package("PIL.ImageDraw", "pillow")
    Filter = lib.package("PIL.ImageFilter", "pillow")
    mp = lib.package("mediapipe")
    from mediapipe.tasks.python import BaseOptions, vision

    finder = vision.FaceLandmarker.create_from_options(
        vision.FaceLandmarkerOptions(
            base_options=BaseOptions(model_asset_path=lib.face_model()),
            num_faces=1,
            output_face_blendshapes=True,
            running_mode=vision.RunningMode.IMAGE,
        )
    )

    def on(image, colour):
        page = Image.new("RGB", image.size, colour)
        page.paste(image, (0, 0), image)
        return page

    best = []
    for folder in folders:
        files = sorted(x for x in glob.glob(os.path.join(folder, "*")) if x.lower().endswith((".webp", ".png")))
        if not files:
            raise Fault(f"no pictures (.webp, .png) in {folder}")
        with Image.open(files[0]) as one:
            if one.height < one.width:
                print(
                    f"LOOK: {folder}: the lower body is cut away ({one.width} x {one.height}): take a finished line of the outfit"
                )
        judged = []
        # the first and last pictures of a sentence are left out: there the model still settles, and often blinks
        for i in range(4, len(files) - 4, 2):
            image = Image.open(files[i]).convert("RGBA")
            image = image.resize((492, round(492 * image.height / image.width)))
            data = np.array(on(image, (128, 128, 128)))
            found = finder.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=data)).face_blendshapes
            v = worth({c.category_name: c.score for c in found[0]}) if found else None
            if v is not None:
                judged.append((v, i, files[i]))
        mine = []
        for v, i, name in sorted(judged, reverse=True):
            if all(abs(i - k) > 12 for k in mine):
                mine.append(i)
                best.append((v, name))
            if len(mine) == 2:
                break
    finder.close()
    if not best:
        raise Fault("no good face in these folders (no face found, or the eyes are closed everywhere)")
    best = sorted(best, reverse=True)[:many]
    os.makedirs(out, exist_ok=True)
    w, h = 328, 353
    page = Image.new("RGB", (4 * (w + 2), (len(best) + 3) // 4 * (h + 3)), "white")
    draw, listed = Draw.Draw(page), []
    for i, (v, name) in enumerate(best):
        image = Image.open(name).convert("RGBA")
        large = image.resize((int(image.width * 1.7), int(image.height * 1.7)), Image.LANCZOS)
        face = large.convert("RGB").filter(Filter.UnsharpMask(1.6, 70, 2))
        face.putalpha(large.getchannel("A"))
        face.save(os.path.join(out, f"face-{i + 1}.png"))
        x, y = i % 4 * (w + 2), i // 4 * (h + 3)
        shown = on(image, (255, 214, 10))
        shown.thumbnail((w, h), Image.LANCZOS)
        page.paste(shown, (x, y))
        draw.text((x + 8, y + 6), str(i + 1), fill="black", font=lib.letters("", 24))
        listed.append({"n": i + 1, "value": round(v, 2), "frame": name})
    page.save(os.path.join(out, "faces.jpg"), quality=90)
    lib.write_json(os.path.join(out, "faces.json"), listed)
    print(f"{len(best)} faces in {out}: look at faces.jpg")


if __name__ == "__main__":
    main(tool)
