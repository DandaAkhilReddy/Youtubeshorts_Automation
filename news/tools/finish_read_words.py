"""finish_read_words.py: reads what is WRITTEN in the pictures of a film and looks for words that must not be there.

  finish_read_words.py <film> <lang> [--never "Old Name" --never "Other Name"] [--list]
  finish_read_words.py <video.mp4> <plan.json> [...]
  finish_read_words.py <video.mp4> --every 45 [...]        without a plan: every 45th picture

Words come from --never (as often as you like) and from "neverInPictures": ["...", "..."] in news/config.json.
--list prints every text that was read, with its picture: also a good way to find a spelling mistake in a drawing.

What it is good for: a film that must not carry the name of your other channel, a customer's name on a recorded screen,
an address on a document. Names hide in your own drawings, in screens that were recorded, on papers held into the camera;
searching the film's data does not find these, reading the pictures does.

One picture is read of every shot, two of a long one. A reader makes mistakes (l and i, o and 0, a letter too many), so
one wrong letter in seven still counts as the word; the place is printed, you look at it with finish_sheets.py --frames.
It reads Latin letters (and Chinese). A word in another script is NOT found: the tool refuses such a word.

Exit code 1 when a word was found. Needs: ffmpeg, numpy, rapidocr-onnxruntime (Apache 2.0,
https://github.com/RapidAI/RapidOCR). Free, about a minute for a film."""

import os
import re

import finish_lib as lib
import where
from finish_check import flag, value
from finish_lib import Fault, main

SAME = str.maketrans("01", "ol")


def plain(text):
    return re.sub(r"[^a-z0-9]", "", text.lower()).translate(SAME)


def holds(text, word):
    """Is `word` somewhere in `text`, give or take one wrong letter for every seven?"""
    allowed = len(word) // 7
    if word in text:
        return True
    if not allowed:
        return False
    # the distance between the word and the best place in the text (Sellers): a row of the table for each letter
    row = [0] * (len(text) + 1)
    for i, w in enumerate(word, 1):
        before, row = row, [i] + [0] * len(text)
        for j, t in enumerate(text, 1):
            row[j] = min(before[j - 1] + (w != t), before[j] + 1, row[j - 1] + 1)
    return min(row) <= allowed


def pictures_of(plan):
    out = set()
    for s in plan["shots"]:
        a, b = s["from"], min(s["to"], plan["frames"])
        out |= {(a + b) // 2} if b - a < 80 else {a + (b - a) * 2 // 5, b - 6}
    return sorted(n for n in out if 0 <= n < plan["frames"])


def read(video, frames, never, listed=False, shots=()):
    """Gives back [(picture, shot, text, word)] for every forbidden word that was read."""
    odd = [w for w in never if len(plain(w)) < 3]
    if odd:
        raise Fault(f"these words cannot be looked for (fewer than three Latin letters or digits): {odd}")
    np = lib.package("numpy")
    reader = lib.package("rapidocr_onnxruntime", "rapidocr-onnxruntime").RapidOCR(
        intra_op_num_threads=2, inter_op_num_threads=1
    )
    w0, h0 = lib.size(video)
    w, h = (540, 540 * h0 // w0) if h0 > w0 else (960, 960 * h0 // w0)
    side = 3 if h0 > w0 else 1
    hits, texts, batch = [], 0, []

    def look():
        nonlocal texts
        # three upright pictures beside each other are read in the time of one and a half
        sheet = np.zeros((h, w * side + 40 * (side - 1), 3), np.uint8)
        for i, (_, data) in enumerate(batch):
            sheet[:, i * (w + 40) : i * (w + 40) + w] = np.frombuffer(data, np.uint8).reshape(h, w, 3)
        found = [[] for _ in batch]
        for box, text, _ in reader(sheet)[0] or []:
            i = min(int(min(x for x, _ in box) // (w + 40)), len(batch) - 1)
            found[i].append(text)
        for (n, _), lines in zip(batch, found):
            texts += len(lines)
            shot = next((s["id"] for s in shots if s["from"] <= n < s["to"]), "")
            if listed and lines:
                print(f"{n:6d} {shot:14s} {' | '.join(lines)}")
            # a name can stand on two lines: all texts of a picture are read as one as well
            for text in [*lines, " ".join(lines)]:
                for word in never:
                    if holds(plain(text), plain(word)) and not any(x[0] == n and x[3] == word for x in hits):
                        hits.append((n, shot, text[:80], word))
        batch.clear()

    for one in lib.grab(video, frames, w, h):
        batch.append(one)
        if len(batch) == side:
            look()
    if batch:
        look()
    print(f"{len(frames)} pictures, {texts} texts read, {len(never)} words looked for")
    return hits


def tool(argv):
    never = list(where.CONFIG.get("neverInPictures") or [])
    while "--never" in argv:
        never.append(value(argv, "--never"))
    every, listed = value(argv, "--every"), flag(argv, "--list")
    if len(argv) == 1 and every:
        video, shots = argv[0], ()
        frames = list(range(0, lib.packets(video), int(every)))
    elif len(argv) == 2:
        if lib.is_film(argv[0]):
            f = lib.the_film(*argv)
            video, plan = next((x for x in (f["small"], f["big"]) if os.path.exists(x)), f["small"]), f["plan"]
        else:
            video, plan = argv
        plan = lib.read_json(plan)
        frames, shots = pictures_of(plan), plan["shots"]
    else:
        raise Fault("give <film> <lang>, or <video.mp4> <plan.json>, or <video.mp4> --every 45")
    if not never and not listed:
        raise Fault(
            'no words to look for: --never "..." or "neverInPictures" in news/config.json, or --list to read all'
        )
    hits = read(video, frames, never, listed, shots)
    for n, shot, text, word in hits:
        print(f'FOUND "{word}" in picture {n} {shot}: {text}')
    print(f"{len(hits)} TIMES A WORD THAT MUST NOT BE THERE" if hits else "none of these words")
    return bool(hits)


if __name__ == "__main__":
    main(tool)
