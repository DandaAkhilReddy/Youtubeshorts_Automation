#!/usr/bin/env python3
"""proof.py [<outfit id> ...]: does the cut-out work in these clothes? Free, without a graphics card; without an id: the portrait.

A still picture is made to move for two seconds, body and head apart, as a clip would; MODNet gives the mask. Then
face/cutout.py cuts it out, and it is laid as in the film over a dark, a bright and a coloured ground.
Writes FAST/proof/<id>/ : film.png (the three grounds side by side) and close.png (hair, collar, shoulders, sleeves and the
lower edge, large). LOOK at both before you pay for a clip: a grey line on dark cloth, a hole beside an arm, a helmet of
hair are seen here for nothing. clip.mp4 and clip-m.mkv there can stand in for a real clip in tests.
"""

import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
import outline as O  # noqa: E402

import cv2  # noqa: E402
import numpy as np  # noqa: E402

sys.path.insert(0, os.path.dirname(HERE) + '/gpu')
C = O.C
N = 50


def moving(d):
    """d: the start picture -> 50 pictures of 816 x 624: a small sway of the body, a nod of the head above the collar"""
    x = cv2.resize(d.astype(np.float32), (816, 624), interpolation=cv2.INTER_AREA)
    yy, xx = np.mgrid[0:624, 0:816].astype(np.float32)
    head = np.clip((430 - yy) / 70, 0, 1)
    head = head * head * (3 - 2 * head)
    turn = lambda u, v, a: (u * np.cos(a) + v * np.sin(a), -u * np.sin(a) + v * np.cos(a))
    out = []
    for n in range(N):
        t = n / N * 2 * np.pi
        u, v = turn(xx - 408 - 2.6 * np.sin(t), yy - 620 - 2.2 * (1 - np.cos(t)), np.radians(0.55 * np.sin(t)))
        u, v = turn(u, v + 190, np.radians(1.3 * np.sin(2 * t)) * head)
        f = cv2.remap(
            x,
            (408 + u).astype(np.float32),
            (430 + v).astype(np.float32),
            cv2.INTER_CUBIC,
            borderMode=cv2.BORDER_REPLICATE,
        )
        out.append(np.clip(f * 0.985 + 1.5, 0, 255).astype(np.uint8))
    return np.stack(out)


def clip(i, D):
    """clip.mp4 and clip-m.mkv, exactly as gpu/render.py would write them"""
    import official
    import render

    name = f'drive-{i}.png' if i else 'drive.png'
    d = cv2.imread(f'{C.outfit_folder(i)}/{name}')
    if d is None:
        C.stop(f'{C.outfit_folder(i)}/{name} is not there: outfit.py or character.py makes it')
    f = render.on_canvas(moving(d[..., ::-1]))
    M = [(cv2.resize(O.person(a.astype(np.float32), 800), (1080, 800)) * 255 + 0.5).astype(np.uint8) for a in f]
    official.encode(f, D + '/clip.mp4')
    raw = ['-f', 'rawvideo', '-pix_fmt', 'gray', '-s', '1080x800', '-r', '25', '-i', '-']
    a = ['ffmpeg', '-y', '-v', 'error', *raw, '-c:v', 'ffv1', D + '/clip-m.mkv']
    subprocess.run(a, input=np.stack(M).tobytes(), check=True)


def look(D, n=17):
    """As in the film: the canvas 900 px wide, 130 from the left, 1015 from the top of 1080 x 1920 (kit/core/zones.ts)."""
    im = cv2.imread(f'{D}/cut/f-{n:04d}.webp', cv2.IMREAD_UNCHANGED).astype(np.float32)
    a = cv2.resize(im[..., 3], (900, 968), interpolation=cv2.INTER_AREA)[:905, :, None] / 255
    q = cv2.resize(im[..., :3] * im[..., 3:] / 255, (900, 968), interpolation=cv2.INTER_AREA)[:905]
    Z = []
    for ground in ((26, 18, 16), (240, 246, 250), (60, 150, 235)):
        s = np.zeros((1920, 1080, 3), np.float32) + np.float32(ground)
        s *= 1 - 0.12 * np.arange(1920, dtype=np.float32)[:, None, None] / 1920
        s[1015:, 130:1030] = q + s[1015:, 130:1030] * (1 - a)
        Z.append(s.clip(0, 255).astype(np.uint8))
    cv2.imwrite(D + '/film.png', np.hstack([z[980:] for z in Z]))
    P = [(1080, 380), (1250, 360), (1390, 130), (1390, 690), (1660, 130), (1660, 730)]
    big = lambda z: cv2.resize(z, (450, 390), interpolation=cv2.INTER_CUBIC)
    cv2.imwrite(D + '/close.png', np.vstack([np.hstack([big(z[y : y + 260, x : x + 300]) for y, x in P]) for z in Z]))


def main(ids):
    C.need('ffmpeg')
    for i in ids or [None]:
        D = f'{C.where.FAST}/proof/{i or "portrait"}'
        os.makedirs(D, exist_ok=True)
        clip(i, D)
        a = [C.where.python(), os.path.dirname(HERE) + '/face/cutout.py', D + '/clip.mp4', D + '/clip-m.mkv', '58', '0']
        a += [D + '/cut', C.outfit_folder(i), '--neck', str(C.character()['neck'])]
        subprocess.run(a, check=True)
        look(D)
        print(f'look at {D}/film.png and {D}/close.png')


if __name__ == '__main__':
    if sys.argv[1:2] in (['-h'], ['--help']):
        sys.exit(__doc__)
    main(sys.argv[1:])
