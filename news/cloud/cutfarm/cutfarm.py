#!/usr/bin/env python3
"""cutfarm.py: cuts the presenter out of finished clips on rented computers in your own Azure and lays the pictures into the films.

It does there what `make.py cut` does here (../../presenter: face/cutout.py, then face/mouth.py soften), with the very
same programs, so every picture is the same to the last byte. One clip of 87 pictures takes 40 to 90 s of one core: 19
clips were 25 minutes here and 2.3 minutes there, for 0.10 dollars.

  cutfarm.py run <works> <workshop> <work>:<film>:<lang>[:<clip>,<clip>] [...] [--go] [--again]
                 [--cores 16] [--minutes 30] [--region westus3] [--size Standard_F8as_v7] [--wait 0]
                       without --go: says what it would do and cost, starts nothing
                       <works>     a folder of work folders of make.py, or its name in WORK/clips
                       <workshop>  a folder of WORK with data/<film>/<lang>/host
                       --again     also clips that this program has already cut from the very same clip
                       --wait      minutes to wait for free computers (waiting is free)
  cutfarm.py state     what runs now                     cutfarm.py cost    what every run cost
  cutfarm.py down      ends a running cutfarm program, deletes every computer of it (also one that no file here knows),
                       brings what is finished, books the real minutes
  cutfarm.py bring     finished clips that had no room on the disk -> their films
  cutfarm.py compare <folder of pictures> <another>      pixel by pixel

First, for every work: lips/setlate.py. A clip without a "late" of its own is cut with the usual one; the program says so.
The computers shut out everything but the storage; clips, portraits and pictures travel closed with a key of this run
(AES-256) and are deleted at the end. The money goes into the book (../money) before anything is ordered.
Hard won: a fresh computer often gets its network only after 1 to 3 minutes. That is why two are ordered in two regions,
why one more is ordered when nothing was heard for 45 s, and why starts.json remembers which kinds were quick.
Needs: Linux on x86-64, az (signed in), openssl, vm.py prep once. One program works at a time, a second one waits.
cutfarm.py machine and cutfarm.py inside run on the rented computer.
"""

import base64, builtins, concurrent.futures as cf, fcntl, glob, gzip, hashlib, importlib.util, io, json, math, os, platform, re, shutil, signal, socket, stat, struct, subprocess, sys, tarfile, threading, time, traceback, urllib.error, urllib.request

SELF = os.path.abspath(__file__)
CODE = open(SELF, 'rb').read()
H = os.path.dirname(SELF)
E = os.environ
sys.path.insert(0, os.path.dirname(H))
try:
    import settings
# on a rented computer: there its own config.json says everything
except ImportError:
    settings = None
# the cutting programs
PRESENTER = E.get('CUT_PRESENTER') or (settings.where.NEWS + '/presenter' if settings else '')
PYTHON = settings.where.python() if settings else ''
IMAGE = ('Canonical', 'ubuntu-24_04-lts', 'server', 'latest')
RG = settings.GROUP if settings else ''
AZURE = E.get('CUT_AZURE') or (settings.STATE if settings else '')  # where the drawing groups keep their state.json
# region -> the group that draws films there (news/config.json); each of them wants 32 of the 34 cores that Azure gave
# us in a region
FARMS = {r: g for g, r in settings.FARMS.items()} if settings else {}
# cores that a region keeps for its drawing group while that group is at work
KEEPS = 32
# whole AMD cores, no sizes the drawing groups use, so only the 34 of the region are shared
SIZES = {
    8: [
        ('Standard_F8als_v7', 'StandardFalsv7Family'),
        ('Standard_F8as_v7', 'StandardFasv7Family'),
        ('Standard_F8ams_v7', 'StandardFamsv7Family'),
        ('Standard_F8ams_v6', 'StandardFamsv6Family'),
    ],
    2: [
        ('Standard_F2as_v7', 'StandardFasv7Family'),
        ('Standard_F2ams_v7', 'StandardFamsv7Family'),
        ('Standard_F2ams_v6', 'StandardFamsv6Family'),
    ],
}
GRACE = 5  # minutes reserved for deleting


# dollars for the data of a run between the regions and back here: programs 0.3 GB for each computer, 6 MB there and 7
# MB back for each clip
def data(r):
    return round(0.02 + 0.001 * len(r['pieces']), 3)


WORK = E.get('CUT_WORK') or (settings.STATE + '/cutfarm' if settings else '/farm')
STATE = E.get('CUT_STATE') or WORK + '/state.json'
BACK = E.get('CUT_BACK') or WORK + '/back'
DONE = E.get('CUT_DONE') or WORK + '/done.json'
LOGS = E.get('CUT_LOGS') or WORK + '/logs'
# FREE: bytes that stay free on the disk of the films
STEP = float(E.get('CUT_STEP', 3))
QUIET = float(E.get('CUT_QUIET', 100))
BOOT = float(E.get('CUT_BOOT', 480))
SLOW = float(E.get('CUT_SLOW', 45))
STARTS = E.get('CUT_STARTS') or WORK + '/starts.json'
GAP = float(E.get('CUT_GAP', 20))
LOOK = float(E.get('CUT_LOOK', 5))
FREE = float(E.get('CUT_FREE', 300e6))
# how a computer is called in the money book; ../bench uses this file with names of its own
BOOK = 'VM-cut-'
# other names only for tests beside a real run
NAME, PRE, FIXED = E.get('CUT_NAME') or 'vm-cutf-', E.get('CUT_PRE') or 'cutfarm/', 'cutfarm/fixed/'


def rate(m):
    """dollars an hour with disk and address: the highest list price of the three regions we used (December 2026; 8
    cores: F8als_v7 0.58, F8as_v7 0.66, F8ams_v7 0.86) and 0.03"""
    s = m['size']
    return round(0.03 + m['cores'] * (0.0725 if 'als' in s else 0.1075 if 'ams' in s else 0.0835), 3)


# a full disk or a closed window must never stop the clearing away
def print(*a, **k):
    try:
        builtins.print(*a, **{'flush': True, **k})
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


SSL = ['openssl', 'enc', '-aes-256-ctr', '-pbkdf2', '-pass', 'env:FARMKEY']


def crypt(key, b, back=False):
    """closes (back: opens) bytes with the key of the run: AES-256, by openssl"""
    r = subprocess.run([*SSL, *(['-d'] if back else [])], input=b, capture_output=True, env={**E, 'FARMKEY': key})
    if r.returncode:
        raise RuntimeError('openssl: ' + r.stderr.decode('utf-8', 'replace')[-200:])
    return r.stdout


dumps = lambda x: json.dumps(x, separators=(',', ':')).encode()


