#!/usr/bin/env python3
"""sheets.py: pictures of clips for judges. Free.

  python3 sheets.py grade <out folder> <work> [<work> ...]     every clip of these works: ten clips a sheet, ten faces a clip.
                                                               names.json: number -> clip. For judges.js "grade"
  python3 sheets.py blind <round folder>                       a round of round.py: one sheet a sentence, every version two rows
                                                               under a letter, mixed anew on every sheet. Upper row 12 faces
                                                               over the clip, lower row 18 mouths one after the other, as in
                                                               slow motion. key.json: never shown to a judge

WHY BLIND. Who knows which version is new sees what they hope for. We gave the letters a new order on every sheet, so that a
judge cannot learn that "C is the good one".
"""

import glob
import hashlib
import os
import random
import re
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import common as C  # noqa: E402

import numpy as np  # noqa: E402
from PIL import Image, ImageDraw, ImageFont  # noqa: E402

numbered = lambda p: [int(x) if x.isdigit() else x for x in re.split(r'(\d+)', p)]


def rgb(f, vf, w, h):
    a = [
        'ffmpeg',
        '-v',
        'error',
        '-i',
        f,
        '-vf',
        vf,
        '-fps_mode',
        'passthrough',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgb24',
        '-',
    ]
    return np.frombuffer(subprocess.check_output(a), np.uint8).reshape(-1, h, w, 3)


def grade(out, works):
    F = [(w, f[:-4]) for w in works for f in sorted(os.listdir(w + '/clips'), key=numbered) if f.endswith('.mp4')]
    os.makedirs(out, exist_ok=True)
    font, names = ImageFont.load_default(18), {}
    for s in range(0, len(F), 10):
        part = F[s : s + 10]
        im = Image.new('RGB', (1860, 222 * len(part)), 'white')
        d = ImageDraw.Draw(im)
        for k, (w, i) in enumerate(part):
            x = rgb(f'{w}/clips/{i}.mp4', "select='not(mod(n,7))',crop=520:560:280:30,scale=186:200", 186, 200)[:10]
            number = f'{s + k + 1:03d}'
            names[number] = {'work': os.path.abspath(w), 'id': i}
            d.text((4, 222 * k), f'{number}   {os.path.basename(w)} {i}', fill='black', font=font)
            im.paste(Image.fromarray(np.concatenate(list(x), 1)), (0, 222 * k + 21))
        im.save(f'{out}/{s // 10 + 1:02d}.jpg', quality=88)
    C.write_json(out + '/names.json', names)
    print(f'{len(F)} clips on {-(-len(F) // 10)} sheets: {out}')


def blind(folder):
    wishes = sorted(os.path.basename(os.path.dirname(p)) for p in glob.glob(folder + '/*/clips'))
    T = sorted({os.path.basename(f)[:-4] for f in glob.glob(folder + '/*/clips/T*.mp4')}, key=numbered)
    os.makedirs(folder + '/blind', exist_ok=True)
    font, key = ImageFont.load_default(26), {}
    for t in T:
        L = [w for w in wishes if os.path.exists(f'{folder}/{w}/clips/{t}.mp4')]
        random.Random(hashlib.sha1((os.path.basename(folder) + t).encode()).hexdigest()).shuffle(L)
        key[t] = {chr(65 + i): w for i, w in enumerate(L)}
        im = Image.new('RGB', (1920, 330 * len(L)), 'white')
        d = ImageDraw.Draw(im)
        for i, w in enumerate(L):
            X, y = rgb(f'{folder}/{w}/clips/{t}.mp4', 'scale=1080:800', 1080, 800), 330 * i
            n = len(X)
            d.text((6, y + 4), chr(65 + i), fill='black', font=font)
            for k, j in enumerate(np.linspace(1, n - 2, 12).astype(int)):
                c = Image.fromarray(X[j][20:560, 290:790]).resize((158, 171), Image.LANCZOS)
                im.paste(c, (2 + 160 * k, y + 34))
            a = max(0, n // 2 - 18)
            for k, j in enumerate(range(a, min(n, a + 36), 2)):
                c = Image.fromarray(X[j][390:565, 440:640]).resize((105, 92), Image.LANCZOS)
                im.paste(c, (2 + 106 * k, y + 212))
        im.save(f'{folder}/blind/{t}.jpg', quality=92)
    C.write_json(folder + '/key.json', key)
    print(f'{len(T)} sheets: {folder}/blind;', {t: len(k) for t, k in key.items()})


if __name__ == '__main__':
    a = [x.rstrip('/') for x in sys.argv[1:]]
    if a[:1] == ['grade'] and len(a) > 2:
        grade(a[1], a[2:])
    elif a[:1] == ['blind'] and len(a) == 2:
        blind(a[1])
    else:
        sys.exit(__doc__)
