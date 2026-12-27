#!/usr/bin/env python3
"""round.py: a test round: the same sentences with several versions of the model. Free but the card.

  python3 round.py order <round folder> <plan.json>       -> <round>/orders, for gpu/start.sh or news/cloud
  python3 round.py take <round folder> <clips>            -> <round>/<version>/ : a work folder for each version (clips T1, T2 ...)
  python3 round.py measure <round folder>                 lips, movement, likeness of every version -> <round>/measured.txt
  python3 round.py side <round folder> <version> <version> <out.mp4>      two versions, one above the other, with sound
Then sheets.py blind, judges.js, verdict.py.

plan.json  {"clips": [["WORK/clips/<set>/<name>", "S3", 101], ...],          work, moment, seed
            "versions": {"old": {}, "M8": {"mouth-800": 1.0}, "M8L4": {"mouth-800": 1.0, "look-400": 1.0}, "k1": {"_k": 1.0}}}
           the trained parts lie in WORK/presenter/<you>/trained/<name>.safetensors; the number is their strength
           _k: how strongly the voice moves the face (0.8), _shift: the noise schedule (1.5)
HOW TO TEST. Eight sentences: short and long ones, every language, several outfits, with many m, b, p and with wide "ee".
None of them may be a training example. Seeds that no film used. One round costs about 8 clips x versions x 45 s of an H100.
"""

import hashlib
import json
import os
import shutil
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import common as C  # noqa: E402
import make  # noqa: E402


def split(wish):
    """-> trained parts, other settings"""
    return {k: float(v) for k, v in wish.items() if k[0] != '_'}, {k[1:]: v for k, v in wish.items() if k[0] == '_'}


def clip_of(m, seed, wish):
    mark = hashlib.sha1(json.dumps(wish, sort_keys=True).encode()).hexdigest()[:6]
    return f'{m["name"]}-s{seed}-t{mark}'


def moment(work, i):
    m = next((m for m in make.job(work)['moments'] if m['id'] == i and m.get('name')), None)
    return m or C.stop(f'{work} has no clip {i}')


def order(folder, plan):
    P, F, O = C.read_json(plan), C.character()['face'], folder + '/orders'
    if os.path.exists(O + '/tasks.json'):
        C.stop(O + ' is there already: take a new round')
    os.makedirs(O, exist_ok=True)
    voices, texts, clips = {}, {}, []
    for version, wish in P['versions'].items():
        parts, more = split(wish)
        if set(more) - {'k', 'shift'}:
            C.stop(f'{version}: only _k and _shift can be chosen, not {sorted(more)}')
        for p in parts:
            f = f'{C.where.PRESENTER}/trained/{p}.safetensors'
            if not os.path.exists(f):
                C.stop(f + ' is not there')
            shutil.copyfile(f, f'{O}/{p}.safetensors')
        for work, i, seed in P['clips']:
            m, X = moment(work, i), make.outfit(make.job(work).get('outfit'))
            v = voices.setdefault(os.path.abspath(work), f'v{len(voices) + 1}.wav')
            shutil.copyfile(work + '/voices.wav', f'{O}/{v}')
            shutil.copyfile(X['picture'], f'{O}/{os.path.basename(X["picture"])}')
            texts[X['instruction']] = X['text']
            c = {
                'clip': clip_of(m, seed, wish),
                'voice': v,
                'seed': seed,
                **{k: m[k] for k in ('start', 'windows', 'frames25')},
            }
            c.update(picture=os.path.basename(X['picture']), picture_sha256=X['sha256'], instruction=X['instruction'])
            clips.append(
                dict(c, parts=parts, size=F['size'], shift=more.get('shift', F['shift']), k=more.get('k', F['k']))
            )
    settings = {k: F[k] for k in ('steps', 'text_scale', 'audio_scale')}
    C.write_json(O + '/tasks.json', {'settings': settings, 'instructions': texts, 'clips': clips})
    C.write_json(folder + '/plan.json', P)
    make.price(sum(c['windows'] for c in clips), len(clips), C.character()['cards'])
    print('orders:', O)


