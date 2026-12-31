#!/usr/bin/env python3
"""make.py: from the voice of a film to the talking clips of the presenter, and into the film.

  python3 make.py doctor                                       is everything here? what is missing, and how to get it
  python3 make.py new <name> <voice.wav> <moments.json> <work> [--outfit <id>]
                                                               a work folder: cuts the voice into its moments. Free
  python3 make.py order <work> [<work> ...] <orders>           one folder with everything the graphics card needs; says how
                                                               many pieces, minutes and dollars. Free
        then, on the machine with the card:                    bash gpu/start.sh <orders> <clips>
  python3 make.py take <clips> <work> [<work> ...]             lays the finished clips into their works. Free
  python3 make.py check <work>                                 measures every clip; all mouths in <work>/mouths.jpg
  python3 make.py again <work> <moment> [<moment> ...]         the next seed for these moments; then order and take again
  python3 make.py cut <work> <the film's host folder> [<moment> ...]      the cut-out pictures and host.json for the film
  python3 make.py line <work> <moment> <lang>/<name>           a finished clip becomes a finished line of these clothes

name          short, small letters and digits, at most 12: it begins the names of the clips
moments.json  {"moments": [{"id": "S1", "from": -12, "to": 160, "frames": 172}, ...]} in pictures of the film (30 a second).
              "from" may lie before the film: there is silence then. "line": "en/thanks" takes a finished line instead: no
              card, no cost; its voice in the film must be the voice of that line.
work          WORK/clips/<set>/<name>/ :  job.json (what is made, seeds, "late"), voice/<id>.wav, voices.wav, clips/

THE PRICE. A clip is made in pieces of 81 pictures at 25 a second. The first piece holds 2.92 s of speech, every further one
2.88 s. A moment of 3.0 s costs two pieces, one of 2.9 s costs one: cut the moments for the pieces.
THE FIRST PICTURES. The model always blinks in its first 5 pictures. So a clip should begin 12 pictures of the film before
it is seen; the kit never shows them. The end of the sentence before may be heard there, that does no harm.
Nothing here spends money. Renting a card does: news/cloud, or any provider by hand (README.md).
Needs ffmpeg, numpy, opencv-python-headless, mediapipe.
"""

import hashlib
import json
import math
import os
import re
import shutil
import subprocess
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402

import numpy as np  # noqa: E402

HERE = C.HERE
FILM = 1600  # samples (48 kHz) of one picture of the film
CLIP = 640  # samples (16 kHz) of one picture of the clip
WINDOW, STEP, LEAD = 81, 72, 8  # pictures of a piece, how many the next one adds, silent ones before the voice
stop = C.stop


# ---- the character and the clothes


def outfit(o=None):
    """What the card needs for these clothes: the picture it starts from and the written instruction."""
    d, K = C.outfit_folder(o), C.character()
    name = f'drive-{o}.png' if o else 'drive.png'
    missing = [n for n in ('portrait.png', 'portrait-mask.npz', name) if not os.path.exists(f'{d}/{n}')]
    if missing:
        how = 'wardrobe/outfit.py' if o else 'character.py new'
        stop(f'{d} has no {", ".join(missing)}: {how} makes them')
    own = f'{d}/outfit.json'
    wear = C.read_json(own)['words'] if o and os.path.exists(own) else K['wear']
    text = instruction(K, wear)
    ctx = f'{K["face"]["instruction"]}-{hashlib.sha1(text.encode()).hexdigest()[:8]}'
    return {'picture': f'{d}/{name}', 'sha256': C.sha256(f'{d}/{name}'), 'instruction': ctx, 'text': text}


def instruction(K, wear):
    """The written instruction with this person and these clothes in it."""
    they, their = K['pronouns']
    words = {
        'who': K['who'],
        'wear': wear,
        'They': they,
        'they': they.lower(),
        'Their': their.capitalize(),
        'their': their,
    }
    text = K['instructions'][K['face']['instruction']].format(**words)
    # "They speaks" -> "They speak": the templates are written for he and she
    verbs = (('They speaks', 'They speak'), ('They holds', 'They hold'))
    for a, b in verbs if they == 'They' else ():
        text = text.replace(a, b)
    return text


