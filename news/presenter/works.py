#!/usr/bin/env python3
"""works.py: everything between the finished clips and the film, for one or several works, in the right order.

  python3 works.py lips <work> [<work> ...] [--sure M2:1.32]     the lips: timed, closed at m b p, judged; and the face check
  python3 works.py film <workshop> <work>:<film>:<lang>[:<id,id>] ...     the same, then cut out, laid into the film and placed
  python3 works.py place <workshop> <work>:<film>:<lang> ...     only: tells the film where each clip begins (after a new plan)
  python3 works.py look <workshop> <film> <lang>                 two pictures of every appearance, as the film shows them

A work is WORK/clips/<set>/<name>; "film" waits for nothing: what is not made yet is named and left out.
For every work, one after the other:
  lips/setlate.py    how early are the lips of each clip -> "late" in job.json
  lips/lipclose.py   closes open lips at m, b, p (the untouched clips stay in <work>/open)
  lips/lipjudge.py   LIKE REAL / GOOD / NOT GOOD ENOUGH, against real videos -> <work>/judge.txt
  face/check.py      calm face, normal teeth -> <work>/check.txt, mouths.jpg
  make.py cut        the pictures for the film -> <workshop>/data/<film>/<lang>/host
  face/open_eyes.py  only looks: are the eyes open in the first picture of the film? People see it as the cover
  tools/order.py place, and for a film in the form "split" or "reel": kit host --slim, which makes its pictures small
With ids behind the language (after one new take) only these are timed, closed and cut anew. The others would come out a quarter
of a picture different, and three more pieces of a finished film would be old.
Free, all on this computer. A clip of 3 seconds takes about a minute of one core, most of it the cut-out. For many clips
at once news/cloud can rent computers. Weak clips: takes.py. Needs lips/setup.sh once.
"""

import os
import re
import subprocess
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402
import make  # noqa: E402

PY, where = C.where.python(), C.where


def run(*a, keep=None):
    """Runs a tool. keep: a file for everything it says; only its errors come out then. -> what it said, exit code"""
    for tries in range(4):
        r = subprocess.run([PY, *map(str, a)], capture_output=True, text=True)
        if r.returncode != -9:
            break
        # the system killed it for lack of memory, without a word. Unnoticed the lips would stay open
        print(f'{os.path.basename(str(a[0]))} was killed: not enough memory. Once more in 20 seconds', flush=True)
        time.sleep(20)
    if r.returncode == -9:
        C.stop(
            f'{os.path.basename(str(a[0]))}: not enough memory, four times. Close other programs and give the command again'
        )
    if keep:
        with open(keep, 'w', encoding='utf-8') as f:
            f.write(r.stdout)
    # 1 is a verdict ("look at this one"); anything with a traceback is a fault
    if r.returncode not in (0, 1) or 'Traceback' in r.stderr or 'NOT DONE' in r.stderr:
        C.stop(f'{os.path.basename(str(a[0]))}: {r.stderr.strip()[-500:]}')
    return r.stdout, r.returncode


def lips(work, more=(), only=()):
    """-> the lines of the judge. only: the ids that are timed and closed; the others stay as they were"""
    n, L = os.path.basename(work), C.HERE + '/lips/'
    if not any(m.get('state') == 'made' for m in make.job(work)['moments']):
        print(f'{n}: no clip is here yet')
        return ''
    run(L + 'setlate.py', work, *only, keep=work + '/late.txt')
    more = [*more, *(['--only', ','.join(only)] if only else [])]
    said, _ = run(L + 'lipclose.py', 'work', work, *more, keep=work + '/close.txt')
    print(said.strip())
    judged, _ = run(L + 'lipjudge.py', 'work', work, keep=work + '/judge.txt')
    print(judged.strip())
    checked, _ = run(C.HERE + '/make.py', 'check', work, keep=work + '/check.txt')
    for x in checked.split('\n'):
        if 'LOOK' in x or x.startswith('lips over'):
            print(x)
    return judged


