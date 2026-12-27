"""finish_lips.py: do the lips in the finished film come with the voice?

  finish_lips.py <film> <lang>
  finish_lips.py <video.mp4> <plan.json> <voice.wav>

In every sentence of the presenter the opening of the mouth is measured in the pictures of the film and compared with the
loudness of the voice, moved by -6 to +6 pictures. "+2" = the lips come two pictures after the voice.
One line for every moment and one for all together. Exit code 1 when all together are more than 2 pictures away, or a
face is not found in a tenth of the pictures where it should be.

How to read it: a single short sentence can miss by chance; the line for all together is the judge. A film where every
moment says the same shift (+3, +3, +3) has a real one: the clips were laid in at the wrong place. The model that makes
the face often gives lips that are 2 pictures (67 ms) too EARLY; that is put right when the clips are cut
(news/presenter), so a finished film should say 0 or 1. And a good number does not prove closed lips at m, b, p: look at
them with finish_mouths.py.

Needs: ffmpeg, numpy, mediapipe (Apache 2.0, https://github.com/google-ai-edge/mediapipe) and its face model, which you
download once (the tool says from where). Free; about as long as the presenter speaks."""

import os
import subprocess

import finish_lib as lib
from finish_lib import FPS, Fault, main

REACH = 6
# a square around the face in a 1080 x 1920 film, for each way the presenter is shown: (size, left, top)
BOX = {None: (520, 280, 960), "split": (620, 230, 1000), "alone": (860, 110, 800)}


def lips(video, plan_file, voice):
    np = lib.package("numpy")
    mp = lib.package("mediapipe")
    from mediapipe.tasks.python import BaseOptions, vision

    model = lib.face_model()
    p = lib.read_json(plan_file)
    if not p["moments"]:
        print("the presenter is not in this film: nothing to compare")
        return 0

    def flat(x):
        return (x - x.mean()) / (x.std() + 1e-6)

    def raw(*args):
        r = subprocess.run(["ffmpeg", "-v", "error", *args, "-"], capture_output=True, stdin=subprocess.DEVNULL)
        if r.returncode:
            raise Fault(r.stderr.decode(errors="replace")[-400:])
        return r.stdout

    sound = np.frombuffer(raw("-i", voice, "-ac", "1", "-ar", "48000", "-f", "s16le"), np.int16).astype(np.float32)
    # loudness of every picture (1600 samples), as an ear hears it, a little smoothed
    loud = np.log1p([np.sqrt((sound[i * 1600 : (i + 1) * 1600] ** 2).mean()) / 200 for i in range(len(sound) // 1600)])
    loud = np.convolve(np.pad(loud, 1, "edge"), [0.25, 0.5, 0.25], "valid")
    k = lib.size(video)[0] / 1080
    total, weight, lost = np.zeros(2 * REACH + 1), 0, 0
    for m in p["moments"]:
        first, n, style = m["from"], m["to"] - m["from"], m.get("style")
        s, x, y = [int(v * k) for v in BOX.get(style, BOX[None])]
        pictures = np.frombuffer(
            raw(
                *("-ss", f"{max(0, first / FPS - 0.001):.5f}", "-i", video, "-frames:v", str(n)),
                *("-vf", f"crop={s}:{s}:{x}:{y},scale=640:640:flags=bicubic", "-f", "rawvideo", "-pix_fmt", "rgb24"),
            ),
            np.uint8,
        ).reshape(-1, 640, 640, 3)
        finder = vision.FaceLandmarker.create_from_options(
            vision.FaceLandmarkerOptions(
                base_options=BaseOptions(model_asset_path=model), running_mode=vision.RunningMode.VIDEO
            )
        )
        mouth, eyes = np.full(n, np.nan), np.full(n, np.nan)
        for i, picture in enumerate(pictures):
            image = mp.Image(image_format=mp.ImageFormat.SRGB, data=picture.copy())
            found = finder.detect_for_video(image, i * 33).face_landmarks
            if found:
                c = np.float32([[q.x, q.y] for q in found[0]])
                between = np.linalg.norm(c[468] - c[473])  # the distance of the pupils: the measure of this face
                mouth[i] = np.linalg.norm(c[13] - c[14]) / between
                eyes[i] = (np.linalg.norm(c[159] - c[145]) + np.linalg.norm(c[386] - c[374])) / 2 / between
        finder.close()
        # where the presenter slides in or out in front of a picture, the first 8 and last 7 pictures are not judged
        head = 0 if first == 0 or style else 8
        tail = 0 if style or m["to"] >= p["frames"] else 7
        good = np.isfinite(mouth)
        good[:head] = False
        if tail:
            good[-tail:] = False
        seen = int(good.sum())
        lost += seen < 0.9 * (n - head - tail)
        at = np.where(good)[0]
        if len(at) < 12:
            print(f"{m['id']:4s} {first / FPS:6.1f} s: a face in only {seen} of {n} pictures")
            continue
        match = []
        for shift in range(-REACH, REACH + 1):
            j = at[(first + at - shift >= 0) & (first + at - shift < len(loud))]
            match.append(float((flat(mouth[j]) * flat(loud[first + j - shift])).mean()))
        match = np.array(match)
        total += match * len(at)
        weight += len(at)
        print(
            f"{m['id']:4s} {first / FPS:6.1f} s {style or 'layer':6s} face in {seen}/{n - head - tail}  "
            f"match {match[REACH]:.2f}, best {match.max():.2f} at {int(match.argmax()) - REACH:+d}  "
            f"widest mouth {np.nanmax(mouth):.2f}  eyes at the start {eyes[head]:.2f} (usual {np.nanmedian(eyes):.2f})",
            flush=True,
        )
    if not weight:
        print("NO FACE FOUND in any moment")
        return 1
    total /= weight
    best = int(total.argmax()) - REACH
    print(
        f"ALL TOGETHER: best {total.max():.2f} at {best:+d} pictures ({best * 1000 / FPS:.0f} ms), at 0: {total[REACH]:.2f}"
    )
    return 1 if lost or abs(best) > 2 else 0


def tool(argv):
    if len(argv) == 2:
        f = lib.the_film(*argv)
        voice = lib.read_json(f["plan"]).get("voice") or "voice.wav"
        video = next((x for x in (f["small"], f["big"]) if os.path.exists(x)), f["small"])
        return lips(video, f["plan"], os.path.join(f["data"], voice))
    if len(argv) != 3:
        raise Fault("give <film> <lang>, or <video.mp4> <plan.json> <voice.wav>")
    return lips(*argv)


if __name__ == "__main__":
    main(tool)
