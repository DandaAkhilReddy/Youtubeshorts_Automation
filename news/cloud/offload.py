#!/usr/bin/env python3
"""offload.py: the list of everything that another computer would need to go on, and room on this one. Needs az, signed in.

  offload.py list [<list.tsv>]         writes the list of news/work (local file <TAB> name in the storage) and says how much
                                       it is. Free, sends nothing. Then, at the end of every day:
                                         store.py put <list.tsv> 24        and        store.py check <list.tsv> quick
  offload.py files [--go] <folder> ... pictures and clips of 20 kB and more in folders of FINISHED films, named inside
                                       news/work (days/2026-01-31/robot-washes-dishes, w1/data/robot): without --go only
                                       how much room it would make. With --go they are sent, every single one is read again
                                       and compared with the storage, and only when ALL are equal they leave this computer
A new computer gets everything back with:   store.py get work news/work        one folder:  store.py get work/w1 news/work/w1

Not in the list: what is made again by itself (Python, caches, previews, half files, the checksums that store.py remembers),
links, joined films (they are handed over and big), the presenter's cut-out pictures (away.sh host keeps them as one file for
each film), and nothing that looks like a key or a sign-in. The names of what left lie in WORK/cloud/away/, one list for each time.
A file with a second name (hard link) somewhere else stays: taking away one name would win no room.
Voices, words, plans and texts always stay.
"""

import collections
import os
import re
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import settings  # noqa: E402

WORK = settings.where.WORK
NEVER = {'venv', 'node_modules', '__pycache__', 'out', 'stills', 'host', 'hostfit', 'hostshadow', 'site-packages'}
JOINED = re.compile(r'(-uhd|[ -]4[kK])\.mp4$')
SECRET = re.compile(
    r'(signin|token|secret|credential|password)[^/]*\.(json|txt)$|\.(pem|key|pfx|p12)$|(^|/)id_(rsa|ed25519)|(^|/)\.env',
    re.I,
)
HEAVY = ('.png', '.webp', '.jpg', '.jpeg', '.mp4', '.mkv', '.webm', '.mov')
LEAST = 20000
# store.py writes it anew at the end of every "put": in the list it would never be equal
MEMORY = settings.STATE + '/md5.tsv'


def name(path):
    return 'work/' + os.path.relpath(path, WORK).replace(os.sep, '/')


def walk(folder):
    """every file under a folder of WORK that belongs into the storage"""
    for d, ds, fs in os.walk(folder):
        ds[:] = sorted(x for x in ds if x not in NEVER and not x.startswith('.'))
        if os.path.dirname(d) == WORK and 'pieces' in ds:
            ds.remove('pieces')  # the drawn 4K pieces that away.sh rest has laid there
        for f in sorted(fs):
            p = f'{d}/{f}'
            if f.startswith('.') or p == MEMORY or f.endswith(('.part', '.lock', '.tmp')) or '\t' in p or '\n' in p:
                continue
            if os.path.islink(p) or not os.path.isfile(p) or not os.path.getsize(p):
                continue
            if SECRET.search(p):
                print('NEVER STORED:', p)
            elif not JOINED.search(p):
                yield p


def write(path, files):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path + '.new', 'w', encoding='utf-8') as f:
        f.writelines(f'{p}\t{name(p)}\n' for p in files)
    os.replace(path + '.new', path)


def everything(path):
    files = list(walk(WORK))
    write(path, files)
    size = collections.Counter()
    for p in files:
        size[name(p).split('/')[1]] += os.path.getsize(p)
    for k, n in size.most_common():
        print(f'  {n / 1e6:10.1f} MB  {k}')
    n = sum(size.values())
    print(f'{len(files)} files, {n / 1e6:.0f} MB, about {n / 1e9 * 0.02:.2f} dollars a month -> {path}')
    return 0


def store(*a):
    r = subprocess.run(
        [sys.executable, HERE + '/store.py', *a], stdin=subprocess.DEVNULL, capture_output=True, text=True
    )
    last = (r.stdout.strip().split('\n') or [''])[-1]
    print(last or r.stderr.strip()[-600:], flush=True)
    return r.returncode, r.stdout


def files(folders, go):
    links = collections.defaultdict(list)
    for folder in folders:
        d = os.path.realpath(os.path.join(WORK, folder))
        if not d.startswith(os.path.realpath(WORK) + os.sep) or not os.path.isdir(d):
            sys.exit(f'{folder} is no folder of {WORK}')
        for p in walk(os.path.join(os.path.realpath(WORK), os.path.relpath(d, os.path.realpath(WORK)))):
            if p.lower().endswith(HEAVY) and (s := os.stat(p)).st_size >= LEAST:
                links[(s.st_dev, s.st_ino, s.st_nlink, s.st_size)].append(p)
    whole = {k: sorted(set(l)) for k, l in links.items() if len(set(l)) == k[2]}
    out = [p for l in whole.values() for p in l]
    print(f'{len(out)} files, {sum(k[3] for k in whole) / 1e6:.0f} MB of room')
    if not go or not out:
        print('Nothing was sent or deleted. The same call with --go does it' if out else 'nothing to do')
        return 0
    settings.need_azure() if not os.environ.get('STORE_URL') else None
    path = time.strftime(settings.folder('away') + '/%Y-%m-%d-%H%M%S.tsv', time.gmtime())
    write(path, out)
    if store('put', path, '24')[0]:
        sys.exit('NOT SENT: nothing left this computer')
    code, said = store('check', path)
    if code or not re.search(rf'^CHECKED {len(out)} files, \d+ MB: 0 not equal$', said, re.M):
        sys.exit('NOT EQUAL OR NOT CHECKED: nothing left this computer')
    for p in out:
        os.unlink(p)
    print(f'{len(out)} files left this computer; their names: {path}')
    return 0


def main(a):
    if a[:1] == ['list'] and len(a) < 3:
        return everything(a[1] if len(a) > 1 else settings.folder('away') + '/everything.tsv')
    go, a = '--go' in a, [x for x in a if x != '--go']
    if a[:1] == ['files'] and len(a) > 1 and not any(x.startswith('-') for x in a):
        return files(a[1:], go)
    print(__doc__)
    return 0 if a[:1] in (['help'], ['--help'], ['-h']) else 2


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