def sha(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        while b := f.read(1 << 20):
            h.update(b)
    return h.hexdigest()


def names(n):
    return [f'f-{i:04d}.webp' for i in range(n)]


clock = lambda t=None: time.strftime('%H:%M:%S', time.gmtime(t))


# ================================================================ the programs a rented computer needs: the very
# files that run here
class Tree:
    """files under their own absolute paths with every link on the way to them; the computer sees them in a root
    folder of its own"""

    def __init__(self):
        self.files, self.links = set(), {}

    def add(self, p):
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
            self.files.add(at)
        return at

    def dir(self, d, skip=lambda p: False):
        d = self.add(d)
        for a, ds, fs in os.walk(d):
            ds[:] = [
                x
                for x in ds
                if not skip(f'{a}/{x}')
                and not (os.path.islink(f'{a}/{x}') and not self.links.update({f'{a}/{x}': os.readlink(f'{a}/{x}')}))
            ]
            for f in fs:
                if not skip(f'{a}/{f}'):
                    self.add(f'{a}/{f}')


# The Python that has the packages (news/requirements.txt), and what the cutting programs import, with what that leans
# on
PACKAGES = 'numpy numpy.libs cv2 opencv_python_headless.libs opencv_python.libs opencv_contrib_python.libs opencv_contrib_python_headless.libs mediapipe matplotlib mpl_toolkits PIL pillow.libs kiwisolver contourpy cycler dateutil pyparsing packaging fontTools certifi absl google flatbuffers _distutils_hack cffi pycparser six attr attrs sounddevice _sounddevice_data'.split()
_py = {}


def python_says():
    """asked from that Python itself: where its programs and packages lie"""
    if not _py:
        ask_ = 'import json, os, sys, sysconfig as c; p = c.get_paths(); print(json.dumps({"exe": sys.executable, "real": os.path.realpath(sys.executable), "tag": sys.implementation.cache_tag, "std": sorted({p["stdlib"], p["platstdlib"]}), "site": sorted({p["purelib"], p["platlib"]}), "venv": sys.prefix if sys.prefix != sys.base_prefix else "", "dist": [d for d in sys.path if d.endswith("dist-packages") and os.path.isdir(d)], "start": [x for x in (getattr(sys.modules.get("sitecustomize"), "__file__", None),) if x]}))'
        r = subprocess.run([PYTHON, '-c', ask_], capture_output=True, text=True)
        if r.returncode:
            sys.exit(f'{PYTHON} does not start: npm run news -- setup makes it\n' + r.stderr[-300:])
        _py.update(json.loads(r.stdout))
    return _py


def programs():
    """Python with numpy, OpenCV and mediapipe, ffmpeg, and every library they lean on -> the tree"""
    if platform.system() != 'Linux' or platform.machine() != 'x86_64':
        sys.exit(
            'cutfarm.py takes the programs of this computer along (Python, ffmpeg), so it only works from Linux on an x86-64 processor (also in WSL). Cut here: make.py cut'
        )
    t = Tree()
    Y = python_says()
    tag = re.escape(Y['tag'])
    skip = (
        lambda p: re.search(
            r'/(tests?|include|idlelib|tkinter|turtledemo|ensurepip|lib2to3|site-packages|dist-packages)$|\.(pyi|h|a|exe|c|pyx|pxd)$',
            p,
        )
        or '__pycache__' in p
        and not re.search(tag + r'\.pyc$|__pycache__$', p)
    )
    ff = shutil.which('ffmpeg') or sys.exit('ffmpeg is not installed (npm run news -- setup says how)')
    start = [ff, Y['real'], os.path.realpath('/bin/sh'), '/usr/bin/env']
    for p in (
        '/bin/sh',
        '/usr/bin/env',
        ff,
        Y['exe'],
        Y['real'],
        *([Y['venv'] + '/pyvenv.cfg'] if Y['venv'] else []),
        '/lib64/ld-linux-x86-64.so.2',
        '/etc/ld.so.cache',
        '/usr/share/locale/locale.alias',
        *Y['start'],
    ):
        t.add(p)
    if Y['venv']:
        [t.add(x) for x in glob.glob(Y['venv'] + '/bin/python*')]
    for d in [
        *Y['std'],
        '/usr/lib/locale/C.utf8',
        *[f'{s}/{x}' for s in [*Y['site'], *Y['dist']] for x in PACKAGES if os.path.isdir(f'{s}/{x}')],
    ]:
        if os.path.isdir(d):
            t.dir(d, skip)
    for s in Y['site']:
        [t.add(x) for x in glob.glob(s + '/*') if os.path.isfile(x)]
    [t.add(x) for x in glob.glob(os.path.expanduser('~/.cache/matplotlib/fontlist-v3*.json'))]
    so = sorted(p for p in t.files if re.search(r'\.so(\.|$)', p) or p in start)
    r = ''.join(
        subprocess.run(['ldd', *so[i : i + 60]], capture_output=True, text=True).stdout for i in range(0, len(so), 60)
    )
    for l in set(re.findall(r'(/\S+) \(0x', r)):
        t.add(l)
    lack = set(re.findall(r'(\S+) => not found', r))
    if lack:
        print('libraries that are not on this computer either: ' + ', '.join(sorted(lack)))
    return t


class Out(io.RawIOBase):
    """a stream into the storage in blocks: nothing is kept on this computer's full disk"""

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

    def writable(self):
        return True

    def write(self, b):
        self.n += len(b)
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
        if len(self.f) > 4:
            self.f.pop(0).result()

    def end(self):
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


def tree_tar(t, out):
    """the tree as a packed tar file into the stream `out`; times stay, so that Python's compiled files count"""
    z = gzip.GzipFile(fileobj=out, mode='wb', compresslevel=4, mtime=0)
    with tarfile.open(fileobj=z, mode='w|', bufsize=1 << 20, format=tarfile.GNU_FORMAT) as f:
        for p, l in sorted(t.links.items()):
            i = tarfile.TarInfo(p.lstrip('/'))
            i.type = tarfile.SYMTYPE
            i.linkname = l
            f.addfile(i)
        for p in sorted(t.files):
            with open(p, 'rb') as x:
                q = os.fstat(x.fileno())
                i = tarfile.TarInfo(p.lstrip('/'))
                i.size = q.st_size
                i.mode = stat.S_IMODE(q.st_mode)
                i.mtime = int(q.st_mtime)
                f.addfile(i, x)
    z.close()


def layer(S, say=print):
    """the programs lie in the storage once, for all runs; sent again only when a file here has changed -> the name
    there"""
    if E.get('CUT_NOPROGRAMS'):
        return 'none'  # only the tests
    f = WORK + '/programs.json'
    o = rd(f) or {}
    now = lambda P: {p: [(q := os.stat(p)).st_size, q.st_mtime_ns] for p in P}
    try:
        same = bool(o) and now(o['files']) == {p: x for p, x in o['files'].items()}
    except OSError:
        same = False
    if (
        not same
        or o['self']
        != hashlib.sha256(repr((PACKAGES, programs.__code__.co_code, tree_tar.__code__.co_code)).encode()).hexdigest()
    ):
        t = programs()
        F = now(sorted(t.files))
        o = {
            'files': F,
            'links': t.links,
            'self': hashlib.sha256(
                repr((PACKAGES, programs.__code__.co_code, tree_tar.__code__.co_code)).encode()
            ).hexdigest(),
        }
        o['name'] = (
            f'{FIXED}programs-{hashlib.sha256(dumps([sorted((p, x) for p, x in F.items()), sorted(t.links.items())])).hexdigest()[:12]}.tar.gz'
        )
    have = S.list(FIXED)
    if o['name'] not in have:
        t = Tree()
        t.files, t.links = set(o['files']), o['links']
        w = Out(S, o['name'])
        b = time.time()
        tree_tar(t, w)
        w.end()
        say(
            f'programs: {len(t.files)} files, {sum(x[0] for x in o["files"].values()) / 1e6:.0f} MB -> {w.n / 1e6:.0f} MB sent in {time.time() - b:.0f} s (once; they stay in the storage)'
        )
        for n in have:
            if n != o['name']:
                S.delete(n)
    wr(f, o)
    return o['name']


# ================================================================ inside: a command in the root folder on the rented
# computer; it sees nothing else and has no network
ENV = {
    'PATH': '/usr/bin:/bin',
    'HOME': '/root',
    'LANG': 'C.UTF-8',
    'TMPDIR': '/tmp',
    'OMP_NUM_THREADS': '1',
    'OPENBLAS_NUM_THREADS': '1',
    'OPENCV_FOR_THREADS_NUM': '2',
    'PYTHONDONTWRITEBYTECODE': '1',
    'NEWS_WORK': '/pack/work',
    'PRESENTER_MODELS': '/pack/models',
}
EMPTY = ['tmp', 'proc', 'dev', 'sys', 'run', 'root', 'work', 'pack', 'dev/shm']


def inroot(R, cmd, **k):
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
            *map(str, cmd),
        ],
        stdin=subprocess.DEVNULL,
        start_new_session=True,
        **k,
    )


# Python's packages may lie in /dev/shm here; there that folder is laid over the computer's own one (inside)
def own_shm(R):
    os.rename(R + '/dev/shm', R + '/shm')
    os.makedirs(R + '/dev/shm')


def inside(R, *cmd):
    m = lambda *a: subprocess.check_call(['mount', *a])
    m('-t', 'proc', 'proc', R + '/proc')
    m('--rbind', '/dev', R + '/dev')
    m('--bind', R + '/shm', R + '/dev/shm')
    m('--rbind', '/sys', R + '/sys')
    os.chroot(R)
    os.chdir('/')
    os.umask(0o22)
    os.execve(cmd[0], cmd, ENV)


def steps(p, W, python):
    """the two programs of make.py cut for one clip, in the folder W of the root folder"""
    T = '/pack/presenter/face/'
    return [
        [
            python,
            T + 'cutout.py',
            W + '/clip.mp4',
            W + '/clip-m.mkv',
            p['frames'],
            p['late'],
            W + '/cut',
            '/pack/portraits/' + (p['outfit'] or 'own'),
            '--neck',
            p['neck'],
        ],
        [python, T + 'mouth.py', 'soften', W + '/cut'],
    ]


def pack_of(d):  # one tar file, not packed, of (name, file or bytes)
    b = io.BytesIO()
    with tarfile.open(fileobj=b, mode='w', format=tarfile.GNU_FORMAT) as t:
        for n, x in d:
            x = x if isinstance(x, bytes) else open(x, 'rb').read()
            i = tarfile.TarInfo(n)
            i.size = len(x)
            i.mode = 0o644
            t.addfile(i, io.BytesIO(x))
    return b.getvalue()