def take(folder, clips):
    P, gone = C.read_json(folder + '/plan.json'), 0
    for version, wish in P['versions'].items():
        D, L = f'{folder}/{version}', []
        for d in ('clips', 'voice'):
            os.makedirs(f'{D}/{d}', exist_ok=True)
        for n, (work, i, seed) in enumerate(P['clips'], 1):
            m = moment(work, i)
            f = f'{clips}/{clip_of(m, seed, wish)}'
            if not os.path.exists(f + '.mp4'):
                gone += 1
                continue
            for e in ('.mp4', '-m.mkv'):
                shutil.copyfile(f + e, f'{D}/clips/T{n}{e}')
            v = f'{work}/voice/{i}.wav'
            shutil.copyfile(v + '.ear' if os.path.exists(v + '.ear') else v, f'{D}/voice/T{n}.wav')
            L.append(
                {**{k: m[k] for k in ('frames', 'frames25', 'windows')}, 'id': f'T{n}', 'seed': seed, 'state': 'made'}
            )
        C.write_json(D + '/job.json', {'name': version, 'moments': L})
        print(version, len(L), 'clips')
    print(f'{gone} clips are not there' if gone else 'all are there')
    return gone


def measure(folder):
    V = sorted(d for d in os.listdir(folder) if os.path.isdir(f'{folder}/{d}/clips'))
    W, py, out = [f'{folder}/{v}' for v in V], C.where.python(), []
    here, lips = os.path.dirname(os.path.abspath(__file__)), C.HERE + '/lips/'
    for w in W:
        subprocess.run([py, lips + 'setlate.py', w], capture_output=True)
    pairs = [f'{v}={w}/clips' for v, w in zip(V, W)]
    for title, a in (
        ('== lips', [lips + 'lipjudge.py', 'work', *W]),
        ('== how the face moves', [here + '/measure.py', *pairs]),
        ('== is it the same face', [here + '/likeness.py', *pairs]),
    ):
        r = subprocess.run([py, *a], capture_output=True, text=True)
        out += [title, r.stdout.strip() or r.stderr.strip()[-400:]]
    text = '\n'.join(out)
    with open(folder + '/measured.txt', 'w', encoding='utf-8') as f:
        f.write(text + '\n')
    print(text)


def side(folder, a, b, out):
    """1080 x 1700 for a phone: a above, b below, each with its lips placed as in the film, the voice once."""
    from PIL import Image, ImageDraw, ImageFont

    J = [{m['id']: m for m in make.job(f'{folder}/{v}')['moments']} for v in (a, b)]
    T, tmp = [t for t in J[0] if t in J[1]], f'{C.where.FAST}/side'
    os.makedirs(tmp, exist_ok=True)
    im = Image.new('RGBA', (1080, 1700), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    for k, v in enumerate((a, b)):
        d.rectangle((0, 850 * k, 1080, 850 * k + 50), fill=(20, 20, 24, 255))
        d.text((24, 850 * k + 25), v, font=ImageFont.load_default(40), fill='white', anchor='lm')
    im.save(tmp + '/names.png')
    for t in T:
        s, f = J[0][t]['frames25'] / 25 + 0.3, ''
        for k in (0, 1):
            late = max(0, -J[k][t].get('late', C.LATE)) / 25
            f += f'[{k}:v]tpad=start_duration={late:.3f}:start_mode=clone:stop_duration=0.4:stop_mode=clone,trim=0:{s:.3f},'
            f += f'setpts=PTS-STARTPTS,fps=25,format=yuv420p,setsar=1,pad=1080:850:0:50[v{k}];'
        f += '[v0][v1]vstack[s];[s][3:v]overlay=0:0[v];[2:a]aresample=48000,apad[au]'
        c = ['ffmpeg', '-v', 'error', '-y', '-i', f'{folder}/{a}/clips/{t}.mp4', '-i', f'{folder}/{b}/clips/{t}.mp4']
        c += [
            '-i',
            f'{folder}/{a}/voice/{t}.wav',
            '-i',
            tmp + '/names.png',
            '-filter_complex',
            f,
            '-map',
            '[v]',
            '-map',
            '[au]',
        ]
        c += ['-t', f'{s:.3f}', '-c:v', 'libx264', '-crf', '15', '-pix_fmt', 'yuv420p', '-c:a', 'aac', f'{tmp}/{t}.mp4']
        subprocess.run(c, check=True)
    with open(tmp + '/list.txt', 'w') as f:
        f.write(''.join(f"file '{tmp}/{t}.mp4'\n" for t in T))
    c = ['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', tmp + '/list.txt', '-c', 'copy', out]
    subprocess.run(c, check=True)
    print(out, len(T), 'sentences')


if __name__ == '__main__':
    a = [x.rstrip('/') for x in sys.argv[1:]]
    c = {'order': (order, 3), 'take': (take, 3), 'measure': (measure, 2), 'side': (side, 5)}
    if not a or a[0] not in c or len(a) != c[a[0]][1]:
        sys.exit(__doc__)
    sys.exit(c[a[0]][0](*a[1:]) or 0)
