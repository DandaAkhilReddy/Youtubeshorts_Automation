"""pauses.py: sets the pauses in a recorded voice, without recording anything again. Free.

  python3 news/tools/pauses.py <slug> <lang> [--want '{"question": 20}']

It reads WORK/voices/<slug>/<lang>/ (record.py made it) and writes WORK/voices/<slug>/cut-<lang>/ with voice.wav,
timing.json and script.json. record.py calls it by itself after every recording. A voice that was recorded without its last
sentence gets the finished one behind it again (last_line.py).

WHY. A made voice runs from sentence to sentence without taking a breath, and a film cut on it feels hurried: the
picture needs a moment before the next thought. So before every scene there are about 14 pictures of silence (half a
second), 15 before the last question, 18 before the last sentence; none where the scene before does not end its sentence.
The film begins 7 pictures before the first word (a longer silence loses the viewer) and ends 14 after the last one.

HOW IT STAYS UNHEARD. Silence is only put into the quietest 6 milliseconds between two words, and only when it is quiet
there ("level" below; 32768 is the loudest). The word before fades out over 25 ms, the next one in over 10 ms. Where
two words touch loudly, nothing is added and it says so. Every word and every marker moves with its sound.
"""

import json
import os
import re
import shutil
import sys
import wave

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # also with "python3 -I"
import last_line  # noqa: E402
import story as st  # noqa: E402
import where  # noqa: E402

RATE = st.FPS * st.SPF
QUIET = 1200  # of 32768: above it is speech. 130 would be the room alone, but these voices hardly ever get that quiet
BEFORE, AFTER = 7, 14  # pictures before the first word and after the last
USUAL, SPECIAL = 14, {"whatif": 15, "question": 15, "outro": 18}


def wanted(scenes):
    """scene -> pictures of silence before it"""
    result = {}
    for a, b in zip(scenes, scenes[1:]):
        words = st.MARKER.sub(" ", st.TONE.sub(" ", a["narration"][st.LEAD])).split()
        ends = bool(words) and bool(re.search(r"[.?!।…]$", words[-1].rstrip(st.QUOTES)))
        result[b["id"]] = SPECIAL.get(b["id"], USUAL) if ends else 0
    return result