def tag(parts):
    """Trained parts give another face, so the clip gets another name: an old clip is never taken for a new one."""
    return '-f' + hashlib.sha1(json.dumps(parts, sort_keys=True).encode()).hexdigest()[:6] if parts else ''


def job(work):
    if not os.path.exists(work + '/job.json'):
        stop(
            f'there are no orders for this film yet ({work}). With a portrait of yours ("npm run news -- face new") call '
            '"npm run news -- begin <workshop> <date>/<film>" once more: it writes them. Without one there is nothing to '
            'order: "npm run news -- figure <film> <lang>" draws a presenter, free'
        )
    return C.read_json(work + '/job.json')


def clip_name(m, parts):
    return f'{m["name"]}-s{m["seed"]}{tag(parts)}'


# ---- new


def down3(a):
    """48 kHz -> 16 kHz, with a filter that keeps everything under 7 kHz."""
    f = np.sinc(np.arange(-30, 31) / 3) * np.kaiser(61, 5.0)
    return np.convolve(np.pad(a, (30, 30)), f / f.sum(), 'valid')[::3]


def under(x, a, b):
    """The sound of the pictures a .. b of the film; silence before it and after it."""
    a, b = a * FILM, b * FILM
    front, back = np.zeros(max(0, -a)), np.zeros(max(0, b - max(len(x), a)))
    return np.concatenate([front, x[max(0, a) : max(0, b)], back])[: b - a]


def pieces_of(voice):
    """How many pictures of speech, how many pieces, how many pictures those pieces have together."""
    n = math.ceil(len(voice) / CLIP)
    w = math.ceil(max(LEAD + n - (WINDOW - STEP), 1) / STEP)
    return n, w, STEP * w + WINDOW - STEP


def silent_end(at):
    """So many silent pictures at the end of the voice file. The model counts its pictures as int(samples / 16000 * 25). With
    an unlucky length one is lost, for example at 506: 505.99999. The sound of 506 is then pressed onto 505 pictures and
    the lips run ahead, more from moment to moment, 36 ms at the sixth. So the length is chosen that counts right."""
    return next(q for q in range(20, 60) if int((at + q) * CLIP / 16000 * 25) == at + q)


def new(name, voice, moments, work, clothes=None):
    if not re.fullmatch(r'[a-z0-9]{1,12}', name):
        stop(f'the name "{name}" may only have small letters and digits, at most 12')
    if os.path.exists(work + '/job.json'):
        stop(f'{work} is in use: take a new folder')
    K, X, M = C.character(), outfit(clothes), C.read_json(moments)['moments']
    ids = [m['id'] for m in M]
    if len(set(ids)) != len(ids):
        stop('two moments have the same id: ' + ', '.join(sorted({i for i in ids if ids.count(i) > 1})))
    x, F = C.any_sound(voice), K['face']
    settings = [F['size'], F['shift'], F['k'], F['steps'], X['text'], X['sha256']]
    out, at, made = [], 0, []
    os.makedirs(work + '/clips', exist_ok=True)
    os.makedirs(work + '/voice', exist_ok=True)
    for m in M:
        n = m['to'] - m['from']
        if not re.fullmatch(r'[A-Za-z0-9]+', m['id']):
            stop(f'the moment id "{m["id"]}" may only have letters and digits')
        if n < 15 or n != m.get('frames', n):
            stop(
                f'{m["id"]}: from {m["from"]} to {m["to"]} are {n} pictures, "frames" says {m.get("frames")} (at least 15)'
            )
        if m['to'] * FILM > len(x) + 15 * FILM:
            stop(f'{m["id"]}: it ends at picture {m["to"]}, the voice ends at {len(x) // FILM}')
        r = {'id': m['id'], 'from': m['from'], 'to': m['to'], 'frames': n}
        if m.get('line'):
            made.append(dict(r, line=known_line(m, under(x, m['from'], m['to']), clothes)))
            continue
        v = down3(under(x, m['from'], m['to'])).copy()
        ramp = np.linspace(0, 1, 80)  # 5 ms: no click where the voice is cut
        v[:80] *= ramp
        v[-80:] *= ramp[::-1]
        n25, w, all_ = pieces_of(v)
        y = np.zeros(all_ * CLIP)
        y[LEAD * CLIP : LEAD * CLIP + len(v)] = v
        out.append(y)
        # the name holds the voice, the clothes and the settings: other words can never get an old clip
        sound = (np.clip(y, -1, 1) * 32767).round().astype('<i2').tobytes()
        i = f'{name}.{m["id"]}.{hashlib.sha256(sound + json.dumps(settings).encode()).hexdigest()[:8]}'
        C.write_wav(f'{work}/voice/{m["id"]}.wav', v, 16000)
        r.update(name=i, start=at, windows=w, frames25=n25, seed=F['seeds'][0], state='to make')
        made.append(r)
        at += all_
    if out:
        C.write_wav(work + '/voices.wav', np.concatenate([*out, np.zeros(silent_end(at) * CLIP)]), 16000)
    J = {'character': K['name'], 'name': name, **({'outfit': clothes} if clothes else {}), 'moments': made}
    C.write_json(work + '/job.json', J)
    said = f'{sum(m.get("windows", 0) for m in made)} pieces for {len(out)} moments'
    lines = [m['id'] for m in made if m.get('line')]
    print(
        said + (f'; finished lines: {", ".join(lines)}' if lines else '') + (f'; clothes: {clothes}' if clothes else '')
    )


