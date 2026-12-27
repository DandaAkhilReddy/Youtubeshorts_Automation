# a toy film for the dry tests: pieces are text files, render.py "renders" them. Executed inside farm.py (FARM_EXTRA)
class Toy:
    n = 'toy'
    env = {}
    join = 'toy join'

    def __init__(self, ids=None):
        self.ids, self.name, self.T = ids, 'toy', E['TOY']

    def status(self):
        return [
            {
                'job': 'toy',
                'id': i,
                'scene': i,
                'frames': f,
                'todo': not os.path.exists(f'{self.T}/pieces/{i}.mp4'),
                'bad': '',
                'cmd': [sys.executable, self.T + '/render.py', i],
                'out': '/dev/shm/out',
                'file': i + '.mp4',
            }
            for i, f in rd(self.T + '/film.json').items()
        ]

    def files(self, t):
        t.add(self.T + '/render.py', 'P')
        t.add(self.T + '/film.json', 'F')
        t.add(self.T + '/face.txt', 'X')

    def proof(self):
        return {
            'cmd': [sys.executable],
            'frames': [3, 8],
            'script': '''import json, os, struct, sys, zlib
out, frames = sys.argv[1], sys.argv[2:]; os.makedirs(out, exist_ok=True); w = json.load(open(%r)); c = json.load(open(os.environ['GPAGENT'])) if 'SHM' in os.environ else {}
part = lambda t, b: struct.pack('>I', len(b)) + t + b + struct.pack('>I', zlib.crc32(t + b))
for f in frames:                                               # a small grey picture; machine w['other'] draws one place of it differently
    row = lambda y: b'\\0' + bytes(90 + int(f) + (40 if 'k' in c and c['k'] == w.get('other') and 24 <= x < 32 and 24 <= y < 32 else 0) for x in range(64)); open(f'{out}/{f}.png', 'wb').write(b'\\x89PNG\\r\\n\\x1a\\n' + part(b'IHDR', struct.pack('>IIBBBBB', 64, 64, 8, 0, 0, 0, 0)) + part(b'IDAT', zlib.compress(b''.join(row(y) for y in range(64)))) + part(b'IEND', b''))
'''
            % (self.T + '/ways.json'),
        }

    def mark(self, d, p):
        return 'fine'

    def take(self, p, file, d):
        assert not os.path.exists(f'{self.T}/pieces/{d["name"]}'), 'a piece came twice'
        deliver(p, f'{self.T}/pieces/{d["name"]}')


KINDS['toy'] = Toy
programs = shared = lambda t: None
if E.get('TOY_CLOSED'):
    del Toy.proof
# the whole way of a real machine: layers, root folders, chroot, no network; only sh, cat and mkdir are in the package
if E.get('TOY_CLOSED'):

    def programs(t):
        for p in ('/bin/sh', '/usr/bin/cat', '/usr/bin/mkdir', '/lib64/ld-linux-x86-64.so.2'):
            t.add(p, 'P')
            for l in re.findall(r'(/\S+) \(0x', subprocess.run(['ldd', p], capture_output=True, text=True).stdout):
                t.add(l, 'P')

    old = Toy.status
    Toy.status = lambda s: [{**p, 'cmd': ['sh', s.T + '/render.sh', p['id']]} for p in old(s)]
    Toy.files = lambda s, t: (
        t.add(s.T + '/render.sh', 'X'),
        t.add(WT + '/package.json', 'X'),
        t.add(s.T + '/film.json', 'F'),
        t.add(s.T + '/face.txt', 'X'),
    )