# ================================================================ on the rented computer
class Machine:
    def __init__(self):
        self.C = C = rd(E.get('GPAGENT', '/opt/gpagent/config.json'))
        self.A = load('agent', H + '/agent.py')
        self.S = self.A.Blob(C['main'], self.signin())
        self.k = str(C['k'])
        self.P = f'{C.get("pre", PRE)}run/{C["run"]}/'
        self.R = C.get('root', '/farm/root')
        self.t0 = time.time()
        self.active = time.time()
        self.over = False
        self.lines = []
        self.doing = {}
        self.done = []
        self.stop = False
        self.row = 0
        self.idle = 0
        self.slots = 1
        self.procs = set()
        self.ways = threading.Event()
        self.phases = {}
        self.ph = 'start'

    def reach(self):
        """until the storage can be reached: in the first minute or two a fresh computer often has no way out, and
        one patient attempt then waits far too long (measured: 68 s)"""
        h = self.C['main'].split('//')[1].split('/')[0].split(':')
        t = time.time()
        n = 0
        T = {}
        up = lambda: float(open('/proc/uptime').read().split()[0])
        u = up()

        def other(k, a):  # to learn which way out is late
            while time.time() - t < 420:
                try:
                    socket.create_connection(a, 1.5).close()
                    T[k] = round(time.time() - t)
                    return
                except OSError:
                    time.sleep(0.3)

        for x in (('Azure', ('management.azure.com', 443)), ('internet', ('1.1.1.1', 443))):
            if not self.C.get('plain'):
                threading.Thread(target=other, args=x, daemon=True).start()
        while time.time() - t < 420:
            try:
                socket.create_connection((h[0], int(h[1]) if len(h) > 1 else 443), 1.5).close()
                break
            except OSError as e:
                n += 1
                why = repr(e)[:80]
                time.sleep(0.3)
        time.sleep(0.2 if n else 0)
        self.say(
            f'{u:.0f} s after its start this program began'
            + (f'; the storage could be reached {time.time() - t:.0f} s later, {n} times not ({why}); {T}' if n else '')
        )
        self.ways.set()

    def signin(self):
        """the token of the computer's own identity. In the first minute after its start Azure's sign-in service on
        the computer may not answer: asked every second, never waited for longer than 3 (agent.py waits 20)"""
        T, L = {'t': None, 'end': 0}, threading.Lock()
        u = (
            self.C.get('imds', 'http://169.254.169.254')
            + '/metadata/identity/oauth2/token?api-version=2018-02-01&resource=https%3A%2F%2Fstorage.azure.com%2F&client_id='
            + self.C['client']
        )

        def token(new=False):
            with L:
                b = time.time()
                why = ''
                while new or time.time() > T['end'] - 300:
                    try:
                        r = json.load(
                            urllib.request.urlopen(urllib.request.Request(u, headers={'Metadata': 'true'}), timeout=3)
                        )
                        T.update(t=r['access_token'], end=float(r['expires_on']))
                        new = False
                    except (OSError, ValueError, KeyError) as e:
                        why = repr(e)[:120]
                        if time.time() - b > 300:
                            raise
                        time.sleep(1)
                if why:
                    self.say(f'signed in after {time.time() - b:.0f} s ({why})')
                return T['t']

        return token

    def say(self, m):
        self.lines.append(clock() + ' ' + m)
        print(self.lines[-1])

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
                print('beat:', e)
            if self.ways.is_set() and time.time() - told > self.C.get('tell', 8):
                self.tell()
                told = time.time()
            if self.ways.is_set():
                time.sleep(self.C.get('step', 4))
            else:
                self.ways.wait(self.C.get('step', 4))

    # contact with the storage is what keeps the computer on: watchdog.py switches it off some minutes after the last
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
                        'up': float(open('/proc/uptime').read().split()[0]),
                        't0': self.t0,
                        'phase': self.ph,
                        'phases': self.phases,
                        'doing': self.doing,
                        'done': self.done,
                        'over': self.over,
                        'log': self.lines[-80:],
                    }
                ),
            )
            self.active = time.time()
            if self.P + 'stop' in self.S.list(self.P + 'stop'):
                self.halt()
        except Exception as e:
            print('not told:', repr(e)[:200])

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
        """the next clip of the common list: the storage lets only one computer create a name"""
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
                    # another computer first
                    if has(f'{k}.1.fail.{self.k}') and self.idle < self.C.get('own', 20):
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
            time.sleep(self.C.get('look', 3))
            self.idle += self.C.get('look', 3) / max(1, self.slots)
            if self.idle > self.C.get('wait', 240) and not self.doing:
                self.say('nothing to do for some minutes')
                return None

    def go(self, cmd, sec, log):
        """one program in the root folder -> the last line it wrote, as JSON"""
        plain = self.C.get('plain')  # only the tests: other programs, no root folder
        with open(log, 'wb') as err:
            q = (
                subprocess.Popen(
                    [
                        sys.executable,
                        f'{plain}/{os.path.basename(cmd[1])}',
                        *[self.R + x if x.startswith('/') else x for x in map(str, cmd[2:])],
                    ],
                    stdin=subprocess.DEVNULL,
                    start_new_session=True,
                    stdout=subprocess.PIPE,
                    stderr=err,
                )
                if plain
                else inroot(self.R, cmd, stdout=subprocess.PIPE, stderr=err)
            )
        self.procs.add(q)
        try:
            o = q.communicate(timeout=sec)[0].decode('utf-8', 'replace').strip()
        except subprocess.TimeoutExpired:
            raise RuntimeError(f'too slow: more than {sec:.0f} s')
        finally:
            self.kill(q)
            q.wait()
            self.procs.discard(q)
        if q.returncode:
            raise RuntimeError(
                f'{os.path.basename(cmd[1])} ended with {q.returncode}: '
                + open(log, 'rb').read()[-700:].decode('utf-8', 'replace')
            )
        return json.loads(o.split('\n')[-1])

    def work(self, slot):
        while not self.stop:
            c = self.claim(slot)
            if not c:
                break
            p, t = c
            k = p['key']
            self.doing[str(slot)] = k
            t0 = time.time()
            W = f'/work/{k}.{t}'
            D = self.R + W
            T = []
            tick = lambda: T.append(round(time.time() - t0 - sum(T), 1))
            try:
                os.makedirs(D)
                x = crypt(self.C['key'], self.S.get(f'{self.P}in/{k}'), back=True)
                with tarfile.open(fileobj=io.BytesIO(x)) as f:
                    f.extractall(D, filter='data')
                tick()
                limit = 120 + p['frames'] * self.C.get('slowest', 4)
                a, b = steps(p, W, self.J['python'])
                r = self.go(a, limit, D + '/log')
                tick()
                soft = self.go(b, limit, D + '/log')
                tick()
                got = sorted(os.listdir(D + '/cut'))
                if got != names(p['frames']):
                    raise RuntimeError(f'{len(got)} pictures in place of {p["frames"]}')
                x = pack_of([(n, f'{D}/cut/{n}') for n in got])
                d = {
                    'key': k,
                    'canvas': r['canvas'],
                    'soft': soft,
                    'frames': p['frames'],
                    'sha': hashlib.sha256(x).hexdigest(),
                    'size': len(x),
                    'k': self.k,
                    'try': t,
                    'blob': f'{self.P}out/{k}.{t}',
                }
                self.S.put(d['blob'], crypt(self.C['key'], x))
                tick()
                d['seconds'] = round(time.time() - t0, 1)
                d['steps'] = T
                self.S.put(f'{self.P}q/{k}.done', dumps(d))
                self.done.append([k, p['frames'], d['seconds']])
                self.row = 0
                self.say(
                    f'{p["work"]} {p["id"]}: {p["frames"]} pictures in {d["seconds"]:.0f} s (fetch {T[0]}, cut out {T[1]}, soften {T[2]}, send {T[3]})'
                )
            except Exception as e:
                if self.stop:
                    break
                why = repr(e)[:900]
                self.say(f'FAILED {p["work"]} {p["id"]} (try {t}): {why}')
                self.S.put(f'{self.P}q/{k}.{t}.fail.{self.k}', dumps({'why': why}))
                self.row += 1
                if self.row >= 6:
                    self.say('six failures one after the other: this computer is not used any more')
                    self.halt()
            finally:
                self.doing.pop(str(slot), None)
                shutil.rmtree(D, ignore_errors=True)

    def run(self):
        threading.Thread(target=self.beating, daemon=True).start()
        C = self.C
        try:
            self.phase('network')
            self.reach()
            self.phase('sign in')
            self.S.token()
            self.phase('order')
            end = time.time() + 600
            # a new right can need some minutes until it works, and the clips may still be on their way
            while True:
                try:
                    J = json.loads(gzip.decompress(crypt(C['key'], self.S.get(self.P + 'job.json.gz'), back=True)))
                    break
                except (OSError, KeyError) as e:
                    if (
                        getattr(e, 'code', 0) not in (0, 400, 403, 404, 408, 429, 500, 502, 503, 504)
                    ) or time.time() > end:
                        raise
                    self.say('the storage does not answer yet: ' + repr(e)[:90])
                    time.sleep(C.get('step', 4))
            # measured: 0.98 GB for 87 frames, and the pictures of a longer clip
            self.J, self.pieces = J, J['pieces']
            cores = os.cpu_count()
            gb = os.sysconf('SC_PAGE_SIZE') * os.sysconf('SC_PHYS_PAGES') / 2**30
            each = 0.85 + max([p['frames'] for p in self.pieces] or [0]) * 0.0045
            self.slots = C.get('slots') or max(1, min(cores, int((gb - 1.2) / each)))
            self.say(
                f'{C.get("size")}: {next((l.split(":")[1].strip() for l in open("/proc/cpuinfo") if l.startswith("model name")), "")}, {cores} cores, {gb:.0f} GB, {self.slots} clips at a time'
            )
            self.phase('programs')
            for d in EMPTY:
                os.makedirs(f'{self.R}/{d}', exist_ok=True)
            n = J['programs']
            f = os.path.dirname(self.R) + '/programs.tar.gz'
            pool = cf.ThreadPoolExecutor(16)
            if not C.get('plain'):
                self.S.getfile(n, f, self.S.list(n)[n], pool=pool)
                self.phase('unpack')
                subprocess.run(['tar', '-xzf', f, '-C', self.R], check=True)
                os.remove(f)
                own_shm(self.R)
            with tarfile.open(fileobj=io.BytesIO(crypt(C['key'], self.S.get(self.P + 'pack'), back=True))) as t:
                t.extractall(self.R + '/pack', filter='data')
            self.phase('cut')
            with cf.ThreadPoolExecutor(self.slots) as e:
                if self.pieces:
                    for x in [e.submit(self.work, i) for i in range(min(self.slots, len(self.pieces)))]:
                        x.result()
        except Exception:
            self.say('STOPPED: ' + traceback.format_exc()[-1500:])
        if C.get('probe'):
            self.say(
                'BOOT '
                + subprocess.run(
                    'systemd-analyze; systemd-analyze blame | head -12; systemd-analyze critical-chain cutfarm.service cloud-final.service | head -40; cloud-init analyze blame | head -14',
                    shell=True,
                    capture_output=True,
                    text=True,
                ).stdout
            )
        self.phase('ended')
        self.over = True
        self.tell()
        time.sleep(3 * C.get('step', 4))


# ================================================================ here: Azure
_vm = None


def vm():
    global _vm
    if not _vm:
        _vm = load('vm', H + '/../vm/vm.py')
        _vm.print = print
        call = _vm.S.call
        first, tok, lk = _vm.guard, _vm.token, threading.Lock()

        # the money book signs in with the token that is here already (each of its own sign-ins takes some seconds)
        def guard():
            g = first()
            b = g.books

            def books():
                m = b()
                m._T[:] = [_vm.token(), time.time()]
                return m

            g.books = books
            return g

        def one(new=False):
            with lk:
                return tok(new)

        _vm.guard, _vm.token, _vm.S.token = guard, one, one
        _vm.S.call = lambda method, *a, **k: call(method, *a, **{'tries': 3 if method == 'GET' else 6, **k})
    return _vm


ARM, _T, _TL = E.get('CUT_ARM') or 'https://management.azure.com', {}, threading.Lock()


def token(new=False):
    """the sign-in for Azure itself, from the az tools; it stays in memory"""
    with _TL:
        if new or time.time() - _T.get('at', 0) > 1500:
            r = subprocess.run(
                [
                    vm().AZ,
                    'account',
                    'get-access-token',
                    '--resource',
                    'https://management.azure.com/',
                    '--query',
                    'accessToken',
                    '-o',
                    'tsv',
                ],
                capture_output=True,
                text=True,
                stdin=subprocess.DEVNULL,
                timeout=180,
            )
            if r.returncode or not r.stdout.strip():
                raise RuntimeError('no Azure sign-in on this computer (az login)')
            _T.update(t=r.stdout.strip(), at=time.time())
        return _T['t']


def arm(method, path, api, body=None, missing=False, tries=6):
    """one question or order to Azure. missing=True: None when Azure says that this thing does not exist; every other
    error stops, it must never look like "deleted" """
    u = path if path.startswith('http') else ARM + path
    u += '' if 'api-version=' in u else ('&' if '?' in u else '?') + 'api-version=' + api
    what = f'{method} {path.split("?")[0].split("/")[-1]}'
    why = ''
    for n in range(tries):
        try:
            with urllib.request.urlopen(
                urllib.request.Request(
                    u,
                    data=None if body is None else dumps(body),
                    method=method,
                    headers={'Authorization': 'Bearer ' + token(), 'Content-Type': 'application/json'},
                ),
                timeout=60,
            ) as x:
                b = x.read()
                return json.loads(b) if b.strip() else {}
        except urllib.error.HTTPError as e:
            t = e.read().decode('utf-8', 'replace')[-900:]
            why = f'HTTP {e.code} {t}'
            if (
                e.code == 404
                and missing
                and re.search(r'"code":\s*"(ResourceNotFound|NotFound|DeploymentNotFound|ResourceNotFoundError)"', t)
            ):
                return None
            if e.code == 401 and n < 2:
                token(True)
                continue
            if e.code not in (408, 429, 500, 502, 503, 504):
                raise RuntimeError(f'Azure, {what}: {why}')
        except (OSError, ValueError) as e:
            why = repr(e)[:200]
        time.sleep(min(2**n, 12))
    raise RuntimeError(f'Azure does not answer ({what}): {why}')


def quietly(*a, **k):  # an order whose result is looked at afterwards
    try:
        return arm(*a, **{'missing': True, 'tries': 2, **k})
    except RuntimeError as e:
        if not re.search(
            r'NicInUse|PublicIPAddressCannotBeDeleted|OperationNotAllowed|AnotherOperationInProgress|InUse|"Conflict"|ReservedForAnotherVm|DeploymentCannotBeCancelled',
            str(e),
        ):
            print(str(e)[:300])


def group():
    return f'/subscriptions/{vm().sub()}/resourceGroups/{RG}'


def ids(m):
    b, n = group() + '/providers/', m['name']
    return [
        b + 'Microsoft.Compute/virtualMachines/' + n,
        b + f'Microsoft.Network/networkInterfaces/{n}-nic',
        b + f'Microsoft.Network/publicIPAddresses/{n}-ip',
        b + f'Microsoft.Compute/disks/{n}-os',
    ]


VER = ('2024-07-01', '2024-01-01', '2024-01-01', '2023-10-02')


def order_id(m):
    return f'{group()}/providers/Microsoft.Resources/deployments/{m["name"]}'


def deployment(m):
    d = arm('GET', order_id(m), '2022-09-01', missing=True)
    return d and d['properties']['provisioningState']