def known_line(m, here, clothes):
    """Is this moment really the finished line that it names?"""
    base, own = C.line_folder(m['line']), C.line_folder(m['line'], clothes)
    if not os.path.exists(base + '/line.json'):
        stop(f'{m["id"]}: there is no finished line "{m["line"]}" (ending.py new begins one)')
    if m['to'] - m['from'] > C.read_json(base + '/line.json')['frames']:
        stop(f'{m["id"]}: the moment is longer than the line {m["line"]}')
    if not os.path.isdir(own + '/cut'):
        print(f'{m["id"]}: "{m["line"]}" is not finished in these clothes yet; make.py cut needs it (make.py line)')
    match = C.alike(here, C.read_wav(base + '/voice.wav', 48000))
    if match < 0.9:
        stop(
            f'{m["id"]}: the voice in the film is not the voice of the line {m["line"]} (match {match:.2f}): lay '
            f'{base}/voice.wav at picture {m["from"]}, or leave "line" away'
        )
    return m['line']


# ---- order and take


def order(works, folder):
    """One folder for the card. Several works, films, languages and clothes may be in it."""
    if os.path.exists(folder + '/tasks.json'):
        stop(f'{folder} holds an order already: take a new folder')
    K = C.character()
    F, parts = K['face'], {k: float(v) for k, v in K['trained'].items() if float(v)}
    jobs = [job(w) for w in works]  # all of them are looked at before the folder is made
    os.makedirs(folder, exist_ok=True)
    clips, texts, seen = [], {}, set()
    for number, (w, J) in enumerate(zip(works, jobs), 1):
        X, voice = outfit(J.get('outfit')), f'v{number}.wav'
        todo = [m for m in J['moments'] if m.get('state') == 'to make' and clip_name(m, parts) not in seen]
        if not todo:
            print(f'{w}: nothing to make')
            continue
        picture = os.path.basename(X['picture'])
        shutil.copyfile(w + '/voices.wav', f'{folder}/{voice}')
        shutil.copyfile(X['picture'], f'{folder}/{picture}')
        texts[X['instruction']] = X['text']
        read = f'{C.where.PRESENTER}/instructions/ctx-{X["instruction"]}.pt'
        if os.path.exists(read):
            shutil.copyfile(read, f'{folder}/ctx-{X["instruction"]}.pt')
        for m in todo:
            c = {
                'clip': clip_name(m, parts),
                'voice': voice,
                **{k: m[k] for k in ('start', 'windows', 'frames25', 'seed')},
            }
            c.update(picture=picture, picture_sha256=X['sha256'], instruction=X['instruction'], parts=parts)
            c.update(size=F['size'], shift=m.get('shift', F['shift']), k=m.get('k', F['k']))
            clips.append(c)
            seen.add(c['clip'])
    for p in parts:
        f = f'{C.where.PRESENTER}/trained/{p}.safetensors'
        if not os.path.exists(f):
            stop(f'the trained part {f} is not there (character.json, "trained")')
        shutil.copyfile(f, f'{folder}/{p}.safetensors')
    if not clips:
        stop('nothing to make')
    settings = {k: F[k] for k in ('steps', 'text_scale', 'audio_scale')}
    C.write_json(folder + '/tasks.json', {'settings': settings, 'instructions': texts, 'clips': clips})
    price(sum(c['windows'] for c in clips), len(clips), K['cards'])
    print(f'on the machine with the card: bash gpu/start.sh {folder} <folder for the clips>')
    return clips


