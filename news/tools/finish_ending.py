"""finish_ending.py <film> <lang> --ending <film with the ending> [--end-lang <lang>]: the same film with another end.

Everything before the last sentence stays as it is, bit for bit; only the last piece is another one. For what: the same
film for a second account ("follow me on ..." instead of "subscribe to ..."), for a partner, for another season.
The ending is made ONCE, like any short film: a workshop, data/<ending>/film.json, its voice, drawn with
"render <ending> <lang> --uhd". It can then stand behind every film. (Make one for every outfit of the presenter: at the
seam the clothes must not change.)

What happens:
  1. the seam is where the last moment of the presenter begins; nothing may be spoken or seen across it
  2. a plan and a voice for the new film: the old one up to the seam, then the ending's
  3. the sound is mixed ANEW by the kit from these two: music that lay under the old end rings out before the new one.
     Only cutting two finished sounds together is heard as a click, and the loudness jumps
  4. the 4K film and the 1080 copy are joined from the old pieces and the new last one, and compared: every picture that
     should be the same IS the same
  5. checked from outside like every film

Makes, beside the film: out/<film>-<lang>+<ending>-uhd.mp4, -1080.mp4, endings/<ending>/ (plan, voice, sound).
Then: finish_deliver.py <film> <lang> --ending <ending>; the first version stays where it is.

  finish_ending.py seam <film> <lang> --ending <ending>     only a strip of pictures around the seam, to look at. Do look!

Needs: ffmpeg, node, news/kit, numpy and scipy for the sound. Free."""

import math
import os
import wave

import finish_check
import finish_lib as lib
import finish_sheets
import where
from finish_check import value
from finish_lib import FPS, Fault, main

SAMPLES = 48000 // FPS  # of one picture
TIMES = ("from", "to", "frame", "until", "zero")  # fields of a plan that count pictures from the beginning of the film


def with_ending(f, ending):
    """The places of the version with this ending."""
    base = os.path.join(f["data"], "out", f"{f['film']}-{f['lang']}+{ending}")
    folder = os.path.join(f["data"], "endings", ending)
    return {
        **f,
        "ending": ending,
        "folder": folder,
        "plan": os.path.join(folder, "plan.json"),
        "big": base + "-uhd.mp4",
        "small": base + "-1080.mp4",
        "finished": f["finished"] + "-" + ending,
    }


def moved(x, by):
    """A part of the ending's plan, moved to its place in the film. Only the plan's own times move: what an author wrote on
    a screen ("from": "Anna") is no time."""
    out = {k: v + by if k in TIMES and isinstance(v, (int, float)) else v for k, v in x.items()}
    for k in ("acts", "tokens"):
        if isinstance(out.get(k), list):
            out[k] = [moved(y, by) if isinstance(y, dict) else y for y in out[k]]
    if isinstance(out.get("big"), dict) and "rows" in out["big"]:
        big = moved(out["big"], by)
        big["rows"] = [[moved(w, by) for w in row] for row in big["rows"]]
        if isinstance(big.get("hit"), (int, float)):
            big["hit"] += by
        out["big"] = big
    return out


def seam(p, words):
    """Where the last sentence begins: (picture, picture at which its voice begins)."""
    if not p["moments"]:
        raise Fault("the presenter is not in this film: there is no last sentence to take away")
    last = p["moments"][-1]
    cut = last["from"]
    line = next((x for x in reversed(words.get("lines") or []) if x.get("moment") == last["id"]), None)
    at = line["at"] if line else cut
    across = [s["id"] for s in p["shots"] if s["from"] < cut < s["to"]] + [
        c["text"] for c in p["cards"] if c["from"] < cut < c["to"]
    ]
    if across:
        raise Fault(f"something is seen across the seam at picture {cut}: {across}")
    if last["to"] != p["frames"]:
        raise Fault("after the presenter's last sentence something else follows: this film has no ending of its own")
    spoken = [
        w["text"] for w in words.get("words") or [] if w["start"] * FPS < min(at, cut) - 1 and w["end"] * FPS > cut + 1
    ]
    if spoken:
        raise Fault(f"a word is spoken across the seam: {spoken}")
    if abs(cut - at) > 4:
        raise Fault(f"picture ({cut}) and voice ({at}) of the last sentence begin too far from each other")
    return cut, at


def new_plan(p, e, cut):
    """The film's plan up to the seam, then the ending's."""
    end = cut + e["frames"]
    q = {**p, "frames": end, "voice": "voice.wav"}
    # a long sound that began before the seam ends at it
    before = [{**s, **({"until": cut} if (s.get("until") or 0) > cut else {})} for s in p["sounds"] if s["frame"] < cut]
    q["sounds"] = before + [moved(s, cut) for s in e["sounds"]]
    # the tone of the room goes on under the ending: another room there would be heard
    q["rooms"] = [{**r, "to": min(r["to"], cut)} for r in p["rooms"] if r["from"] < cut]
    if q["rooms"]:
        q["rooms"][-1]["to"] = end
    q["hushes"] = [h for h in p.get("hushes") or [] if h["to"] <= cut]
    q["shots"] = [s for s in p["shots"] if s["from"] < cut] + [
        {**moved(s, cut), "id": "end." + s["id"]} for s in e["shots"]
    ]
    q["cards"] = [c for c in p["cards"] if c["from"] < cut] + [moved(c, cut) for c in e["cards"]]
    q["moments"] = p["moments"][:-1] + [
        {**moved(m, cut), "id": "END" if i == 0 else f"END{i}"} for i, m in enumerate(e["moments"])
    ]
    if p.get("music"):
        beat = 60 * FPS / p["music"]["bpm"]
        parts = []
        for x in p["music"]["parts"]:
            x = dict(x)
            if x["from"] >= cut:
                continue
            if x["to"] > cut - 2:
                # music goes on in whole beats and has rung out 13 pictures before the end: a cut beat sounds like a fault
                x["beats"] = max(1, math.floor((end - 13 - x["from"]) / beat))
                x["to"] = x["from"] + x["beats"] * beat
                x["leave"] = "ring"
            parts.append(x)
        q["music"] = {**p["music"], "parts": parts}
    return q