OVER = (None, 'Succeeded', 'Failed', 'Canceled', 'Deleted')  # every other word: Azure is still at it


def power(m):
    r = arm('GET', ids(m)[0] + '/instanceView', VER[0], missing=True)
    return (
        'gone'
        if r is None
        else next(
            (x['code'].split('/')[1] for x in r.get('statuses', []) if x['code'].startswith('PowerState/')), 'starting'
        )
    )


def pages(u):
    o = []
    while u:
        r = arm('GET', u, '')
        o += r['value']
        u = r.get('nextLink')
    return o


def resources():
    return [x['name'] for x in pages(group() + '/resources?api-version=2021-04-01')]


def outside():
    """may Azure itself switch a computer off at a fixed time (a second switch that is not on the computer)?"""
    try:
        return (
            arm('GET', f'/subscriptions/{vm().sub()}/providers/Microsoft.DevTestLab', '2021-04-01')['registrationState']
            == 'Registered'
        )
    except (RuntimeError, KeyError):
        return False


def template():
    """../vm/infra.json as it was tried, with customData as a secret (it holds the key of the run; Azure then shows
    it to nobody), with an ordinary Ubuntu and the way v6 and v7 sizes speak to their disk"""
    t = rd(H + '/../vm/infra.json')
    t['parameters']['diskController'] = {'type': 'string', 'defaultValue': ''}
    t['parameters']['customData']['type'] = 'secureString'
    m = next(x for x in t['resources'] if x['type'].endswith('/virtualMachines'))
    s = m['properties']['storageProfile']
    s['imageReference'] = dict(zip(('publisher', 'offer', 'sku', 'version'), IMAGE))
    s['osDisk']['diskSizeGB'] = 64
    s['diskControllerType'] = "[if(empty(parameters('diskController')), null(), parameters('diskController'))]"
    m['properties']['osProfile']['computerName'] = 'cutfarm'
    return t


def cloudinit(conf):
    F = {
        '/opt/gpagent/cutfarm.py': CODE,
        '/opt/gpagent/config.json': json.dumps(conf).encode(),
        **{f'/opt/gpagent/{n}': open(f'{H}/../vm/{n}', 'rb').read() for n in ('agent.py', 'watchdog.py')},
    }
    unit = (
        lambda what, cmd, more='': f'[Unit]\nDescription={what}\n[Service]\nEnvironment=HOME=/root\nEnvironment=PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\nExecStart=/usr/bin/python3 /opt/gpagent/{cmd}\n{more}'.encode()
    )
    F['/etc/systemd/system/gpwatch.service'] = unit(
        'switches the machine off', 'watchdog.py', 'Restart=always\nRestartSec=5\n'
    )
    F['/etc/systemd/system/cutfarm.service'] = unit('cuts clips out', 'cutfarm.py machine', 'Restart=no\n')
    o = io.BytesIO()
    with tarfile.open(fileobj=o, mode='w:xz') as t:
        for p, b in F.items():
            i = tarfile.TarInfo(p[1:])
            i.size = len(b)
            i.mode = 0o600 if p.endswith('config.json') else 0o644
            t.addfile(i, io.BytesIO(b))
    # bootcmd: as early as cloud-init can; its last step (runcmd) comes some 10 s later
    y = '#cloud-config\npackage_update: false\npackage_upgrade: false\nbootcmd:\n' + ''.join(
        '- ' + json.dumps(x) + '\n'
        for x in (
            [
                'python3',
                '-c',
                f"import base64, io, tarfile; tarfile.open(fileobj=io.BytesIO(base64.b64decode('{base64.b64encode(o.getvalue()).decode()}'))).extractall('/')",
            ],
            ['systemctl', 'daemon-reload'],
            ['systemctl', 'start', '--no-block', 'gpwatch.service', 'cutfarm.service'],
        )
    )
    y += 'runcmd:\n- [systemctl, stop, unattended-upgrades.service, apt-daily.timer, apt-daily-upgrade.timer]\n'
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
        **json.loads(E.get('CUT_CONF', '{}')),
    }
    P = {
        'location': m['region'],
        'base': False,
        'machine': True,
        'mainStorage': v.ACC,
        'vmName': m['name'],
        'vmSize': m['size'],
        'diskController': m.get('disk', 'NVMe'),
        'spot': False,
        'autoShutdown': r.get('second', False),
        'shutdownTime': time.strftime('%H%M', time.gmtime(max(r['end'] + 900, time.time() + 2700))),
        'sshPublicKey': v.nobody(),
        'customData': cloudinit(c),
    }
    return {k: {'value': x} for k, x in P.items()}


def rooms(cores, only=None, size=None, tried=(), have=()):
    """which computers may be started now, by Azure's own limits (read only). A region whose drawing group is at work
    keeps its 32 cores: there only the two that are left are taken"""
    # regions that vm.py prep has made ready
    R = [only] if only else [g for g in FARMS if vm().base(g)] or list(FARMS)
    busy = {g: bool((rd(f'{AZURE}/{FARMS[g]}/state.json') or {}).get('run')) for g in R if g in FARMS}
    o, note = [], []
    with cf.ThreadPoolExecutor(3) as e:
        U = dict(
            zip(
                R,
                e.map(
                    lambda g: {
                        x['name']['value'].lower(): (float(x['limit']) - float(x['currentValue']), float(x['limit']))
                        for x in arm(
                            'GET',
                            f'/subscriptions/{vm().sub()}/providers/Microsoft.Compute/locations/{g}/usages',
                            VER[0],
                        )['value']
                    },
                    R,
                ),
            )
        )
    left = {g: min(U[g]['cores'][0], U[g]['cores'][1] - KEEPS) if busy.get(g) else U[g]['cores'][0] for g in R}
    fam = {(g, k): v[0] for g in R for k, v in U[g].items()}
    [
        note.append(
            f'{g}: {U[g]["cores"][0]:.0f} of {U[g]["cores"][1]:.0f} cores free'
            + (f', its drawing group is at work: at most {max(0, left[g]):.0f} for the cut-outs' if busy.get(g) else '')
        )
        for g in R
    ]
    # how long this kind took there until it could work (measured at every run)
    T = rd(STARTS, {})
    mean = lambda l: sum(l[-6:]) / len(l[-6:])
    secs = lambda g, z: (
        mean(T[f'{g} {z}'])
        if len(T.get(f'{g} {z}', [])) > 1
        else mean(l) if (l := [x for k, y in T.items() if k.startswith(g + ' ') for x in y]) else 60
    )

    def pick(n):
        """the next computer of n cores: first a region without a drawing group at work, then one where we have none
        yet (so that a drawing that begins now misses 8 cores, not 16), unless computers get their network very late
        there, then the quickest"""
        L = SIZES[n] if not size else [x for x in ALL if x[0] == size][:1]
        own = lambda g: sum(m['region'] == g for m in [*o, *have])
        l = [
            (busy.get(g, False), own(g) + 1.5 * (secs(g, z) > 130), secs(g, z), i, g, z, f)
            for g in R
            for i, (z, f) in enumerate(L)
            if left[g] >= n and fam.get((g, f.lower()), 0) >= n and (g, z) not in tried
        ]
        return min(l)[4:] if l else None

    for n in ([8, 2] if not size else [8]):
        while cores > 0 and (x := pick(n)):
            g, s, f = x
            o.append({'region': g, 'size': s, 'cores': n})
            left[g] -= n
            fam[g, f.lower()] -= n
            cores -= n
        # with one computer of 8 cores there is no need for small ones
        if o:
            break
    return o, note


# the last ones only when --size names them
ALL = [x for l in SIZES.values() for x in l] + [
    ('Standard_D8s_v6', 'StandardDsv6Family'),
    ('Standard_D8ds_v6', 'StandardDdsv6Family'),
    ('Standard_F8as_v6', 'StandardFasv6Family'),
    ('Standard_D8s_v7', 'StandardDsv7Family'),
]

# ================================================================ here: the state, the one program at a time, the money
LK = None


def hold(wait=0):
    """the lock of the one cutfarm program, for its whole life -> None: it is ours, else the number of the program
    that has it"""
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
            time.sleep(0.5)
    LK = f
    try:
        os.pwrite(f, b'%-10d' % os.getpid(), 0)
    except OSError:
        pass


def works(n):  # is that number really a cutfarm program that runs?
    try:
        return b'cutfarm' in open(f'/proc/{int(n)}/cmdline', 'rb').read()
    except (OSError, ValueError):
        return False


def alone():
    n = hold()
    if n:
        print(f'another cutfarm program is at work (pid {n}): this one waits until it has ended')
        n = hold(7200)
    if n:
        sys.exit(f'the other cutfarm program (pid {n}) does not end: nothing was done')


def state(**kw):
    try:
        s = rd(STATE, {})
    except ValueError:
        print(f'{STATE} is damaged: cutfarm.py down looks in Azure itself')
        s = {}
    if kw:
        s.update(kw)
        wr(STATE, s)
    return s


def key(i, new=False):  # closes the private files of run i in the storage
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


def ears():
    for x in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(x, lambda *_: sys.exit('asked to stop'))
    signal.signal(signal.SIGINT, signal.default_int_handler)


def deaf():
    for x in (signal.SIGTERM, signal.SIGINT, signal.SIGHUP):
        signal.signal(x, lambda *_: print('it is being cleared away already, please wait'))


def tried(what, fn, *a):  # something that must not stop the clearing away
    try:
        return fn(*a)
    except Exception as e:
        print(f'{what}: {repr(e)[:300]}')


BK = threading.RLock()


# the state of the run, written after every step, so that a program that is killed can be called again
def keep(run, **k):
    with BK:
        run.update(k)
        state(run=run)


def note(r, m, **k):
    with BK:
        m.update(k)
        state(run=r)


def prefix(r):
    return f'{PRE}run/{r["id"]}/'


# for cutfarm.py down when state.json here is lost; the key is not in it
def copy(r):
    tried(
        'the copy of the state',
        lambda: vm().S.put(
            prefix(r) + 'state.json', dumps({k: x for k, x in r.items() if k not in ('pieces', 'here', 'words')})
        ),
    )


def settle(job, sec, cost, why=None, size=''):
    v = vm()

    def fn(d):
        l = [x for x in d if x.get('job') == job]
        if not l and cost:
            l = [{'t': time.time(), 'job': job, 'gpu': BOOK + size, 'minutes': 0, 'limit': 0, 'run': 0}]
            d += l
        for x in l:
            if not x.get('done'):
                x.update(done=True, seconds=round(sec), cost=round(cost, 3), **({'failed': why} if why else {}))

    with BK:
        v.ledger(fn)