def price(pieces, clips, cards):
    print(f'{clips} clips, {pieces} pieces. One card needs about (our times and prices of December 2026):')
    for name, c in cards.items():
        s = c['start'] + pieces * c['piece'] + 25 * clips
        print(f'  {name}: {s / 60:.0f} minutes, {s / 3600 * c["dollars_an_hour"]:.2f} dollars')


def take(clips, works):
    """Finished clips -> <work>/clips/<moment>.mp4 and -m.mkv. -> how many are still missing"""
    missing, parts = 0, {k: float(v) for k, v in C.character()['trained'].items() if float(v)}
    for f in os.listdir(clips):
        if f.startswith('ctx-') and f.endswith(
            '.pt'
        ):  # an instruction that was read there: nobody has to read it again
            os.makedirs(C.where.PRESENTER + '/instructions', exist_ok=True)
            shutil.copyfile(f'{clips}/{f}', f'{C.where.PRESENTER}/instructions/{f}')
    for w in works:
        J = job(w)
        for m in J['moments']:
            if m.get('state') != 'to make':
                continue
            a, b = f'{clips}/{clip_name(m, parts)}', f'{w}/clips/{m["id"]}'
            if not all(os.path.exists(a + e) for e in ('.mp4', '-m.mkv')):
                missing += 1
                print(f'{w} {m["id"]}: not there')
                continue
            for e in ('-m.mkv', '.mp4'):
                shutil.copyfile(a + e, b + e + '.tmp')
                os.replace(b + e + '.tmp', b + e)
            m.pop('late', None)  # that belonged to the clip before
            m.update(state='made', **({'trained': tag(parts)[1:]} if parts else {}))
            print(f'{w} {m["id"]}: here')
        C.write_json(w + '/job.json', J)
    return missing


# ---- check and again


def check(work):
    a = []
    for m in job(work)['moments']:
        p = f'{work}/clips/{m["id"]}.mp4'
        if os.path.exists(p):
            a += ['--voice', f'{m["id"]}={work}/voice/{m["id"]}.wav', p]
    if not a:
        stop('no clip is here yet: order, start.sh and take come first')
    return subprocess.run([C.where.python(), HERE + '/face/check.py', '--sheet', work + '/mouths.jpg', *a]).returncode


def again(work, ids):
    J, seeds = job(work), C.character()['face']['seeds']
    can = {m['id']: m for m in J['moments'] if not m.get('line')}
    for i in ids:
        if i not in can:
            stop(f'{i} is not a moment that is made here; possible: {", ".join(can)}')
        m = can[i]
        k = seeds.index(m['seed']) + 1 if m['seed'] in seeds else 0
        if k >= len(seeds):
            stop(f'{i}: all seeds were tried; keep the best one or change the words')
        m.update(seed=seeds[k], state='to make')
    C.write_json(work + '/job.json', J)
    print('to make again:', ', '.join(f'{i} (seed {can[i]["seed"]})' for i in ids))


# ---- cut and line


def cut_out(clip, pictures, late, out, folder):
    """cutout.py and mouth.py soften, each in its own program: they need memory that is given back afterwards."""
    a = [C.where.python(), HERE + '/face/cutout.py', clip + '.mp4', clip + '-m.mkv', pictures, late, out, folder]
    a += ['--neck', C.character()['neck']]
    r = subprocess.run([str(x) for x in a], capture_output=True, text=True)
    if r.returncode:
        stop(f'cutout.py {clip}: {(r.stderr or r.stdout).strip()[-400:]}')
    a = [C.where.python(), HERE + '/face/mouth.py', 'soften', out]
    s = subprocess.run(a, capture_output=True, text=True)
    if s.returncode:
        stop(f'mouth.py: {s.stderr.strip()[-400:]}')
    return json.loads(r.stdout.strip().split('\n')[-1]), json.loads(s.stdout.strip().split('\n')[-1])


