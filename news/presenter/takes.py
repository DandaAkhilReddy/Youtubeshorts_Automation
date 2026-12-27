#!/usr/bin/env python3
"""takes.py: a weak clip again with other seeds, and the better one goes into the film.

  python3 takes.py weak <workshop> <new work> <work>:<film>:<lang>[:<id,id>] ...
        orders the weak clips of several works once more, as ONE new work, each with its next seed. Weak: the ids that you
        name, or those that lipjudge.py finds weak (distance over 8.95 or confidence under 4.8)
  python3 takes.py more <workshop> <new work> <work>:<film>:<lang>:<id> <seed> [<seed> ...]
        one weak clip with several seeds
        --ear <a>,<r>,<z>     the model hears a stronger m, b or p there (seconds in the clip, see earvoice.py)
  python3 takes.py line <new work> <outfit | -> <lang>/<name> <seed> [<seed> ...]
        several takes of one finished sentence, for ending.py
        -> then as always: make.py order, start.sh, make.py take
  python3 takes.py choose <new work> [<R1> ...]
        measures the new takes and lays each one that is better into its own work; with names: exactly these, chosen by
        your own eyes. The take before is kept in <work>/other/. Says which clips have to be cut out again

WHAT A SECOND TAKE CAN DO AND WHAT NOT. It helps when the whole match is weak (conf, dist). It does not help against open
lips at m, b, p: the same words fail again. That is what lips/lipclose.py is for.
The voice of a clip is looked for in the film's voice by its sound, never by the numbers of the old order: a sentence laid
in later has moved everything behind it, and two takes were once made with other words because of that.
All of this is free; the card costs money. Needs lips/setup.sh.
"""

import json
import os
import shutil
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402
import make  # noqa: E402

import numpy as np  # noqa: E402

FILM = make.FILM


def judged(work):
    """lipjudge.py for a whole work -> {id: numbers}"""
    r = subprocess.run([C.where.python(), C.HERE + '/lips/lipjudge.py', 'work', work], capture_output=True, text=True)
    f = f'{C.where.FAST}/lips/out/work-{os.path.basename(work)}.json'
    if r.returncode not in (0, 1) or not os.path.exists(f):
        C.stop(f'lipjudge.py {work}: {r.stderr.strip()[-400:]}')
    return {k.split('/')[-1]: v for k, v in C.read_json(f)['clips'].items()}


def is_weak(r):
    return r.get('dist', 99) > 8.95 or r.get('conf', 0) < 4.8


def score(r):
    return r['conf'] - 1.2 * r['dist'] if 'conf' in r else -99


def begin(new, parts, seeds, home, clothes):
    """A new work out of single sounds. parts: 48 kHz samples; home: where each take belongs"""
    if os.path.exists(new + '/job.json'):
        C.stop(new + ' is there already')
    os.makedirs(os.path.dirname(os.path.abspath(new)), exist_ok=True)
    at, M = 0, []
    for i, x in enumerate(parts, 1):
        n = len(x) // FILM
        M.append({'id': f'R{i}', 'from': at, 'to': at + n, 'frames': n})
        at += n
    C.write_wav(new + '.wav', np.concatenate(parts), 48000)
    C.write_json(new + '.orders.json', {'moments': M})
    name = ''.join(c for c in os.path.basename(new).lower() if c.isalnum() and c.isascii())[:12]
    make.new(name, new + '.wav', new + '.orders.json', new, clothes)
    J = C.read_json(new + '/job.json')
    for m, s, h in zip(J['moments'], seeds, home):
        m.update(seed=int(s), home=h)
    C.write_json(new + '/job.json', J)
    print([(m['id'], m['seed'], *(m['home'] or [])[:2]) for m in J['moments']])
    print(f'next: make.py order {new} <orders>, the card, make.py take <clips> {new}, takes.py choose {new}')


def voice_now(shop, work, film, lang, i):
    """The sound of this clip as the film has it now."""
    import voiceplace  # news/tools

    v, m = f'{C.where.shop(shop)}/data/{film}/{lang}/voice.wav', moment(work, i)
    at = voiceplace.place(f'{work}/voice/{i}.wav', v)
    return make.under(C.read_wav(v, 48000), at, at + m['frames'])


def moment(work, i):
    m = next((m for m in make.job(work)['moments'] if m['id'] == i), None)
    return m or C.stop(f'{work} has no moment {i}')


def next_seed(m):
    seeds = C.character()['face']['seeds']
    k = seeds.index(m['seed']) + 1 if m['seed'] in seeds else 0
    return seeds[k % len(seeds)]


