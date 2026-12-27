#!/usr/bin/env python3
"""measure.py <name>=<clip.mp4 or folder of mp4> [...] [--out <file.json>]: how does a face move? Free, on the processor.

For a long real video:  real=<file.mp4>::<start second>::<seconds>::<crop as w:h:x:y>
Every second picture is measured with MediaPipe's 52 face values. One line a name, the mean of its clips:
  brow   inner brows drawn up: the worried look           squint shut   eyes narrowed; part of the pictures with shut eyes
  upper  upper lip pulled up: bared teeth (95th perc.)    wide jaw      mouth pulled wide; mouth open (95th percentile)
  smile                                                   head          movement of the head in degrees (spread)
  live   how much the whole face changes from picture to picture
Real videos of one speaker gave: brow .375 squint .435 shut .075 upper .159 jaw .269 smile .078 head 2.58 live 1.05.
The model as its makers give it: shut .10 to .13, upper .607, jaw .162, head 1.02: too much upper lip, too little jaw, and a
head that hardly moves. That is what a training has to change. Measure your own videos first: they are the target.
"""

import glob
import os
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import common as C  # noqa: E402

import numpy as np  # noqa: E402

KEYS = ('brow', 'down', 'squint', 'shut', 'upper', 'wide', 'jaw', 'smile', 'head', 'live')


def pictures(f):
    f, at, seconds, crop = (f.split('::') + ['0', '0', ''])[:4] if '::' in f else (f, '0', '0', '')
    vf = 'fps=25,' + (f'crop={crop},' if crop else '') + "select='not(mod(n,2))',scale=540:-2"
    part = ['-ss', at, '-t', seconds] if float(seconds) else []
    a = [
        'ffmpeg',
        '-v',
        'error',
        *part,
        '-i',
        f,
        '-vf',
        vf,
        '-fps_mode',
        'passthrough',
        '-f',
        'image2pipe',
        '-c:v',
        'ppm',
        '-',
    ]
    b = subprocess.check_output(a)
    if not b:
        return []
    w, h = map(int, b[:20].split()[1:3])
    head = len(b'P6\n%d %d\n255\n' % (w, h))
    size = head + w * h * 3
    return [np.frombuffer(b, np.uint8, w * h * 3, i * size + head).reshape(h, w, 3) for i in range(len(b) // size)]


def one(f):
    face, S, H = C.Face(video=True, output_face_blendshapes=True, output_facial_transformation_matrixes=True), [], []
    for i, x in enumerate(pictures(f)):
        r = face.look(x, i * 80)
        if r.face_blendshapes:
            S.append({c.category_name: c.score for c in r.face_blendshapes[0]})
            R = np.asarray(r.facial_transformation_matrixes[0])[:3, :3]
            turn = [np.arctan2(R[2, 1], R[2, 2]), np.arcsin(np.clip(-R[2, 0], -1, 1)), np.arctan2(R[1, 0], R[0, 0])]
            H.append(np.degrees(turn))
    if len(S) < 5:
        return None
    v = lambda *names: np.mean([[s[k] for k in names] for s in S], 1)
    top = lambda *names: np.percentile(v(*names), 95)
    all_ = np.array([list(s.values()) for s in S])
    r = {
        'brow': v('browInnerUp').mean(),
        'down': v('browDownLeft', 'browDownRight').mean(),
        'squint': v('eyeSquintLeft', 'eyeSquintRight').mean(),
        'shut': (v('eyeBlinkLeft', 'eyeBlinkRight') > 0.5).mean(),
        'upper': top('mouthUpperUpLeft', 'mouthUpperUpRight'),
        'wide': top('mouthStretchLeft', 'mouthStretchRight'),
        'jaw': top('jawOpen'),
        'smile': v('mouthSmileLeft', 'mouthSmileRight').mean(),
        'head': np.array(H).std(0).mean(),
        'live': np.abs(np.diff(all_, axis=0)).sum(1).mean(),
    }
    return {k: round(float(x), 4) for k, x in r.items()}


def main(a):
    out = a.pop(a.index('--out') + 1) if '--out' in a[:-1] else None
    a = [x for x in a if x != '--out']
    if not a or any('=' not in x for x in a):
        sys.exit(__doc__)
    J = {}
    print(f'{"mean of":22s}   n  ' + ' '.join(f'{k:>6s}' for k in KEYS))
    for x in a:
        n, p = x.split('=', 1)
        files = sorted(glob.glob(p + '/*.mp4')) if os.path.isdir(p) else [p]
        J[n] = {os.path.basename(f): one(f) for f in files}
        L = [r for r in J[n].values() if r]
        if L:
            print(f'{n:22s} {len(L):3d}  ' + ' '.join(f'{np.mean([r[k] for r in L]):6.3f}' for k in KEYS), flush=True)
    if out:
        C.write_json(out, J)


if __name__ == '__main__':
    main(sys.argv[1:])