def real_now(host, i):
    """This moment is a real clip from now on: "figure" (news.mjs) may not draw over it any more. host/drawn names the
    moments that are only drawn."""
    note = host + '/drawn'
    if os.path.exists(note):
        left = [x for x in C.read_json(note) if x != i]
        C.write_json(note, left) if left else os.remove(note)


def cut(work, host, only=()):
    """host.json: {id: {"frames", "version", "canvas"}}; a new version tells the kit to draw this moment anew."""
    J, missing, j = job(work), [], host + '/host.json'
    O = J.get('outfit')
    os.makedirs(host, exist_ok=True)
    for m in J['moments']:
        out = f'{host}/{m["id"]}'
        if only and m['id'] not in only:
            continue
        if os.path.islink(out):  # a film planned earlier may hold a link to a finished line in other clothes
            os.unlink(out)
        if m.get('line'):
            L = C.line_folder(m['line'], O)
            if not os.path.isdir(L + '/cut'):
                print(m['id'], f'is the line {m["line"]}, which is not finished in these clothes yet: make.py line')
                missing.append(m['id'])
                continue
            shutil.rmtree(out, ignore_errors=True)
            os.makedirs(out)
            for n in range(m['frames']):
                shutil.copyfile(f'{L}/cut/f-{n:04d}.webp', f'{out}/f-{n:04d}.webp')
            canvas, soft = C.read_json(L + '/line.json')['canvas'], {}
        elif m.get('state') == 'made':
            late = m.get('late', C.LATE)
            r, soft = cut_out(f'{work}/clips/{m["id"]}', m['frames'], late, out, C.outfit_folder(O))
            canvas = r['canvas']
        else:
            print(m['id'], 'is not made yet')
            missing.append(m['id'])
            continue
        h = C.read_json(j) if os.path.exists(j) else {}
        old = h.get(m['id']) or {}
        h[m['id']] = {'frames': m['frames'], 'version': int(old.get('version', 0)) + 1, 'canvas': canvas}
        if 'clip' in old:
            h[m['id']]['clip'] = old['clip']
        C.write_json(j, h)
        real_now(host, m['id'])
        note = (
            '(finished line)'
            if m.get('line')
            else f'({len(soft)} with a very wide mouth, made smaller)' if soft else ''
        )
        print(m['id'], m['frames'], 'pictures', note, flush=True)
    if missing:
        stop('the film would show a grey figure at ' + ', '.join(missing))


def line(work, i, name):
    """The finished line gets its pictures in the clothes of this work. Its voice and words are those of lines/<name>."""
    J, base = job(work), C.line_folder(name)
    O = J.get('outfit')
    m = next((m for m in J['moments'] if m['id'] == i), None)
    if not m or m.get('state') != 'made':
        stop(f'{i} ' + ('is not made yet' if m else 'is not a moment of this work'))
    if not os.path.exists(base + '/line.json'):
        stop(f'there is no line "{name}": ending.py new begins one')
    b, late, clip = C.read_json(base + '/line.json'), m.get('late', C.LATE), f'{work}/clips/{i}'
    x, v = C.read_wav(f'{work}/voice/{i}.wav', 16000), down3(C.read_wav(base + '/voice.wav', 48000))
    if m['frames'] != b['frames'] or C.alike(v, x) < 0.9:
        stop(
            f'{i} has {m["frames"]} pictures, the line {b["frames"]}; the voices match {C.alike(v, x):.2f}: another sentence'
        )
    D = C.line_folder(name, O)
    os.makedirs(D, exist_ok=True)
    r, _ = cut_out(clip, m['frames'], late, D + '/cut', C.outfit_folder(O))
    for e in ('.mp4', '-m.mkv'):
        shutil.copyfile(clip + e, f'{D}/clip{e}')
    if O:
        shutil.copyfile(base + '/voice.wav', D + '/voice.wav')
    made = f'{time.strftime("%Y-%m-%d", time.gmtime())}, {J["name"]} {i}, seed {m["seed"]}'
    b = {k: v for k, v in b.items() if k not in ('judged', 'refused')}  # those belong to the clothes, not to the voice
    C.write_json(D + '/line.json', dict(b, first_frame=late, canvas=r['canvas'], made=made, outfit=O or ''))
    print(f'{name} is a finished line{" of " + O if O else ""}: {m["frames"]} pictures, {D}')