def weak(shop, new, specs):
    parts, seeds, home, clothes = [], [], [], set()
    for x in specs:
        work, film, lang, *ids = x.split(':')
        clothes.add(make.job(work).get('outfit'))
        D = judged(work)
        for i in ids[0].split(',') if ids else [k for k, r in D.items() if is_weak(r)]:
            parts.append(voice_now(shop, work, film, lang, i))
            seeds.append(next_seed(moment(work, i)))
            home.append([os.path.abspath(work), i, film, lang])
            print(work, i, 'conf', D[i].get('conf'), 'dist', D[i].get('dist'))
    if len(clothes) > 1:
        C.stop('these works wear different clothes: one new work for each')
    if not parts:
        print('nothing is weak')
        return
    begin(new, parts, seeds, home, clothes.pop())


def more(shop, new, spec, seeds, ear=None):
    work, film, lang, i = spec.split(':')
    x = voice_now(shop, work, film, lang, i)
    if ear:
        import earvoice

        x = earvoice.strong(x, *map(float, ear.split(',')), earvoice.clear(lang))
    home = [os.path.abspath(work), i, film, lang]
    begin(new, [x] * len(seeds), seeds, [home] * len(seeds), make.job(work).get('outfit'))


def takes_of_line(new, clothes, name, seeds):
    x = C.read_wav(C.line_folder(name) + '/voice.wav', 48000)
    begin(new, [x] * len(seeds), seeds, [None] * len(seeds), None if clothes == '-' else clothes)


def choose(new, names=()):
    N = {m['id']: m for m in make.job(new)['moments']}
    for tool in (['setlate.py', new], ['lipclose.py', 'work', new]):
        subprocess.run([C.where.python(), f'{C.HERE}/lips/{tool[0]}', *tool[1:]], check=True, capture_output=True)
    B, changed = judged(new), {}
    N = {m['id']: m for m in make.job(new)['moments']}  # setlate.py has written "late"
    works = sorted({m['home'][0] for m in N.values() if m.get('home')})
    for w in works:
        A, J = judged(w), make.job(w)
        S = {m['id']: m for m in J['moments']}
        os.makedirs(w + '/other', exist_ok=True)
        for n, m in N.items():
            if not m.get('home') or m['home'][0] != w or m.get('state') != 'made' or n not in B:
                continue
            i = m['home'][1]
            if names and n not in names:
                continue
            old, now = C.read_wav(f'{w}/voice/{i}.wav'), C.read_wav(f'{new}/voice/{n}.wav')
            if C.alike(old, now) < 0.9:
                print(f'{os.path.basename(w)} {i}: {n} SPEAKS OTHER WORDS, not used')
                continue
            better = n in names or score(B[n]) > score(A[i]) + 0.3
            said = ' | '.join(f'conf {r.get("conf")} dist {r.get("dist")}' for r in (A[i], B[n]))
            print(f'{os.path.basename(w)} {i}: now | {n}: {said} -> {n + " goes in" if better else "stays"}')
            if not better:
                continue
            A[i] = B[n]  # the next one has to be better than this one
            for e in ('.mp4', '-m.mkv'):
                if not os.path.exists(f'{w}/other/{i}{e}'):
                    shutil.copyfile(f'{w}/clips/{i}{e}', f'{w}/other/{i}{e}')
                shutil.copyfile(f'{new}/clips/{n}{e}', f'{w}/clips/{i}{e}')
            S[i].update(seed=m['seed'], late=m.get('late', C.LATE), take=S[i].get('take', 1) + 1)
            changed.setdefault(':'.join([w, *m['home'][2:]]), []).append(i)
        C.write_json(w + '/job.json', J)
    print('changed:', json.dumps(changed) if changed else 'nothing')
    for k, v in changed.items():
        print(f'cut again: works.py film <workshop> {k}:{",".join(v)}')


def main(a):
    ear = None
    if '--ear' in a[:-1]:
        i = a.index('--ear')
        ear = a[i + 1]
        del a[i : i + 2]
    c, a = (a[0], [x.rstrip('/') for x in a[1:]]) if a else ('', [])
    if c == 'weak' and len(a) > 2:
        weak(a[0], a[1], a[2:])
    elif c == 'more' and len(a) > 3:
        more(a[0], a[1], a[2], a[3:], ear)
    elif c == 'line' and len(a) > 3:
        takes_of_line(a[0], a[1], a[2], a[3:])
    elif c == 'choose' and a:
        choose(a[0], a[1:])
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
