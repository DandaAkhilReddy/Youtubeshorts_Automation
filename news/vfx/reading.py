"""reading.py: can the small lines be read? "vfx draw" says it for its shot, "vfx read <film>" for all of them.

A small line (fx.small) carries the date, the limit, the condition: what makes the film honest. It is also the one that gets too
little time: it waits for its word, fades in, and the sentence is over. On a still it looks perfect. A strict viewer once found
such a line that stood in full light on 4 pictures only, after three others had looked at it.

So nobody has to notice it: fx.small() remembers its layers, fx.place() writes down where one of them stands on the screen, and
the painter measures the finished picture there: how strongly the letters stand out from what lies directly around them. The
numbers lie beside the piece (<shot>-<lang>.read.json). FULL LIGHT is 85 percent of the strongest or more; the longest stretch
counts, and a viewer needs 45 pictures of it. Too short: let the line come earlier (with the sentence before), go later, or leave
it out. In the language that says the word later it is shorter: look at both.

Not measured: a line that a camera moves or that stands in a layer over the edge, and titles. Their time stands in the plan."""

import json
import os

import cv2
import numpy as np

NEED = 45
FULL = 0.85
SEEN_AT_ALL = 40  # of 255: weaker than that it is covered, or something else stands at its place


def strength(picture, layer, x, y, s=1.0, turn=0.0):
    """How strongly the letters of a small line stand in the finished picture (8 bit), 0 to 255."""
    import fx  # here and not above: it takes its folders from the film that is painted

    cover = layer[..., :3].max(-1)
    cover = cover / max(float(cover.max()), 1e-6)
    size = (picture.shape[1], picture.shape[0])
    m = fx.place(np.dstack([cover] * 4).astype(np.float32), size, x, y, s, turn)[..., 3]
    letters = m > 0.8
    around = (cv2.dilate(letters.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0) & (m < 0.03)
    if letters.sum() < 30 or around.sum() < 30:
        return 0.0
    grey = cv2.cvtColor(picture, cv2.COLOR_BGR2GRAY)
    return float(abs(grey[letters].mean() - grey[around].mean()))


def note(folder, f, picture):
    """Beside picture f: every small line that fx.place() has put into it, and how strongly it stands there."""
    import fx

    lines = {}
    for text, *at in fx.SEEN:
        lines[text] = max(lines.get(text, 0), round(strength(picture, *at), 1))
    fx.SEEN.clear()
    with open(os.path.join(folder, f'{f:04d}.read'), 'w', encoding='utf-8') as file:
        json.dump(lines, file, ensure_ascii=False)


def gather(folder, path, n):
    """The notes of a drawing -> `path`: {line: {picture: strength}}. Pictures that "vfx keep" kept have no note: they keep
    the numbers they had."""
    lines = read(path)
    for f in range(n):
        new = os.path.join(folder, f'{f:04d}.read')
        if not os.path.exists(new):
            continue
        for of in lines.values():
            of.pop(str(f), None)
        for text, k in read(new).items():
            lines.setdefault(text, {})[str(f)] = k
    lines = {text: {f: k for f, k in of.items() if int(f) < n} for text, of in lines.items()}
    lines = {text: of for text, of in lines.items() if of}
    with open(path, 'w', encoding='utf-8') as file:
        json.dump(lines, file, ensure_ascii=False, indent=1)
    return lines


def read(path):
    if not os.path.exists(path):
        return {}
    with open(path, encoding='utf-8') as file:
        return json.load(file)


def stretches(lines, n):
    """[(line, first, last)]: the longest stretch of pictures in full light. A line that is never seen is not in the list."""
    o = []
    for text, of in lines.items():
        light = [of.get(str(f), 0) for f in range(n)]
        best = sorted(light)[-max(1, n // 50)]  # not the one brightest picture
        if best < SEEN_AT_ALL:
            continue
        longest, begin = (0, 0), None
        for f in range(n + 1):
            on = f < n and light[f] >= FULL * best
            if on and begin is None:
                begin = f
            if not on and begin is not None:
                longest = max(longest, (f - begin, -begin))
                begin = None
        o.append((text, -longest[1], -longest[1] + longest[0] - 1))
    return o


def said(lines, n, name):
    """What "vfx draw" and "vfx read" print. -> (rows, how many lines are too short)"""
    rows, short = [], 0
    for text, a, b in stretches(lines, n):
        length = b - a + 1
        if length >= NEED:
            what = 'right'
        elif a == 0 or b == n - 1:
            what = 'it begins or ends with the shot: does it stand in the neighbour too?'
        else:
            short += 1
            what = f'TOO SHORT TO READ, {NEED} are needed: earlier, later, or without it'
        rows.append(f'  {name} "{text}": in full light on pictures {a} to {b}, that is {length}: {what}')
    return rows, short
