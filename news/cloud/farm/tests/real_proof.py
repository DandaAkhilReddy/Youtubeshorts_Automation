"""python3 tests/real_proof.py <workshop> <film> <language> [<new folder>]: would a rented computer draw this film as we do? Free.

Nothing is sent and nothing is rented: the closed root folder of a drawing computer is built here (by links, so it needs
almost no room), with exactly the files that farm.py would send. The three test frames are drawn once in the usual place
and once in there, without network, and compared as the rented computer does it. Then one reference is changed: that must
be noticed. So it has to say "alike: True" and then "alike: False".
Do this after a change of the kit, of Node or of the browser, before you rent anything. Needs root, 3 GB of memory.
"""

import importlib.util
import os
import shutil
import sys
import time

if not 4 <= len(sys.argv) <= 5:
    sys.exit(__doc__)
SHOP, film, lang = sys.argv[1:4]
D = os.path.abspath(sys.argv[4]) if len(sys.argv) == 5 else f'/var/tmp/real-proof-{os.getpid()}'
shm = f'/dev/shm/real-proof-{os.getpid()}'
os.environ.update(FARM_SHOP=SHOP, FARM_STATE=shm + '/state.json', FARM_SUMS=D + '/sums.json')
H = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location('farm', H + '/farm.py')
F = importlib.util.module_from_spec(spec)
spec.loader.exec_module(F)
began = time.time()


def said(m):
    print(f'{time.time() - began:5.0f} s  {m}', flush=True)


def root(w, R):
    """the list of farm.py -> a root folder; what farm.build() makes of the package, here with links to the real files"""
    for p in w['empty']:
        os.makedirs(R + p)
    copied = 0
    for p in w['files']:
        os.makedirs(os.path.dirname(R + p), exist_ok=True)
        try:
            os.link(p, R + p)
        except OSError:  # another disk
            shutil.copy2(p, R + p)
            copied += os.path.getsize(p)
    for p, t in w['links'].items():
        os.makedirs(os.path.dirname(R + p), exist_ok=True)
        if not os.path.lexists(R + p):
            os.symlink(t, R + p)
    for p, t in w['made'].items():
        os.makedirs(os.path.dirname(R + p), exist_ok=True)
        with open(R + p, 'w') as f:
            f.write(t)
    return copied


try:
    os.makedirs(D)
    os.makedirs(shm)
    S, r = F.Folder(D + '/storage'), {'id': 1}
    key = F.key(1, True)
    F._vm = type('V', (), {'S': S})
    J = [F.Kit(film, lang, None, True)]
    said(f'{len(J[0].status())} pieces')
    P = F.proof(J, r)
    w, kind, _ = F.want(J)
    size = sum({x[0]: x[1] for x in w['files'].values()}.values()) / 1e6
    said(f'{len(w["files"])} files, {size:.0f} MB; copied, not linked: {root(w, D + "/root0") / 1e6:.0f} MB')
    m = F.Machine.__new__(F.Machine)
    m.C, m.J, m.S, m.P, m.D, m.w = {'shm': shm, 'key': key}, {'proof': P}, S, F.prefix(r), D, w
    m.lines, m.phases, m.t0, m.procs = [], {}, time.time(), set()
    first = m.alike()
    said(f'alike: {first}')
    from PIL import Image, ImageDraw

    n = f'{F.prefix(r)}proof/{P["frames"][1]}.png'
    with open(D + '/x.png', 'wb') as f:
        f.write(F.crypt(key, S.get(n), back=True))
    im = Image.open(D + '/x.png').convert('RGB')
    x, y = im.size[0] // 2, im.size[1] // 2
    colour = tuple((c + 60) % 256 for c in im.getpixel((x, y)))
    ImageDraw.Draw(im).rectangle((x, y, x + 40, y + 40), fill=colour)
    im.save(D + '/x.png')
    with open(D + '/x.png', 'rb') as f:
        S.put(n, F.crypt(key, f.read()))
    second = m.alike()
    said(f'one reference changed in 40 x 40 points, alike: {second}')
    sys.exit(0 if first and not second else 1)
finally:
    shutil.rmtree(D, ignore_errors=True)
    shutil.rmtree(shm, ignore_errors=True)
