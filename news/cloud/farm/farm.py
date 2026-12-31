#!/usr/bin/env python3
"""farm.py: draws films in 4K on rented computers in your own Azure, in pieces, then deletes the computers.

  farm.py run --shop <workshop> <jobs>                         the plan: pieces, computers, minutes, dollars. Starts nothing
  farm.py run --go --budget <dollars> --shop <workshop> <jobs> [--minutes 90] [--machines 4] [--tabs n]
                                    SPENDS. Called again while its computers run, it goes on with them
  farm.py state | cost              what runs; what it cost. A computer that has switched itself off is deleted and booked here
  farm.py down                      ends a running farm program, deletes every computer of the group (also one that no file
                                    here knows), brings the finished pieces, deletes the private files, books the minutes
  farm.py bring                     finished pieces that wait here (the disk was full) -> their folders
  farm.py pack --shop <workshop> <jobs> [--to <folder>]        what a computer needs, with sizes; free
Jobs: kit <film> <language> [<language>]; several in one call are fine. Only pieces that are missing or old are drawn;
kit:<ids> names pieces (kit:02a,M3 my-film en). --draft lets grey figures through, as in the kit.
Groups: every group of news/config.json (cloud.azure.farms) stands in its own region and works by itself: --group farm2,
or FARM_GROUP. The one beside your storage comes first: there is no traffic between regions to pay. Azure gives a new subscription few processor cores in each region, so three regions draw three films at
once. next.sh puts films in a line for a group.

Afterwards the kit joins the pieces here: KIT_CONFIG=... node news/kit/kit.mjs render <film> <language> --uhd (it is printed).

The pieces without the presenter can be drawn while the clips are still being made: kit.mjs render ... --uhd --status names
the pieces, kit:<ids> draws only those.

How it works. The computers draw with the VERY SAME programs as this one: Node, the browser, ffmpeg and every library they
need are packed here and unpacked there into a closed root folder without network. So no installing, and the same
pictures. Before a computer gets work it draws three test frames that were also drawn here; when they differ visibly it
takes no pieces. One common list, long pieces first; a piece that failed is given to another computer once more. Programs
and photographs stay in your storage and are sent once; code, data and every picture of a face go each time, closed with a
key of this run (AES-256), and are deleted at the end. The key is only in state.json.key here and in the order.
Hard won: one browser with more than about 5 tabs runs a 16 GB computer out of memory (1.3 GB a browser, 0.5 a tab, 2.5
for the encoders); an order that was cancelled can still make a disk or an address a moment later, so "gone" means two
looks some time apart; Azure's list of what exists is some seconds behind.

Needs: Linux on x86-64, az (signed in), openssl, vm.py prep once for the region. ../vm (storage, watchdog), ../money (book).
farm.py machine and farm.py inside run on the rented computers. Only one farm program works in a group at a time.
"""

import builtins, concurrent.futures as cf, base64, platform, fcntl, glob, gzip, hashlib, importlib.util, io, json, math, os, re, shutil, signal, stat, struct, subprocess, sys, tarfile, tempfile, threading, time, traceback, urllib.error

H = os.path.dirname(os.path.abspath(__file__))
E = os.environ
SELF = os.path.abspath(__file__)
sys.path.insert(0, os.path.dirname(H))
try:
    import settings
# on a rented computer: there its own config.json says everything
except ImportError:
    settings = None


# --group and --shop are read before anything else: names and folders come from them
def named(option, default):
    return sys.argv[sys.argv.index(option) + 1] if option in sys.argv[:-1] else default


WT = settings.where.ROOT if settings else '/'  # the repository: the kit runs from here
FARMS = settings.FARMS if settings else {'farm': ''}  # group -> region (news/config.json)
G = named('--group', E.get('FARM_GROUP') or next(iter(FARMS)))
if G not in FARMS:
    sys.exit(f'there is no group "{G}" in news/config.json (cloud.azure.farms): {", ".join(FARMS)}')
# how its computers and its private files are called: two groups never meet
NAME = f'vm-{G}-'
PRE = f'{G}/run/'
# the workshop whose films are drawn: WORK/<shop>/kit.local.json
SHOP = named('--shop', E.get('FARM_SHOP') or '')
# fastest first: the two AMD sizes have eight whole cores, the others four with two threads
SIZES = [
    ('Standard_F8as_v6', 'StandardFasv6Family', 'NVMe'),
    ('Standard_F8als_v6', 'StandardFalsv6Family', 'NVMe'),
    ('Standard_D8s_v6', 'StandardDsv6Family', 'NVMe'),
    ('Standard_F8s_v2', 'standardFSv2Family', ''),
]
IMAGE = ('Canonical', 'ubuntu-24_04-lts', 'server', 'latest')
REGION = FARMS[G]
# a size that Azure does not offer you there (news/config.json, cloud.azure.not_offered) would cost a try each time
SIZES = [s for s in SIZES if s[0] not in (settings.NOT_OFFERED.get(REGION, []) if settings else [])]
# dollars an hour for one machine with disk and address: Azure's bill said 0.654 + 0.018 for the dearest size
# (December 2026, southcentralus); minutes reserved for deleting
PRICE = 0.70
GRACE = 5
CORES = 8
# FARM_DAY: a limit in dollars for the drawing of one UTC day, beside your limit for everything; data between regions
# and back here, booked once a run (a guess on the safe side)
DAY = float(E.get('FARM_DAY') or 0)
ALL = DAY or 1e6
# beside your storage most of the traffic is free
DATA = 0.15 if settings and REGION == settings.REGION else 0.20
# a machine whose test frame differs more than this (of 255, middle of any 8 x 8 points) takes no pieces
DIFFER = 3
OWN = f'{settings.STATE}/{G}' if settings else '/farm'
STATE = E.get('FARM_STATE') or OWN + '/state.json'
BACK = E.get('FARM_BACK') or OWN + '/back'
SUMS = E.get('FARM_SUMS') or OWN + '/sums.json'
STEP = float(E.get('FARM_STEP', 10))
QUIET = float(E.get('FARM_QUIET', 150))
BOOT = float(E.get('FARM_BOOT', 720))
GAP = float(E.get('FARM_GAP', 30))


# a full disk or a closed window must never stop the clearing away
def print(*a, **k):
    try:
        builtins.print(*a, **k)
    except (OSError, ValueError):
        pass


def load(n, p):
    sp = importlib.util.spec_from_file_location(n, p)
    m = importlib.util.module_from_spec(sp)
    sp.loader.exec_module(m)
    return m


def rd(p, d=None):
    return json.load(open(p)) if os.path.exists(p) else d


def wr(p, x):
    """whole or not at all: on a full disk the old file stays and the error is seen"""
    os.makedirs(os.path.dirname(p), exist_ok=True)
    try:
        with open(p + '.tmp', 'w') as f:
            json.dump(x, f, indent=1)
            f.flush()
            os.fsync(f.fileno())
    except OSError:
        if os.path.exists(p + '.tmp'):
            os.remove(p + '.tmp')
        raise
    os.replace(p + '.tmp', p)


def crypt(key, b=None, src=None, dst=None, back=False):
    """closes (back: opens) bytes or a file with the key of the run: AES-256, by openssl, which every Ubuntu has"""
    r = subprocess.run(
        [*SSL, *(['-d'] if back else []), *(['-in', src, '-out', dst] if src else [])],
        input=b,
        stdin=None if b is not None else subprocess.DEVNULL,
        capture_output=True,
        env={**E, 'FARMKEY': key},
    )
    if r.returncode:
        raise RuntimeError('openssl: ' + r.stderr.decode('utf-8', 'replace')[-200:])
    return r.stdout


SSL = ['openssl', 'enc', '-aes-256-ctr', '-pbkdf2', '-pass', 'env:FARMKEY']
dumps = lambda x: json.dumps(x, separators=(',', ':')).encode()