def set_pauses(sound, timing, ids, want):
    """sound: samples x channels (float), 48,000 a second. timing: the "scenes" of timing.json, changed in place.

    -> (the new sound, [(scene, pictures added)], pictures cut at the start, what was done)
    """
    np = st.need_numpy()
    level = lambda a, b: float(np.abs(sound[max(0, int(a)) : int(b)]).mean()) if b > a else 1e9
    words = [w for s in timing for w in s["words"]]
    start = max(0, int(words[0]["start"] * st.FPS) - BEFORE)
    places, said = [], []
    for n, (name, s) in enumerate(zip(ids, timing)):
        if n == 0 or name not in want:
            continue
        begins, ended = s["words"][0]["start"], timing[n - 1]["words"][-1]["end"]
        have = (begins - ended) * st.FPS
        add = int(round(want[name] - have))
        a, b = int((ended + 0.02) * RATE), int((begins - 0.03) * RATE)
        if b - a <= 400 or level(a, b) >= 130:
            # the words nearly touch, or it is not silent between them: the quietest moment, the fades hide the edge
            a, b = int((ended - 0.03) * RATE), int(begins * RATE) - 1
        at = None
        if b - a > 400:
            loud = np.abs(sound[a:b]).mean(1)
            at = a + int(np.argmin(np.convolve(loud, np.ones(288) / 288, "same")))
        good = at is not None and level(at - 144, at + 144) < QUIET
        said.append(
            f"{name:12s} silence {have:5.1f} pictures, wanted {want[name]}, added {max(0, add) if good else 0}"
            + ("" if good else " (no quiet place there)")
            + (f", level {level(at - 144, at + 144):.0f}" if at is not None else "")
        )
        if good and add > 0:
            places.append((at, add, name))
    out, pos = [], start * st.SPF
    for at, add, _ in places:
        piece = sound[pos:at].copy()
        n = min(1200, len(piece))
        piece[-n:] *= (np.cos(np.linspace(0, np.pi, n)) / 2 + 0.5)[:, None]
        out += [piece, np.zeros((add * st.SPF, sound.shape[1]), np.float32)]
        sound[at : at + 480] *= np.linspace(0, 1, 480)[:, None]
        pos = at
    out.append(sound[pos : int((words[-1]["end"] * st.FPS + AFTER) * st.SPF)])
    new = np.concatenate(out)
    new[:96] *= np.linspace(0, 1, 96)[:, None]
    new[-480:] *= np.linspace(1, 0, 480)[:, None]
    new = new[: len(new) // st.SPF * st.SPF]  # whole pictures

    def moved(seconds):
        return -start / st.FPS + sum(add for at, add, _ in places if at <= seconds * RATE + 1) / st.FPS

    for s in timing:
        s["cueTimes"] = {k: v + moved(v) for k, v in s["cueTimes"].items()}
        # a word moves as a whole: its end goes with its beginning
        s["words"] = [
            {**w, "start": w["start"] + moved(w["start"]), "end": w["end"] + moved(w["start"])} for w in s["words"]
        ]
        s["start"], s["end"] = s["words"][0]["start"], s["words"][-1]["end"]
    return new, [(name, add) for _, add, name in places], start, said


def main(args):
    want = {}
    if "--want" in args:
        i = args.index("--want")
        try:
            want = json.loads(args[i + 1])
        except (IndexError, ValueError):
            sys.exit(__doc__)
        del args[i : i + 2]
    if len(args) != 2:
        sys.exit(__doc__)
    np = st.need_numpy()
    slug, lang = args
    raw = os.path.join(where.VOICES, slug, lang)
    to = os.path.join(where.VOICES, slug, "cut-" + lang)
    if not os.path.exists(os.path.join(raw, "voice.wav")):
        sys.exit(f"there is no recorded voice in {raw}: npm run news -- record <date>/{slug} comes first")
    with wave.open(os.path.join(raw, "voice.wav")) as f:
        if f.getframerate() != RATE or f.getsampwidth() != 2:
            sys.exit(f"{raw}/voice.wav is not 48,000 samples a second with 16 bits")
        channels = f.getnchannels()
        sound = np.frombuffer(f.readframes(f.getnframes()), "<i2").reshape(-1, channels).astype(np.float32).copy()
    timing = st.read(os.path.join(raw, "timing.json"))
    scenes = st.read(os.path.join(raw, "script.json"))["scenes"]
    parts = timing["timing"]["scenes"]
    if len(parts) != len(scenes):
        sys.exit(f"{raw}: timing.json has {len(parts)} scenes, script.json {len(scenes)}")
    ids = [s["id"] for s in scenes]
    new, added, start, said = set_pauses(sound, parts, ids, {**wanted(scenes), **want})
    print("\n".join(said))
    os.makedirs(to, exist_ok=True)
    with wave.open(os.path.join(to, "voice.wav"), "wb") as f:
        f.setnchannels(channels)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes(np.clip(new, -32768, 32767).round().astype("<i2").tobytes())
    frames = len(new) // st.SPF
    timing.update(frames=frames, seconds=len(new) / RATE, edited={"cut_start_frames": start, "added": dict(added)})
    st.write(os.path.join(to, "timing.json"), timing)
    shutil.copy(os.path.join(raw, "script.json"), os.path.join(to, "script.json"))
    words = [w for s in parts for w in s["words"]]
    long = [
        f'{(b["start"] - a["end"]) * st.FPS:.0f} pictures between "{a["text"]}" and "{b["text"]}"'
        for a, b in zip(words, words[1:])
        if b["start"] - a["end"] > 0.65
    ]
    print(
        f"{slug} {lang}: {frames} pictures, {len(new) / RATE:.1f} s, first word at picture {words[0]['start'] * st.FPS:.1f}"
        + (" | long pauses, listen there: " + "; ".join(long) if long else "")
    )
    if ids[-1] != "outro":
        folder = st.folder(slug)
        if st.read(os.path.join(folder, "story.json"))["scenes"][-1]["id"] == "outro":
            last_line.take(slug, lang, folder)


if __name__ == "__main__":
    main(sys.argv[1:])