def reserve(r, ms, first=True):
    """the money for these computers goes into the shared book before anything is ordered"""
    v = vm()
    g = v.guard()
    l = [
        {
            't': time.time(),
            'job': m['name'],
            'gpu': BOOK + m['size'],
            'minutes': r['minutes'],
            'limit': round((r['minutes'] + GRACE) / 60 * rate(m), 3),
            'run': int(f'{r["id"]}{m["k"]}'),
        }
        for m in ms
    ]
    if first:
        l.append(
            {
                't': time.time(),
                'job': f'{NAME}{r["id"]}-data',
                'gpu': BOOK + 'data',
                'minutes': r['minutes'],
                'limit': data(r),
                'run': r['id'],
            }
        )
    c = sum(x['limit'] for x in l)
    why = g.order(v.MONEY + '/ledger.json', l, c)
    return c, why


def never(r, why='never started'):
    for m in r['machines']:
        settle(m['name'], 0, 0, why)
    settle(f'{NAME}{r["id"]}-data', 0, 0, why)


def cost():
    s = 0
    for x in rd(vm().MONEY + '/ledger.json', []):
        if str(x.get('gpu', '')).startswith(BOOK):
            c = x['cost'] if x.get('done') else x['limit']
            s += c
            print(
                time.strftime('%d %b %H:%M', time.gmtime(x['t'])),
                x['job'],
                x['gpu'][len(BOOK) :],
                (
                    f'{x["seconds"] / 60:.1f} minutes, {c:.3f} dollars'
                    if x.get('done')
                    else f'{c:.3f} dollars RESERVED, not booked yet (cutfarm.py state)'
                ),
            )
    print(f'all cutfarm runs together: {s:.2f} dollars')


# ================================================================ here: the clips
_M = None


# ../../presenter/common.py: where portraits and finished lines lie, and its own numbers
def make():
    global _M
    if not _M:
        _M = load('common', PRESENTER + '/common.py')
    return _M


def cutting(W):
    """does make.py cut this very work on this computer right now?"""
    for p in glob.glob('/proc/[0-9]*/cmdline'):
        try:
            a = open(p, 'rb').read().decode('utf-8', 'replace').split('\0')
        except OSError:
            continue
        if (
            'cut' in a
            and any(x.endswith('make.py') for x in a)
            and any(os.path.realpath(x) == os.path.realpath(W) for x in a if x.startswith('/'))
        ):
            return p.split('/')[2]


TOOLS, PORTRAIT = ('common.py', 'face/cutout.py', 'face/mouth.py'), ('portrait.png', 'portrait-mask.npz')


def points(M):
    return next(n for n in M.FROM if n.endswith('.task'))  # the model that finds the points of a face


def want(F, shop, asked, again=False):
    """the works that were asked for -> clips to cut there, finished lines to copy here, moments without a clip,
    clips that are there already"""
    M = make()
    shop = shop if os.path.isabs(shop) else settings.where.shop(shop)
    o, lines, gone, there, tools, seen = [], [], [], [], {}, set()
    done = rd(DONE, {})
    if not os.path.isdir(f'{shop}/data'):
        sys.exit(f'there is no workshop {shop} (its folder "data" is missing)')
    for a in asked:
        x = a.split(':')
        only = [i for i in x.pop().split(',') if i] if len(x) == 4 else None
        if (
            len(x) != 3
            or not re.fullmatch(r'[\w-]+', x[0])
            or not re.fullmatch(r'[a-z]{2}', x[2])
            or not re.fullmatch(r'[\w-]+', x[1])
            or x[1] == '-'
        ):
            sys.exit(
                f'"{a}": it must be <work>:<film>:<lang>, for example robots:news-robots:en, or with some of its clips only: robots:news-robots:en:M1,M5. Without a film ("-") there is no folder for the pictures'
            )
        w, f, l = x
        W = f'{F}/{w}'.replace('//', '/')
        D = f'{shop}/data/{f}'
        if not os.path.exists(W + '/job.json'):
            sys.exit(f'{a}: there is no work {W}')
        if not os.path.isdir(D):
            sys.exit(
                f'{a}: there is no film {D}; there are: '
                + ', '.join(sorted(n for n in os.listdir(shop + '/data') if os.path.isdir(f'{shop}/data/{n}/{l}')))
            )
        if n := cutting(W):
            sys.exit(
                f'{a}: this work is being cut on this computer right now (make.py cut, pid {n}): two at once would write into the same folders'
            )
        J = rd(W + '/job.json')
        O = J.get('outfit')
        P = M.outfit_folder(O)
        K = M.character()
        host = f'{D}/{l}/host'
        h = rd(host + '/host.json', {})
        if O not in tools:
            tools[O] = (
                [sha(f'{PRESENTER}/{n}') for n in TOOLS]
                + [sha(M.model(points(M)))]
                + [sha(f'{P}/{n}') for n in PORTRAIT]
                + [json.dumps([K['soften'], K['neck']])]
            )
        if only and (x := [i for i in only if i not in [m['id'] for m in J['moments']]]):
            sys.exit(f'{a}: this work has no clip {", ".join(x)}; it has ' + ', '.join(m['id'] for m in J['moments']))
        for m in J['moments']:
            if only and m['id'] not in only:
                continue
            p = {
                'work': w,
                'film': f,
                'lang': l,
                'id': m['id'],
                'frames': m['frames'],
                'host': host,
                'outfit': O,
                'neck': K['neck'],
            }
            to = f'{host}/{m["id"]}'
            if to in seen:
                sys.exit(f'{a}: {m["id"]} of {f} {l} was asked for twice')
            seen.add(to)
            if m.get('line'):
                L = M.line_folder(m['line'], O)
                if not os.path.exists(L + '/line.json') or not os.path.isdir(L + '/cut'):
                    gone.append(
                        f'{w} {m["id"]} is the line {m["line"]}, which is not finished in {O} yet (make.py line)'
                    )
                else:
                    lines.append(
                        {**p, 'folder': L + '/cut', 'canvas': rd(L + '/line.json')['canvas'], 'line': m['line']}
                    )
                continue
            t = f'{W}/clips/{m["id"]}'
            if m.get('state') != 'made':
                gone.append(f'{w} {m["id"]} is not made yet')
                continue
            if not (os.path.exists(t + '.mp4') and os.path.exists(t + '-m.mkv')):
                gone.append(f'{w} {m["id"]}: its files are missing ({t}.mp4, {t}-m.mkv)')
                continue
            p.update(clip=t, job=W + '/job.json', late=str(m.get('late', M.LATE)), measured='late' in m, stamp=stamp(t))
            p['print'] = hashlib.sha256(
                dumps([sha(t + '.mp4'), sha(t + '-m.mkv'), p['frames'], p['late'], O, tools[O]])
            ).hexdigest()
            q = done.get(to, {})
            e = h.get(m['id']) or {}
            if (
                not again
                and q.get('print') == p['print']
                and e.get('version') == q.get('version')
                and e.get('frames') == p['frames']
                and os.path.isdir(to)
                and not os.path.islink(to)
                and sorted(os.listdir(to)) == names(p['frames'])
            ):
                there.append(p)
                continue
            o.append(p)
    # long ones first
    o.sort(key=lambda p: -p['frames'])
    [p.update(key='c%03d' % i) for i, p in enumerate(o)]
    return o, lines, gone, there


def stamp(t):
    return [[(q := os.stat(t + e)).st_size, q.st_mtime_ns] for e in ('.mp4', '-m.mkv')]


def lay(p, fill, canvas):
    """the pictures of one moment into the film: a new folder beside the old one, changed over by its name; then its
    line in host.json as make.py cut writes it -> its version"""
    D, i = p['host'], p['id']
    o, n, x = f'{D}/{i}', f'{D}/{i}.cutfarm-new', f'{D}/{i}.cutfarm-old'
    os.makedirs(D, exist_ok=True)
    for y in (n, x):
        shutil.rmtree(y, ignore_errors=True)
    os.makedirs(n)
    try:
        fill(n)
        got = sorted(os.listdir(n))
        assert got == names(p['frames']) and all(
            os.path.getsize(f'{n}/{f}') > 100 for f in got
        ), f'{len(got)} pictures in place of {p["frames"]}'
    except BaseException:
        shutil.rmtree(n, ignore_errors=True)
        raise
    # a link to a finished line: only the link goes, never the line
    if os.path.islink(o):
        os.unlink(o)
    elif os.path.exists(o):
        os.rename(o, x)
    os.rename(n, o)
    shutil.rmtree(x, ignore_errors=True)
    j = D + '/host.json'
    h = rd(j) if os.path.exists(j) else {}
    h[i] = {
        'frames': p['frames'],
        'version': (h.get(i) or {}).get('version', 0) + 1,
        'canvas': canvas,
        **({'clip': h[i]['clip']} if 'clip' in (h.get(i) or {}) else {}),
    }
    make().write_json(j, h)
    return h[i]['version']


def room(D, need):
    d = D
    while not os.path.isdir(d):
        d = os.path.dirname(d)
    f = os.statvfs(d)
    return f.f_bavail * f.f_frsize > need + FREE


def changed(p):
    """was the clip made anew, or its lip measure changed, while it was being cut?"""
    try:
        m = next(m for m in rd(p['job'])['moments'] if m['id'] == p['id'])
        return (
            stamp(p['clip']) != p['stamp'] or m['frames'] != p['frames'] or str(m.get('late', make().LATE)) != p['late']
        )
    except (OSError, StopIteration, ValueError):
        return True


def put(p, d, b):
    """one finished clip -> its film"""

    def fill(n):
        with tarfile.open(fileobj=io.BytesIO(b)) as t:
            for m in t:
                assert m.isreg() and re.fullmatch(r'f-\d{4}\.webp', m.name), m.name
                open(f'{n}/{m.name}', 'wb').write(t.extractfile(m).read())

    v = lay(p, fill, d['canvas'])
    x = rd(DONE, {})
    x[f'{p["host"]}/{p["id"]}'] = {'print': p['print'], 'version': v}
    wr(DONE, x)
    return v


def bring():
    """clips that wait in BACK because the disk of the films was full -> how many still wait"""
    left = 0
    for j in sorted(glob.glob(BACK + '/*/*.json')):
        d = rd(j)
        p = d['p']
        f = j[:-5]
        if not room(p['host'], d['size']):
            left += 1
            continue
        if changed(p):
            print(f'{p["work"]} {p["id"]}: the clip was changed meanwhile, these pictures are thrown away')
        else:
            v = put(p, d, open(f, 'rb').read())
            print(f'{p["film"]} {p["lang"]} {p["id"]}: {p["frames"]} pictures, version {v}')
        os.remove(f)
        os.remove(j)
    for a in glob.glob(BACK + '/*'):
        if os.path.isdir(a) and not os.listdir(a):
            os.rmdir(a)
    if left:
        print(
            f'!!! {left} finished clips wait in {BACK}: the disk of the films is full. Make room, then: cutfarm.py bring'
        )
    return left