def film(shop, spec):
    work, name, lang, *ids = spec.split(':')
    host = f'{where.shop(shop)}/data/{name}/{lang}/host'
    ids = ids[0].split(',') if ids else []
    lips(work, only=ids)
    run(C.HERE + '/make.py', 'cut', work, host, *ids)
    print(f'{os.path.basename(work)}: cut out and laid into {host}')
    first = next((m for m in make.job(work)['moments'] if m['from'] < 0), None)
    if first and (not ids or first['id'] in ids):
        print(run(C.HERE + '/face/open_eyes.py', 'look', f'{host}/{first["id"]}', -first['from'])[0].strip())
    place(shop, spec)


def place(shop, spec):
    work, name, lang, *_ = spec.split(':')
    folder = f'{where.shop(shop)}/data/{name}/{lang}'
    orders = work + '.orders.json'
    if not os.path.exists(orders):
        C.stop(f'{orders} is not there: news/tools/begin_film.py writes it when it orders the clips')
    if not os.path.exists(folder + '/plan.json'):
        print(f'{name} {lang}: no plan yet; when it is there: works.py place {shop} {spec}')
        return
    print(run(where.NEWS + '/tools/order.py', 'place', orders, folder + '/host')[0].strip())
    if re.search(r'"form": ?"(split|reel)"', open(folder + '/plan.json', encoding='utf-8').read()):
        r = where.kit(shop, 'host', name, lang, '--slim', capture_output=True, text=True)
        print('\n'.join((r.stdout + r.stderr).strip().split('\n')[-2:]))


def look(shop, name, lang):
    import glob

    from PIL import Image

    p = C.read_json(f'{where.shop(shop)}/data/{name}/{lang}/plan.json')
    at = [f for m in p['moments'] for f in (m['from'] + min(12, m['frames'] // 4), m['from'] + m['frames'] * 2 // 3)]
    if not at:
        C.stop('the presenter is not in this film')
    out = f'{where.FAST}/look/{name}-{lang}'
    os.makedirs(out, exist_ok=True)
    for f in glob.glob(out + '/*.*'):
        os.remove(f)
    a = ['stills', name, lang, *map(str, at), '--scale', '0.25', '--concurrency', '2', '--out', out]
    r = where.kit(shop, *a, capture_output=True, text=True)
    files = sorted(
        f for f in glob.glob(out + '/*.*') if f.endswith(('.png', '.jpg', '.jpeg', '.webp')) and 'sheet' not in f
    )
    if r.returncode or not files:
        C.stop('the kit drew nothing: ' + (r.stderr or r.stdout).strip()[-400:])
    ims = [Image.open(f).convert('RGB') for f in files]
    w, h = ims[0].size
    n = 8 if h > w else 4
    sheet = Image.new('RGB', (n * w, -(-len(ims) // n) * h))
    for i, im in enumerate(ims):
        sheet.paste(im, (i % n * w, i // n * h))
    sheet.thumbnail((2000, 2400))
    sheet.save(out + '.jpg', quality=85)
    print(out + '.jpg', len(ims), 'pictures')


def main(a):
    more = []
    if '--sure' in a[:-1]:
        i = a.index('--sure')
        more = a[i : i + 2]
        del a[i : i + 2]
    c, a = (a[0], [x.rstrip('/') for x in a[1:]]) if a else ('', [])
    if c == 'lips' and a:
        said = '\n'.join([lips(w, more) for w in a])
        return int(any(x.startswith('NOT GOOD ENOUGH') for x in said.split('\n')))
    if c in ('film', 'place') and len(a) > 1 and all(2 <= x.count(':') <= 3 for x in a[1:]):
        for x in a[1:]:
            (film if c == 'film' else place)(a[0], x)
        return 0
    if c == 'look' and len(a) == 3:
        return look(*a)
    sys.exit(__doc__)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]) or 0)
