#!/usr/bin/env python3
"""cut_real.py <list.json> <out folder>: training pieces for THE MOUTH out of real videos of the person. Free.

list.json: [{"file": "/path/video.mp4", "from": 0, "to": 43.4, "crop": [720, 0, 300], "text": "A woman with ..., sits ... and
            talks to the camera. Phone video, daylight."}, ...]
            crop: a square: its size, x and y in px of the video, with the whole head in it. text: what is seen, one line
Only videos of the person whose presenter it is. They stay on your machines.
Writes <out>/<number>-<start>.mov and .txt: 49 pictures at 25 a second, 608 x 608, a new start every 25 pictures.

WHAT WE LEARNED
  * About 180 seconds of real speech from four phone videos gave 147 pieces, and that was enough.
  * THE SOUND IS LAID 80 ms LATER than in the video. The model makes the lips two pictures too early in every clip, and the
    films correct that. Trained with the true timing, the part would pull at the timing as well, and every correction
    would be wrong. It shall learn the shapes of the mouth and nothing else.
  * Only pieces in which one face is there, turned to the camera, and speaking.
  * Writing on a board or a sign behind the person comes back in the clips as grey spots: choose the crop without it.
"""

import os
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import common as C  # noqa: E402

import cv2  # noqa: E402
import numpy as np  # noqa: E402

N, FPS, SIZE, SR, LATER = 49, 25, 608, 16000, 1280


def usable(g):
    """g: 478 points, 0 .. 1. Is the face turned to the camera, and all of it in the picture?"""
    turn = (g[1][0] - g[234][0]) / (g[454][0] - g[234][0] + 1e-6)
    return 0.32 < turn < 0.68 and g[152][1] < 0.97 and g[10][1] > 0.02


def write(path, pictures, sound, text):
    """Pictures and sound in one file without any delay: H.264 and plain PCM."""
    raw = path + '.raw'
    with open(raw, 'wb') as f:
        f.write(np.ascontiguousarray(pictures).tobytes())
    h, w = pictures.shape[1:3]
    a = [
        'ffmpeg',
        '-v',
        'error',
        '-y',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgb24',
        '-s',
        f'{w}x{h}',
        '-r',
        str(FPS),
        '-i',
        raw,
    ]
    a += [
        '-f',
        's16le',
        '-ar',
        str(SR),
        '-ac',
        '1',
        '-i',
        '-',
        '-map',
        '0:v',
        '-map',
        '1:a',
        '-c:v',
        'libx264',
        '-crf',
        '8',
    ]
    a += ['-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s16le', path + '.mov']
    subprocess.run(a, input=sound.astype('<i2').tobytes(), check=True)
    os.remove(raw)
    with open(path + '.txt', 'w', encoding='utf-8') as f:
        f.write(text)


def one(number, v, out):
    q, x, y = v['crop']
    cut = ['-ss', str(v.get('from', 0)), '-t', str(v['to'] - v.get('from', 0)), '-i', v['file']]
    vf = f'fps={FPS}:round=near,crop={q}:{q}:{x}:{y},scale={SIZE}:{SIZE}:flags=lanczos'
    run = lambda *a: subprocess.check_output(['ffmpeg', '-v', 'error', *cut, *a, '-'])
    X = np.frombuffer(run('-vf', vf, '-f', 'rawvideo', '-pix_fmt', 'rgb24'), np.uint8).reshape(-1, SIZE, SIZE, 3)
    a = np.frombuffer(run('-vn', '-ac', '1', '-ar', str(SR), '-f', 's16le'), np.int16)
    a = np.concatenate([np.zeros(LATER, np.int16), a])[: len(a)]
    face, good, n = C.Face(num_faces=2), np.zeros(len(X), bool), 0
    for i in range(0, len(X), 3):
        r = face.look(X[i]).face_landmarks
        good[i : i + 3] = len(r) == 1 and usable(np.array([(p.x, p.y) for p in r[0]]))
    loud = lambda s: np.sqrt(np.mean(s.astype(np.float32) ** 2))
    for i in range(0, len(X) - N + 1, 25):
        w = a[round(i / FPS * SR) : round((i + N) / FPS * SR)]
        if good[i : i + N].mean() >= 0.95 and len(w) >= N / FPS * SR - 2 and loud(w) >= 0.25 * loud(a):
            write(f'{out}/{number:02d}-{i:05d}', X[i : i + N], w, v['text'])
            n += 1
    print(
        f'{os.path.basename(v["file"])}: {len(X)} pictures, {100 * good.mean():.0f} % to the camera, {n} pieces',
        flush=True,
    )
    return n


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    C.need('ffmpeg')
    cv2.setNumThreads(1)
    os.makedirs(sys.argv[2], exist_ok=True)
    print(sum(one(i, v, sys.argv[2]) for i, v in enumerate(C.read_json(sys.argv[1]), 1)), 'pieces')