def sha(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        while b := f.read(1 << 20):
            h.update(b)
    return h.hexdigest()


# ================================================================ what a machine needs
NM = WT + '/node_modules'
TOOLS = {b: shutil.which(b) for b in ('sh', 'stat', 'nice', 'env', 'cat', 'uname', 'ffmpeg', 'ffprobe', 'node')}
ENV = {
    'PATH': ':'.join(dict.fromkeys([*(os.path.dirname(p) for p in TOOLS.values() if p), '/usr/bin', '/bin'])),
    'HOME': '/root',
    'LANG': 'C.UTF-8',
    'TMPDIR': '/tmp',
}
MADE = {
    '/etc/passwd': 'root:x:0:0:root:/root:/bin/sh\n',
    '/etc/group': 'root:x:0:\n',
    '/etc/hosts': '127.0.0.1 localhost\n::1 localhost\n',
    '/etc/nsswitch.conf': 'passwd: files\ngroup: files\nhosts: files\n',
}
EMPTY = ['/tmp', '/proc', '/dev', '/sys', '/run', '/root', '/var/tmp']


class Tree:
    """files under their own absolute paths; the machine sees them in a root folder of its own. P: programs, F:
    photographs (both stay in the container), X: code, data and every picture of the presenter (goes at the end)"""

    def __init__(self):
        self.files, self.links = {}, {}

    def add(self, p, kind):  # one file with every symbolic link on the way to it
        n, at, left = 0, '', [x for x in p.split('/') if x]
        while left:
            c = left.pop(0)
            if c == '..':
                at = os.path.dirname(at)
                continue
            q = at + '/' + c
            if os.path.islink(q):
                t = os.readlink(q)
                self.links[q] = t
                n += 1
                assert n < 40, p
                if t.startswith('/'):
                    at = ''
                left = [x for x in t.split('/') if x and x != '.'] + left
            else:
                at = q
        if os.path.isfile(at):
            self.files[at] = 'X' if self.files.get(at) == 'X' else kind
        return at

    def dir(self, d, kind, skip=lambda p: False):
        d = self.add(d, kind)
        for a, ds, fs in os.walk(d):
            ds[:] = [
                x
                for x in ds
                if x != '__pycache__'
                and not skip(f'{a}/{x}')
                and not (os.path.islink(f'{a}/{x}') and not self.links.update({f'{a}/{x}': os.readlink(f'{a}/{x}')}))
            ]
            for f in fs:
                if not skip(f'{a}/{f}'):
                    self.add(f'{a}/{f}', kind(f'{a}/{f}') if callable(kind) else kind)


def packages(names):  # node packages and everything they lean on
    seen, q = set(), [(n, os.path.dirname(NM)) for n in names]
    while q:
        n, d = q.pop()
        while not os.path.exists(f'{d}/node_modules/{n}/package.json'):
            if d == os.path.dirname(NM):
                d = None
                break
            d = os.path.dirname(d)
        if d is None or f'{d}/node_modules/{n}' in seen:
            continue
        p = f'{d}/node_modules/{n}'
        seen.add(p)
        j = rd(p + '/package.json')
        q += [(x, p) for k in ('dependencies', 'optionalDependencies') for x in j.get(k, {})]
    return seen


def package_files(t, names):
    for p in packages(names):
        t.dir(
            p,
            'P',
            lambda q: q.endswith(('/node_modules', '.map', '.d.ts')) or '/@fontsource/' in q and q.endswith('.woff'),
        )


def machine_code(p):  # a program or a library, not a script
    with open(p, 'rb') as f:
        return f.read(4) == b'\x7fELF'


def browser_files(p):
    """the browser with everything beside it. It may be a small script that starts the real one: then every file that
    the script names comes along"""
    if machine_code(os.path.realpath(p)):
        return [os.path.dirname(os.path.realpath(p))], [os.path.realpath(p)]
    named_ = [
        x
        for x in re.findall(r'(/[\w./+-]+)', open(p, errors='replace').read())
        if os.path.isfile(x) and x.startswith(('/opt', '/usr/lib', '/usr/local', os.path.dirname(p)))
    ]
    real = [x for x in named_ if machine_code(os.path.realpath(x))]
    return [os.path.dirname(os.path.realpath(x)) for x in real if '/usr/bin' not in x], [p, *named_]


def here():
    """the computers draw with the very programs of this one, so this one has to be like them"""
    if platform.system() != 'Linux' or platform.machine() != 'x86_64':
        sys.exit(
            'farm.py takes the programs of this computer along (Node, the browser, ffmpeg), so it only works from Linux on an x86-64 processor (also in WSL). Draw here, or call it from such a computer'
        )
    lack = [b for b, p in TOOLS.items() if not p] + [b for b in ('ldd', 'openssl') if not shutil.which(b)]
    if lack:
        sys.exit(f'not installed: {", ".join(lack)} (npm run news -- setup says how)')


def programs(t, browser=None):
    here()
    ld = [*TOOLS.values()]
    browser = browser or kit_says()['browser']
    folders, files = browser_files(browser)
    ld += files
    # opened by name while Chromium runs
    lib = '/usr/lib/x86_64-linux-gnu/'
    nss = [
        lib + x
        for x in (
            'libsoftokn3.so',
            'libfreebl3.so',
            'libfreeblpriv3.so',
            'libnssckbi.so',
            'nss/libsoftokn3.so',
            'nss/libfreebl3.so',
            'nss/libfreeblpriv3.so',
            'nss/libnssckbi.so',
            'libnss_files.so.2',
            'libnss_dns.so.2',
            'libresolv.so.2',
        )
        if os.path.exists(lib + x)
    ]
    t.add('/bin/sh', 'P')
    t.add('/lib64/ld-linux-x86-64.so.2', 'P')
    t.add('/etc/ld.so.cache', 'P')
    t.add(browser, 'P')
    for d in settings.PACK if settings else []:  # news/config.json, cloud.pack
        for a, _, fs in os.walk(d):
            ld += [f'{a}/{f}' for f in fs if re.search(r'\.so(\.|$)', f)]
        if os.path.isdir(d):
            t.dir(d, 'P')
        else:
            t.add(d, 'P')
    for p in ld + nss:
        t.add(p, 'P')
        for l in re.findall(r'(/\S+) \(0x', subprocess.run(['ldd', p], capture_output=True, text=True).stdout):
            t.add(l, 'P')
    for d in (
        *folders,
        '/etc/fonts',
        '/usr/share/fonts',
        '/usr/share/fontconfig',
        '/var/cache/fontconfig',
        '/usr/lib/locale/C.utf8',
        '/usr/lib/x86_64-linux-gnu/gconv',
    ):
        if os.path.exists(d):
            t.dir(d, 'P')
    t.add(WT + '/node_modules', 'P')
    t.add('/usr/share/zoneinfo/Etc/UTC', 'P')
    package_files(
        t,
        [
            '@remotion/bundler',
            '@remotion/renderer',
            '@remotion/fonts',
            'remotion',
            'react',
            'react-dom',
            'esbuild',
            'zod',
            '@fontsource/anek-latin',
            '@fontsource/anek-telugu',
            '@fontsource/jetbrains-mono',
        ],
    )
    # what the native parts of the packages lean on
    for p in [p for p in t.files if p.startswith(NM) and ('/compositor-' in p or p.endswith('.node'))]:
        r = subprocess.run(
            ['ldd', p], capture_output=True, text=True, env={**E, 'LD_LIBRARY_PATH': os.path.dirname(p)}
        ).stdout
        [t.add(l, 'P') for l in re.findall(r'(/\S+) \(0x', r)]
        if 'not found' in r and '-gnu/' in p:
            print('WARNING', p, re.findall(r'(\S+) => not found', r))


FACES = re.compile(r'/(host|hostshadow|hostfit|presenter|film|host-[a-z]+)(/|$)|/gen/channel')
# a face is never kept in the storage
picture = lambda p: 'X' if FACES.search(p) or not re.search(r'\.(png|jpe?g|webp)$', p) else 'F'


def node(*a, env=None):
    r = subprocess.run(
        ['nice', '-n', '10', 'node', *a],
        cwd=WT,
        env={**E, **(env or {})},
        capture_output=True,
        text=True,
        stdin=subprocess.DEVNULL,
    )
    if r.returncode:
        raise SystemExit(f'{" ".join(a)}:\n' + (r.stdout + r.stderr)[-1500:])
    return r.stdout


# over into a folder of another disk, there at once or not at all
def deliver(p, to):
    os.makedirs(os.path.dirname(to), exist_ok=True)
    free = os.statvfs(os.path.dirname(to))
    need = os.path.getsize(p)
    if free.f_bavail * free.f_frsize < need + 200e6:
        raise RuntimeError(f'no room in {os.path.dirname(to)} for {need / 1e6:.0f} MB')
    q = f'{os.path.dirname(to)}/.{os.path.basename(to)}.farm'
    shutil.copyfile(p, q)
    os.replace(q, to)
    os.remove(p)


def shared(t):
    """what the film code takes from the rest of the project, and every package it names"""
    # the kit takes its fonts and the timing of words from there
    for d in ('core', 'video'):
        t.dir(f'{WT}/src/{d}', 'X')
    names = set()
    for f in [f for f in t.files if f.startswith(WT) and f.endswith(('.ts', '.tsx', '.mjs'))]:
        names |= set(
            re.findall(r'''(?:from|import) ?\(?['"]((?:@[\w.-]+/)?[a-z][\w.-]*)(?:/[^'"]*)?['"]''', open(f).read())
        )
    names = {n for n in names if os.path.exists(f'{NM}/{n}/package.json')}
    package_files(t, names)


# draws single 4K frames with the film's own program, stored without loss
PROOF = '''import {mkdirSync} from 'node:fs';
const [out, ...f] = process.argv.slice(2), frames = f.map(Number), root = process.cwd();
const {renderStill} = await import(`${root}/node_modules/@remotion/renderer/dist/index.js`).then((m) => m.default ?? m);
mkdirSync(out, {recursive: true});
OPEN
try { for (const frame of frames) await renderStill({...common, frame, output: `${out}/${frame}.png`, imageFormat: 'png', scale: 2, overwrite: true}); } finally { await film.close(); }
'''


def middle(l, test):
    return next(((x['from'] + x['to']) // 2 for x in l if test(x)), None)


# three different frames: what was found, else the middle of some shots
def three(a, l):
    a = [x for x in a if x is not None]
    return list(dict.fromkeys(a + [middle(l[len(l) * i // 7 :], lambda x: True) for i in (1, 3, 5)]))[:3]


_said = {}


def kit_env():
    return {
        'KIT_CONFIG': f'{settings.where.shop(SHOP)}/kit.local.json',
        'NEWS_WORK': settings.where.WORK,
        'NEWS_FAST': settings.where.FAST,
    }


def kit_says():
    """asked from the kit itself: which browser draws, where the photographs lie, and every entry of the photographs"""
    if SHOP not in _said:
        if not SHOP:
            sys.exit('which workshop? --shop <name> (a folder of news/work with data/ and kit.local.json)')
        o = node(
            '--input-type=module',
            '-e',
            "const lib = await import(process.argv[1] + '/render/lib.mjs'); lib.readPhotos?.(); const {browserPath} = await import(process.argv[1] + '/render/browser.mjs'); console.log('\\nSAYS ' + JSON.stringify({browser: await browserPath(), data: lib.DATA, work: lib.WORK, public: lib.PUBLIC, lines: lib.config.lines, photos: lib.photos}));",
            settings.where.KIT,
            env=kit_env(),
        )
        _said[SHOP] = json.loads(re.search(r'^SAYS (.*)$', o, re.M)[1])
    return _said[SHOP]


class Kit:
    """a film of the kit: news/kit/kit.mjs"""

    n = 'kit'

    @property
    def env(self):
        return {**kit_env(), 'NEWS_BROWSER': kit_says()['browser']}

    def __init__(self, film, lang, ids=None, draft=False):
        self.film, self.lang, self.ids, self.draft, self.name = film, lang, ids, draft, f'kit {film} {lang}'
        K = kit_says()
        self.D, self.W, self.P = K['data'], K['work'], K['public']
        self.folder = f'{self.W}/pieces/{film}-{lang}-uhd'
        self.lock = (rd(kit_env()['KIT_CONFIG']) or {}).get('lock') or self.W + '/render.lock'
        self.join = f'KIT_CONFIG={kit_env()["KIT_CONFIG"]} nice node news/kit/kit.mjs render {film} {lang} --uhd'

    def status(self):
        # stops here when the plan has problems
        if not self.draft:
            node('news/kit/kit.mjs', 'plan', self.film, self.lang, env=kit_env())
        o, grey = [], ''
        for l in node('news/kit/kit.mjs', 'render', self.film, self.lang, '--uhd', '--status', env=kit_env()).split(
            '\n'
        ):
            m = re.match(r"(\d\d[a-z]?) (\S+)(?: (\S+))?\s+f(\d+)-(\d+)\s+(up to date|to render)", l)
            if m:
                o.append(
                    {
                        'job': self.name,
                        'id': m[1],
                        'scene': m[2],
                        'moment': m[3],
                        'frames': int(m[5]) - int(m[4]),
                        'todo': m[6] != 'up to date',
                        'bad': '',
                        'cmd': [
                            'node',
                            'news/kit/kit.mjs',
                            'render',
                            self.film,
                            self.lang,
                            m[1],
                            '--uhd',
                            '--only',
                            *(['--draft'] if self.draft else []),
                        ],
                        'out': f'{self.W}/pieces/{self.film}-{self.lang}-uhd',
                        'file': m[2] + '-*.mp4',
                    }
                )
            if "pictures are missing: " in l:
                grey = l
        small = (
            '1920:1080' if rd(f'{self.D}/{self.film}/{self.lang}/plan.json').get('format') == 'wide' else '1080:1920'
        )
        for p in o:
            # the machine also writes the piece in 1080: nobody has to decode the whole film again for the small copy
            p['small'] = small
            if grey and not self.draft and p['moment'] and re.search(r'\b%s \(' % p['moment'], grey):
                p['bad'] = "the presenter's pictures of %s are missing" % p['moment']
        return o

    def files(self, t):
        N = settings.where.NEWS
        own = lambda p: '/.node-' in p or '/node_modules' in p
        t.dir(N + '/kit', 'X', own)
        [
            t.add(f, 'X')
            for f in (
                kit_env()['KIT_CONFIG'],
                N + '/config.json',
                N + '/config.example.json',
                WT + '/package.json',
                WT + '/tsconfig.json',
            )
            if os.path.exists(f)
        ]
        t.dir(N + '/tools', 'X', lambda p: not os.path.isdir(p) and not p.endswith(('.mjs', '.json')))
        plan = rd(f'{self.D}/{self.film}/{self.lang}/plan.json')
        wide = plan.get('format') == 'wide'
        lines = []
        [t.add(f'{self.D}/{f}', 'X') for f in os.listdir(self.D) if f.endswith('.json')]
        day = f'{self.D}/{self.film}/day.json'
        if os.path.isfile(day):
            t.add(day, 'X')
        # a full video is put together there again: from its Shorts' texts, times, plans and pictures of the presenter
        for film in dict.fromkeys([self.film, *(x['source'][0] for x in plan['shots'] if wide and x.get('source'))]):
            d = f'{self.D}/{film}'
            [
                t.add(f, 'X')
                for f in (d + '/film.json', f'{d}/{self.lang}/words.json', f'{d}/{self.lang}/plan.json')
                if os.path.isfile(f)
            ]
            [
                t.dir(f'{d}/{self.lang}/{x}', 'X')
                for x in ('host', 'hostshadow', 'hostfit')
                if os.path.exists(f'{d}/{self.lang}/{x}')
            ]
            lines += rd(f'{d}/{self.lang}/plan.json').get('lines') or []
        # finished sentences: their pictures lie in the library of lines, the film has only links to them
        for l in lines:
            L = os.path.normpath(f'{kit_says()["lines"]}/{l["name"]}')  # the name begins with the language
            if os.path.exists(L + '/cut'):
                t.add(L + '/line.json', 'X')
                t.dir(L + '/cut', 'X')
        # photographs: of those that stand in the list only what this film shows; everything else in the folder (made
        # by the kit) comes along
        ph = kit_says()['photos']
        found = lambda x: set(re.findall(r'"([^"]+\.(?:png|jpe?g|webp))"', json.dumps(x)))
        rooms = [m['room'] for m in plan['moments'] if m.get('room')]
        used = found(
            [
                ph['plates'][n]
                for n in [
                    y['plate'].split('@')[0]
                    for x in plan['shots']
                    for y in (x, (x.get('cross') or {}).get('other'))
                    if y
                ]
                + [
                    (x.get('extra') or {}).get(k)
                    for x in plan['shots']
                    for k in ('other', 'under', 'front', 'behind')
                ]
                + rooms
                if n in ph['plates']
            ]
        )
        listed = found(ph)
        tall = {k: v['file'] for k, v in ph['tall'].items() if isinstance(v, dict) and v.get('file')}
        used |= {tall[k] for k in used if k in tall}
        listed |= {*tall, *tall.values()}
        # a workshop may reach its photographs through links to folders
        for a, _, fs in os.walk(self.P, followlinks=True):
            if a.startswith(self.P + '/film'):
                continue
            for f in fs:
                r = f'{a}/{f}'[len(self.P) + 1 :]
                if r in used or r not in listed:
                    t.add(f'{a}/{f}', picture(f'{a}/{f}'))

    # three frames that show what can go wrong: the presenter, a scene with depth, text
    def proof(self):
        l = rd(f'{self.D}/{self.film}/{self.lang}/plan.json')['shots']
        use = lambda *a: middle(l, lambda x: x['use'] in a and not x['moment'])
        return {
            'script': PROOF.replace(
                'OPEN',
                "const lib = await import(`${root}/news/kit/render/lib.mjs`); const plan = lib.json(`${lib.langDir(%s, %s)}/plan.json`); lib.readPhotos?.(); const film = await lib.open(plan, frames.map((x) => lib.shotAt(plan, x)), {}); const common = film.common;"
                % (json.dumps(self.film), json.dumps(self.lang)),
            ),
            'frames': three(
                [
                    middle(l, lambda x: x['moment']),
                    use('hardware', 'world', 'cage', 'cable', 'laptop'),
                    use('terminal', 'card', 'monitor'),
                ],
                l,
            ),
        }

    def mark(self, d, p):
        return 'its name'

    def take(self, p, file, d):
        deliver(p, f'{self.folder}/{d["name"]}')


KINDS = {'kit': Kit}
# only the tests: a toy film
if E.get('FARM_EXTRA'):
    exec(compile(open(E['FARM_EXTRA']).read(), 'extra', 'exec'))


def jobs(a, draft=False):
    o, a = [], list(a)
    while a:
        k, _, ids = a.pop(0).partition(':')
        ids = [x for x in ids.split(',') if x] or None
        if k == 'kit':
            if len(a) < 2:
                sys.exit('kit needs a film and a language')
            film = a.pop(0)
            n = len(o)
            while a and re.fullmatch('[a-z]{2}', a[0]):
                o.append(Kit(film, a.pop(0), ids, draft))
            if len(o) == n:
                sys.exit(f'kit {film}: which language?')
        elif k in KINDS:
            o.append(KINDS[k](ids))
        else:
            sys.exit(f'no such job: {k} (kit <film> <language>)')
    if not o:
        sys.exit(__doc__)
    return o


def pieces(J):
    o = []
    for j in J:
        l = j.status()
        first = len(o)
        if j.ids and (bad := [i for i in j.ids if not any(i in (p['id'], p['scene']) for p in l)]):
            sys.exit(f'{j.name} has no piece {", ".join(bad)}')
        for p in l:
            if not (p['id'] in j.ids or p['scene'] in j.ids if j.ids else p['todo']):
                continue
            p['lock'] = getattr(j, 'lock', '')
            if p['bad']:
                sys.exit(f'{j.name} {p["id"]} {p["scene"]}: {p["bad"]}. Name the pieces that can be rendered')
            o.append(p)
        # film after film, so that the first can be delivered while the others are drawn; in a film the long ones
        # first
        o[first:] = sorted(o[first:], key=lambda p: -p['frames'])
    [p.update(key='p%03d' % i) for i, p in enumerate(o)]
    return o


def want(J):
    """the whole list: path -> [content, size, mode, time in ns, group of hard links]; content is known by its
    SHA-256"""
    t = Tree()
    programs(t)
    [j.files(t) for j in J]
    shared(t)
    if x := next((p for p in t.files if p.startswith('/dev/shm/')), None):
        sys.exit(
            f'{x} lies in /dev/shm, which every drawing computer has for itself: put the workshop (folders.work in news/config.json) on a real disk'
        )
    known = rd(SUMS, {})
    new, F, kind = {}, {}, {}
    for p, k in sorted(t.files.items()):
        i = os.stat(p)
        c = f'{i.st_dev}:{i.st_ino}:{i.st_size}:{i.st_mtime_ns}'
        new[c] = known.get(c) or new.get(c) or sha(p)
        F[p] = [new[c], i.st_size, stat.S_IMODE(i.st_mode), i.st_mtime_ns, i.st_ino]
        # F < P < X: what is private in one place is private in all
        kind[new[c]] = max(kind.get(new[c], 'A'), k)
    wr(SUMS, {**known, **new} if len(known) < 60000 else new)
    src = {}
    for p, x in F.items():
        src.setdefault(x[0], p)
    w = {
        'files': F,
        'links': t.links,
        'made': MADE,
        'empty': EMPTY,
        'env': {**ENV, **{k: v for j in J for k, v in j.env.items()}},
        'cwd': WT,
    }
    w['sum'] = hashlib.sha256(dumps(w)).hexdigest()
    return w, kind, src


# ================================================================ layers: tar files whose members are named by their
# content
class Folder:
    """a folder that is used like the container (pack --to, tests)"""

    def __init__(self, d):
        self.d = d
        os.makedirs(d, exist_ok=True)

    def list(self, pre):
        return {
            r: {'size': os.path.getsize(f'{self.d}/{r}'), 'etag': '', 'md5': ''}
            for a, _, fs in os.walk(self.d)
            for f in fs
            for r in [os.path.relpath(f'{a}/{f}', self.d)]
            if r.startswith(pre)
        }

    def get(self, n):
        return open(f'{self.d}/{n}', 'rb').read()

    def put(self, n, b):
        os.makedirs(os.path.dirname(f'{self.d}/{n}'), exist_ok=True)
        open(f'{self.d}/{n}', 'wb').write(b)

    def delete(self, n):
        if os.path.exists(f'{self.d}/{n}'):
            os.remove(f'{self.d}/{n}')


class Out(io.RawIOBase):
    """a stream into the container (or a folder) in blocks: nothing is kept on this machine's full disk"""

    def __init__(self, S, name, block=16 << 20):
        self.S, self.name, self.buf, self.n, self.B, self.ids, self.pool, self.f = (
            S,
            name,
            bytearray(),
            0,
            block,
            [],
            cf.ThreadPoolExecutor(4),
            [],
        )
        if isinstance(S, Folder):
            p = f'{S.d}/{name}'
            os.makedirs(os.path.dirname(p), exist_ok=True)
            self.o = open(p, 'wb')

    def writable(self):
        return True

    def write(self, b):
        self.n += len(b)
        if isinstance(self.S, Folder):
            self.o.write(b)
            return len(b)
        self.buf += b
        while len(self.buf) >= self.B:
            self.block(bytes(self.buf[: self.B]))
            del self.buf[: self.B]
        return len(b)

    def block(self, b):
        i = base64.b64encode(b'%08d' % len(self.ids)).decode()
        self.ids.append(i)
        md5 = base64.b64encode(hashlib.md5(b).digest()).decode()
        self.f.append(
            self.pool.submit(
                self.S.call,
                'PUT',
                self.name,
                '?comp=block&blockid=' + i.replace('=', '%3D').replace('+', '%2B').replace('/', '%2F'),
                b,
                {'Content-MD5': md5},
            )
        )
        if len(self.f) > 6:
            self.f.pop(0).result()

    def end(self):
        if isinstance(self.S, Folder):
            self.o.close()
            return
        if self.buf:
            self.block(bytes(self.buf))
        for f in self.f:
            f.result()
        self.S.call(
            'PUT',
            self.name,
            '?comp=blocklist',
            (
                '<?xml version="1.0" encoding="utf-8"?><BlockList>'
                + ''.join(f'<Latest>{i}</Latest>' for i in self.ids)
                + '</BlockList>'
            ).encode(),
            {'Content-Type': 'application/xml'},
        )


class Closed(io.RawIOBase):
    """in front of Out: everything goes through openssl first"""

    def __init__(self, o, key):
        self.o, self.why = o, None
        self.p = subprocess.Popen(SSL, stdin=subprocess.PIPE, stdout=subprocess.PIPE, env={**E, 'FARMKEY': key})
        self.t = threading.Thread(target=self.go, daemon=True)
        self.t.start()

    def go(self):
        try:
            while b := self.p.stdout.read(1 << 20):
                self.o.write(b)
        except BaseException as e:
            self.why = e
            self.p.kill()

    def writable(self):
        return True

    def write(self, b):
        try:
            self.p.stdin.write(b)
            return len(b)
        except OSError:
            self.t.join(60)
            raise self.why or RuntimeError('openssl has ended')

    def end(self):
        try:
            self.p.stdin.close()
        except OSError:
            pass
        self.t.join()
        r = self.p.wait()
        if self.why or r:
            raise self.why or RuntimeError(f'openssl ended with {r}')
        self.o.end()

    n = property(lambda s: s.o.n)


class Changed(Exception):
    pass


def package(S, J, run, say=print, key=None):
    """list and layers; again when somebody saves a file in the middle"""
    for n in range(6):
        w, kind, src = want(J)
        try:
            return w, *store(S, w, kind, src, run, say, key)
        except (Changed, FileNotFoundError) as e:
            say(f'{e} was changed meanwhile, once more')
            time.sleep(3 * n)
    sys.exit('files change all the time: call again when nobody writes in the film or the kit')


def layer(S, name, shas, src, packed, key=None):
    """name.tar, then name.json: only a layer with its list is a whole one"""
    o = Out(S, name + '.tar')
    o = Closed(o, key) if key else o
    z = gzip.GzipFile(fileobj=o, mode='wb', compresslevel=5, mtime=0) if packed else o
    raw = 0
    with tarfile.open(fileobj=z, mode='w|', bufsize=1 << 20) as t:
        for h in sorted(shas):
            b = open(src[h], 'rb').read()
            raw += len(b)
            if hashlib.sha256(b).hexdigest() != h:
                raise Changed(src[h])
            i = tarfile.TarInfo(h)
            i.size = len(b)
            t.addfile(i, io.BytesIO(b))
    if packed:
        z.close()
    o.end()
    S.put(
        name + '.json',
        dumps(
            {'members': sorted(shas), 'size': o.n, 'raw': raw, 'packed': packed, 'closed': bool(key), 'at': time.time()}
        ),
    )
    return o.n


def store(S, w, kind, src, run, say=print, key=None):
    """what is missing goes to the container: programs and photographs once, for all days; the small rest of a film
    every time (run/<run>/, closed with the key of the run, deleted at the end). -> names of the layers this package
    needs"""
    size = {x[0]: x[1] for x in w['files'].values()}
    names, sent = [], {}
    there = {n[:-5]: json.loads(S.get(n)) for n in S.list('farm/fixed/') if n.endswith('.json')}
    for k, what in (('P', 'programs'), ('F', 'photographs')):
        need = {h for h, x in kind.items() if x == k}
        mine = {n: d for n, d in there.items() if f'/{what}-' in n and need & set(d['members'])}
        have = set().union(*[d['members'] for d in mine.values()]) if mine else set()
        # too much of it is old: made anew
        if sum(d['raw'] for d in mine.values()) > 1.6 * sum(size[h] for h in need) + 50e6 and len(mine) > 1:
            have = set()
            mine = {}
        if need - have:
            n = f'farm/fixed/{what}-{hashlib.sha256("".join(sorted(need - have)).encode()).hexdigest()[:12]}'
            t = time.time()
            sent[what] = layer(S, n, need - have, src, k == 'P')
            mine[n] = 1
            say(
                f'{what}: {len(need - have)} files, {sum(size[h] for h in need - have) / 1e6:.0f} MB -> {sent[what] / 1e6:.0f} MB sent in {time.time() - t:.0f} s'
            )
        else:
            say(f'{what}: all there')
        for n in there:  # layers nobody needs any more
            if f'/{what}-' in n and n not in mine and time.time() - there[n]['at'] > 86400 * 14:
                S.delete(n + '.json')
                S.delete(n + '.tar')
        names += mine
    x = {h for h, k in kind.items() if k == 'X'}
    n = f'{PRE}{run}/film'
    sent['film'] = layer(S, n, x, src, False, key)
    say(f'film (code, data, pictures of the presenter): {len(x)} files, {sent["film"] / 1e6:.0f} MB')
    return names + [n], sent


def unpack(tar, packed, S_):
    """a layer -> contents under their own names, every one checked"""
    f = gzip.open(tar, 'rb') if packed else open(tar, 'rb')
    with tarfile.open(fileobj=f, mode='r|', bufsize=1 << 20) as t:
        for m in t:
            assert re.fullmatch(r'[0-9a-f]{64}', m.name) and m.isreg(), 'strange member'
            b = t.extractfile(m).read()
            if hashlib.sha256(b).hexdigest() != m.name:
                raise RuntimeError('damaged: ' + m.name)
            with open(f'{S_}/{m.name}', 'wb') as o:
                o.write(b)


def build(w, S_, R, keep=False):
    """contents + list -> a root folder: the same paths, times and hard links as on the machine it was packed on"""
    d = dict(w)
    h = d.pop('sum')
    assert hashlib.sha256(dumps(d)).hexdigest() == h, 'the list is damaged'
    os.makedirs(R)
    [os.makedirs(R + p, exist_ok=True) for p in w['empty']]
    first, last = {}, {}
    for p, x in w['files'].items():
        last[x[0]] = p
    used = set()
    for p, (c, size, mode, ns, group) in w['files'].items():
        q = R + p
        os.makedirs(os.path.dirname(q), exist_ok=True)
        g = (group, c, ns)
        if g in first:
            os.link(first[g], q)
        else:
            if c in used or keep:
                shutil.copyfile(f'{S_}/{c}', q)
            else:
                os.replace(f'{S_}/{c}', q)
                used.add(c)
                os.symlink(q, f'{S_}/{c}')
            assert os.path.getsize(q) == size, p
            os.chmod(q, mode)
            os.utime(q, ns=(ns, ns))
            first[g] = q
    for p, t in w['links'].items():
        os.makedirs(os.path.dirname(R + p), exist_ok=True)
        if not (os.path.lexists(R + p)):
            os.symlink(t, R + p)
    for p, t in w['made'].items():
        os.makedirs(os.path.dirname(R + p), exist_ok=True)
        open(R + p, 'w').write(t)


def twin(a, b):  # a second root for a second renderer, the big files shared
    seen = {}
    for d, ds, fs in os.walk(a):
        q = b + d[len(a) :]
        os.makedirs(q, exist_ok=True)
        for x in list(ds) + fs:
            p = f'{d}/{x}'
            if os.path.islink(p):
                os.symlink(os.readlink(p), f'{q}/{x}')
            elif x in fs:
                os.link(p, f'{q}/{x}')


# ================================================================ inside: a command in the root folder; it sees
# nothing else, no network but its own
def inroot(R, shm, env, cwd, cmd, **k):
    return subprocess.Popen(
        [
            'unshare',
            '--mount',
            '--net',
            '--pid',
            '--fork',
            '--kill-child',
            sys.executable,
            SELF,
            'inside',
            R,
            shm,
            cwd,
            json.dumps(env),
            *cmd,
        ],
        stdin=subprocess.DEVNULL,
        start_new_session=True,
        **k,
    )


def inside(R, shm, cwd, env, *cmd):
    import fcntl, socket

    m = lambda *a: subprocess.check_call(['mount', *a])
    m('-t', 'proc', 'proc', R + '/proc')
    m('--rbind', '/dev', R + '/dev')
    m('--bind', shm, R + '/dev/shm')
    # its own localhost
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    fcntl.ioctl(s, 0x8914, struct.pack('16sh', b'lo', 0x1 | 0x40))
    s.close()
    os.chroot(R)
    os.chdir(cwd)
    os.umask(0o22)
    env = json.loads(env)
    os.execvpe(cmd[0], cmd, env)


# ================================================================ on the machine
class Machine:
    def __init__(self):
        self.C = C = rd(E.get('GPAGENT', '/opt/gpagent/config.json'))
        self.A = load('agent', os.path.dirname(SELF) + '/agent.py')
        self.S = self.A.Blob(C['main'], self.A.imds(C))
        self.k = str(C['k'])
        self.P = f'{C.get("pre", PRE)}{C["run"]}/'
        self.D = C.get('disk', '/farm')
        self.t0 = time.time()
        self.active = time.time()
        self.over = False
        self.lines = []
        self.doing = {}
        self.done = []
        self.L = threading.Lock()
        self.stop = False
        self.row = 0
        self.procs = set()
        self.phases = {}
        self.ph = 'start'

    def say(self, m):
        self.lines.append(time.strftime('%H:%M:%S ', time.gmtime()) + m)
        print(self.lines[-1], flush=True)

    def phase(self, p):
        self.ph = p
        self.phases[p] = round(time.time() - self.t0, 1)
        self.say('phase ' + p)

    def beating(self):
        b = self.C.get('beat', '/run/gpagent.json')
        told = 0
        while True:
            try:
                with open(b + '.tmp', 'w') as f:
                    json.dump({'t': time.time(), 'active': self.active, 'done': self.over}, f)
                os.replace(b + '.tmp', b)
            except OSError as e:
                print('beat:', e, flush=True)
            if time.time() - told > self.C.get('tell', 15):
                self.tell()
                told = time.time()
            time.sleep(self.C.get('step', 5))

    # contact with the storage is what keeps the machine on: watchdog.py switches it off some minutes after the last
    # one
    def tell(self):
        try:
            self.S.put(
                self.P + f'live/{self.k}.json',
                dumps(
                    {
                        'k': self.k,
                        'size': self.C.get('size'),
                        'now': time.time(),
                        'phase': self.ph,
                        'phases': self.phases,
                        'doing': self.doing,
                        'done': self.done,
                        'over': self.over,
                        'log': self.lines[-60:],
                    }
                ),
            )
            self.active = time.time()
            if self.P + 'stop' in self.S.list(self.P + 'stop'):
                self.halt()
        except Exception as e:
            print('not told:', repr(e)[:200], flush=True)

    def halt(self):
        self.stop = True
        for p in list(self.procs):
            self.kill(p)

    def kill(self, p):
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except OSError:
            pass

    def claim(self, slot):
        """the next piece of the common list: Azure's storage lets only one machine create a name"""
        while not self.stop:
            N = set(self.S.list(self.P + 'q/'))
            has = lambda x: any(n.startswith(self.P + 'q/' + x) for n in N)
            waits = False
            for p in self.pieces:
                k = p['key']
                if has(k + '.done') or has(k + '.2.fail'):
                    continue
                if not has(k + '.1.claim'):
                    t = 1
                elif has(k + '.1.fail') and not has(k + '.2.claim'):
                    # another machine first
                    if has(f'{k}.1.fail.{self.k}') and self.idle < self.C.get('own', 60):
                        waits = True
                        continue
                    t = 2
                else:
                    waits = True
                    continue
                me = dumps({'k': self.k, 'slot': slot, 'id': os.urandom(6).hex(), 't': time.time()})
                n = f'{self.P}q/{k}.{t}.claim'
                try:
                    self.S.call('PUT', n, '', me, {'x-ms-blob-type': 'BlockBlob', 'If-None-Match': '*'})
                except urllib.error.HTTPError as e:
                    if e.code not in (409, 412):
                        raise
                    # somebody was faster (or it was this very call, whose answer got lost)
                    if self.S.get(n) != me:
                        continue
                self.idle = 0
                return p, t
            if not waits:
                return None  # nothing is left, not even in other hands
            time.sleep(self.C.get('look', 6))
            self.idle += self.C.get('look', 6) / max(1, self.slots)
            if self.idle > self.C.get('wait', 300) and not self.doing:
                self.say('nothing to do for some minutes')
                return None

    def clean(self, R, shm, lock=''):
        """what a render that was killed leaves behind: its lock and its folders, which take memory. One piece at a
        time is drawn in a slot, so nobody else needs them"""
        if lock and not self.C.get('plain'):
            if os.path.lexists(R + lock):
                os.remove(R + lock)
        for x in [*glob.glob(shm + '/*'), *glob.glob(shm + '/*/*'), *glob.glob(shm + '/*/*/*')]:
            if re.match(
                r'(v3|render|bundling|build-turn|farm|puppeteer|remotion|playwright)-|.*\.lock$', os.path.basename(x)
            ):
                if os.path.isdir(x):
                    shutil.rmtree(x, ignore_errors=True)
                else:
                    os.remove(x)

    def alike(self):
        """before the first piece: the same frames as were drawn on your own computer. A processor that draws visibly
        different pictures takes no pieces"""
        p = self.J.get('proof')
        if not p:
            return True
        self.phase('test frames')
        R, shm = f'{self.D}/root0', f'{self.C.get("shm", "/dev/shm")}/farm0'
        D = shm + '/proof'
        os.makedirs(D, exist_ok=True)
        open(D + '/proof.mjs', 'w').write(p['script'])
        log = self.D + '/log-proof'

        def go(cmd, sec, f):
            q = (
                subprocess.Popen(
                    cmd,
                    cwd=self.C['plain'],
                    stdout=f,
                    stderr=subprocess.STDOUT,
                    stdin=subprocess.DEVNULL,
                    start_new_session=True,
                    env={**E, 'SHM': shm},
                )
                if self.C.get('plain')
                else inroot(R, shm, self.w['env'], self.w['cwd'], cmd, stdout=f, stderr=subprocess.STDOUT)
            )
            self.procs.add(q)
            try:
                return q.wait(sec)
            except subprocess.TimeoutExpired:
                return 'too slow'
            finally:
                self.kill(q)
                q.wait()
                self.procs.discard(q)

        d = D if self.C.get('plain') else '/dev/shm/proof'
        ok = True
        with open(log, 'wb') as f:
            r = go([*p['cmd'], d + '/proof.mjs', d + '/mine', *map(str, p['frames'])], 420, f)
        if r:
            raise RuntimeError(
                f'the test frames could not be drawn ({r}): ' + open(log, 'rb').read()[-600:].decode('utf-8', 'replace')
            )
        for n in p['frames']:
            open(f'{D}/{n}.png', 'wb').write(crypt(self.C['key'], self.S.get(f'{self.P}proof/{n}.png'), back=True))
            with open(log, 'wb') as f:
                go(compare(f'{d}/mine/{n}.png', f'{d}/{n}.png'), 120, f)
            x = differs(open(log, 'rb').read().decode('utf-8', 'replace'))
            ok = ok and x <= p['differ']
            self.say(f'test frame {n}: differs by {x:.1f} of 255 at most' + ('' if x <= p['differ'] else ': TOO MUCH'))
        shutil.rmtree(D)
        return ok

    def work(self, slot):
        R, shm = f'{self.D}/root{slot}', f'{self.C.get("shm", "/dev/shm")}/farm{slot}'
        os.makedirs(shm, exist_ok=True)
        w = self.w
        while not self.stop:
            c = self.claim(slot)
            if not c:
                break
            p, t = c
            self.doing[str(slot)] = p['key']
            t0 = time.time()
            log = f'{self.D}/log-{p["key"]}.{t}'
            why = ''
            try:
                self.clean(R, shm, p.get('lock'))
                out = shm + p['out'][8:] if p['out'].startswith('/dev/shm') else R + p['out']
                [os.remove(x) for x in self.A.files(out) if x.endswith('.mp4')]
                cmd = [*p['cmd'], '--concurrency', str(self.tabs)]
                with open(log, 'wb') as f:
                    q = (
                        subprocess.Popen(
                            cmd,
                            cwd=self.C['plain'],
                            stdout=f,
                            stderr=subprocess.STDOUT,
                            stdin=subprocess.DEVNULL,
                            start_new_session=True,
                            env={**E, 'SHM': shm},
                        )
                        if self.C.get('plain')
                        else inroot(R, shm, w['env'], w['cwd'], cmd, stdout=f, stderr=subprocess.STDOUT)
                    )
                self.procs.add(q)
                try:
                    r = q.wait(180 + p['frames'] * self.C.get('slowest', 6))
                except subprocess.TimeoutExpired:
                    r = 'too slow'
                finally:
                    self.kill(q)
                    q.wait()
                    self.procs.discard(q)
                if self.stop:
                    break
                got = [
                    x
                    for x in self.A.files(out)
                    if x.endswith('.mp4')
                    and '.part.' not in x
                    and re.fullmatch(p['file'].replace('*', '[0-9a-f]+').replace('.', r'\.'), os.path.basename(x))
                ]
                if r or len(got) != 1:
                    raise RuntimeError(f'ended with {r}, {len(got)} files')
                d = {
                    'key': p['key'],
                    'id': p['id'],
                    'job': p['job'],
                    'name': os.path.basename(got[0]),
                    'mark': KINDS[p['job'].split()[0]].mark(None, out, p),
                    'sha': sha(got[0]),
                    'size': os.path.getsize(got[0]),
                    'frames': p['frames'],
                    'k': self.k,
                    'try': t,
                    'seconds': round(time.time() - t0, 1),
                    'tabs': self.tabs,
                    'machine': self.C.get('size'),
                }
                if not d['mark']:
                    raise RuntimeError('no fingerprint')
                if p.get('small'):
                    self.small(p, t, got[0], R, shm, w, d)
                crypt(self.C['key'], src=got[0], dst=got[0] + '.closed')
                self.S.putfile(got[0] + '.closed', f'{self.P}out/{p["key"]}.{t}.mp4')
                os.remove(got[0] + '.closed')
                d['blob'] = f'{self.P}out/{p["key"]}.{t}.mp4'
                self.S.put(f'{self.P}q/{p["key"]}.done', dumps(d))
                self.done.append([p['key'], p['frames'], d['seconds']])
                self.row = 0
                self.say(
                    f'{p["job"]} {p["id"]}: {p["frames"]} frames in {d["seconds"]:.0f} s, {d["size"] / 1e6:.1f} MB'
                )
            except Exception as e:
                why = repr(e)[:300]
                tail = open(log, 'rb').read()[-1500:].decode('utf-8', 'replace') if os.path.exists(log) else ''
                self.say(f'FAILED {p["job"]} {p["id"]} (try {t}): {why} {tail[-300:]}')
                self.S.put(f'{self.P}q/{p["key"]}.{t}.fail.{self.k}', dumps({'why': why, 'log': tail}))
                self.row += 1
                if self.row >= 3:
                    self.say('three failures one after the other: this machine is not used any more')
                    self.halt()
            finally:
                self.doing.pop(str(slot), None)
                if os.path.exists(log):
                    os.remove(log)

    def small(self, p, t, big, R, shm, w, d):
        """the same piece in 1080 (all pieces with the same settings, so they are joined without coding again); when
        anything goes wrong the film's small copy is made at home as before"""
        out = big[:-4] + '.small.mp4'
        at = (
            (lambda f: '/dev/shm' + f[len(shm) :] if f.startswith(shm) else f[len(R) :])
            if not self.C.get('plain')
            else (lambda f: f)
        )
        try:
            cmd = [
                'ffmpeg',
                '-v',
                'error',
                '-y',
                '-i',
                at(big),
                '-an',
                '-vf',
                f'scale={p["small"]}:flags=lanczos',
                '-c:v',
                'libx264',
                '-preset',
                'fast',
                '-crf',
                '15',
                '-pix_fmt',
                'yuv420p',
                '-profile:v',
                'high',
                '-level',
                '4.2',
                '-g',
                '60',
                '-bf',
                '2',
                '-colorspace',
                'bt709',
                '-color_primaries',
                'bt709',
                '-color_trc',
                'bt709',
                '-color_range',
                'tv',
                '-video_track_timescale',
                '15360',
                at(out),
            ]
            q = (
                subprocess.Popen(
                    cmd,
                    cwd=self.C['plain'],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    stdin=subprocess.DEVNULL,
                    start_new_session=True,
                )
                if self.C.get('plain')
                else inroot(R, shm, w['env'], w['cwd'], cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            )
            self.procs.add(q)
            try:
                r = q.wait(60 + p['frames'])
            finally:
                self.kill(q)
                q.wait()
                self.procs.discard(q)
            if r or not os.path.getsize(out):
                raise RuntimeError(f'ended with {r}')
            blob = f'{self.P}out/{p["key"]}.{t}.small.mp4'
            x = {'blob': blob, 'sha': sha(out), 'size': os.path.getsize(out)}
            crypt(self.C['key'], src=out, dst=out + '.closed')
            self.S.putfile(out + '.closed', blob)
            d['small'] = x
        except Exception as e:
            self.say(f'no small copy of {p["id"]}: {repr(e)[:120]}')
        finally:
            [os.remove(f) for f in (out, out + '.closed') if os.path.exists(f)]

    def run(self):
        threading.Thread(target=self.beating, daemon=True).start()
        C = self.C
        try:
            self.phase('storage')
            end = time.time() + 360
            while True:  # a new right can need some minutes until it works
                try:
                    J = json.loads(gzip.decompress(crypt(C['key'], self.S.get(self.P + 'job.json.gz'), back=True)))
                    break
                # 403, 404; but also 400 from the machine's own sign-in service (a fresh identity is not known there
                # yet) and a network that is not up: two machines ended at once because of it
                except (urllib.error.URLError, TimeoutError, ConnectionError, KeyError) as e:
                    if (
                        getattr(e, 'code', 0) not in (0, 400, 403, 404, 408, 429, 500, 502, 503, 504)
                    ) or time.time() > end:
                        raise
                    self.say('the storage does not answer yet: ' + repr(e)[:90])
                    time.sleep(C.get('step', 5))
            self.J = J
            self.w, self.pieces = J['want'], J['pieces']
            cores = os.cpu_count()
            gb = os.sysconf('SC_PAGE_SIZE') * os.sysconf('SC_PHYS_PAGES') / 2**30
            self.slots = C.get('slots') or (2 if cores >= 6 and gb > 24 else 1)
            self.idle = 0
            # measured here: 1.3 GB a browser, 0.5 a tab, 2.5 for the two encoders of a piece: two browsers with 4
            # tabs each ran out of 16 GB
            self.tabs = J.get('tabs') or max(
                1, min(math.ceil(cores / self.slots), int((gb / self.slots - 3.8) / 0.5), 5 if gb < 24 else 99)
            )
            self.say(f'{C.get("size")}: {cores} cores, {gb:.0f} GB, {self.slots} browsers with {self.tabs} tabs each')
            if not C.get('plain'):
                self.phase('package')
                os.makedirs(self.D + '/store')
                if not (C.get('shm')):
                    subprocess.run(['mount', '-o', 'remount,size=65%', '/dev/shm'])
                pool = cf.ThreadPoolExecutor(16)

                def one(n):
                    d = json.loads(self.S.get(n + '.json'))
                    L = self.S.list(n + '.tar')[n + '.tar']
                    f = f'{self.D}/{os.path.basename(n)}.tar'
                    self.S.getfile(n + '.tar', f, L, pool=pool)
                    if d.get('closed'):
                        crypt(C['key'], src=f, dst=f + '.open', back=True)
                        os.replace(f + '.open', f)
                    unpack(f, d['packed'], self.D + '/store')
                    os.remove(f)

                with cf.ThreadPoolExecutor(4) as e:
                    list(e.map(one, J['layers']))
                self.phase('unpack')
                build(self.w, self.D + '/store', self.D + '/root0')
                [twin(self.D + '/root0', f'{self.D}/root{i}') for i in range(1, self.slots)]
            if not self.alike():
                self.say('this machine draws other pictures than your own computer: it takes no pieces')
            else:
                self.phase('render')
                with cf.ThreadPoolExecutor(self.slots) as e:
                    [f.result() for f in [e.submit(self.work, i) for i in range(self.slots)]]
        except Exception:
            self.say('STOPPED: ' + traceback.format_exc()[-1500:])
        self.phase('ended')
        self.over = True
        self.tell()
        time.sleep(3 * C.get('step', 5))


def compare(a, b):
    return [
        'ffmpeg',
        '-hide_banner',
        '-nostats',
        '-i',
        a,
        '-i',
        b,
        '-lavfi',
        '[0]format=gbrp[a];[1]format=gbrp[b];[a][b]blend=all_mode=difference,format=gray,scale=iw/8:ih/8:flags=area,signalstats,metadata=print:key=lavfi.signalstats.YMAX',
        '-f',
        'null',
        '-',
    ]


# no number: as different as can be
def differs(t):
    m = re.findall(r'signalstats\.YMAX=([\d.]+)', t)
    return float(m[-1]) if m else 255.0


# ================================================================ here: machines, money, pieces
_vm = None


def vm():
    global _vm
    if not _vm:
        # its own helpers use these, too
        _vm = load('vm', H + '/../vm/vm.py')
        _vm.az = az
        _vm.print = print
        call = _vm.S.call
        _vm.S.call = lambda method, *a, **k: call(method, *a, **{'tries': 3 if method == 'GET' else 6, **k})
    return _vm


def az(*a, ok=True):
    """vm.az with a time limit. An order to make a machine keeps the lock of this program until Azure has it, even
    when this program is killed: nobody clears away while an order is on its way"""
    order = a[:3] == ('deployment', 'group', 'create')
    p = subprocess.Popen(
        [_vm.AZ, *map(str, a), *_vm.IN, '-o', 'json', '--only-show-errors'],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        stdin=subprocess.DEVNULL,
        start_new_session=True,
        pass_fds=(LK,) if order and LK else (),
    )
    try:
        o, e = p.communicate(timeout=float(E.get('FARM_AZ', 300 if order else 120)))
    except BaseException as x:
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except OSError:
            pass
        p.wait()
        if isinstance(x, subprocess.TimeoutExpired):
            raise RuntimeError(f'az {" ".join(map(str, a[:3]))}: no answer in time')
        raise
    if p.returncode:
        if not ok and re.search(r'NotFound|was not found|could not be found', e):
            return None
        raise RuntimeError(f'az {" ".join(map(str, a[:3]))}: {(e or o).strip()[-900:]}')
    return json.loads(o) if o.strip() else {}


LK = None


def hold(wait=0):
    """the lock of the one farm program, for its whole life -> None: it is ours, else the number of the program that
    has it"""
    global LK
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    f = os.open(STATE + '.lock', os.O_RDWR | os.O_CREAT, 0o600)
    end = time.time() + wait
    while True:
        try:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
            break
        except BlockingIOError:
            if time.time() >= end:
                n = os.pread(f, 12, 0).decode().strip()
                os.close(f)
                return n or '?'
            time.sleep(0.3)
    LK = f
    try:
        os.pwrite(f, b'%-10d' % os.getpid(), 0)
    except OSError:
        pass


def works(n):  # is that number really a farm program that runs?
    try:
        return b'farm.py' in open(f'/proc/{int(n)}/cmdline', 'rb').read()
    except (OSError, ValueError):
        return False


def alone():
    n = hold()
    # its program was killed, one order to Azure is still on its way
    if n and not works(n):
        n = hold(330)
    if n:
        sys.exit(
            f'a farm program is already working (pid {n}): nothing was done. farm.py state shows it, farm.py down ends it'
        )


def state(**kw):
    try:
        s = rd(STATE, {})
    except ValueError:
        print(f'{STATE} is damaged: farm.py down looks in Azure itself')
        s = {}
    if kw:
        s.update(kw)
        wr(STATE, s)
    return s


def key(i, new=False):  # closes the private files of run i in the container
    if new:
        f = os.open(STATE + '.key', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        os.write(f, f'{i} {os.urandom(32).hex()}'.encode())
        os.fsync(f)
        os.close(f)
    x = open(STATE + '.key').read().split() if os.path.exists(STATE + '.key') else []
    return x[1] if len(x) == 2 and x[0] == str(i) and len(x[1]) == 64 else None


def forget():
    if os.path.exists(STATE + '.key'):
        os.remove(STATE + '.key')
    for d in glob.glob(tempfile.gettempdir() + '/farm-order-*'):
        shutil.rmtree(d, ignore_errors=True)


def deaf():
    for x in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(x, lambda *_: print('it is being cleared away already, please wait', flush=True))


def tried(what, fn, *a):  # something that must not stop the clearing away
    try:
        return fn(*a)
    except Exception as e:
        print(f'{what}: {repr(e)[:300]}', flush=True)


BK = threading.RLock()


# the state of the running farm, written after every step, so that a program that is killed can be called again
def keep(run, **k):
    with BK:
        run.update(k)
        state(run=run)


def note(r, m, **k):
    with BK:
        m.update(k)
        state(run=r)


def mine(r):
    if (state().get('run') or {}).get('id') != r['id']:
        sys.exit('the state of this farm is gone or belongs to another one: no machine is ordered')


# for farm.py down when state.json here is lost; the key is not in it
def copy(r):
    tried('the copy of the state', lambda: vm().S.put(prefix(r) + 'state.json', dumps(r)))


def settle(job, sec, cost, note=None, size=''):
    v = vm()

    def fn(d):
        l = [x for x in d if x.get('job') == job]
        if not l and cost:
            l = [{'t': time.time(), 'job': job, 'gpu': 'VM-farm-' + size, 'minutes': 0, 'limit': 0, 'run': 0}]
            d += l
        for x in l:
            if not x.get('done'):
                x.update(done=True, seconds=round(sec), cost=round(cost, 3), **({'failed': note} if note else {}))

    with BK:
        v.ledger(fn)


def book(m, sec, note=None):
    settle(m['name'], sec, sec / 3600 * PRICE, note, m['size'])


# all farm runs together, finished or reserved; with FARM_DAY=<dollars> only those of this UTC day, and that is then
# the limit
def spent(d=None):
    today = time.time() // 86400 * 86400 if DAY else 0
    return sum(
        (x.get('cost') or 0) if x.get('done') else x['limit']
        for x in (rd(vm().MONEY + '/ledger.json', []) if d is None else d)
        if str(x.get('gpu', '')).startswith('VM-farm') and x['t'] >= today
    )


def never(r, why='never started'):
    for m in r['machines']:
        book(m, 0, why)
    settle(f'{NAME}{r["id"]}-data', 0, 0, why)


def reserve(r):
    v = vm()
    g = v.guard()
    c = round((r['minutes'] + GRACE) / 60 * PRICE, 3)
    total = c * len(r['machines']) + DATA

    def more(d):
        if (s := spent(d)) + total > ALL + 0.001:
            return f'all farm runs together have {s:.2f} dollars spent or reserved, this could cost {total:.2f}, FARM_DAY allows {ALL:.2f}'

    l = [
        {
            't': time.time(),
            'job': n,
            'gpu': 'VM-farm-' + size,
            'minutes': r['minutes'],
            'limit': limit,
            'run': int(f'{r["id"]}{n.split("-")[-1]}') if size != 'data' else r['id'],
        }
        for n, size, limit in [(m['name'], m['size'], c) for m in r['machines']]
        + [(f'{NAME}{r["id"]}-data', 'data', DATA)]
    ]
    if why := g.order(v.MONEY + '/ledger.json', l, total, more):
        sys.exit('REFUSED: ' + why)
    if spent() > ALL + 0.001:
        never(r, 'somebody else reserved at the same moment')
        sys.exit(f'REFUSED: another farm was reserved at the same moment, together more than {ALL:.2f} dollars')


def template():
    """../vm/infra.json as it was tried, with customData as a secret (it holds the key of the run; Azure then shows
    it to nobody), with a small ordinary Ubuntu in place of the GPU image and the way v6 sizes speak to their disk"""
    t = rd(H + '/../vm/infra.json')
    t['parameters']['diskController'] = {'type': 'string', 'defaultValue': ''}
    t['parameters']['customData']['type'] = 'secureString'
    m = next(x for x in t['resources'] if x['type'].endswith('/virtualMachines'))
    s = m['properties']['storageProfile']
    s['imageReference'] = dict(zip(('publisher', 'offer', 'sku', 'version'), IMAGE))
    s['osDisk']['diskSizeGB'] = 64
    s['diskControllerType'] = "[if(empty(parameters('diskController')), null(), parameters('diskController'))]"
    m['properties']['osProfile']['computerName'] = 'farm'
    return t


def ids(m):
    b = f'/subscriptions/{m["sub"]}/resourceGroups/{vm().RG}/providers/'
    n = m['name']
    return [
        b + 'Microsoft.Compute/virtualMachines/' + n,
        b + f'Microsoft.Network/networkInterfaces/{n}-nic',
        b + f'Microsoft.Network/publicIPAddresses/{n}-ip',
        b + f'Microsoft.Compute/disks/{n}-os',
    ]


def cloudinit(conf):
    F = {
        '/opt/gpagent/farm.py': open(SELF, 'rb').read(),
        '/opt/gpagent/config.json': json.dumps(conf).encode(),
        **{f'/opt/gpagent/{n}': open(f'{H}/../vm/{n}', 'rb').read() for n in ('agent.py', 'watchdog.py')},
    }
    unit = (
        lambda what, cmd, more='': f'[Unit]\nDescription={what}\n[Service]\nEnvironment=HOME=/root\nEnvironment=PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\nExecStart=/usr/bin/python3 /opt/gpagent/{cmd}\n{more}'.encode()
    )
    F['/etc/systemd/system/gpwatch.service'] = unit(
        'switches the machine off', 'watchdog.py', 'Restart=always\nRestartSec=5\n'
    )
    F['/etc/systemd/system/farm.service'] = unit('renders pieces', 'farm.py machine', 'Restart=no\n')
    y = '#cloud-config\npackage_update: false\npackage_upgrade: false\nwrite_files:\n' + ''.join(
        f'- path: {p}\n  encoding: gz+b64\n  permissions: "0644"\n  content: {base64.b64encode(gzip.compress(b, 9, mtime=0)).decode()}\n'
        for p, b in F.items()
    )
    y += 'runcmd:\n- [systemctl, daemon-reload]\n- [systemctl, start, gpwatch.service]\n- [systemctl, stop, unattended-upgrades.service, apt-daily.timer, apt-daily-upgrade.timer]\n- [systemctl, start, --no-block, farm.service]\n'
    b = base64.b64encode(y.encode()).decode()
    assert len(b) < 87380, 'cloud-init is too large for Azure'
    return b


def params(r, m):
    v = vm()
    c = {
        'run': r['id'],
        'k': m['k'],
        'size': m['size'],
        'minutes': r['minutes'],
        'idle': 4,
        'end': r['end'],
        'client': r['client'],
        'vmid': ids(m)[0],
        'main': v.URL,
        'pre': PRE,
        'key': key(r['id']),
        **json.loads(E.get('FARM_CONF', '{}')),
    }
    P = {
        'location': REGION,
        'base': False,
        'machine': True,
        'mainStorage': v.ACC,
        'vmName': m['name'],
        'vmSize': m['size'],
        'diskController': m['disk'],
        'spot': False,
        'autoShutdown': r.get('second', False),
        'shutdownTime': time.strftime('%H%M', time.gmtime(max(r['end'] + 900, time.time() + 2700))),
        'sshPublicKey': v.nobody(),
        'customData': cloudinit(c),
    }
    return {
        '$schema': 'https://schema.management.azure.com/schemas/2019-04-01/deploymentParameters.json#',
        'contentVersion': '1.0.0.0',
        'parameters': {k: {'value': x} for k, x in P.items()},
    }


def ask(r, m):
    """the order for one machine; the answer comes later (deployment). An order that is there already is never given
    again"""
    v = vm()
    if deployment(m) is None:
        mine(r)
        note(r, m, asked='being asked')
        with tempfile.TemporaryDirectory(prefix='farm-order-') as d:  # only root can look into it
            with open(d + '/t.json', 'w') as f:
                json.dump(template(), f)
            with open(d + '/p.json', 'w') as f:
                json.dump(params(r, m), f)
            try:
                v.az(
                    'deployment',
                    'group',
                    'create',
                    '--no-wait',
                    '-g',
                    v.RG,
                    '-n',
                    m['name'],
                    '-f',
                    d + '/t.json',
                    '-p',
                    '@' + d + '/p.json',
                )
            except RuntimeError as e:
                m['why'] = str(e)[-400:]
                m['none'] = True
                print(f'{m["size"]}: not possible: {m["why"][-200:]}', flush=True)
    note(r, m, asked=True)


def deployment(m):
    d = vm().az('deployment', 'group', 'show', '-g', vm().RG, '-n', m['name'], ok=False)
    return d and d['properties']['provisioningState']


OVER = (None, 'Succeeded', 'Failed', 'Canceled', 'Deleted')  # every other word: Azure is still at it


def power(m):
    r = vm().az('vm', 'get-instance-view', '-g', vm().RG, '-n', m['name'], ok=False)
    return (
        'gone'
        if r is None
        else next(
            (
                x['code'].split('/')[1]
                for x in (r.get('instanceView') or {}).get('statuses', [])
                if x['code'].startswith('PowerState/')
            ),
            'starting',
        )
    )


def drop(r, m, live=None):
    """deletes one machine with disk, card and address and books its minutes. Gone is only what Azure no longer
    makes: the order has to be over, and unless it was carried out in full, two looks some time apart must find
    nothing"""
    if m.get('gone'):
        return
    v = vm()
    d = deployment(m)
    p = power(m)
    I = ids(m)
    left = []
    empty = 0
    seen = p != 'gone'
    WAIT = float(E.get('VM_WAIT', 15))
    need = 1 if d == 'Succeeded' else 2
    states = {d}
    for n in range(int(E.get('FARM_LOOKS', 80))):  # about 20 minutes
        d = deployment(m) if n else d
        states.add(d)
        # did it fail? then the order is waited for
        if d not in OVER and n % 4 == 0:
            v.quietly('deployment', 'group', 'cancel', '-g', v.RG, '-n', m['name'])
        left = [(i, k) for i, k in zip(I, v.VER) if v.exists(i, k)]
        seen = seen or any('/virtualMachines/' in i for i, _ in left)
        for i, k in left:
            v.quietly('resource', 'delete', '--ids', i, '--api-version', k)
        if left:
            left = [(i, k) for i, k in left if v.exists(i, k)]
            empty = 0
        if left or d not in OVER:
            empty = 0
            time.sleep(WAIT)
            continue
        empty += 1
        if empty >= need:
            break
        time.sleep(GAP)
    else:
        raise RuntimeError(
            f'!!! NOT DELETED: {", ".join(i.split("/")[-1] for i, _ in left) or m["name"] + " (Azure is still carrying out the order)"} in {v.RG}. IT COSTS MONEY UNTIL IT IS GONE. Call "farm.py down" again, or delete it in the Azure portal'
        )
    # Azure says that the order failed, or never had it
    v.unschedule(m['name'])
    t = m.setdefault('off', time.time())
    nothing = not seen and not live and (states == {None} or d == 'Failed')
    if p in ('deallocated', 'gone') and live and live.get('over'):
        t = min(t, live['now'] + 180)
    sec = 0 if nothing else max(0, min(t, r['end'] + 900) - r['t'])
    try:
        book(m, sec, m.get('why'))
    except Exception as e:
        raise RuntimeError(
            f'{m["name"]} is deleted, but its {sec / 3600 * PRICE:.2f} dollars could not be booked ({repr(e)[:150]}): farm.py down again'
        )
    m.update(sec=sec, gone=True)
    tried('the state', note, r, m)
    print(
        f'{m["name"]} ({m["size"]}): deleted, {sec / 60:.1f} minutes, {sec / 3600 * PRICE:.2f} dollars booked',
        flush=True,
    )


def drop_all(r, lives={}, ms=None):
    bad = []

    def one(m):
        try:
            drop(r, m, lives.get(str(m['k'])))
        except Exception as e:
            bad.append(str(e)[-600:])

    with cf.ThreadPoolExecutor(4) as e:
        list(e.map(one, r['machines'] if ms is None else ms))
    if bad:
        print('\n'.join(bad), flush=True)
    return not bad


def rest(r):
    """everything in the group that carries this run's name; Azure's list is some seconds behind, so what it names is
    asked for by itself"""
    v = vm()
    N = f'{NAME}{r["id"]}-'
    for n in range(4):
        K = {i.split('/')[-1]: (i, k) for m in r['machines'] for i, k in zip(ids(m), v.VER)}
        left = [x['name'] for x in v.az('resource', 'list', '-g', v.RG) if x['name'].startswith(N)]
        left = [x for x in left if x not in K or v.exists(*K[x])]
        if not left:
            return []
        time.sleep(float(E.get('VM_WAIT', 15)))
    return left


def prefix(r):
    return f'{PRE}{r["id"]}/'


def look(r):
    """the queue as the storage has it"""
    v = vm()
    P = prefix(r)
    N = v.S.list(P)
    q = [n[len(P) + 2 :] for n in N if n.startswith(P + 'q/')]
    o = {
        'done': {n[:-5] for n in q if n.endswith('.done')},
        'claims': {tuple(n.split('.')[:2]) for n in q if n.endswith('.claim')},
        'fails': {tuple(n.split('.')[:2]) for n in q if '.fail.' in n},
        'names': N,
    }
    o['lost'] = {k for k, t in o['fails'] if t == '2' and k not in o['done']}
    return o


def fetch(r, L):
    """finished pieces -> back/<run>/ -> their own folder; each is checked and taken once"""
    if r.get('lost'):
        return
    v = vm()
    K = key(r['id'])
    P = prefix(r)
    D = f'{BACK}/{r["id"]}'
    os.makedirs(D, exist_ok=True)
    for k in sorted(L['done'] - set(r['here'])):
        d = json.loads(v.S.get(f'{P}q/{k}.done'))
        f = f'{D}/{k}.mp4'
        v.S.getfile(d['blob'], f, L['names'].get(d['blob']) or v.S.list(d['blob'])[d['blob']])
        crypt(K, src=f, dst=f + '.open', back=True)
        os.replace(f + '.open', f)
        if sha(f) != d['sha']:
            os.remove(f)
            print(f'{k} arrived damaged, once more later')
            continue
        if d.get('small'):
            try:
                x = d['small']
                g = f'{D}/{k}.small'
                v.S.getfile(x['blob'], g, L['names'].get(x['blob']) or v.S.list(x['blob'])[x['blob']])
                crypt(K, src=g, dst=g + '.open', back=True)
                os.replace(g + '.open', g)
                j = d['job'].split()
                to = getattr(KINDS[j[0]](*j[1:]), 'folder', None)
                if to and sha(g) == x['sha']:
                    os.makedirs(to + '/small', exist_ok=True)
                    shutil.move(g, f'{to}/small/{d["name"]}')
                else:
                    os.remove(g)
            except Exception as e:
                print(f'{k}: the small copy did not arrive ({repr(e)[:100]}); it will be made here', flush=True)
                [os.remove(f) for f in (g, g + '.open') if os.path.exists(f)]
        wr(f'{D}/{k}.json', d)
        r['here'].append(k)
        keep(r)
        print(
            f'{time.strftime("%H:%M:%S")} {d["job"]} {d["id"]}: {d["frames"]} frames, {d["seconds"]:.0f} s on machine {d["k"]} ({d["tabs"]} tabs), {len(r["here"])} of {len(r["pieces"])} here',
            flush=True,
        )
    bring()


WAITS = set()


def bring():
    left = 0
    for a, _, fs in os.walk(BACK):
        for f in sorted(fs):
            if not f.endswith('.json'):
                continue
            p = f'{a}/{f[:-5]}.mp4'
            d = rd(f'{a}/{f}')
            if os.path.exists(p):
                j = d['job'].split()
                try:
                    (KINDS[j[0]](*j[1:])).take(p, None, d)
                except (RuntimeError, OSError) as e:
                    left += 1
                    if not (p in WAITS):
                        print(f'{d["job"]} {d["id"]} waits in {p}: {e}')
                    WAITS.add(p)
                    continue
            os.remove(f'{a}/{f}')
        if a != BACK and not os.listdir(a):
            os.rmdir(a)
    return left


def lives(r):
    o = {}
    for m in r['machines']:
        try:
            o[str(m['k'])] = json.loads(vm().S.call('GET', f'{prefix(r)}live/{m["k"]}.json', tries=2)[0])
        except (urllib.error.HTTPError, OSError) as e:
            if getattr(e, 'code', 0) in (401, 403):
                raise
    return o


def finish(r, why):
    """always the same end: machines first, then the pieces, then the private pictures in the container"""
    deaf()
    v = vm()
    print('END:', why, flush=True)
    r['why'] = r.get('why') or why
    tried('the state', keep, r)
    tried(
        'stop not sent', lambda: v.S.call('PUT', prefix(r) + 'stop', '', b'1', {'x-ms-blob-type': 'BlockBlob'}, tries=1)
    )
    V = tried('the machines\' last words', lives, r) or {}
    ok = drop_all(r, V)
    try:
        if left := rest(r):
            ok = False
            print(f'!!! STILL IN AZURE: {", ".join(left)} in {v.RG}. IT COSTS MONEY UNTIL IT IS GONE', flush=True)
    except Exception as e:
        ok = False
        print('Azure could not be asked what is left:', repr(e)[:300])
    try:
        fetch(r, look(r))
        L = look(r)
        if ok and (r.get('lost') or L['done'] <= set(r['here'])):
            if r.get('lost') and L['done']:
                print(
                    f'{len(L["done"])} finished pieces cannot be opened any more, their key was lost with the state (those that had arrived are kept)'
                )
            [v.S.delete(n) for n in sorted(L['names'], key=lambda n: n.endswith('/state.json'))]
            left = v.S.list(prefix(r))
            assert not left, 'not deleted: ' + ', '.join(left)
        else:
            ok = False
    except Exception as e:
        ok = False
        print('the storage:', repr(e)[:300])
    sec = sum(m.get('sec', 0) for m in r['machines'])
    miss = [f'{p["job"]} {p["id"]}' for p in r['pieces'] if p['key'] not in r['here']]
    if ok:
        try:
            settle(f'{NAME}{r["id"]}-data', 0, DATA if sec else 0, size='data')
            state(run=None, last={k: r[k] for k in ('id', 'why', 'here', 'machines')})
            forget()
        except Exception as e:
            ok = False
            print('the books:', repr(e)[:300])
    tried('the shared book', lambda: v.guard().books().sync())
    speed = {}
    for k, l in V.items():
        f = sum(x[1] for x in l['done'])
        speed[l['size']] = f'{f} frames' + (f', {f / (l["now"] - r["t"]):.2f} a second from the order on' if f else '')
    for s, x in speed.items():
        print(f'  {s}: {x}')
    print(
        f'{len(r["here"])} of {len(r["pieces"])} pieces are here; {sec / 60:.0f} machine minutes, {sec / 3600 * PRICE + (DATA if sec else 0):.2f} dollars booked ({PRICE:.2f} an hour for each machine and {DATA:.2f} for data: on the safe side of what Azure billed us)'
    )
    if miss:
        print('NOT rendered: ' + ', '.join(miss) + '. The same call again renders only these')
    if not ok:
        sys.exit('!!! not everything is cleared away: farm.py down')
    waits = bring()
    old = []
    if r['here'] and not waits:  # does the renderer here take them as up to date?
        for n in sorted({p['job'] for p in r['pieces']}):
            try:
                l = {p['id']: p['todo'] for p in KINDS[n.split()[0]](*n.split()[1:]).status()}
            except SystemExit as e:
                print(f'{n}: {str(e)[-300:]}')
                l = {}
            old += [
                f'{n} {p["id"]}'
                for p in r['pieces']
                if p['job'] == n and p['key'] in r['here'] and l.get(p['id'], True)
            ]
        if old:
            print(
                '!!! CHANGED MEANWHILE (code, data or pictures were saved after the package was made), so these count as old: '
                + ', '.join(old)
            )
    if r['pieces'] and not miss and not waits and not old:
        print(
            'now, in '
            + WT
            + ':\n  '
            + '\n  '.join(sorted({KINDS[j.split()[0]](*j.split()[1:]).join for j in {p['job'] for p in r['pieces']}}))
        )
    else:
        None
    return 1 if miss or waits or old else 0


def rooms(n):
    """which sizes may be started: Azure's own limits, read only"""
    q = {
        x['name']['value'].lower(): float(x['limit']) - float(x['currentValue'])
        for x in vm().az('vm', 'list-usage', '-l', REGION)
    }
    left = q.get('cores', 0)
    o = []
    for s in SIZES:
        if q.get(s[1].lower(), 0) >= CORES and left >= CORES and len(o) < n:
            o.append(s)
            left -= CORES
        elif len(o) < n:
            print(f'{s[0]}: no cores left ({q.get(s[1].lower(), 0):.0f} in its family, {left:.0f} in all)')
    return o


# seconds: here a frame takes 1.3 to 2 s on 4 cores; a machine has 8. Start 3 min, end 1 min, the last pieces do not
# fall together
def estimate(frames, longest, n):
    return [240 + frames * s / 2 / max(n, 1) + min(longest, 330) * s / 2 * 0.5 for s in (1.3, 2.0)]


def order(a, opt):
    J = jobs(a, 'draft' in opt)
    L = pieces(J)
    if not L:
        sys.exit('nothing to render: every piece is up to date')
    f = sum(p['frames'] for p in L)
    n = min(int(opt.get('machines', 4)), 4, max(1, len(L) // 2))
    b = float(opt.get('budget', 0))
    mins = int(opt.get('minutes', 90))
    print(f'{len(L)} pieces, {f} frames: ' + ', '.join(f'{p["job"]} {p["id"]} ({p["frames"]})' for p in L))
    return J, L, f, n, b, mins


def show(a, opt):
    J, L, f, n, b, mins = order(a, opt)
    lo, hi = estimate(f, L[0]['frames'], n)
    s = spent()
    print(
        f'estimate with {n} machines: {lo / 60:.0f} to {hi / 60:.0f} minutes, {n * lo / 3600 * PRICE + DATA:.2f} to {n * hi / 3600 * PRICE + DATA:.2f} dollars at {PRICE:.2f} an hour each and {DATA:.2f} for data; at most {n * (mins + GRACE) / 60 * PRICE + DATA:.2f} for {mins} minutes'
    )
    if DAY:
        print(f'drawing of this day so far: {s:.2f} of the {ALL:.2f} dollars that FARM_DAY allows')
    print(
        f'Nothing was started. To do it: farm.py run --go --budget <dollars>{f" --group {G}" if G != next(iter(FARMS)) else ""}{f" --shop {SHOP}" if SHOP else ""} {" ".join(a)}'
    )


def proof(J, r):
    """the test frames, drawn here with the film's own program, closed, to the container"""
    if not hasattr(J[0], 'proof'):
        return None
    p = {'cmd': ['node'], 'differ': DIFFER, **J[0].proof()}
    D = f'/dev/shm/{G}-proof-{r["id"]}'
    os.makedirs(D, mode=0o700)
    t = time.time()
    try:
        with open(D + '/proof.mjs', 'w') as f:
            f.write(p['script'])
        x = subprocess.run(
            ['nice', '-n', '10', *p['cmd'], D + '/proof.mjs', D, *map(str, p['frames'])],
            cwd=WT,
            env={**E, **J[0].env},
            capture_output=True,
            text=True,
            stdin=subprocess.DEVNULL,
            timeout=900,
        )
        if x.returncode:
            sys.exit('the test frames cannot be drawn here: ' + (x.stdout + x.stderr)[-1000:])
        for n in p['frames']:
            vm().S.put(f'{prefix(r)}proof/{n}.png', crypt(key(r['id']), open(f'{D}/{n}.png', 'rb').read()))
    finally:
        shutil.rmtree(D, ignore_errors=True)
    print(
        f'test frames {", ".join(map(str, p["frames"]))} of {J[0].name} drawn here in {time.time() - t:.0f} s: every machine draws them first',
        flush=True,
    )
    return p


def prepared(J, r, say=print):
    """the package and the test frames, both from the very same film (the kit also makes the presenter's shadows when
    it draws the first frame)"""
    same = lambda w: [(p, x[0]) for p, x in w['files'].items()]
    for n in range(4):
        w, names, _ = package(vm().S, J, r['id'], say, key(r['id']))
        P = proof(J, r)
        if P is None or same(want(J)[0]) == same(w):
            return w, names, P
        say('something was saved meanwhile: package and test frames once more')
    sys.exit('files change all the time: call again when nobody writes in the film or the kit')


def undo(r):
    for n in vm().S.list(prefix(r)):
        vm().S.delete(n)
    state(run=None)
    forget()


def run(a, opt):
    r = state().get('run')
    if r:
        print(
            f'the farm of {time.strftime("%H:%M", time.gmtime(r["t"]))} UTC goes on (its {len(r["pieces"])} pieces; what was asked now comes after it)',
            flush=True,
        )
    else:
        if 'budget' not in opt:
            sys.exit('--budget <dollars> is needed')
        J, L, f, n, b, mins = order(a, opt)
        v = vm()
        g = v.guard()
        g.books().sync(True)
        mins = min(mins, 180)
        S_ = rooms(n)
        s = spent()
        if b > ALL - s:
            b = ALL - s
            print(
                f'all farm runs so far have {s:.2f} dollars spent or reserved, FARM_DAY allows {ALL:.2f}: at most {b:.2f} for this one',
                flush=True,
            )
        while S_ and (m := min(mins, int((b - DATA) / len(S_) / PRICE * 60 - GRACE))) < 20:
            S_.pop()
        if not S_:
            sys.exit(
                f'not possible: no machine may be started, or {b:.2f} dollars are not enough for 25 minutes of one machine and its data. Nothing was started'
            )
        c = (m + GRACE) / 60 * PRICE * len(S_) + DATA
        why = g.check(c)
        if why:
            sys.exit('REFUSED before anything was made: ' + why)
        client = (v.base(REGION) or {}).get('client') or sys.exit(
            f'first, once and free: vm.py prep {REGION} (network and identity in this region)'
        )
        sub = v.az('account', 'show')['id']
        i = int(time.time())
        left = [x['name'] for x in v.az('resource', 'list', '-g', v.RG) if x['name'].startswith(NAME)]
        left += sorted({n.split('/')[2] for n in v.S.list(PRE)})
        if left:
            sys.exit(
                'there is a rest of another farm: '
                + ', '.join(left)
                + '. farm.py down clears it away (and ends that farm, if somebody runs it from another computer)'
            )
        r = {
            'id': i,
            't': time.time(),
            'minutes': m,
            'end': 0,
            'client': client,
            'pieces': L,
            'here': [],
            'machines': [
                {'k': k, 'name': f'{NAME}{i}-{k}', 'size': x[0], 'disk': x[2], 'sub': sub, 'asked': False}
                for k, x in enumerate(S_)
            ],
        }
        key(i, True)
        keep(r)
        try:
            w, names, P = prepared(J, r)
            v.S.put(
                prefix(r) + 'job.json.gz',
                crypt(
                    key(i),
                    gzip.compress(
                        dumps({'want': w, 'pieces': L, 'layers': names, 'proof': P, 'tabs': int(opt.get('tabs', 0))}), 6
                    ),
                ),
            )
            r['second'] = v.outside()
            mine(r)
            reserve(r)
        except BaseException:
            deaf()
            tried('the book', never, r)
            undo(r)
            raise  # nothing was started
        r.update(t=time.time(), end=time.time() + m * 60, ready=True)
        keep(r)
        copy(r)
        print(f'{c:.2f} dollars reserved for {len(S_)} machines and at most {m} minutes', flush=True)
    if not r.get('ready'):  # killed while the package was made: nothing was started
        never(r)
        undo(r)
        return run(a, opt)
    if r.get('why'):
        return finish(r, r['why'])
    why = 'stopped'
    try:
        why = follow(r)
    except (KeyboardInterrupt, SystemExit):
        why = 'asked to stop'
        r['why'] = why
    except Exception as e:
        why = 'this program failed: ' + repr(e)[:300]
        print(traceback.format_exc()[-1500:])
    finally:
        code = finish(r, why)
    return code


def follow(r):
    v = vm()
    ms = r['machines']
    with cf.ThreadPoolExecutor(4) as e:
        list(e.map(lambda m: m['asked'] is True or m.get('gone') or time.time() > r['end'] or ask(r, m), ms))
    copy(r)
    seen, said, bad = {}, {}, 0
    while True:
        time.sleep(STEP)
        on = [m for m in ms if not m.get('gone')]
        cost = sum(m['sec'] if m.get('gone') else time.time() - r['t'] for m in ms) / 3600 * PRICE
        top = (r['minutes'] + GRACE) / 60 * PRICE * len(ms)
        used = (
            f'time and budget are used up ({cost:.2f} dollars)' if time.time() > r['end'] or cost > top - 0.02 else ''
        )
        try:
            L = look(r)
            V = lives(r)
            bad = 0
        except Exception as e:
            bad += 1
            print('storage:', repr(e)[:200], flush=True)
            if used:
                return used
            if bad > 30:
                return 'the storage does not answer'
            continue
        # a full disk here: the machines go on, the pieces wait in the container
        tried('not brought yet', fetch, r, L)
        off = []
        for m in on:
            k = str(m['k'])
            l = V.get(k)
            now = time.time()
            if m.get('none'):
                off.append((m, None))
                continue
            if l and l['now'] != (seen.get(k) or [0])[0]:
                seen[k] = [l['now'], now]
                for x in l['log']:
                    if x not in said.setdefault(k, set()):
                        said[k].add(x)
                        if not ('frames in' in x):
                            print(f'  machine {k}: {x[:260]}', flush=True)
            age = now - (seen[k][1] if k in seen else max(r['t'], r.setdefault('since', now)))
            dead = ''
            if l and l['over']:
                dead = 'has ended'
            elif not l and now - m.get('looked', r['t']) > min(45, BOOT / 4):
                m['looked'] = now
                d = deployment(m)
                if d in ('Failed', 'Canceled'):
                    m['why'] = noroom(m)
                    dead = 'did not start: ' + m['why']
                elif d in OVER and power(m) in ('deallocated', 'gone'):
                    dead = 'is off before it said anything'
                elif now - r['t'] > BOOT:
                    dead = 'gives no sign'
            elif l and age > QUIET / 5 and now - m.get('looked', 0) > QUIET / 5:
                m['looked'] = now
                if power(m) in ('deallocated', 'gone'):
                    dead = 'has switched itself off'
                elif age > QUIET:
                    dead = 'does not answer'
            if dead:
                print(f'machine {k} {dead}', flush=True)
                m['back'] = dead
                off.append((m, l))
        if off and not drop_all(r, V, [m for m, _ in off]):
            return 'a machine could not be deleted'
        try:
            for m in ms:
                if m.get('gone') and m.get('back'):
                    again(r, m)
                    tried('the state', lambda: note(r, m, back=''))
            L = look(r)
        except Exception as e:
            print('storage:', repr(e)[:200], flush=True)
        on = [m for m in ms if not m.get('gone')]
        if all(p['key'] in L['done'] or p['key'] in L['lost'] for p in r['pieces']):
            return (
                'every piece is done'
                if not L['lost']
                else 'every other piece is done, failed twice: ' + ', '.join(sorted(L['lost']))
            )
        if not on:
            return 'no machine is left'
        if used:
            return used


def again(r, m):
    """what a lost machine had in its hands goes back on the list"""
    v = vm()
    L = look(r)
    k = str(m['k'])
    for key, t in sorted(L['claims']):
        n = f'{prefix(r)}q/{key}.{t}.claim'
        if key not in L['done'] and (key, t) not in L['fails'] and json.loads(v.S.get(n))['k'] == k:
            v.S.put(f'{prefix(r)}q/{key}.{t}.fail.{k}', dumps({'why': 'the machine ' + m['back']}))
            print(f'  {key} is given out again' if t == '1' else f'  {key} was lost twice', flush=True)


def noroom(m):
    o = json.dumps(vm().az('deployment', 'operation', 'group', 'list', '-g', vm().RG, '-n', m['name'], ok=False) or [])
    x = re.findall(r'"code": "(\w+)"', o)
    return (
        ', '.join(dict.fromkeys(c for c in x if c not in ('DeploymentFailed', 'ResourceDeploymentFailure')))[:200]
        or 'Azure gives no reason'
    )


def show_state():
    busy = hold()
    r = state().get('run')
    if busy:
        print(f'a farm program is working (pid {busy}): this only looks')
    if not r:
        print('nothing runs')
        return
    if not r.get('ready'):
        if not (busy):
            print(
                'its program was killed before a machine was started: farm.py run --go goes on, farm.py down clears it away'
            )
        if busy:
            print('the package is being made, no machine is ordered yet')
        return
    L = look(r)
    V = lives(r)
    there = False
    for m in r['machines']:
        l = V.get(str(m['k']))
        p = 'deleted' if m.get('gone') else power(m)
        print(
            f'{m["name"]} {m["size"]}: {p}'
            + (
                f', {l["phase"]}, {len(l["done"])} pieces, now {", ".join(l["doing"].values()) or "nothing"}, last word {time.time() - l["now"]:.0f} s ago'
                if l
                else ''
            )
        )
        if m.get('gone'):
            continue
        # the order itself says whether there was one: the program may have been killed before it could write that
        # down
        d = deployment(m)
        if not busy and p in ('deallocated', 'gone') and d is not None and d in OVER:
            drop(r, m, l)
        elif d is not None or p != 'gone':
            there = True
    print(
        f'{len(L["done"])} of {len(r["pieces"])} pieces are done, {len(r["here"])} are here; {(time.time() - r["t"]) / 60:.0f} minutes, at most {r["minutes"]}'
    )
    if not busy and (not there and any(m.get('gone') for m in r['machines']) or time.time() > r['end'] + 120):
        return finish(r, 'the machines have ended')


def strangers():
    """what is in Azure, the container or the money book without a state here -> runs, put together from the names"""
    v = vm()
    v.guard().books().sync()
    book_ = {x['job']: x for x in rd(v.MONEY + '/ledger.json', []) if str(x.get('gpu', '')).startswith('VM-farm')}
    N = set(v.S.list(PRE))
    names = (
        [x['name'] for x in v.az('resource', 'list', '-g', v.RG)]
        + [
            x['name']
            for x in v.az('deployment', 'group', 'list', '-g', v.RG)
            if x['properties']['provisioningState'] not in OVER
        ]
        + [j for j, x in book_.items() if not x.get('done')]
    )
    M = {(int(x[1]), int(x[2])) for n in names for x in [re.match(NAME + r'(\d+)-(\d)(-|$)', n)] if x}
    I = (
        {i for i, _ in M}
        | {int(n.split('/')[2]) for n in N if n.split('/')[2].isdigit()}
        | {int(x[1]) for n in names for x in [re.match(NAME + r'(\d+)-data$', n)] if x}
    )
    o = []
    sub = v.az('account', 'show')['id'] if I else ''
    for i in sorted(I):
        c = json.loads(v.S.get(f'{PRE}{i}/state.json')) if f'{PRE}{i}/state.json' in N else {}
        ks = {k for j, k in M if j == i} | {m['k'] for m in c.get('machines', [])}
        b = [x for j, x in book_.items() if j.startswith(f'{NAME}{i}-')]
        t = c.get('t') or min([x['t'] for x in b] or [i])
        mins = c.get('minutes') or max([x['minutes'] for x in b] or [180])
        o.append(
            {
                'id': i,
                't': t,
                'minutes': mins,
                'end': t + mins * 60,
                'pieces': [],
                'here': [],
                'ready': True,
                'lost': True,
                'machines': [
                    {
                        'k': k,
                        'name': f'{NAME}{i}-{k}',
                        'size': (book_.get(f'{NAME}{i}-{k}') or {}).get('gpu', 'VM-farm-unknown')[8:],
                        'sub': sub,
                        'asked': True,
                    }
                    for k in sorted(ks)
                ],
            }
        )
    return o


def down():
    n = hold()
    end = time.time() + float(E.get('FARM_DOWN', 2700))
    if n:
        print(
            f'the farm program (pid {n}) is told to stop; it deletes its machines itself, this can take some minutes',
            flush=True,
        )
    while n:
        if works(n):
            os.kill(int(n), signal.SIGTERM)
        if not (n := hold(60)):
            break
        if time.time() > end:
            sys.exit(
                f'!!! the farm program (pid {n}) does not end: end it by hand, then farm.py down again. MACHINES MAY STILL RUN'
            )
    r = state().get('run')
    code = 0
    if r:
        if not r.get('ready'):
            never(r)
            r['end'] = r['end'] or time.time()
        code = finish(r, 'farm.py down')
    try:
        l = strangers()
    except Exception as e:
        sys.exit(
            f'!!! Azure could not be asked whether other machines of a farm are there: {repr(e)[:300]}. farm.py down again'
        )
    if not r and not l:
        print('no farm in the book, nothing of one in Azure or in the container')
    for x in l:
        print(f'a farm that no book here knows: {x["id"]} ({len(x["machines"])} machines)', flush=True)
        keep(x)
        finish(x, 'farm.py down')
    return code or bring()


def cost():
    for x in rd(vm().MONEY + '/ledger.json', []):
        if str(x.get('gpu', '')).startswith('VM-farm'):
            if x['job'].endswith('-data'):
                print(
                    x['job'],
                    f'data: {x["cost"]:.2f} dollars' if x.get('done') else f'data: {x["limit"]:.2f} dollars reserved',
                )
            else:
                print(
                    x['job'],
                    x['gpu'][8:],
                    f'at most {x["minutes"]} minutes, reserved {x["limit"]:.2f},',
                    (
                        f'real {x["seconds"] / 60:.1f} minutes, {x["cost"]:.2f} dollars'
                        if x.get('done')
                        else 'NOT BOOKED YET (farm.py state)'
                    ),
                )
    print(
        f'all drawing together: {spent():.2f} dollars'
        + (f' of the {ALL:.2f} that FARM_DAY allows for this day' if DAY else '')
    )


def main(a):
    for x in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(x, lambda *_: sys.exit('asked to stop'))
    c = a.pop(0) if a else ''
    opt = {}
    for f in ('go', 'draft'):
        if '--' + f in a:
            a.remove('--' + f)
            opt[f] = 1
    for f in ('budget', 'minutes', 'machines', 'tabs', 'to', 'group', 'shop'):
        if '--' + f in a:
            i = a.index('--' + f)
            opt[f] = a[i + 1]
            del a[i : i + 2]
    if settings and ('go' in opt or c in ('state', 'down', 'bring')):
        settings.need_azure()
    if c == 'machine':
        Machine().run()
    elif c == 'inside':
        inside(*a)
    elif c == 'pack':
        J = jobs(a, 'draft' in opt)
        for j in J:
            j.status()
        w, kind, src = want(J)
        size = {x[0]: x[1] for x in w['files'].values()}
        for k, n in (
            ('P', 'programs, stay in the container'),
            ('F', 'photographs, stay in the container'),
            ('X', 'code, data, pictures of the presenter; deleted at the end'),
        ):
            print(
                f'{sum(size[h] for h in kind if kind[h] == k) / 1e6:7.1f} MB  {sum(kind[h] == k for h in kind):6d} files  {n}'
            )
        print('checksum', w['sum'])
        if 'to' in opt:
            w, names, _ = package(Folder(opt['to']), J, 0)
            wr(opt['to'] + '/job.json', {'want': w, 'layers': names})
    elif c == 'run':
        if 'go' in opt:
            alone()
        sys.exit(run(a, opt) if 'go' in opt else show(a, opt))
    elif c == 'state':
        sys.exit(show_state())
    elif c == 'down':
        sys.exit(down())
    elif c == 'bring':
        alone()
        sys.exit(bring() and 1)
    elif c == 'cost':
        cost()
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
