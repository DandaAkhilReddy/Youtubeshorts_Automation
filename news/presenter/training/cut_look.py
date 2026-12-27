#!/usr/bin/env python3
"""cut_look.py <graded.json> <out folder>: training pieces for THE LOOK out of your best finished clips. Free.

graded.json: [{"work": "WORK/clips/<set>/<name>", "id": "S3", "human": 7.5}, ...]: the mean grade of two judges, 1 to 10, for
             "could this be a camera recording of a real person?" (sheets.py and judges.js; verdict.py grades writes it)
Writes <out>/a/ (7 and more), b/ (6.5 and more), c/ (6 and more): 41 pictures at 25 a second, 800 x 608 (both a multiple of
32, as the trainer wants), and .txt with the instruction that the clip was made with. Everything under 6 is left out.

WHAT WE LEARNED
  * The part copies the faults of its examples as faithfully as their beauty. When 63 clips were graded, nearly all good
    ones shared a slightly worried brow; trained on them, that brow would have stayed. We took the 23 clips without any
    fault at eyes and teeth (47 pieces) instead of the 31 best graded ones.
  * The sound lies exactly where it lay when the model made the clip, two pictures late for the lips, as in every raw clip:
    the part shall pull at the look, never at the timing. So take the raw clips, not the repaired ones: <work>/open/ is used
    when it is there.
"""

import os
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import common as C  # noqa: E402
import make  # noqa: E402

import numpy as np  # noqa: E402

N, FPS = 41, 25


def starts(n):
    """One, two or three pieces out of a clip of n pictures."""
    return sorted({0, max(0, n - N)} | ({(n - N) // 2} if n >= 2 * N + 8 else set()))


def one(q, out):
    W, i = q['work'], q['id']
    raw = f'{W}/open/{i}.mp4'
    v = raw if os.path.exists(raw) else f'{W}/clips/{i}.mp4'
    a = C.read_wav(f'{W}/voice/{i}.wav', 16000)
    ask = [
        'ffprobe',
        '-v',
        'error',
        '-count_packets',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=nb_read_packets',
    ]
    n = int(subprocess.check_output([*ask, '-of', 'csv=p=0', v]).split()[0].strip(b','))
    if n < N:
        return 0
    d = f'{out}/{"a" if q["human"] >= 7 else "b" if q["human"] >= 6.5 else "c"}'
    os.makedirs(d, exist_ok=True)
    text, k = make.outfit(make.job(W).get('outfit'))['text'], 0
    for s in starts(n):
        x = a[round(s / FPS * 16000) : round((s + N) / FPS * 16000)]
        x = np.concatenate([x, np.zeros(max(0, round(N / FPS * 16000) - len(x)))])
        if np.abs(x).mean() < 0.002:
            continue  # nearly silent
        o = f'{d}/{os.path.basename(W)}-{i}-{s:03d}'
        vf = f'select=between(n\\,{s}\\,{s + N - 1}),setpts=N/{FPS}/TB,crop=1052:800:14:0,scale=800:608:flags=lanczos'
        c = [
            'ffmpeg',
            '-v',
            'error',
            '-y',
            '-i',
            v,
            '-f',
            's16le',
            '-ar',
            '16000',
            '-ac',
            '1',
            '-i',
            '-',
            '-map',
            '0:v',
        ]
        c += ['-map', '1:a', '-vf', vf, '-r', str(FPS), '-frames:v', str(N), '-c:v', 'libx264', '-crf', '8', '-preset']
        c += ['veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s16le', o + '.mov']
        subprocess.run(c, input=(x * 32767).round().astype('<i2').tobytes(), check=True)
        with open(o + '.txt', 'w', encoding='utf-8') as f:
            f.write(text)
        k += 1
    return k


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    C.need('ffmpeg', 'ffprobe')
    good = [q for q in C.read_json(sys.argv[1]) if q['human'] >= 6]
    print(len(good), 'clips ->', sum(one(q, sys.argv[2]) for q in good), 'pieces')