def copies(lines):
    """finished lines: copied here, as make.py cut does. What lies there already is left alone"""
    for p in lines:
        L, o = p['folder'], f'{p["host"]}/{p["id"]}'
        e = rd(p['host'] + '/host.json', {}).get(p['id']) or {}
        if (
            e.get('frames') == p['frames']
            and os.path.isdir(o)
            and not os.path.islink(o)
            and sorted(os.listdir(o)) == names(p['frames'])
            and all(sha(f'{o}/{n}') == sha(f'{L}/{n}') for n in names(p['frames']))
        ):
            print(f'{p["film"]} {p["lang"]} {p["id"]}: the finished line {p["line"]} is there already')
            continue
        if not room(p['host'], 12e6):
            print(f'!!! {p["film"]} {p["lang"]} {p["id"]}: the disk is full, the finished line was not copied')
            continue
        v = lay(p, lambda n: [shutil.copyfile(f'{L}/{x}', f'{n}/{x}') for x in names(p['frames'])], p['canvas'])
        print(
            f'{p["film"]} {p["lang"]} {p["id"]}: {p["frames"]} pictures of the finished line {p["line"]}, version {v}'
        )


# ================================================================ here: a run
def send(r):
    """everything a computer needs, closed with the key of this run; job.json.gz last: it is what the computer waits
    for"""
    v, K, P, t0 = vm(), key(r['id']), prefix(r), time.time()
    v.token()
    L = r['pieces']
    n = []
    M = make()
    name = os.path.basename(settings.where.PRESENTER)
    f = (
        [
            ('config.json', dumps({'presenter': name})),
            (f'work/presenter/{name}/character.json', dumps(M.character())),
            ('tools/where.py', settings.where.NEWS + '/tools/where.py'),
            ('presenter/character.example.json', PRESENTER + '/character.example.json'),
            ('models/' + points(M), M.model(points(M))),
        ]
        + [('presenter/' + x, f'{PRESENTER}/{x}') for x in TOOLS]
        + [
            (f'portraits/{o or "own"}/{x}', f'{M.outfit_folder(o)}/{x}')
            for o in {p['outfit'] for p in L}
            for x in PORTRAIT
        ]
    )

    def one(x):
        b = crypt(K, pack_of(x[1]))
        v.S.put(P + x[0], b)
        n.append(len(b))

    with cf.ThreadPoolExecutor(7) as e:
        g = e.submit(layer, v.S)
        list(
            e.map(
                one,
                [('pack', f)]
                + [
                    ('in/' + p['key'], [('clip.mp4', p['clip'] + '.mp4'), ('clip-m.mkv', p['clip'] + '-m.mkv')])
                    for p in L
                ],
            )
        )
        g = g.result()
    v.S.put(
        P + 'job.json.gz',
        crypt(
            K,
            gzip.compress(
                dumps(
                    {
                        'programs': g,
                        'python': PYTHON,
                        'pieces': [
                            {k: p[k] for k in ('key', 'work', 'id', 'frames', 'late', 'outfit', 'neck')} for p in L
                        ],
                    }
                )
            ),
        ),
    )
    keep(r, sent=True)
    print(f'{clock()} {len(L)} clips sent, {sum(n) / 1e6:.0f} MB in {time.time() - t0:.0f} s')


def ask(r, m):
    """the order for one computer; the answer comes later (deployment). An order that is there already is never given
    again"""
    if m.get('asked') and deployment(m) is not None:
        return
    if (state().get('run') or {}).get('id') != r['id']:
        sys.exit('the state of this run is gone or belongs to another one: no computer is ordered')
    note(r, m, asked='being asked')
    p = params(r, m)
    try:
        arm(
            'PUT',
            order_id(m),
            '2022-09-01',
            {'properties': {'mode': 'Incremental', 'template': template(), 'parameters': p}},
        )
        print(f'{clock()} ordered: {m["size"]} in {m["region"]} ({m["name"]})')
    except RuntimeError as e:
        if deployment(m) is None:
            note(r, m, why=re.sub(r'\s+', ' ', str(e))[-400:], none=True)
            print(f'{m["size"]} in {m["region"]}: not possible: {m["why"][-300:]}')
    note(r, m, asked=True)


def noroom(m):
    o = json.dumps(arm('GET', order_id(m) + '/operations', '2022-09-01', missing=True) or [])
    x = re.findall(r'"code":\s*"(\w+)"', o)
    return (
        ', '.join(dict.fromkeys(c for c in x if c not in ('DeploymentFailed', 'ResourceDeploymentFailure')))[:200]
        or 'Azure gives no reason'
    )


def drop(r, m, live=None):
    """deletes one computer with disk, card and address and books its minutes. Gone is only what Azure no longer
    makes: the order has to be over, and unless it was carried out in full, two looks some time apart must find
    nothing"""
    if m.get('gone'):
        return
    d = deployment(m)
    p = power(m)
    I = ids(m)
    left = []
    empty = 0
    seen = p != 'gone'
    need = 1 if d == 'Succeeded' else 2
    states = {d}
    since = time.time()
    n = 0
    given = {}
    while time.time() - since < float(E.get('CUT_LONG', 1200)):
        d = deployment(m) if n else d
        states.add(d)
        if d not in OVER and n % 6 == 0:
            quietly('POST', order_id(m) + '/cancel', '2022-09-01')
        left = [(i, k) for i, k in zip(I, VER) if arm('GET', i, k, missing=True) is not None]
        vmleft = [x for x in left if '/virtualMachines/' in x[0]]
        seen = seen or bool(vmleft)
        # disk, card and address go with the computer; what stays is deleted by itself. An order that Azure did not
        # take (another one was on its way) is given again at the next look
        for i, k in vmleft or left:
            if (
                n >= given.get(i, -99) + 6
                and quietly('DELETE', i + ('?forceDeletion=true' if '/virtualMachines/' in i else ''), k) is not None
            ):
                given[i] = n
        n += 1
        if left or d not in OVER:
            empty = 0
            time.sleep(LOOK)
            continue
        empty += 1
        if empty >= need:
            break
        time.sleep(GAP)
    else:
        raise RuntimeError(
            f'!!! NOT DELETED: {", ".join(i.split("/")[-1] for i, _ in left) or m["name"] + " (Azure is still carrying out the order)"} in {RG}. IT COSTS MONEY UNTIL IT IS GONE. Call "cutfarm.py down", or delete it in the Azure portal'
        )
    if r.get('second'):
        quietly(
            'DELETE', f'{group()}/providers/Microsoft.DevTestLab/schedules/shutdown-computevm-{m["name"]}', '2018-09-15'
        )
    # Azure says that the order failed, or never had it
    t = m.setdefault('off', time.time())
    nothing = not seen and not live and (states == {None} or d == 'Failed')
    if p in ('deallocated', 'gone') and live and live.get('over'):
        t = min(t, live['now'] + 180)
    sec = 0 if nothing else max(0, min(t, r['end'] + 900) - m.get('t', r['t']))
    c = sec / 3600 * rate(m)
    try:
        settle(m['name'], sec, c, m.get('why'), m['size'])
    except Exception as e:
        raise RuntimeError(
            f'{m["name"]} is deleted, but its {c:.2f} dollars could not be booked ({repr(e)[:150]}): cutfarm.py down again'
        )
    m.update(sec=sec, gone=True)
    tried('the state', note, r, m)
    print(
        f'{clock()} {m["name"]} ({m["size"]}, {m["region"]}): deleted, {sec / 60:.1f} minutes, {c:.3f} dollars booked'
    )


def drop_all(r, lives={}, ms=None):
    bad = []

    def one(m):
        try:
            drop(r, m, lives.get(str(m['k'])))
        except Exception as e:
            bad.append(str(e)[-600:])

    with cf.ThreadPoolExecutor(6) as e:
        list(e.map(one, r['machines'] if ms is None else ms))
    if bad:
        print('\n'.join(bad))
    return not bad


def rest(r):
    """everything in the group that carries this run's name; Azure's list is some seconds behind, so what it names is
    asked for by itself"""
    for n in range(4):
        K = {i.split('/')[-1]: (i, k) for m in r['machines'] for i, k in zip(ids(m), VER)}
        left = [x for x in resources() if x.startswith(f'{NAME}{r["id"]}-')]
        left = [x for x in left if x not in K or arm('GET', *K[x], missing=True) is not None]
        if not left:
            return []
        time.sleep(3 * LOOK)
    return left


def look(r):
    """the list as the storage has it"""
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
    """finished clips -> their films; each is checked and taken once"""
    if r.get('lost'):
        return
    v = vm()
    K = key(r['id'])
    P = prefix(r)
    by = {p['key']: p for p in r['pieces']}

    def one(k):
        d = json.loads(v.S.get(f'{P}q/{k}.done'))
        b = crypt(K, v.S.get(d['blob']), back=True)
        return k, d, b if hashlib.sha256(b).hexdigest() == d['sha'] else None

    with cf.ThreadPoolExecutor(4) as e:
        for k, d, b in e.map(one, sorted(L['done'] - set(r['here']))):
            p = by[k]
            t = f'{p["film"]} {p["lang"]} {p["id"]}'
            if b is None:
                print(f'{t} arrived damaged, once more')
                continue
            if changed(p):
                r['old'] = r.get('old', []) + [f'{p["work"]} {p["id"]}']
                print(
                    f'!!! {t}: the clip or its lip measure was changed while it was being cut; these pictures are thrown away'
                )
            elif not room(p['host'], d['size']):
                f = f'{BACK}/{r["id"]}/{k}'
                os.makedirs(os.path.dirname(f), exist_ok=True)
                open(f, 'wb').write(b)
                wr(f + '.json', {**d, 'p': p})
                print(
                    f'!!! {t} waits in {f}: less than {(d["size"] + FREE) / 1e6:.0f} MB free on the disk of the films'
                )
            else:
                n = put(p, d, b)
                print(
                    f'{clock()} {t}: {p["frames"]} pictures'
                    + (f' ({len(d["soft"])} with a very wide mouth, softened)' if d.get('soft') else '')
                    + f', version {n}, {d["seconds"]:.0f} s; {len(r["here"]) + 1} of {len(r["pieces"])}'
                )
            r['here'].append(k)
            keep(r)


def lives(r):
    o = {}
    for m in r['machines']:
        if m.get('gone') and str(m['k']) in r.setdefault('words', {}):
            o[str(m['k'])] = r['words'][str(m['k'])]
            continue
        try:
            o[str(m['k'])] = json.loads(vm().S.call('GET', f'{prefix(r)}live/{m["k"]}.json', tries=2)[0])
        except (urllib.error.HTTPError, OSError) as e:
            if getattr(e, 'code', 0) in (401, 403):
                raise
    return o


def starts(r, V):
    """notes for every computer how long it took until it could work, so that the next run takes the quicker kinds
    and regions first"""
    T = rd(STARTS, {})
    for m in r['machines']:
        l = V.get(str(m['k']))
        t = m.get('t', r['t'])
        x = (
            l['t0'] + l['phases'].get('programs', 0) - t
            if l and 'programs' in l['phases']
            else (m.get('off') or time.time()) - t
        )
        if not m.get('none') and (l or x > 60):
            T.setdefault(f'{m["region"]} {m["size"]}', []).append(round(x))
            T[f'{m["region"]} {m["size"]}'] = T[f'{m["region"]} {m["size"]}'][-8:]
    wr(STARTS, T)