def pcm(path, frames):
    if not os.path.exists(path):
        raise Fault(f"no recorded voice: {path}")
    with wave.open(path) as w:
        if (w.getnchannels(), w.getsampwidth(), w.getframerate()) != (1, 2, 48000):
            raise Fault(f"{path} has to be mono, 16 bit, 48,000 a second")
        data = w.readframes(w.getnframes())
    return data[: frames * SAMPLES * 2].ljust(frames * SAMPLES * 2, b"\0")


def make(f, end):
    v = with_ending(f, end["film"])
    if not os.path.exists(f["big"]):
        raise Fault(f"the film is not finished yet: {f['big']}")
    if not os.path.exists(f["small"]):
        raise Fault(f"the 1080 copy is not there yet: {f['small']}")
    p, e = lib.read_json(f["plan"]), lib.read_json(end["plan"])
    if lib.packets(f["big"]) != p["frames"]:
        raise Fault("the plan is not the one of the finished film any more")
    if p.get("upper") != e.get("upper"):
        raise Fault(
            'the presenter stands on another part of the screen in the ending ("upper" in film.json): at the seam they would '
            "jump. Draw the ending once more with the same value"
        )
    words = os.path.join(f["data"], "words.json")
    cut, at = seam(p, lib.read_json(words) if os.path.exists(words) else {})
    pieces = lib.pieces(end)
    gone = [x["id"] for x in pieces if not x["there"]]
    if gone:
        raise Fault(f"the ending is not drawn: render {end['film']} {end['lang']} --uhd (missing: {', '.join(gone)})")
    q = new_plan(p, e, cut)
    os.makedirs(v["folder"], exist_ok=True)
    lib.write_json(v["plan"], q)
    voice, k = os.path.join(v["folder"], "voice.wav"), min(at, cut)
    first = pcm(os.path.join(f["data"], p["voice"]), p["frames"])[: k * SAMPLES * 2]
    last = pcm(os.path.join(end["data"], e["voice"]), e["frames"])
    with wave.open(voice, "wb") as w:
        w.setparams((1, 2, 48000, 0, "NONE", ""))
        w.writeframes(first.ljust(cut * SAMPLES * 2, b"\0") + last)
    config = lib.read_json(f["config"])
    said = lib.run(
        config.get("python") or where.python(),
        os.path.join(where.KIT, "audio", "mix.py"),
        v["plan"],
        voice,
        v["folder"],
    )
    print(said.strip().split("\n")[-1][:200])
    print(f"the seam: picture {cut} ({cut / FPS:.1f} s); {p['frames']} -> {q['frames']} pictures")
    mix, stretch = os.path.join(v["folder"], "mix.wav"), (cut, p["frames"])
    for kind in ("big", "small"):
        parts = []
        for x in pieces:
            if kind == "small" and not os.path.exists(lib.small_of(x["file"])):
                lib.make_small(x["file"], lib.small_of(x["file"]), p.get("format") == "wide")
            parts.append(x["file"] if kind == "big" else lib.small_of(x["file"]))
        n, same = lib.replace_pieces(f[kind], {stretch: parts}, v[kind], sound=mix)
        print(f"{os.path.basename(v[kind])}: {n} pictures, {same} taken over bit for bit")
    looked = os.path.join(f["repair"], "looked-at.json")
    looked = lib.read_json(looked) if os.path.exists(looked) else {"dark": [], "still": []}
    faults = finish_check.check(
        v["small"], q["frames"], lib.size(f["small"]), looked["dark"], looked["still"], q["shots"]
    )
    look(v, cut)
    if faults:
        raise Fault(f"{len(faults)} faults in the new film (FAIL above)")
    print(f"READY: look at the strip, then: npm run news -- deliver {f['film']} {f['lang']} --ending {end['film']}")


def look(v, cut):
    total = lib.packets(v["small"])
    frames = sorted(
        {*range(max(0, cut - 30), cut - 2, 9), cut - 2, cut - 1, cut, cut + 1, *range(cut + 9, total, 12), total - 1}
    )
    print(finish_sheets.sheet(v["small"], frames, os.path.join(v["folder"], "seam.jpg"), 8, 240))


def tool(argv):
    ending, end_lang = value(argv, "--ending"), value(argv, "--end-lang")
    only = argv[0] == "seam"
    if only:
        argv = argv[1:]
    if len(argv) != 2 or not ending:
        raise Fault("give <film> <lang> --ending <film with the ending>")
    f = lib.the_film(*argv)
    if only:
        words = os.path.join(f["data"], "words.json")
        return look(
            with_ending(f, ending),
            seam(lib.read_json(f["plan"]), lib.read_json(words) if os.path.exists(words) else {})[0],
        )
    make(f, lib.the_film(ending, end_lang or argv[1]))


if __name__ == "__main__":
    main(tool)
