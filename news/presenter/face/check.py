"""check.py [--sheet mouths.jpg] [--voice <id>=<voice.wav> ...] <clip.mp4> ...: is the face calm, are the teeth normal, do the
lips follow the voice at all? Free; make.py check calls it for a whole work.

Every picture is measured with 478 face points; all sizes are divided by the distance of the eyes.
  mouth   opening between the lips              wide    width of the mouth
  brow    height of the brows over the eyes     teeth   bright pixels between the lips
  lips    how well the opening follows the loudness, and with which delay (pictures of 1/25 s)
each as the mean, and as "top": the 95th percentile. The limits are in character.json ("limits"). They come from one
speaker: real phone videos had a mouth top of 0.21 to 0.25 and teeth of 4.2 to 5.6, a good clip 0.26 and 5.4, a
refused one 0.32 and 10.9. Words with "ee" and "s" show more teeth: good clips reach 9.1. Measure your own.
A clip outside a limit is not wrong by itself: LOOK at it (--sheet), then keep it or make it again with the next seed.
One short sentence says little about the lips, so they are judged over all clips together: the right voice gives about
0.5, a wrong one never more than 0.33. How GOOD the lips are says lips/lipjudge.py.
Exit code 1 when something should be looked at. Needs ffmpeg, numpy, opencv-python-headless, mediapipe.
"""

import json
import os
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import common as C  # noqa: E402

import cv2  # noqa: E402
import numpy as np  # noqa: E402

INNER_LIPS = [78, 81, 13, 311, 308, 402, 14, 178]


def frames(path):
    ask = [
        'ffprobe',
        '-v',
        'error',
        '-select_streams',
        'v',
        '-show_entries',
        'stream=width,height',
        '-of',
        'json',
        path,
    ]
    s = json.loads(subprocess.check_output(ask))['streams'][0]
    h = round(s['height'] * 816 / s['width'])
    raw = ['-vf', f'scale=816:{h}:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']
    return np.frombuffer(subprocess.check_output(['ffmpeg', '-v', 'error', '-i', path, *raw]), np.uint8).reshape(
        -1, h, 816, 3
    )


def measure(path, every=0):
    """-> [mouth, wide, brow, teeth] of every picture; and every n-th mouth as a small picture"""
    face, rows, small = C.Face(video=True), [], []
    for i, f in enumerate(frames(path)):
        P = face.points(f, i * 40)
        if P is None:
            continue
        e = np.linalg.norm(P[468] - P[473])
        d = lambda a, b: np.linalg.norm(P[a] - P[b]) / e
        lips = np.zeros(f.shape[:2], np.uint8)
        cv2.fillPoly(lips, [P[INNER_LIPS].astype(np.int32)], 1)
        bright = (f @ np.float32([0.3, 0.59, 0.11]) > 150) & (lips > 0)
        rows.append([d(13, 14), d(61, 291), (d(105, 159) + d(334, 386)) / 2, bright.sum() / e**2 * 100])
        if every and i % every == 0:
            x, y = ((P[61] + P[291]) / 2).astype(int)
            t = f[max(0, y - 34) : y + 38, max(0, x - 48) : x + 48]
            t = cv2.resize(t, (192, 144), interpolation=cv2.INTER_CUBIC).copy()
            small.append(cv2.putText(t, str(i), (4, 14), 0, 0.45, (255, 230, 0), 1))
    return np.float32(rows).reshape(-1, 4), small


def follow(opening, sound, rate):
    """How alike the opening of the mouth and the loudness are, when one is moved by -6 .. 6 pictures. -> pictures, 13 numbers"""
    step = rate // 25
    n = min(len(opening), len(sound) // step)
    loud = np.log1p([np.sqrt((sound[i * step : (i + 1) * step] ** 2).mean()) * 163.84 for i in range(n)])
    loud = np.convolve(np.pad(loud, 1, 'edge'), [0.25, 0.5, 0.25], 'valid')
    z = lambda x: (x - x.mean()) / (x.std() + 1e-6)
    at = lambda s: (z(opening[max(0, s) : n + min(0, s)]) * z(loud[max(0, -s) : n + min(0, -s)])).mean()
    return n, np.array([float(at(s)) for s in range(-6, 7)])


def main(clips, sheet, voices):
    limit = C.character()['limits']
    rows, look, all_lips = [], 0, []
    print(f'{"clip":24s} pictures | mouth mean top | wide top | brow top | teeth mean top | lips | verdict')
    for p in clips:
        n = os.path.basename(p).rsplit('.', 1)[0]
        r, small = measure(p, 3 if sheet else 0)
        if not len(r):
            print(f'{n:24s} no face found')
            look += 1
            continue
        top = dict(zip(('mouth_top', 'wide_top', 'brow_top', 'teeth_top'), np.percentile(r, 95, axis=0)))
        over = [k for k, v in top.items() if v > limit[k]]
        f = follow(r[:, 0], C.read_wav(voices[n], 16000), 16000) if n in voices else None
        all_lips += [f] if f else []
        look += bool(over)
        said = f'{f[1].max():.2f} at {f[1].argmax() - 6:+d}' if f else '-'
        verdict = 'LOOK: ' + ', '.join(over) if over else 'good'
        print(
            f'{n:24s} {len(r):5d}    | {r[:, 0].mean():.3f} {top["mouth_top"]:.3f} | {top["wide_top"]:.3f} | '
            f'{top["brow_top"]:.3f} | {r[:, 3].mean():5.2f} {top["teeth_top"]:5.2f} | {said:10s} | {verdict}'
        )
        if sheet:
            small += [np.zeros((144, 192, 3), np.uint8)] * (-len(small) % 12)
            b = np.vstack([np.hstack(small[k : k + 12]) for k in range(0, len(small), 12)]).copy()
            cv2.putText(b, n, (30, 138), 0, 0.6, (120, 255, 120), 1)
            rows += [b, np.full((6, b.shape[1], 3), 255, np.uint8)]
    if rows:
        cv2.imwrite(sheet, np.vstack(rows)[..., ::-1], [cv2.IMWRITE_JPEG_QUALITY, 88])
        print('the mouth of every third picture:', sheet)
    if all_lips:
        c = sum(n * x for n, x in all_lips) / sum(n for n, _ in all_lips)
        delay, few = int(c.argmax()) - 6, len(all_lips) < 4
        right = abs(delay) <= limit['lips_delay_frames'] and c.max() >= limit['lips_match'][len(all_lips) >= 6]
        said = 'WRONG: these lips do not follow this voice; do not use them before you have looked and listened'
        if few:
            said = 'too few clips to say (4 are needed): look and listen'
        if right:
            said = 'they follow this voice'
        look += not (right or few)
        print(f'lips over {len(all_lips)} clips together: {c.max():.2f} at {delay:+d} -> {said}')
    return int(look > 0)


if __name__ == '__main__':
    a, sheet, voices = sys.argv[1:], None, {}
    while '--sheet' in a[:-1] or '--voice' in a[:-1]:
        i = next(i for i, x in enumerate(a) if x in ('--sheet', '--voice'))
        if a[i] == '--sheet':
            sheet = a[i + 1]
        else:
            k, v = a[i + 1].split('=', 1)
            voices[k] = v
        del a[i : i + 2]
    if not a or a[0].startswith('-'):
        sys.exit(__doc__)
    C.need('ffmpeg', 'ffprobe')
    sys.exit(main(a, sheet, voices))