def finish(r, why):
    """always the same end: the last clips, the computers, then the private files in the storage"""
    deaf()
    v = vm()
    print(f'{clock()} END: {why}')
    r['why'] = r.get('why') or why
    tried('the state', keep, r)
    tried(
        'stop not sent', lambda: v.S.call('PUT', prefix(r) + 'stop', '', b'1', {'x-ms-blob-type': 'BlockBlob'}, tries=1)
    )
    V = tried('the last words of the computers', lives, r) or {}
    tried('fetching', lambda: fetch(r, look(r)))
    ok = drop_all(r, V)
    try:
        if left := rest(r):
            ok = False
            print(f'!!! STILL IN AZURE: {", ".join(left)} in {RG}. IT COSTS MONEY UNTIL IT IS GONE')
    except Exception as e:
        ok = False
        print('Azure could not be asked what is left:', repr(e)[:300])
    lost = {}
    try:
        L = look(r)
        fetch(r, L)
        L = look(r)
        lost = {
            k: next(
                (
                    json.loads(v.S.get(n))['why']
                    for n in sorted(L['names'], reverse=True)
                    if f'/q/{k}.' in n and '.fail.' in n
                ),
                '',
            )
            for k in {p['key'] for p in r['pieces']} - set(r['here'])
        }
        if ok and (r.get('lost') or L['done'] <= set(r['here'])):
            if r.get('lost') and L['done']:
                print(
                    f'{len(L["done"])} finished clips of run {r["id"]} cannot be opened any more, their key was lost with the state (those that had arrived are kept)'
                )
            with cf.ThreadPoolExecutor(8) as e:
                list(e.map(v.S.delete, [n for n in L['names'] if not n.endswith('/state.json')]))
            [v.S.delete(n) for n in L['names'] if n.endswith('/state.json')]
            left = v.S.list(prefix(r))
            assert not left, 'not deleted: ' + ', '.join(left)
        else:
            ok = False
    except Exception as e:
        ok = False
        print('the storage:', repr(e)[:300])
    sec = sum(m.get('sec', 0) for m in r['machines'])
    c = sum(m.get('sec', 0) / 3600 * rate(m) for m in r['machines']) + (data(r) if sec else 0)
    by = {p['key']: p for p in r['pieces']}
    tried('the times', starts, r, V)
    tried(
        'the log',
        wr,
        f'{LOGS}/{r["id"]}.json',
        {
            'run': {k: x for k, x in r.items() if k != 'pieces'},
            'pieces': [{k: p[k] for k in ('key', 'work', 'film', 'lang', 'id', 'frames', 'late')} for p in r['pieces']],
            'lives': V,
            'lost': lost,
        },
    )
    if ok:
        try:
            settle(f'{NAME}{r["id"]}-data', 0, data(r) if sec else 0, size='data')
            state(run=None, last={k: r[k] for k in ('id', 'why', 'here', 'machines')})
            forget()
        except Exception as e:
            ok = False
            print('the books:', repr(e)[:300])
    tried('the shared book', lambda: v.guard().books().sync())
    waits = bring()
    if r['pieces']:
        print(
            f'{clock()} {len(r["here"])} of {len(r["pieces"])} clips are cut; {(time.time() - r["t"]) / 60:.1f} minutes from the order on, {sec / 60:.0f} computer minutes, {c:.2f} dollars booked (on the safe side of Azure\'s bill)'
        )
    if lost:
        print(
            '!!! NOT CUT:\n'
            + '\n'.join(
                f'  {by[k]["work"]} {by[k]["id"]} ({by[k]["film"]} {by[k]["lang"]}): {w[-300:] or "no computer came to it"}'
                for k, w in sorted(lost.items())
            )
            + '\nThe same call again cuts only these; or here: make.py cut'
        )
    if r.get('old'):
        print('CHANGED MEANWHILE, call again for: ' + ', '.join(r['old']))
    if not ok:
        sys.exit('!!! not everything is cleared away: cutfarm.py down')
    return 1 if lost or waits or r.get('old') else 0


def follow(r):
    v = vm()
    ms = r['machines']
    r.setdefault('first', len(ms))
    with cf.ThreadPoolExecutor(8) as e:
        [
            x.result()
            for x in [e.submit(ask, r, m) for m in ms if m['asked'] is not True and not m.get('gone')]
            + ([] if r.get('sent') else [e.submit(send, r)])
        ]
    tried('the copy', copy, r)
    seen, said, bad = {}, {}, 0
    while True:
        time.sleep(STEP)
        try:
            L = look(r)
            V = lives(r)
            bad = 0
        except Exception as e:
            bad += 1
            print('storage:', repr(e)[:200])
            if time.time() > r['end']:
                return 'its time is over'
            if bad > 30:
                return 'the storage does not answer'
            continue
        tried('not brought yet', fetch, r, L)
        off = []
        for m in [m for m in ms if not m.get('gone')]:
            k = str(m['k'])
            l = V.get(k)
            now = time.time()
            t = m.get('t', r['t'])
            dead = ''
            if m.get('none'):
                off.append((m, None))
                m['back'] = 'could not be ordered'
                continue
            if l and l['now'] != (seen.get(k) or [0])[0]:
                if k not in seen:
                    print(f'{clock()} computer {k} works, {now - t:.0f} s after its order')
                seen[k] = [l['now'], now]
                r.setdefault('words', {})[k] = l
                for x in l['log']:
                    if x not in said.setdefault(k, set()):
                        said[k].add(x)
                        if re.search(r'FAILED|STOPPED|clips at a time|six failures', x):
                            print(f'  computer {k}: {x[:900]}')
            age = now - seen[k][1] if k in seen else 0
            if l and l['over']:
                dead = 'has ended'
            elif not l and now - m.get('looked', t) > min(12, BOOT / 4):
                m['looked'] = now
                d = deployment(m)
                if d in ('Failed', 'Canceled'):
                    m['why'] = noroom(m)
                    m['none'] = True
                    dead = 'did not start: ' + m['why']
                elif d in OVER and power(m) in ('deallocated', 'gone'):
                    dead = 'is off before it said anything'
                elif now - t > BOOT:
                    dead = 'gives no sign'
            elif l and age > QUIET / 4 and now - m.get('looked', 0) > QUIET / 5:
                m['looked'] = now
                if power(m) in ('deallocated', 'gone'):
                    dead = 'has switched itself off'
                elif age > QUIET:
                    dead = 'does not answer'
            if dead:
                print(f'{clock()} computer {k} {dead}')
                m['back'] = dead
                off.append((m, l))
        try:
            L = look(r)
        except Exception:
            continue
        if all(p['key'] in L['done'] or p['key'] in L['lost'] for p in r['pieces']):
            tried('not brought yet', fetch, r, L)
            return (
                'every clip is done'
                if not L['lost']
                else 'every other clip is done, failed twice: '
                + ', '.join(f'{p["work"]} {p["id"]}' for p in r['pieces'] if p['key'] in L['lost'])
            )
        if time.time() > r['end']:
            return 'its time is over'
        if off:
            if not drop_all(r, V, [m for m, _ in off]):
                return 'a computer could not be deleted'
            for m, _ in off:
                tried('given out again', again, r, m)
            # no free computer of this kind there: another kind or region, at most four tries more
            lost = [m for m, _ in off if m.get('none')]
            if lost and len(ms) < r['first'] + 4:
                tried('another computer', another, r, lost)
        still = [m for m in ms if not m.get('gone') and str(m['k']) not in seen]
        free = len(r['pieces']) - len({x for x, _ in L['claims']})
        if (
            still
            and (len(still) == len([m for m in ms if not m.get('gone')]) or free > 4)
            and time.time() - max(m.get('t', r['t']) for m in ms) > SLOW
            and len(ms) < r['first'] + 3
        ):
            print(
                f'{clock()} {len(still)} of the computers gave no sign for {SLOW:.0f} s (some get their network only after minutes): one more'
            )
            tried('another computer', another, r, still[:1])
        if not [m for m in ms if not m.get('gone')] and not (
            len(ms) < r['first'] + 4 and time.time() < r['end'] - 240 and tried('another computer', another, r, ms[:1])
        ):
            return 'no computer is left'


def another(r, lost):
    o, _ = rooms(
        sum(m['cores'] for m in lost),
        tried={(m['region'], m['size']) for m in r['machines'] if m.get('none')},
        have=r['machines'],
    )
    new = [
        {
            'k': len(r['machines']) + i,
            'name': f'{NAME}{r["id"]}-{len(r["machines"]) + i}',
            'asked': False,
            't': time.time(),
            **x,
        }
        for i, x in enumerate(o)
    ]
    if not new:
        print('no other computer is free')
        return False
    c, why = reserve(r, new, False)
    if why:
        print('REFUSED: ' + why)
        return False
    with BK:
        r['machines'] += new
        state(run=r)
    [ask(r, m) for m in new]
    return True


def again(r, m):
    """what a lost computer had in its hands goes back on the list"""
    v = vm()
    L = look(r)
    k = str(m['k'])
    for x, t in sorted(L['claims']):
        n = f'{prefix(r)}q/{x}.{t}.claim'
        if x not in L['done'] and (x, t) not in L['fails'] and json.loads(v.S.get(n))['k'] == k:
            v.S.put(f'{prefix(r)}q/{x}.{t}.fail.{k}', dumps({'why': 'the computer ' + m.get('back', 'was lost')}))
            print(f'  {x} is given out again' if t == '1' else f'  {x} was lost twice')


# seconds, measured with every core at work: a clip, and each of its pictures; from the order to the first clip; from
# the last clip to the end
SPEED = (15, 0.38, 50, 20)


def estimate(L, o):  # -> seconds, dollars
    c = [0.0] * (sum(m['cores'] for m in o) or 1)
    # the next clip goes to the core that is free first
    for p in L:
        i = c.index(min(c))
        c[i] += SPEED[0] + SPEED[1] * p['frames']
    s = SPEED[2] + max(c) + SPEED[3]
    return s, s / 3600 * sum(map(rate, o)) + data({'pieces': L})