# ---- doctor


def doctor():
    bad, here = 0, lambda ok, text: print(('  right    ' if ok else '  MISSING  ') + text) or (not ok)
    print('this computer')
    for p in ('ffmpeg', 'ffprobe'):
        bad += here(shutil.which(p), p)
    for p, pip in (('numpy', 'numpy'), ('cv2', 'opencv-python-headless'), ('mediapipe', 'mediapipe')):
        r = subprocess.run([C.where.python(), '-c', 'import ' + p], capture_output=True)
        bad += here(not r.returncode, f'python package {p}' + (f': pip install {pip}' if r.returncode else ''))
    small, lips = list(C.FROM), ['lips.onnx', 'sound.onnx', 'face.onnx', 'phones.onnx', 'phones.json']
    for names, how in ((small, 'python3 common.py models'), (lips, 'bash lips/setup.sh')):
        gone = [n for n in names if not os.path.exists(f'{C.MODELS}/{n}')]
        bad += here(not gone, f'models {", ".join(names)}' + (f': {how}' if gone else ''))
    P, K = C.where.PRESENTER, C.character()
    print('the presenter:', P)
    for n in ('character.json', 'portrait.png', 'portrait-mask.npz', 'drive.png'):
        gone = not os.path.exists(f'{P}/{n}')
        bad += here(not gone, n + (': character.py new makes it' if gone else ''))
    bad += here(
        K['consent'], 'consent: ' + (K['consent'] or 'say in character.json whose face this is, and that they agreed')
    )
    for p in K['trained']:
        bad += here(os.path.exists(f'{P}/trained/{p}.safetensors'), f'trained part {p}')
    outfits = f'{P}/outfits'
    for o in ['', *sorted(os.listdir(outfits) if os.path.isdir(outfits) else [])]:
        d, drive = C.outfit_folder(o), f'drive-{o}.png' if o else 'drive.png'
        gone = [n for n in ('portrait.png', 'portrait-mask.npz', drive) if not os.path.exists(f'{d}/{n}')]
        L = [
            f'{a}/{n}'
            for a in lists(d + '/lines')
            for n in lists(f'{d}/lines/{a}')
            if os.path.isdir(f'{d}/lines/{a}/{n}/cut')
        ]
        text = f'clothes {o or "of the portrait"}; finished lines: {", ".join(L) or "none yet"}'
        bad += here(not gone, text + (f'; {", ".join(gone)} is not there' if gone else ''))
    return bool(bad)


def lists(folder):
    return sorted(os.listdir(folder)) if os.path.isdir(folder) else []


def main(a):
    clothes = None
    if '--outfit' in a[:-1]:
        i = a.index('--outfit')
        clothes = a[i + 1]
        del a[i : i + 2]
    c, a = (a[0], a[1:]) if a else ('', [])
    if clothes and c != 'new':
        stop('--outfit belongs to "new"; the work folder knows its clothes afterwards')
    a = [x.rstrip('/') for x in a]
    if c == 'new' and len(a) == 4:
        return new(*a, clothes)
    if c == 'order' and len(a) > 1:
        order(a[:-1], a[-1])
    elif c == 'take' and len(a) > 1:
        return bool(take(a[0], a[1:]))
    elif c == 'check' and len(a) == 1:
        return check(a[0])
    elif c == 'again' and len(a) > 1:
        again(a[0], a[1:])
    elif c == 'cut' and len(a) > 1:
        cut(a[0], a[1], a[2:])
    elif c == 'line' and len(a) == 3:
        line(*a)
    elif c == 'doctor' and not a:
        return doctor()
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]) or 0)