def run(a, opt):
    if len(a) < 3:
        sys.exit(__doc__)
    settings.need_azure()
    # both sign-ins at once, while the clips are read
    for f in (token, vm().token):
        threading.Thread(target=lambda f=f: tried('sign-in', f), daemon=True).start()
    go = 'go' in opt
    F, shop, asked = (
        os.path.abspath(a[0]) if os.path.isdir(a[0]) else f'{settings.where.CLIPS}/{a[0]}',
        a[1].rstrip('/'),
        a[2:],
    )
    if not os.path.isdir(F):
        sys.exit(f'there is no works folder {F}')
    # a wrong name is told at once, before waiting for another program
    want(F, shop, asked, 'again' in opt)
    if go:
        alone()
    r = state().get('run')
    if r and go:
        print(
            f'the run of {clock(r["t"])} UTC was interrupted: it goes on first ({len(r["here"])} of its {len(r["pieces"])} clips are here)'
        )
        try:
            if r.get('ready'):
                through(r)
            else:
                never(r)
                undo(r)
        except SystemExit as e:
            print(e)
            sys.exit('first: cutfarm.py down')
        ears()
    if go:
        bring()
    L, lines, gone, there = want(F, shop, asked, 'again' in opt)
    say = lambda t, l: l and print(f'{len(l)} {t}: ' + ', '.join(f'{p["work"]} {p["id"]}' for p in l))
    say('clips to cut', L)
    say('finished lines to copy', lines)
    say('are there already, cut from the very same clips (--again cuts them anew)', there)
    if gone:
        print('NOT POSSIBLE YET: ' + '; '.join(gone))
    if x := [f'{p["work"]} {p["id"]}' for p in L if not p['measured']]:
        print(f'no own lip measure yet (presenter/lips/setlate.py), the common {make().LATE} is taken: ' + ', '.join(x))
    if go:
        copies(lines)
    if not L:
        print('nothing to cut')
        return 1 if gone else 0
    cores = int(opt.get('cores', 16 if len(L) <= 24 else 24))
    end = time.time() + 60 * float(opt.get('wait', 0))
    mins = min(max(int(opt.get('minutes', 30)), 10), 120)
    while True:
        o, notes = rooms(cores, opt.get('region'), opt.get('size'))
        if o or time.time() > end:
            break
        print(clock(), '; '.join(notes) + ': waiting')
        time.sleep(30)
    print('Azure: ' + '; '.join(notes))
    if not o:
        sys.exit(
            'no computer may be started now: the cores of all regions are in use. Nothing was started. Later again (--wait 20 waits, free), or here: make.py cut'
        )
    s, c = estimate(L, o)
    print(
        f'{len(o)} computer{"s" * (len(o) > 1)}: '
        + ', '.join(f'{m["size"]} in {m["region"]}' for m in o)
        + f'; about {s / 60:.1f} minutes (when a computer gets its network late: 1 to 3 more) and {c:.2f} dollars; at most {sum((mins + GRACE) / 60 * rate(m) for m in o) + data({"pieces": L}):.2f} dollars ({mins} minutes)'
    )
    if not go:
        print('Nothing was started: the same call with --go does it')
        return 0
    v = vm()
    client = next((b['client'] for b in (v.base(m['region']) for m in o) if b), None) or sys.exit(
        'first, once and free: vm.py prep (network and identity in every region)'
    )
    i = int(time.time())
    left = [x for x in resources() if x.startswith(NAME)] + sorted({n.split('/')[2] for n in v.S.list(PRE + 'run/')})
    if left:
        sys.exit(
            'there is a rest of another run: '
            + ', '.join(left)
            + '. cutfarm.py down clears it away (and ends that run, if somebody has it on another computer)'
        )
    r = {
        'id': i,
        't': time.time(),
        'minutes': mins,
        'end': 0,
        'client': client,
        'pieces': L,
        'here': [],
        'machines': [{'k': k, 'name': f'{NAME}{i}-{k}', 'asked': False, **m} for k, m in enumerate(o)],
    }
    key(i, True)
    keep(r)
    try:
        r['second'] = outside()
        c, why = reserve(r, r['machines'])
        if why:
            sys.exit('REFUSED: ' + why)
    except BaseException:
        deaf()
        tried('the book', never, r)
        undo(r)
        raise  # nothing was started
    r.update(t=time.time(), end=time.time() + mins * 60, ready=True)
    keep(r)
    print(f'{clock()} {c:.2f} dollars reserved, at most {mins} minutes')
    x = through(r)
    return x or (1 if gone else 0)


def undo(r):
    for n in vm().S.list(prefix(r)):
        vm().S.delete(n)
    state(run=None)
    forget()


def through(r):
    """follows a run to its end, whatever happens"""
    if r.get('why'):
        return finish(r, r['why'])
    why = 'stopped'
    try:
        why = follow(r)
    except (KeyboardInterrupt, SystemExit) as e:
        why = 'asked to stop'
        r['why'] = why
    except Exception as e:
        why = 'this program failed: ' + repr(e)[:300]
        print(traceback.format_exc()[-1500:])
    finally:
        code = finish(r, why)
    return code


def show_state():
    n = hold()
    r = state().get('run')
    if n:
        print(f'a cutfarm program is at work (pid {n}): this only looks')
    if not r:
        print('nothing runs')
        return
    if not r.get('ready'):
        if not (n):
            print('its program was killed before a computer was started: cutfarm.py down clears it away')
        return
    L = look(r)
    V = lives(r)
    for m in r['machines']:
        l = V.get(str(m['k']))
        print(
            f'{m["name"]} {m["size"]} {m["region"]}: {"deleted" if m.get("gone") else power(m)}'
            + (
                f', {l["phase"]}, {len(l["done"])} clips, {len(l["doing"])} at work, last word {time.time() - l["now"]:.0f} s ago'
                if l
                else ''
            )
        )
    print(
        f'{len(L["done"])} of {len(r["pieces"])} clips are done, {len(r["here"])} are here; {(time.time() - r["t"]) / 60:.1f} minutes, at most {r["minutes"]}'
    )
    if not (n):
        print(
            'NO PROGRAM FOLLOWS THIS RUN: cutfarm.py down ends it and brings what is finished; run ... --go goes on with it'
        )


def strangers():
    """what is in Azure, the storage or the money book without a state here -> runs, put together from the names"""
    v = vm()
    v.guard().books().sync()
    B = {x['job']: x for x in rd(v.MONEY + '/ledger.json', []) if str(x.get('gpu', '')).startswith(BOOK)}
    N = set(v.S.list(PRE + 'run/'))
    D = pages(group() + '/providers/Microsoft.Resources/deployments?api-version=2022-09-01')
    X = (
        resources()
        + [x['name'] for x in D if x['properties']['provisioningState'] not in OVER]
        + [j for j, x in B.items() if not x.get('done')]
    )
    M = {(int(x[1]), int(x[2])) for n in X for x in [re.match(NAME + r'(\d+)-(\d+)(-|$)', n)] if x}
    I = (
        {i for i, _ in M}
        | {int(n.split('/')[2]) for n in N if n.split('/')[2].isdigit()}
        | {int(x[1]) for n in X for x in [re.match(NAME + r'(\d+)-data$', n)] if x}
    )
    o = []
    for i in sorted(I):
        c = json.loads(v.S.get(f'{PRE}run/{i}/state.json')) if f'{PRE}run/{i}/state.json' in N else {}
        ms = {m['k']: m for m in c.get('machines', [])}
        ks = {k for j, k in M if j == i} | set(ms)
        b = [x for j, x in B.items() if j.startswith(f'{NAME}{i}-')]
        t = c.get('t') or min([x['t'] for x in b] or [i])
        mins = c.get('minutes') or max([x['minutes'] for x in b] or [120])
        size = (
            lambda k: (ms.get(k) or {}).get('size')
            or (B.get(f'{NAME}{i}-{k}') or {}).get('gpu', BOOK + 'Standard_F8as_v7')[len(BOOK) :]
        )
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
                'second': c.get('second', False),
                'machines': [
                    {
                        'k': k,
                        'name': f'{NAME}{i}-{k}',
                        'size': size(k),
                        'cores': 2 if 'F2' in size(k) else 8,
                        'region': (ms.get(k) or {}).get('region', '?'),
                        'asked': True,
                    }
                    for k in sorted(ks)
                ],
            }
        )
    return o


def down():
    n = hold()
    end = time.time() + 2700
    if n:
        print(
            f'the cutfarm program (pid {n}) is told to stop; it deletes its computers itself, this takes a minute or two'
        )
    while n:
        if works(n):
            os.kill(int(n), signal.SIGTERM)
        if not (n := hold(60)):
            break
        if time.time() > end:
            sys.exit(
                f'!!! the cutfarm program (pid {n}) does not end: end it by hand, then cutfarm.py down again. COMPUTERS MAY STILL RUN'
            )
    r = state().get('run')
    code = 0
    if r:
        if r.get('ready'):
            code = finish(r, 'cutfarm.py down')
        else:
            never(r)
            undo(r)
    try:
        l = strangers()
    except Exception as e:
        sys.exit(
            f'!!! Azure could not be asked whether other computers of a cutfarm are there: {repr(e)[:300]}. cutfarm.py down again'
        )
    if not r and not l:
        print('nothing of a cutfarm in the book, in Azure or in the storage')
    for x in l:
        print(f'a run that no file here knows: {x["id"]} ({len(x["machines"])} computers)')
        keep(x)
        finish(x, 'cutfarm.py down')
    return code


COMPARE = r'''
import sys, os, numpy as np, cv2
a, b = sys.argv[1:3]; A, B = (sorted(x for x in os.listdir(d) if x.endswith('.webp')) for d in (a, b)); worst = [0, 0, 0, 0, 0]; same = 0
if A != B: print('NOT THE SAME PICTURES:', len(A), 'and', len(B)); sys.exit(1)
for f in A:
    if open(f'{a}/{f}', 'rb').read() == open(f'{b}/{f}', 'rb').read(): same += 1; continue
    x, y = (cv2.imread(f'{d}/{f}', cv2.IMREAD_UNCHANGED).astype(np.float32) for d in (a, b)); al = np.abs(x[..., 3] - y[..., 3]); p, q = (z[..., :3] * z[..., 3:] / 255 for z in (x, y)); d = np.abs(p - q).max(-1)
    worst = [max(worst[0], al.max()), max(worst[1], al.mean()), max(worst[2], d.max()), max(worst[3], d.mean()), max(worst[4], float((np.maximum(d, al) > 2).mean() * 100))]
print(f'{len(A)} pictures, {same} the same to the last byte; largest difference of a pixel (of 255): colour as it is seen {worst[2]:.1f}, transparency {worst[0]:.0f}; largest mean of a picture: colour {worst[3]:.4f}, transparency {worst[1]:.4f}; at most {worst[4]:.3f} % of the pixels of a picture differ by more than 2')
'''


def main(a):
    ears()
    c = a.pop(0) if a else ''
    opt = {}
    if c == 'inside':
        inside(*a)
    for f in ('go', 'again'):
        if '--' + f in a:
            a.remove('--' + f)
            opt[f] = 1
    for f in ('cores', 'minutes', 'region', 'size', 'wait'):
        if '--' + f in a:
            i = a.index('--' + f)
            opt[f] = a[i + 1]
            del a[i : i + 2]
    if x := [x for x in a if x.startswith('--')]:
        sys.exit(f'not known: {", ".join(x)}\n\n{__doc__}')
    if settings and c in ('state', 'down', 'bring'):
        settings.need_azure()
    if c == 'machine':
        Machine().run()
    elif c == 'run':
        sys.exit(run(a, opt))
    elif c == 'state':
        sys.exit(show_state())
    elif c == 'down':
        sys.exit(down())
    elif c == 'bring':
        alone()
        sys.exit(bring() and 1)
    elif c == 'cost':
        cost()
    elif c == 'compare' and len(a) == 2:
        sys.exit(subprocess.run([PYTHON, '-c', COMPARE, *a]).returncode)
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
