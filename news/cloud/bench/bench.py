#!/usr/bin/env python3
"""bench.py: rented computers that stay up for some hours while films are directed, and run the kit's drawing commands for
everybody at the same time: check, stills, host, plan, captions, the import of real videos and photographs, and the effects
of ../../vfx.

  bench.py up [--cores 8] [--hours 3] [--region westus3] [--warm <workshop>] --go
                                         SPENDS: about 0.65 dollars an hour for each 8 cores. 8 are enough for a day of three
                                         stories, 16 while the effects of several films are painted. They end by themselves
                                         after the hours, or after 20 minutes without work. While it runs: more cores, more
                                         hours, and that SPENDS too: without --go it only says how much
  kitr <workshop> <command and arguments as for kit.mjs>
                                         in place of "node news/kit/kit.mjs": on the bench, and here as usual when the bench
                                         is not up or cannot do it. kitr <workshop> vfx test|draw <film> <shot> <en|te> ...
                                         paints effects there: 2 to 3 pictures a second on 8 cores, 1.6 seconds a picture here
  bench.py state | cost | down           what runs | what it cost | ends and deletes everything now, books the real minutes
  bench.py longer <hours> [--go]         it ends in so many hours from now. SPENDS: without --go it only says how much.
                                         Every order and every added hour has to fit into your limit of the day
  bench.py renew | restart               after a change of this file: the new program for the computers | for the hub

Why: a check of a whole film took 14 to 25 minutes on our own 4 cores with four films in work, and 1 to 2 minutes here; 7
stills 8 seconds in place of 2 minutes. Directing means looking again and again, so this is where rented computers help
most.
How: a small program on your computer (the hub, started by `up`) takes the calls from a socket, sends contents that are not
over there yet (each known by its SHA-256, closed with a key of this bench), and gives each call to the computer with the
least work. There every call has a copy of the files of its own at the same paths (hard links and an overlay), without
network, so calls never disturb each other. Long checks and many stills are drawn in parts at the same time, with the kit's
own commands. What was written comes back to its place; a file that you have changed since the call began is not
overwritten. first.json in WORK/cloud/bench/ ({"my-film": 4}) gives a film more cores than the others.
Needs: Linux on x86-64, az (signed in), openssl, vm.py prep once. bench.py hub, machine and inside are not for people.
Uses ../cutfarm/cutfarm.py (Azure, storage, books) and ../farm/farm.py (which programs a drawing needs).
"""

import ast, base64, builtins, collections, concurrent.futures as cf, glob, gzip, hashlib, importlib.util, io, json, math, os, re, shutil, signal, socket, stat, struct, subprocess, sys, tarfile, threading, time, traceback, urllib.error

sys.dont_write_bytecode = True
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
ROOT = settings.where.ROOT if settings else '/'


def load(n, p):
    sp = importlib.util.spec_from_file_location(n, p)
    m = importlib.util.module_from_spec(sp)
    sp.loader.exec_module(m)
    return m


CUT = next(p for p in (H + '/cutfarm.py', os.path.dirname(H) + '/cutfarm/cutfarm.py') if os.path.exists(p))
CUTCODE = open(CUT, 'rb').read()
C = load('cutfarm', CUT)
print, dumps, rd, wr, crypt, clock = C.print, C.dumps, C.rd, C.wr, C.crypt, C.clock
ROOM = E.get('BENCH_ROOM') or (settings.where.FAST + '/bench' if settings else '/dev/shm/bench')
SOCK = ROOM + '/hub.sock'
LOG = ROOM + '/hub.log'
KNOWN = ROOM + '/known.json'
SUMS = ROOM + '/sums.json'
READY = ROOM + '/READY'
C.NAME, C.PRE, C.BOOK, C.STATE, C.LOGS, C.BACK, C.H = (
    E.get('BENCH_NAME') or 'vm-bench-',
    E.get('BENCH_PRE') or 'bench/',
    'VM-bench-',
    E.get('BENCH_STATE') or (settings.STATE + '/bench/state.json' if settings else '/b/state.json'),
    (settings.STATE if settings else '') + '/bench/logs',
    ROOM + '/none',
    os.path.dirname(CUT),
)
C.works = lambda n: b'bench.py' in (
    open(f'/proc/{int(n)}/cmdline', 'rb').read() if str(n).isdigit() and os.path.exists(f'/proc/{int(n)}') else b''
)
# dollars for the data of one bench: programs and pictures there (3 GB for each computer), results back here
C.data = lambda r: 0.40
# film -> its weight when many calls come at once: twice as heavy, twice as many cores
FIRST = (settings.STATE if settings else '') + '/bench/first.json'
# real: news/kit/real/import.py; vfx: news/vfx/run.py test | draw. The others stay here: words, mix, photos, new, sounds, types, verify, maps/fetch.py
# (it needs the open web); render is the drawing groups' work
COMMANDS = ('check', 'stills', 'host', 'plan', 'captions', 'real', 'vfx')
PY = settings.where.python() if settings else ''
REGIONS = tuple(settings.REGIONS) if settings else ()
# eight whole AMD cores each; no family may have more than 10 cores in a region
SIZES = [
    ('Standard_F8as_v7', 'StandardFasv7Family'),
    ('Standard_F8als_v7', 'StandardFalsv7Family'),
    ('Standard_F8ams_v7', 'StandardFamsv7Family'),
]
IDLE = float(E.get('BENCH_IDLE', 1200))
PACK = 24 << 20
sha256 = lambda b: hashlib.sha256(b).hexdigest()

# ================================================================ files that lie beside the kit's own over there
PREP = r'''// before a long check or many stills: the plan, the browser program and the pictures that are made from pictures (shadows, light, rooms), once; then it says which frames there are
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const kit = join(process.cwd(), 'news/kit');
const get = (f) => import(pathToFileURL(join(kit, 'render', f)).href);
const lib = await get('lib.mjs');
const [command, ...rest] = process.argv.slice(2);
const flags = JSON.parse(process.env.BENCH_FLAGS);
const {opt, words} = lib.args(rest, flags);
const [film, lang, ...what] = words;
const plan = await lib.makePlan(film, lang);
const wide = plan.format === 'wide';
const frames = plan.shots.length ? lib.framesOf(plan, command === 'check' && !what.length ? ['all'] : what, opt.three) : [];
const shots = plan.shots.filter((x) => frames.some((f) => f >= x.from && f < x.to));
let ready = false;
if (frames.length > Number(process.env.BENCH_FEW)) {
  const code = lib.codeOf(shots, true);
  const site = join(lib.WORK, `site-${code.whole ?? code.print}`, 'index.html');
  if (existsSync(site)) {
    const host = await get('host.mjs');
    host.hostsOf(plan);
    host.roomsOf(plan);
    (await get('soft.mjs')).softFiles(shots);
  } else await (await lib.open(plan, shots, {})).close();
  ready = existsSync(site);
}
const quick = wide && command === 'check' && !what.length;
console.log(`PREP ${JSON.stringify({ready, frames, shots: shots.map((x) => [x.id, quick ? 2 : frames.filter((f) => f >= x.from && f < x.to).length + plan.cards.filter((c) => c.from >= x.from && c.from < x.to).length])})}`);
process.exit(0);
'''
HOOK = r'''// the last step of "stills": the kit's own command, but a frame that a part has drawn already is taken from there
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
const lib = pathToFileURL(`${process.cwd()}/news/kit/render/lib.mjs`).href;
registerHooks({resolve(what, at, next) {
  if (what === '@remotion/renderer') {
    if (/\/render\/stills\.mjs$/.test(at.parentURL ?? '')) return {url: 'file:///bench/still.mjs', shortCircuit: true};
    if (at.parentURL === lib && process.env.BENCH_ALL) return {url: 'file:///bench/browser.mjs', shortCircuit: true};
    if (at.parentURL?.startsWith('file:///bench/')) return next(what, {...at, parentURL: lib});
  }
  return next(what, at);
}});
'''
STILL = r'''import {copyFileSync, existsSync} from 'node:fs';
import {basename} from 'node:path';
import * as real from '@remotion/renderer';
export * from '@remotion/renderer';
export const renderStill = async (o) => {
  const f = o.output && `/bench-parts/${basename(o.output)}`;
  if (f && existsSync(f)) return copyFileSync(f, o.output);
  return real.renderStill(o);
};
'''
BROWSER = r'''// every frame is there: no browser is needed
export * from '@remotion/renderer';
export const openBrowser = async () => ({close: async () => {}});
export const selectComposition = async () => ({});
'''
POOL = '''import os
if os.environ.get('BENCH_POOL'):      # the kit's helpers take two processes on the small computer; here there are more cores (every picture is made by itself, so the result is the same)
    import multiprocessing as _m
    _p = _m.Pool
    _m.Pool = lambda n=None, *a, **k: _p(int(os.environ['BENCH_POOL']), *a, **k)
'''
MADE = {'/bench/prep.mjs': PREP, '/bench/hook.mjs': HOOK, '/bench/still.mjs': STILL, '/bench/browser.mjs': BROWSER}
EMPTY = ['/tmp', '/proc', '/dev/shm', '/sys', '/run', '/root', '/var/tmp', '/bench-tmp', '/bench-parts']


# ================================================================ inside: one program on the rented computer, in a
# root folder of its own, without network
def inside(spec):
    """spec: {low: [...], u, w, m, shm, cwd, env, cmd}. The lower folders are never changed; what the program writes
    lands in u"""
    import fcntl

    s = json.loads(spec)
    m = lambda *a: subprocess.check_call(['mount', *a])
    R = s['m']
    m('-t', 'overlay', 'overlay', '-o', f'lowerdir={":".join(s["low"])},upperdir={s["u"]},workdir={s["w"]}', R)
    m('--bind', R + '/dev/shm', s['shm'])
    m('-t', 'proc', 'proc', R + '/proc')
    m('--rbind', '/dev', R + '/dev')
    m('--bind', s['shm'], R + '/dev/shm')
    m('--rbind', '/sys', R + '/sys')
    # its own localhost
    x = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    fcntl.ioctl(x, 0x8914, struct.pack('16sh', b'lo', 0x1 | 0x40))
    x.close()
    os.chroot(R)
    os.chdir(s['cwd'])
    os.umask(0o22)
    os.execvpe(s['cmd'][0], s['cmd'], s['env'])


# ================================================================ on the rented computer
class Turns:
    """the cores, shared out one by one: the next one goes to the call that has the fewest for its weight"""

    def __init__(self, n):
        self.free, self.wait, self.used, self.weight, self.c = n, [], collections.Counter(), {}, threading.Condition()

    def __call__(self, call):
        me = [call]
        with self.c:
            self.wait.append(me)
            while not (
                self.free > 0 and min(self.wait, key=lambda w: self.used[w[0]] / self.weight.get(w[0], 1)) is me
            ):
                self.c.wait()
            self.wait.remove(me)
            self.free -= 1
            self.used[call] += 1
            self.c.notify_all()

    def give(self, call):
        with self.c:
            self.free += 1
            self.used[call] -= 1
            self.c.notify_all()


class Say:
    """the text of a call on its way back, in pieces; the last piece carries the end"""

    def __init__(self, M, i):
        self.M, self.i, self.n, self.t, self.L, self.over = M, i, 0, '', threading.Lock(), False
        threading.Thread(target=self.go, daemon=True).start()

    def text(self, x):
        with self.L:
            self.t += x

    def go(self):
        while not self.over:
            time.sleep(0.4)
            with self.L:
                if self.t and not self.over:
                    self.put({'text': self.t})
                    self.t = ''

    def put(self, d):
        self.M.S.put(f'{self.M.P}o/{self.i}/{self.n}', crypt(self.M.C['key'], dumps(d)))
        self.n += 1

    def end(self, **d):
        with self.L:
            self.over = True
            self.put({'text': self.t, 'end': d})


class Bench(C.Machine):
    B = '/b'

    def run(self):
        threading.Thread(target=self.beating, daemon=True).start()
        X = self.C
        try:
            self.phase('network')
            self.reach()
            self.phase('sign in')
            self.S.token()
            self.phase('programs')
            self.cores = os.cpu_count()
            gb = os.sysconf('SC_PAGE_SIZE') * os.sysconf('SC_PHYS_PAGES') / 2**30
            self.turns = Turns(X.get('slots') or self.cores)
            self.pool, self.big = cf.ThreadPoolExecutor(6), cf.ThreadPoolExecutor(16)
            for d in ('store', 'in', 'base', 'c'):
                os.makedirs(f'{self.B}/{d}', exist_ok=True)
            subprocess.run(['mount', '-o', 'remount,size=70%', '/dev/shm'])
            self.fut, self.ino, self.bases, self.calls, self.LK = {}, {}, {}, {}, threading.RLock()
            n = None
            work = time.time()
            heard = time.time()
            self.say(
                f'{X.get("size")}: {next((l.split(":")[1].strip() for l in open("/proc/cpuinfo") if l.startswith("model name")), "")}, {self.cores} cores, {gb:.0f} GB'
            )
            while not self.stop:
                try:
                    h = json.loads(self.S.call('GET', self.P + 'head', tries=2)[0])
                    heard = max(heard, h['t'])
                except (OSError, ValueError, KeyError) as e:
                    h = None
                    time.sleep(1)
                if h:
                    [self.packs(x) for x in h['packs']]
                    self.cancel = set(h.get('cancel', []))
                    if self.ph == 'programs' and h['packs'] and all(self.fut[x[0]].done() for x in h['packs']):
                        self.phase('work')
                    if n is None:
                        n = h['calls'].get(self.k, 0)  # what was asked before this program began is over
                    while n < h['calls'].get(self.k, 0):
                        threading.Thread(target=self.do, args=(n,), daemon=True).start()
                        n += 1
                    for i in self.cancel & set(self.calls):
                        for p in list(self.calls[i]):
                            self.kill(p)
                    if h.get('stop'):
                        break
                if self.doing:
                    work = time.time()
                if time.time() - max(work, heard) > X.get('alone', 2400):
                    self.say('nobody has asked for anything for a long time, and your own computer is silent')
                    break
                time.sleep(X.get('look', 0.7))
        except Exception:
            self.say('STOPPED: ' + traceback.format_exc()[-1500:])
        self.halt()
        self.phase('ended')
        self.over = True
        self.tell()
        time.sleep(3 * X.get('step', 4))

    # ---- contents, known by their SHA-256
    def at(self, h):
        return f'{self.B}/store/{h[:2]}/{h}'

    def keep(self, h, b):
        p = self.at(h)
        if not os.path.exists(p):
            os.makedirs(os.path.dirname(p), exist_ok=True)
            q = f'{p}.{threading.get_ident()}'
            open(q, 'wb').write(b)
            os.replace(q, p)

    def packs(self, x):
        if x[0] not in self.fut:
            self.fut[x[0]] = self.pool.submit(self.take, *x)

    def take(self, name, how, closed):
        """how: 'sha' members are named by their content; 'path' an ordinary tar file"""
        t = time.time()
        f = f'{self.B}/in/{sha256(name.encode())[:16]}'
        for n in range(5):
            try:
                self.S.getfile(name, f, self.S.list(name)[name], pool=self.big)
                break
            except (OSError, KeyError):
                if n == 4:
                    raise
                time.sleep(1 + n)
        z = (
            subprocess.Popen(
                C.SSL + ['-d'], stdin=open(f, 'rb'), stdout=subprocess.PIPE, env={**E, 'FARMKEY': self.C['key']}
            ).stdout
            if closed
            else open(f, 'rb')
        )
        k = 0
        if open(f, 'rb').read(2) == b'\x1f\x8b':
            z = subprocess.Popen(['gzip', '-dc', f], stdout=subprocess.PIPE).stdout
        with tarfile.open(fileobj=z, mode='r|', bufsize=1 << 20) as T:
            for m in T:
                if not m.isreg():
                    continue
                b = T.extractfile(m).read()
                h = sha256(b)
                k += len(b)
                if how == 'sha' and h != m.name:
                    raise RuntimeError('damaged: ' + m.name)
                self.keep(h, b)
        os.remove(f)
        if time.time() - t > 3:
            self.say(f'{name.split("/", 2)[-1]}: {k / 1e6:.0f} MB in {time.time() - t:.0f} s')

    def inode(self, h, mode, ns):
        """a file of the store with these very times (the kit tells old from new by them); the same content with
        other times is another file"""
        with self.LK:
            k = (h, mode, ns)
            p = self.ino.get(k)
            if p:
                return p
            p = self.at(h)
            if h in self.ino:
                q = f'{p}.{mode}.{ns}'
                shutil.copyfile(p, q)
                p = q
            else:
                self.ino[h] = 1
            os.chmod(p, mode)
            os.utime(p, ns=(ns, ns))
            self.ino[k] = p
            return p

    def tree(self, files, links, to):
        made = set()
        for p, (h, mode, ns) in files.items():
            d = to + os.path.dirname(p)
            if d not in made:
                os.makedirs(d, exist_ok=True)
                made.add(d)
            os.link(self.inode(h, mode, ns), to + p)
        for p, t in links.items():
            os.makedirs(to + os.path.dirname(p), exist_ok=True)
            if not (os.path.lexists(to + p)):
                os.symlink(t, to + p)

    def base(self, name):
        """the programs, one folder for all calls"""
        with self.LK:
            f = self.bases.get(name) or self.bases.setdefault(name, self.pool.submit(self.lay, name))
        return f.result()

    def lay(self, name):
        b = json.loads(gzip.decompress(crypt(self.C['key'], self.S.get(name), back=True)))
        [self.fut[x].result() for x in b['packs']]
        D = f'{self.B}/base/{len(self.bases)}'
        t = time.time()
        self.tree(b['files'], b['links'], D)
        for d in EMPTY:
            os.makedirs(D + d, exist_ok=True)
        for p, x in b['made'].items():
            os.makedirs(D + os.path.dirname(p), exist_ok=True)
            if os.path.lexists(D + p):
                os.remove(D + p)
            open(D + p, 'w').write(x)
        self.say(f'programs laid out: {len(b["files"])} files in {time.time() - t:.1f} s')
        return D

    # ---- one call
    def node(self, c, name, low, args, text=None, env=None, cmd=('node',), put={}):
        """node <args> (or another program) in a root folder made of `low`, with the files `put` laid in -> exit
        code, the folder with what it wrote, its text"""
        U = f'/dev/shm/b/{c["id"]}/{name}'
        for d in ('u/bench-tmp', 'w', 'm', 's'):
            os.makedirs(f'{U}/{d}')
        i = c['id']
        os.makedirs(U + '/u' + c['cwd'], exist_ok=True)
        for p, b in put.items():
            os.makedirs(U + '/u' + os.path.dirname(p), exist_ok=True)
            open(U + '/u' + p, 'wb').write(b)
        self.turns(i)
        try:
            if i in self.cancel:
                raise RuntimeError('cancelled')
            spec = {
                'low': low,
                'u': U + '/u',
                'w': U + '/w',
                'm': U + '/m',
                'shm': U + '/s',
                'cwd': c['cwd'],
                'env': {
                    **c['env'],
                    'KIT_BENCH': 'off',
                    'TMPDIR': '/bench-tmp',
                    'BENCH_POOL': str(self.cores),
                    **(env or {}),
                },
                'cmd': [*cmd, *map(str, args)],
            }
            p = subprocess.Popen(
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
                    json.dumps(spec),
                ],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                start_new_session=True,
            )
            self.procs.add(p)
            self.calls[i].add(p)
            o = []
            try:
                while b := p.stdout.read1(65536):
                    x = b.decode('utf-8', 'replace')
                    o.append(x)
                    if text:
                        text(x)
                r = p.wait()
            finally:
                self.kill(p)
                p.wait()
                self.procs.discard(p)
                self.calls[i].discard(p)
            if i in self.cancel or self.stop:
                raise RuntimeError('cancelled')
            return r, U + '/u', ''.join(o)
        finally:
            self.turns.give(i)

    def do(self, n):
        c = json.loads(gzip.decompress(crypt(self.C['key'], self.S.get(f'{self.P}c/{self.k}/{n}'), back=True)))
        i = c['id']
        o = Say(self, i)
        t0 = time.time()
        T = {}
        tick = lambda k: T.update({k: round(time.time() - t0 - sum(T.values()), 1)})
        self.calls[i] = set()
        self.turns.weight[i] = c.get('weight', 1)
        self.doing[i] = ' '.join(c['argv'])[:80]
        D = f'{self.B}/c/{i}'
        try:
            [self.fut[x].result() for x in c['packs']]
            tick('files')
            base = self.base(c['base'])
            self.tree(c['files'], c['links'], D + '/t')
            tick('tree')
            how = {'real': self.real, 'vfx': self.vfx}.get(c['argv'][0], self.kit)
            code, ups, parts = how(c, [D + '/t', base], o.text, tick)
            r = self.results(c, ups)
            tick('back')
            o.end(code=code, **r, times=T, parts=parts)
            self.done.append([i, 0, round(time.time() - t0, 1)])
            self.say(f'{" ".join(c["argv"])[:70]}: ended with {code} in {time.time() - t0:.0f} s {T}, {parts} parts')
        except Exception as e:
            why = f'{e!r} {getattr(e, "filename", None) or ""}'.strip()  # which file is missing is half of the answer
            self.say(f'FAILED {" ".join(c["argv"])[:70]}: {why[:600]}')
            o.end(no=why[:300])
        finally:
            self.doing.pop(i, None)
            self.calls.pop(i, None)
            [shutil.rmtree(x, ignore_errors=True) for x in (D, '/dev/shm/b/' + i)]

    def kit(self, c, low, text, tick):
        """-> exit code, the folders with what was written (the later one counts), number of parts"""
        a = c['argv']
        K = 'news/kit/kit.mjs'
        ups = []
        jobs = []
        more = {}
        few = {'check': 30, 'stills': 3}.get(a[0])
        if few and '--plain' not in a and c.get('split', True):
            r, u, x = self.node(
                c,
                'prep',
                low,
                ['/bench/prep.mjs', *a],
                env={'BENCH_FEW': str(few), 'BENCH_FLAGS': json.dumps(c['flags'])},
            )
            m = re.search(r'^PREP (.*)$', x, re.M)
            tick('prepare')
            m = json.loads(m[1]) if m and not r else {}
            if m:
                ups.append(u)
                low = [u, *low]
            if m.get('ready'):
                opt = c['pass']  # the options of the call that change a picture
                if a[0] == 'check':
                    size = max(24, sum(k for _, k in m['shots']) / self.cores / 1.6)
                    l = [[]]
                    w = 0
                    for x, k in m['shots']:
                        if w and w + k > size:
                            l.append([])
                            w = 0
                        l[-1].append(x)
                        w += k
                    jobs = [['check', *c['film'], *x, *opt] for x in l]
                    a = [x for x in a if x != '--again']
                else:
                    n = max(2, math.ceil(len(m['frames']) / self.cores))
                    jobs = [
                        [
                            'stills',
                            *c['film'],
                            ','.join(map(str, m['frames'][k : k + n])),
                            '--out',
                            '/bench-tmp/part',
                            *opt,
                        ]
                        for k in range(0, len(m['frames']), n)
                    ]
            if len(jobs) < 2:
                jobs = []
        if jobs:
            with cf.ThreadPoolExecutor(len(jobs)) as e:
                l = list(e.map(lambda x: self.node(c, f'p{x[0]}', low, [K, *x[1]]), enumerate(jobs)))
            tick('draw')
            if a[0] == 'check':
                ups += [u for _, u, _ in l]
                low = [*[u for _, u, _ in l], *low]
            else:
                P = f'/dev/shm/b/{c["id"]}/parts'
                os.makedirs(P + '/bench-parts')
                got = 0
                for _, u, _ in l:
                    for f in glob.glob(u + '/bench-tmp/part/f*.jpg'):
                        os.link(f, f'{P}/bench-parts/{os.path.basename(f)}')
                        got += 1
                low = [P, *low]
                more = {
                    'NODE_OPTIONS': '--import=/bench/hook.mjs',
                    **({'BENCH_ALL': '1'} if got == len(m['frames']) else {}),
                }
        r, u, _ = self.node(c, 'last', low, [K, *a], text, more)
        tick('last')
        return r, [*ups, u], len(jobs)

    def real(self, c, low, text, tick):
        """real/import.py: every piece of the material by itself, all at the same time; then the importer's own run
        over the whole list, which finds them made and writes the lists"""
        a, R, film, at = c['argv'][1:], c['root'], c['film'][0], c['at']
        run = lambda name, low, args, put={}: self.node(c, name, low, args, cmd=(PY, '-I', c['tool']), put=put)
        new, said, bad = set(), set(), 0
        L = f'/dev/shm/b/{c["id"]}/made'
        os.makedirs(L + at)

        def one(x):
            k, it = x
            f = f'{R}/.bench-{k}.json'
            r, u, t = run(f'p{k}', low, [f, '--film', film, *c['pass']], {f: dumps({'film': film, 'items': [it]})})
            l = [y for y in t.split('\n') if y and not re.match(r'\d+ pieces: ', y)]
            d = f'{u}{at}/{it["id"]}'
            if l and os.path.isdir(d):
                os.setxattr(d, 'trusted.overlay.opaque', b'y')
                os.rename(d, f'{L}{at}/{it["id"]}')
                new.add(it['id'])
            y = [y for y in l if not y.endswith(': as it was')]
            said.update(y)
            if y:
                text('\n'.join(y) + '\n')
            return r

        if len(c['items']) > 1:
            with cf.ThreadPoolExecutor(len(c['items'])) as e:
                bad = max(e.map(one, enumerate(c['items'])))
            tick('make')
            a = [x for x in a if x != '--again']
            low = [L, *low]
        r, u, t = run('last', low, a)
        tick('last')
        text(
            '\n'.join(y for y in t.split('\n') if y not in said and not any(y == f'{film}.{i}: as it was' for i in new))
        )
        return max(r, bad), [L, u], len(c['items'])

    def vfx(self, c, low, text, tick):
        """news/vfx/run.py test | draw: the pictures are shared out, every core one painter; then the program's own run,
        which finds them painted and makes the sheet and the piece"""
        todo, n = c['pictures'], max(1, min(self.cores, len(c['pictures'])))
        env = {'OMP_NUM_THREADS': '1', 'OPENCV_FOR_THREADS_NUM': '1', 'PYTHONDONTWRITEBYTECODE': '1'}
        cmd, here = (c['env']['NEWS_PYTHON'], '-B', c['tool']), {
            c['folder'] + '/.here': b''
        }  # a painter needs the folder

        def paint(i):
            args = ['_paint', *c['shot'], c['folder'], *todo[i::n]]
            return self.node(c, f'p{i}', low, args, None, env, cmd=cmd, put=here)

        with cf.ThreadPoolExecutor(n) as e:
            L = list(e.map(paint, range(n)))
        tick('draw')
        if bad := next((x for x in L if x[0]), None):
            text(bad[2][-3000:])
            return bad[0], [], n
        P = f'/dev/shm/b/{c["id"]}/painted'
        os.makedirs(P + c['folder'])
        for _, u, _ in L:
            # the pictures, how strongly the small lines stand in each (reading.py), and in folders of their own the layers
            for x in [y for k in ('*.png', '*.read', '*/*.webp') for y in glob.glob(f'{u}{c["folder"]}/{k}')]:
                to = P + x[len(u) :]
                os.makedirs(os.path.dirname(to), exist_ok=True)
                os.link(x, to)
        for name, x in c['notes'].items():
            with open(f'{P}{c["folder"]}/{name}', 'w') as f:
                f.write(x)
        r, u, _ = self.node(c, 'last', [P, *low], c['argv'][1:], text, env, cmd=cmd)
        tick('last')
        return r, [*([P] if '--full' in c['argv'] else []), u], n

    def results(self, c, ups):
        """everything that was written: files, links and what was taken away; the contents go into one closed pack"""
        W, cwd = c['work'], c['cwd']
        M = {}
        skip = (
            lambda p: re.match(
                r'/(bench|proc|sys|run|root|etc|usr|opt|var|lib|bin)\b|/bench-|/dev/(?!shm/)|/dev/shm/\.', p
            )
            or p.startswith(W + '/')
            and re.match(r'(bundling-|build-turn|look-turn|render\.lock|site-\w+/pid-)', p[len(W) + 1 :])
            or '/.node-' in p
            or '/node_modules/' in p
            or '/.bench-' in p
        )
        fresh = []
        for u in ups:
            for a, ds, fs in os.walk(u):
                # this folder was emptied first
                try:
                    if os.getxattr(a, 'trusted.overlay.opaque') == b'y' and not skip(a[len(u) :] + '/'):
                        fresh.append(a[len(u) :])
                except OSError:
                    pass
                for f in [*fs, *[d for d in ds if os.path.islink(f'{a}/{d}')]]:
                    q = f'{a}/{f}'
                    p = q[len(u) :]
                    st = os.lstat(q)
                    if not skip(p):
                        M[p] = (
                            ['gone']
                            if stat.S_ISCHR(st.st_mode)
                            else (
                                ['link', os.readlink(q)]
                                if stat.S_ISLNK(st.st_mode)
                                else (
                                    ['file', q, stat.S_IMODE(st.st_mode), st.st_mtime_ns]
                                    if stat.S_ISREG(st.st_mode)
                                    else None
                                )
                            )
                        )
        new, files, links, gone, b = {}, {}, {}, [], io.BytesIO()
        with tarfile.open(fileobj=b, mode='w', format=tarfile.GNU_FORMAT) as t:
            for p, x in sorted(M.items()):
                if not x:
                    continue
                if x[0] == 'gone':
                    gone.append(p)
                    continue
                if x[0] == 'link':
                    links[p] = x[1]
                    continue
                y = open(x[1], 'rb').read()
                h = sha256(y)
                files[p] = [h, x[2], x[3], len(y)]
                if h not in new:
                    new[h] = 1
                    i = tarfile.TarInfo(h)
                    i.size = len(y)
                    t.addfile(i, io.BytesIO(y))
                    self.keep(h, y)
        if files:
            f = f'{self.B}/in/r{c["id"]}'
            open(f, 'wb').write(crypt(self.C['key'], b.getvalue()))
            name = f'{self.P}r/{c["id"]}'
            self.S.putfile(f, name, pool=self.big)
            os.remove(f)
            self.fut[name] = done = cf.Future()
            done.set_result(None)
        return {
            'files': files,
            'links': links,
            'gone': gone,
            'fresh': fresh,
            'pack': f'{self.P}r/{c["id"]}' if files else None,
        }


# ================================================================ here: which files a call needs
class Nope(Exception):
    pass  # the bench cannot do this call: it runs here


class Files:
    """files with every link on the way to them; each real folder is read once"""

    def __init__(self):
        self.F, self.L, self.dirs, self.seen = {}, {}, {'': ''}, set()

    def real(self, p):
        """the real path of p; links on the way are noted"""
        if p in self.dirs:
            return self.dirs[p]
        at = self.real(os.path.dirname(p)) if os.path.dirname(p) != p and p != '/' else ''
        q = f'{at}/{os.path.basename(p)}' if p != '/' else ''
        for _ in range(40):
            if not os.path.islink(q):
                break
            t = os.readlink(q)
            self.L[q] = t
            q = (
                self.real(os.path.normpath(t if t.startswith('/') else os.path.dirname(q) + '/' + t))
                if '..' not in t.split('/') or True
                else q
            )
            break
        self.dirs[p] = q
        return q

    def add(self, p, skip=None):
        r = self.real(os.path.normpath(p))
        if os.path.isdir(r):
            self.dir(r, skip)
        elif os.path.isfile(r):
            self.F[r] = os.stat(r)

    def dir(self, r, skip=None):
        if r in self.seen:
            return
        self.seen.add(r)
        with os.scandir(r) as l:
            for e in l:
                if skip and skip(e.name):
                    continue
                if e.is_symlink():
                    self.add(e.path, skip)
                elif e.is_dir():
                    self.dirs[e.path] = e.path
                    self.dir(e.path, skip)
                elif e.is_file():
                    self.F[e.path] = e.stat()


def strings(x):
    if isinstance(x, str):
        yield x
    elif isinstance(x, dict):
        for v in x.values():
            yield from strings(v)
    elif isinstance(x, list):
        for v in x:
            yield from strings(v)


def kitflags(src, command):
    """the kit's options without a value, as its line lib.args(rest, [...]) names them; a name can stand there for
    one command only: ...(command === 'check' ? [] : ['only'])"""
    m = re.search(r"lib\.args\(rest, \[(.*?)\]\);", re.sub(r'\s+', ' ', src))
    if not m:
        raise Nope('the line lib.args(rest, [...]) of kit.mjs cannot be read')
    line = re.sub(
        r"\.\.\.\(command === '(\w+)' \? \[([^\]]*)\] : \[([^\]]*)\]\)",
        lambda k: k[2] if command == k[1] else k[3],
        m[1],
    )
    if '(' in line:
        raise Nope('the line lib.args(rest, [...]) of kit.mjs cannot be read')
    return re.findall(r"'([^']+)'", line)


def need(cwd, argv, env):
    """-> the files of a call (without the programs), and what is known of it"""
    conf = env.get('KIT_CONFIG') or ''
    if not os.path.exists(conf):
        raise Nope(f'there is no workshop {os.path.dirname(conf)} (kit.local.json is missing)')
    if not argv or argv[0] not in COMMANDS:
        raise Nope(f'"{argv[0] if argv else ""}" stays on this computer')
    if argv[0] == 'check' and '--only' in argv:
        raise Nope('check --only takes seconds here')
    flags = kitflags(open(cwd + '/news/kit/kit.mjs').read(), argv[0])
    words, opt, i = [], {}, 1
    while i < len(argv):
        x = argv[i]
        if not x.startswith('--'):
            words.append(x)
        elif x[2:] in flags:
            opt[x[2:]] = True
        else:
            i += 1
            opt[x[2:]] = argv[i] if i < len(argv) else ''
        i += 1
    if len(words) < 2 or not re.fullmatch('[a-z]{2}', words[1]):
        raise Nope('no film and language')
    film, lang = words[:2]
    K = rd(conf) or {}
    D = os.path.normpath(os.path.join(os.path.dirname(conf), K['data']))
    f = Files()
    code = lambda n: n.startswith('.node-') or n in ('__pycache__', '.git')
    [
        f.add(p, code)
        for p in (
            cwd + '/news/kit',
            cwd + '/news/tools',
            conf,
            *(
                f'{cwd}/{x}'
                for x in (
                    'package.json',
                    'tsconfig.json',
                    'news/config.json',
                    'news/config.example.json',
                    'src/core',
                    'src/video',
                )
            ),
        )
    ]
    f.real(cwd + '/node_modules')
    own = lambda n: n in ('out', '__pycache__') or n.endswith(
        ('.wav', '.mp4', '.tmp', '.cutfarm-new', '.cutfarm-old', '.new', '.old')
    )
    films, todo = set(), [film]
    # a full video also needs its Shorts: every film that it names
    while todo:
        x = todo.pop()
        if x in films or not os.path.isdir(f'{D}/{x}'):
            continue
        films.add(x)
        [f.add(f'{D}/{x}/{n}', own) for n in os.listdir(f'{D}/{x}') if not re.fullmatch('[a-z]{2}', n) or n == lang]
        for n in ('film.json', 'day.json'):
            try:
                j = rd(f'{D}/{x}/{n}') or {}
            except ValueError:
                j = {}
            if j.get('format') == 'wide':
                todo += [
                    t
                    for t in set(strings(j))
                    if re.fullmatch(r'[\w-]+', t) and t not in films and os.path.isdir(f'{D}/{t}')
                ]
    if not films:
        raise Nope(f'there is no film "{film}"')
    f.real(D)
    [f.add(f'{D}/{n}') for n in os.listdir(D) if n.endswith('.json') and os.path.isfile(f'{D}/{n}')]
    P = f.real(D + '/public')
    for n in os.listdir(P):
        if not (n == 'film'):
            f.add(f'{P}/{n}')
    f.real(P + '/film')
    for x in films:  # links to the presenter's pictures of these films
        for d in glob.glob(f'{P}/film/{x}-{lang}'):
            for n in os.listdir(d):
                if os.path.islink(f'{d}/{n}'):
                    f.L.__setitem__(f'{d}/{n}', os.readlink(f'{d}/{n}'))
    if K.get('lines') and os.path.isdir(f'{K["lines"]}/{lang}'):
        f.add(f'{K["lines"]}/{lang}', own)
    W = K.get('work') or settings.where.FAST + '/kit'
    if os.path.isdir(W + '/checked'):
        f.add(W + '/checked')
    # a folder or file named in the call itself
    for x in [x for x in opt.values() if isinstance(x, str)] + words[2:]:
        p = os.path.join(cwd, x)
        if x != opt.get('out') and ('/' in x) and os.path.exists(p):
            f.add(p)
    if len(f.F) > 60000 or sum(x.st_size for x in f.F.values()) > 6e9:
        raise Nope(f'{len(f.F)} files are too many')
    out = opt.get('out') and os.path.normpath(os.path.join(cwd, opt['out']))
    keep = [
        y
        for k, v in opt.items()
        if k in ('zones', 'bare', 'nohost', 'scale', 'again') and (k != 'again' or argv[0] == 'check')
        for y in (['--' + k] if v is True else ['--' + k, v])
    ]
    return f, {
        'film': [film, lang],
        'data': D,
        'work': W,
        'out': out,
        'pass': keep,
        'films': sorted(films),
        'flags': flags,
    }


def need_real(cwd, argv, env, wt):
    """the same for news/kit/real/import.py <folder with material.json> [ids...] [--film f] [--data d] [--again]"""
    a, names, opt, i = argv[1:], [], {}, 0
    while i < len(a):
        if a[i] == '--again':
            opt['again'] = True
        elif a[i].startswith('--'):
            i += 1
            opt[a[i - 1][2:]] = a[i] if i < len(a) else ''
        else:
            names.append(a[i])
        i += 1
    if not names or set(opt) - {'again', 'film', 'data'}:
        raise Nope('no folder with material')
    p = os.path.realpath(os.path.join(cwd, names[0]))
    p = p + '/material.json' if os.path.isdir(p) else p
    root = os.path.dirname(p)
    try:
        d = json.load(open(p, encoding='utf8'))
    except (OSError, ValueError):
        raise Nope('material.json cannot be read')
    items = d if isinstance(d, list) else d.get('items', [])
    film = opt.get('film') or (d.get('film') if isinstance(d, dict) else None)
    conf = env.get('KIT_CONFIG') or ''
    K = rd(conf) or {}
    D = (
        os.path.normpath(os.path.join(cwd, opt['data']))
        if opt.get('data')
        else os.path.normpath(os.path.join(os.path.dirname(os.path.realpath(conf)), K.get('data', '')))
    )
    if not re.fullmatch(r'[a-z0-9-]+', film or '') or not os.path.isfile(D + '/photos.json'):
        raise Nope('no film or no photos.json')
    f = Files()
    at = f.real(f'{D}/public') + '/real'
    at = f.real(at) if os.path.exists(at) else at
    at += '/' + film
    ids = [str(x.get('id')) for x in items if isinstance(x, dict)]
    [
        f.add(x, lambda n: n == '__pycache__' or n.startswith('.bench-'))
        for x in (
            wt + '/news/kit/real',
            wt + '/news/kit/render',
            wt + '/news/tools',
            conf,
            root,
            D + '/photos.json',
            at,
        )
    ]
    o = env.get('KIT_OCR') or K.get('ocr')
    if o and os.path.isdir(o):
        f.add(o)
    if sum(x.st_size for x in f.F.values()) > 5e9:
        raise Nope('more than 5 GB of material')
    todo = [
        x
        for x in items
        if isinstance(x, dict)
        and re.fullmatch(r'[a-z0-9-]+', str(x.get('id')))
        and ids.count(str(x['id'])) == 1
        and x.get('kind') in ('clip', 'photo', 'post', 'page')
        and (not names[1:] or x['id'] in names[1:])
    ]
    return f, {
        'film': [film, 'real'],
        'data': D,
        'work': K.get('work') or '/dev/shm/none',
        'out': None,
        'pass': [*(['--data', D] if opt.get('data') else []), *(['--again'] if opt.get('again') else [])],
        'films': [],
        'root': root,
        'items': todo,
        'at': at,
        'tool': wt + '/news/kit/real/import.py',
        'merge': f.real(D + '/photos.json'),
    }


def need_vfx(cwd, argv, env, wt):
    """the same for news/vfx/run.py test | draw <film> <shot> <en|te> [...]: the program with its helpers, everything of this
    film's effects but the finished pieces, its real pieces, and of the story's raw material only what the shots' programs
    name. Which pictures there are and where they lie, the program's own film.py says"""
    if len(argv) < 5 or argv[1] not in ('test', 'draw'):
        raise Nope('no test and no drawing')
    conf = env.get('KIT_CONFIG') or ''
    if not os.path.exists(conf):
        raise Nope(f'there is no workshop {os.path.dirname(conf)} (kit.local.json is missing)')
    name, shot, lang = argv[2:5]
    where, there = settings.where, sys.path[:]
    try:
        films = load('vfx_film', f'{wt}/news/vfx/film.py')
        film = films.Film(name)
        times = films.Times(film, shot, lang)
        stamp = films.stamp(film, shot, times)
    except SystemExit as e:  # its plain words: there is no such shot, the cuts are not frozen ...
        raise Nope(str(e))
    finally:
        sys.path[:] = there
    if os.path.realpath(film.shop) != os.path.realpath(os.path.dirname(conf)):
        raise Nope(f'{name} belongs to the workshop {film.home}')
    rest = [x for x in argv[5:] if not x.startswith('--')]
    if argv[1] == 'draw':
        pictures, folder, notes = list(range(times.n)), f'{film.room}/{shot}-{lang}', {'stamp': stamp}
    else:
        x = rest[0] if rest else 'every:12'
        pictures = (
            list(range(0, times.n, max(1, int(x[6:]))))
            if x.startswith('every:')
            else sorted({min(max(int(y), 0), times.n - 1) for y in x.split(',')})
        )
        folder, notes = f'{film.room}/{shot}-{lang}-test/{stamp}', {}
    f = Files()
    no = ('__pycache__', 'pieces', '.git')
    for x in (f'{wt}/news/vfx', film.vfx):
        f.add(x, lambda n: n in no or n.endswith(('.pyc', '.new', '~')))
    for x in ('film.json', f'{lang}/words.json', f'{lang}/plan.json'):
        f.add(f'{film.folder}/{x}')
    real = f'{film.data}/public/real/{name}'
    for x in (wt + '/news/tools', wt + '/news/config.json', wt + '/news/config.example.json', conf, real, where.FILMS):
        f.add(x, lambda n: n == '__pycache__')
    # the letters: those that setup fetched, and those that every "npm install" brings
    for x in (where.WORK + '/fonts', *glob.glob(wt + '/node_modules/@fontsource/anek-*')):
        f.add(x)
    f.real(wt + '/node_modules')
    text = ''
    for x in films.sources(film, shot):
        with open(x, encoding='utf-8', errors='replace') as g:
            text += g.read()
    for m in glob.glob(f'{where.DAYS}/*/{name}/material'):
        for d in os.listdir(m):
            if d in text:
                for x in glob.glob(f'{glob.escape(m)}/{glob.escape(d)}/*'):
                    if os.path.basename(x) in text:
                        f.add(x)
    if sum(x.st_size for x in f.F.values()) > 5e9:
        raise Nope('more than 5 GB of material')
    return f, {
        'film': [name, lang],
        'shot': [name, shot, lang],
        'data': film.data,
        'work': (rd(conf) or {}).get('work') or where.FAST + '/kit',
        'out': None,
        'pass': [],
        'films': [],
        'tool': wt + '/news/vfx/run.py',
        'pictures': pictures,
        'folder': folder,
        'notes': notes,
        # the finished piece does not go along, so what an older drawing left in its layers is not known over there
        'anew': {
            'with': film.piece(shot, lang) + '.mp4',
            'folders': [film.piece(shot, lang, x) for x in films.LAYERS],
        }
        if argv[1] == 'draw'
        else None,
    }


# ================================================================ here: the hub
class Hub:
    def __init__(self, r):
        self.r, self.v, self.S, self.P, self.K = r, C.vm(), C.vm().S, C.prefix(r), C.key(r['id'])
        self.LK, self.HL, self.PL, self.BL = threading.RLock(), threading.Lock(), threading.Lock(), threading.Lock()
        self.sums, self.new = {}, {}
        self.have, self.packs, self.calls, self.cancel, self.extra, self.bases = (
            {},
            [],
            collections.Counter(),
            [],
            {},
            {},
        )
        self.run, self.on, self.last, self.n, self.stopping = {}, {}, time.time(), 0, False
        self.sent = {}
        self.asked = 0
        self.resting = set()
        self.since = {}
        self.pool, self.net, self.hash = cf.ThreadPoolExecutor(5), cf.ThreadPoolExecutor(16), cf.ThreadPoolExecutor(4)

    def head(self, **k):
        with self.HL, self.LK:
            b = dumps({'t': time.time(), 'packs': self.packs, 'calls': self.calls, 'cancel': self.cancel[-50:], **k})
        with self.HL:
            self.S.put(self.P + 'head', b)

    def remember(self):
        with self.PL:
            with self.LK:
                P = {x[0] for x in self.packs}
                d = {
                    'run': self.r['id'],
                    'have': {h: n for h, n in self.have.items() if n in P},
                    'packs': list(self.packs),
                    'calls': dict(self.calls),
                    'extra': self.extra,
                    'n': self.n,
                }
                b = dumps(d)
            open(KNOWN + '.tmp', 'wb').write(b)
            os.replace(KNOWN + '.tmp', KNOWN)
            open(SUMS + '.tmp', 'wb').write(dumps(dict(self.new)))
            os.replace(SUMS + '.tmp', SUMS)

    # ---- contents
    def digest(self, F):
        """path -> [sha, mode, time in ns]; a file that was seen before (same place, size and time) is not read again"""
        o, todo = {}, []
        for p, q in F.items():
            k = f'{q.st_dev}:{q.st_ino}:{q.st_size}:{q.st_mtime_ns}'
            h = self.sums.get(k) or self.new.get(k)
            if h:
                o[p] = [h, stat.S_IMODE(q.st_mode), q.st_mtime_ns]
            else:
                todo.append((p, q, k))

        def one(x):
            p, q, k = x
            h = C.sha(p)
            t = os.stat(p)
            if (t.st_size, t.st_mtime_ns) != (q.st_size, q.st_mtime_ns):
                q = t
                k = f'{q.st_dev}:{q.st_ino}:{q.st_size}:{q.st_mtime_ns}'
                h = C.sha(p)
            self.new[k] = h
            return p, [h, stat.S_IMODE(q.st_mode), q.st_mtime_ns]

        o.update(self.hash.map(one, todo))
        return o

    def send(self, M, say=lambda t: None):
        """contents that are not over there yet go up in packs -> the names of all packs these files need. Two teams
        with the same new photograph send it once"""
        t = time.time()
        with self.LK:
            miss = {h: p for p, (h, _, _) in M.items() if h not in self.have}
            l, w = [], 0
            for h, p in sorted(miss.items(), key=lambda x: x[1]):
                n = os.path.getsize(p)
                if not l or w + n > PACK:
                    self.n += 1
                    l.append([f'{self.P}p/{self.n}-{os.urandom(4).hex()}', []])
                    w = 0
                l[-1][1].append((h, p))
                w += n
            for name, L in l:
                [self.have.__setitem__(h, name) for h, _ in L]
                self.sent[name] = self.pool.submit(self.one, name, L)
        P = sorted({self.have[h] for h, _, _ in M.values()})
        for n in P:
            if n in self.sent:
                self.sent[n].result()
        if l:
            self.head()
            self.net.submit(self.remember)
            z = sum(os.path.getsize(p) for p in miss.values() if os.path.exists(p)) / 1e6
            if z > 20:
                say(f'{len(miss)} new files, {z:.0f} MB, sent in {time.time() - t:.0f} s\n')
        return P

    def one(self, name, L):
        try:
            b = io.BytesIO()
            with tarfile.open(fileobj=b, mode='w', format=tarfile.GNU_FORMAT) as T:
                for h, p in L:
                    x = open(p, 'rb').read()
                    if sha256(x) != h:
                        raise Changed(p)
                    i = tarfile.TarInfo(h)
                    i.size = len(x)
                    T.addfile(i, io.BytesIO(x))
            self.putbytes(name, crypt(self.K, b.getvalue()))
            with self.LK:
                self.packs.append([name, 'sha', True])
        except BaseException:
            with self.LK:
                [self.have.pop(h) for h, _ in L if self.have.get(h) == name]
            raise

    def putbytes(self, name, b):
        if len(b) <= 8 << 20:
            self.S.put(name, b)
            return
        o = C.Out(self.S, name, 8 << 20)
        o.write(b)
        o.end()

    def base(self, cwd, conf):
        """the programs: what ../farm takes for a drawing, and Python with its packages; made anew only when the kit
        names another package"""
        names = set()
        for a, _, fs in os.walk(cwd + '/news/kit'):
            for n in fs:
                n.endswith(('.ts', '.tsx', '.mjs')) and not n.startswith('.node-') and names.update(
                    re.findall(
                        r'''(?:from|import) ?\(?['"]((?:@[\w.-]+/)?[a-z][\w.-]*)(?:/[^'"]*)?['"]''',
                        open(f'{a}/{n}', errors='replace').read(),
                    )
                )
        k = sha256(dumps([sorted(names), os.path.realpath(cwd + '/node_modules')]))[:16]
        with self.BL:
            if k in self.bases:
                return self.bases[k]
            t = time.time()
            F = load('farm', os.path.dirname(H) + '/farm/farm.py')
            F.WT, F.SHOP, own = cwd, conf, F.kit_env()
            own['KIT_CONFIG'] = conf
            F.kit_env = lambda: own
            T = F.Tree()
            F.programs(T)
            own.update(NEWS_BROWSER=F.kit_says()['browser'], NEWS_PYTHON=PY)
            own.pop('KIT_CONFIG')
            F.shared(T)
            X = C.programs()
            q = Files()
            q.F = {p: os.stat(p) for p in {*[p for p, x in T.files.items() if x == 'P'], *X.files}}
            M = self.digest(q.F)
            self.net.submit(self.remember)
            # they lie in the storage already, from the drawing groups
            for n in (n for n in self.S.list('farm/fixed/') if '/programs-' in n and n.endswith('.json')):
                m = [h for h in json.loads(self.S.get(n))['members']]
                p = n[:-5] + '.tar'
                if any(h not in self.have for h in {x[0] for x in M.values()} & set(m)):
                    self.packs.append([p, 'sha', False])
                    [self.have.setdefault(h, p) for h in m]
            # what lies in the packet of ../cutfarm is what its own list says, not what is here now: when Python or a
            # package had moved since, new files counted as "over there already", and every call failed
            n = C.layer(self.S)
            inside = [p for p in (rd(C.WORK + '/programs.json') or {}).get('files') or X.files if os.path.exists(p)]
            real = {h for h, _, _ in self.digest({p: os.stat(p) for p in inside}).values()}
            with self.LK:
                for h in [h for h, v in self.have.items() if v == n and h not in real]:
                    del self.have[h]
            if any(x[0] not in self.have for x in M.values()):
                if not any(x[0] == n for x in self.packs):
                    self.packs.append([n, 'path', False])
                [self.have.setdefault(h, n) for h in real]
            P = self.send(M)
            name = f'{self.P}b/{k}-{os.urandom(3).hex()}'
            self.putbytes(
                name,
                crypt(
                    self.K,
                    gzip.compress(
                        dumps(
                            {
                                'files': M,
                                'links': {**T.links, **X.links},
                                'made': {**F.MADE, **MADE, C.python_says()['site'][0] + '/sitecustomize.py': POOL},
                                'packs': P,
                            }
                        ),
                        5,
                    ),
                ),
            )
            self.head()
            self.bases[k] = (name, P, {**F.ENV, **own})
            self.net.submit(self.remember)
            print(
                f'{clock()} programs: {len(M)} files, {sum(x.st_size for x in q.F.values()) / 1e6:.0f} MB, listed in {time.time() - t:.0f} s'
            )
            return self.bases[k]

    # ---- one call
    def kit(self, q, say, alive):
        cwd, argv, env = (
            os.path.normpath(q['cwd']),
            q['argv'],
            {k: v for k, v in q.get('env', {}).items() if k.startswith(('KIT_', 'NEWS_'))},
        )
        t0 = time.time()
        wt = os.path.normpath(q.get('wt') or cwd)
        own = {'real': need_real, 'vfx': need_vfx}.get(argv[0] if argv else '')
        find = lambda: own(cwd, argv, env, wt) if own else need(cwd, argv, env)
        was = None
        for n in range(4):
            try:
                f, i = find()
                M = self.digest(f.F)
                if i.get('merge'):
                    was = open(i['merge'], 'rb').read()
                    if sha256(was) != M[i['merge']][0]:
                        raise Changed(i['merge'])
                    was = json.loads(was)
                break
            except (FileNotFoundError, Changed):
                time.sleep(0.3)
        else:
            raise Nope('the files change all the time')
        base, BP, ENV = self.base(wt, env.get('KIT_CONFIG') or '')
        x = self.extra.get(i['work'], {})
        M.update({p: y for p, y in x.get('files', {}).items()})
        L = {**f.L, **x.get('links', {})}
        for n in range(4):
            try:
                P = self.send(M, say)
                break
            except (FileNotFoundError, Changed):
                if was is not None:
                    raise Nope('the material is being changed')
                time.sleep(0.3)
                f, i = find()
                M = {**self.digest(f.F), **x.get('files', {})}
        else:
            raise Nope('the files change all the time')
        up = [
            k
            for k, l in self.on.items()
            if l.get('phase') == 'work' and k not in self.resting and time.time() - l.get('heard', 0) < 40
        ]
        if not up:
            raise Nope('no computer of the bench is ready')
        with self.LK:
            k = min(
                up,
                key=lambda k: (
                    sum(y['k'] == k for y in self.run.values()),
                    sum(y['film'] == i['film'] for y in self.run.values() if y['k'] == k),
                    self.calls[k],
                ),
            )
            c = f'{int(time.time())}-{os.urandom(3).hex()}'
            me = self.run[c] = {'k': k, 'argv': argv, 't': t0, 'cwd': cwd, 'film': i['film']}
        try:
            tries = [0]
            b = crypt(
                self.K,
                gzip.compress(
                    dumps(
                        {
                            'id': c,
                            'cwd': cwd,
                            'argv': argv,
                            'env': {**ENV, **env},
                            'files': M,
                            'links': L,
                            'packs': sorted({*P, *BP}),
                            'base': base,
                            'split': not q.get('whole'),
                            'weight': (rd(FIRST, {}) or {}).get(i['film'][0], 1),
                            **i,
                        }
                    ),
                    4,
                ),
            )
            with self.LK:
                n = self.calls[k]
                self.putbytes(f'{self.P}c/{k}/{n}', b)
                self.calls[k] += 1
            self.head()
            t1 = time.time()
            n = 0
            end = None
            while not end:
                # it was not taken (its program was just being changed): another computer
                if (
                    not n
                    and not tries[0]
                    and time.time() - t1 > 25
                    and (l := self.on.get(k) or {}).get('now', 0) > t1 + 12
                    and c not in l.get('doing', {})
                ):
                    tries[0] = 1
                    o = [x for x, y in self.on.items() if x != k and y.get('phase') == 'work' and x not in self.resting]
                    if not o:
                        raise Nope(f'computer {k} did not take it')
                    print(f'{clock()} computer {k} did not take {" ".join(argv)[:60]}: computer {o[0]}')
                    with self.LK:
                        k = me['k'] = o[0]
                        self.putbytes(f'{self.P}c/{k}/{self.calls[k]}', b)
                        self.calls[k] += 1
                    self.head()
                try:
                    d = json.loads(crypt(self.K, self.S.call('GET', f'{self.P}o/{c}/{n}', tries=2)[0], back=True))
                    n += 1
                    if d['text']:
                        say(d['text'])
                    end = d.get('end')
                except urllib.error.HTTPError as e:
                    if e.code != 404:
                        raise Nope(f'the storage: {e.code}')
                    time.sleep(0.45)
                except OSError:
                    time.sleep(1)
                if not alive():
                    self.cancel.append(c)
                    self.head()
                    raise Nope('nobody waits for it any more')
                l = self.on.get(k) or {}
                if not end and (k not in self.on or time.time() - l.get('heard', 0) > 60):
                    raise Nope(f'computer {k} does not answer')
            if 'no' in end:
                raise Nope('over there: ' + end['no'])
            t2 = time.time()
            self.back(end, i, argv, t0, was)
            me['code'] = end['code']
            T = end['times']
            print(
                f'{clock()} {argv[0]} {" ".join(i["film"])} {" ".join(argv[3:])[:60]}: {end["code"]}, {time.time() - t0:.0f} s here (before {t1 - t0:.1f}, after {time.time() - t2:.1f}), over there on {k}: {T}, {end["parts"]} parts, {len(end["files"])} files back'
            )
            return end['code']
        finally:
            self.run.pop(c, None)
            self.last = time.time()

    def back(self, e, i, argv, t0, was=None):
        """what the call wrote -> the same places here; bundles of the browser program are only remembered for the
        next call"""
        W = i['work'] + '/'
        far = lambda p: p.startswith(W + 'site-')
        here = {p: x for p, x in e['files'].items() if not far(p)}
        got = {}
        if e['pack']:
            if here:
                b = crypt(self.K, self.big(e['pack']), back=True)
                with tarfile.open(fileobj=io.BytesIO(b)) as t:
                    got = {m.name: t.extractfile(m).read() for m in t}
            with self.LK:
                self.packs.append([e['pack'], 'sha', True])
                [self.have.setdefault(x[0], e['pack']) for x in e['files'].values()]
        drawn = {
            os.path.dirname(p)
            for p in here
            if i['out'] and p.startswith(i['out'] + '/') or argv[0] in ('stills', 'captions') and '/out/' in p
        }
        for d in drawn:  # the kit empties the folder of its stills first
            if os.path.isdir(d) and d not in ('/', '/tmp', '/dev/shm'):
                [
                    os.remove(f'{d}/{n}')
                    for n in os.listdir(d)
                    if f'{d}/{n}' not in here and re.fullmatch(r'(f\d+.*|sheet.*)\.jpg|measured\.json', n)
                ]
        # only there something may be taken away
        own = [f'{i["data"]}/{x}/' for x in i['films']] + [W] + ([i['at'] + '/'] if i.get('at') else [])
        mine = lambda p: any(p.startswith(x) for x in own)
        for d in e.get('fresh', []):
            if mine(d + '/') and os.path.isdir(d) and not os.path.islink(d):
                [os.remove(f'{d}/{n}') for n in os.listdir(d) if os.path.isfile(f'{d}/{n}') and f'{d}/{n}' not in here]
        new = i.get('anew')
        if new and new['with'] in here:  # a piece drawn again: a picture of a layer that is empty now would stay
            for d in new['folders']:
                for q in glob.glob(glob.escape(d) + '/*'):
                    if q not in here and os.path.isfile(q):
                        os.remove(q)
        for p, (h, mode, ns, n) in sorted(here.items(), key=lambda x: x[0] == i.get('merge')):
            if sha256(got[h]) != h:
                raise Nope('a file came back damaged')
            if p == i.get('merge'):
                self.merge(p, was, json.loads(got[h]))
                continue
            if os.path.isfile(p) and not os.path.islink(p) and os.path.dirname(p) not in drawn:
                t = os.stat(p)
                if t.st_size == n and self.digest({p: t})[p][0] == h:
                    continue  # it is there already
                # somebody here has written it since the call began: theirs is newer
                if t.st_mtime > t0 + 0.5:
                    continue
            d = os.path.dirname(p)
            os.makedirs(d, exist_ok=True)
            q = f'{d}/.{os.path.basename(p)}.bench'
            if os.path.islink(p):
                os.remove(p)
            with open(q, 'wb') as f:
                f.write(got[h])
            os.chmod(q, mode)
            os.utime(q, ns=(ns, ns))
            os.replace(q, p)
            t = os.stat(p)
            self.new[f'{t.st_dev}:{t.st_ino}:{t.st_size}:{t.st_mtime_ns}'] = h
        for p, t in e['links'].items():
            if far(p) or os.path.islink(p) and os.readlink(p) == t:
                continue
            os.makedirs(os.path.dirname(p), exist_ok=True)
            if os.path.islink(p):
                os.remove(p)
            if not os.path.lexists(p):
                os.symlink(t, p)
        for p in e['gone']:  # only inside the film and the kit's work folder
            if mine(p):
                (
                    shutil.rmtree
                    if os.path.isdir(p) and not os.path.islink(p)
                    else lambda x: os.path.lexists(x) and os.remove(x)
                )(p)
        sites = {p for p in [*e['files'], *e['links']] if far(p)}
        if sites:
            with self.LK:
                x = self.extra.setdefault(i['work'], {'files': {}, 'links': {}, 'sites': []})
                x['files'].update({p: y[:3] for p, y in e['files'].items() if far(p)})
                x['links'].update({p: t for p, t in e['links'].items() if far(p)})
                [
                    x['sites'].remove(n) or x['sites'].append(n) if n in x['sites'] else x['sites'].append(n)
                    for n in sorted({p[len(W) :].split('/')[0] for p in sites})
                ]
                for n in x['sites'][:-4]:
                    [x[k].pop(p) for k in ('files', 'links') for p in list(x[k]) if p.startswith(W + n + '/')]
                x['sites'] = x['sites'][-4:]
        self.net.submit(self.remember)

    def merge(self, p, was, new):
        """photos.json belongs to all teams: only what this call has changed in it goes into the file as it is now"""
        now = json.load(open(p, encoding='utf8'))
        gone = object()
        for k in {*was, *new}:
            a, b = was.get(k, {}), new.get(k, {})
            if a == b:
                continue
            if not all(isinstance(x, dict) for x in (a, b, now.get(k, {}))):
                now[k] = b
                continue
            c = now.setdefault(k, {})
            for x in [*a, *(y for y in b if y not in a)]:
                if b.get(x, gone) is gone:
                    c.pop(x, None)
                elif x not in a or a[x] != b[x]:
                    c[x] = b[x]
        t = json.dumps(now, ensure_ascii=False, indent=1) + '\n'
        if open(p, encoding='utf8').read() != t:
            q = f'{p}.{os.getpid()}'
            open(q, 'w', encoding='utf8').write(t)
            os.replace(q, p)

    def big(self, name):
        i = self.S.list(name)[name]
        n = i['size']
        one = lambda a: self.S.call('GET', name, head={'x-ms-range': f'bytes={a}-{min(a + (8 << 20), n) - 1}'})[0]
        return b''.join(self.net.map(one, range(0, n, 8 << 20))) if n > 8 << 20 else self.S.get(name)

    # ---- the socket
    def serve(self):
        if os.path.exists(SOCK):
            os.remove(SOCK)
        l = socket.socket(socket.AF_UNIX)
        l.bind(SOCK)
        os.chmod(SOCK, 0o600)
        l.listen(64)
        while True:
            c, _ = l.accept()
            threading.Thread(target=self.client, args=(c,), daemon=True).start()

    def client(self, c):
        L = threading.Lock()
        gone = [False]
        over = [False]

        def tell(**d):
            with L:
                try:
                    c.sendall(dumps(d) + b'\n')
                except OSError:
                    gone[0] = True

        def beat():
            while not over[0] and not gone[0]:
                tell(k=1)
                time.sleep(3)

        try:
            q = {}
            q = json.loads(c.makefile('rb').readline() or b'{}')
            if q.get('do') == 'state':
                tell(
                    state={
                        'computers': {
                            k: {x: l.get(x) for x in ('size', 'region', 'phase', 'doing', 'heard', 'log')}
                            for k, l in self.on.items()
                        },
                        'run': [{**x, 't': round(time.time() - x['t'])} for x in self.run.values()],
                        'asked': self.asked,
                        'want': self.r.get('want', self.r['first']),
                        'end': self.r['end'],
                        'idle': round(time.time() - self.last),
                        'dollars': self.dollars(),
                        'an_hour': round(sum(C.rate(m) for m in self.r['machines'] if not m.get('gone')), 2),
                    }
                )
                return
            if q.get('do') == 'grow':
                with C.BK:
                    self.r['want'] = max(1, int(q['cores']) // 8)
                    self.r['end'] = max(self.r['end'], time.time() + float(q['hours']) * 3600)
                    self.r['minutes'] = math.ceil((self.r['end'] - time.time()) / 60)
                    C.state(run=self.r)
                n = math.ceil((int(q['cores']) - sum(m['cores'] for m in self.r['machines'] if not m.get('gone'))) / 8)
                if n > 0:
                    self.more(n)
                tell(end=0)
                return
            if q.get('do') == 'rest':  # this computer gets no new call until "work"
                self.resting.add(q['k'])
                while any(y['k'] == q['k'] for y in self.run.values()):
                    time.sleep(0.5)
                self.since[q['k']] = time.time()
                tell(end=0)
                return
            if q.get('do') == 'work':  # its new program has to be there first
                end = time.time() + 240
                while time.time() < end and not (
                    (l := self.on.get(q['k']) or {}).get('t0', 0) > self.since.get(q['k'], 0)
                    and l.get('phase') == 'work'
                ):
                    time.sleep(1)
                self.resting.discard(q['k'])
                tell(end=0 if time.time() < end else 1)
                return
            if q.get('do') == 'pause':
                # new calls wait (kitr tries again) until the next hub is there; the running ones end first
                if os.path.exists(SOCK):
                    os.remove(SOCK)
                while self.asked:
                    time.sleep(0.5)
                self.remember()
                tell(end=0)
                return
            if q.get('do') != 'kit':
                return
            if self.stopping:
                raise Nope('the bench is being closed')
            self.asked += 1
            print(f'{clock()} asked: {" ".join(q["argv"])[:110]}')
            threading.Thread(target=beat, daemon=True).start()
            tell(end=self.kit(q, lambda t: tell(t=t), lambda: not gone[0]))
        except Nope as e:
            tell(no=str(e))
            if not (str(e).endswith('stays on this computer')):
                print(f'{clock()} not done: {e} ({" ".join(q.get("argv", []))[:80]})')
        except Exception as e:
            print(traceback.format_exc()[-1500:])
            tell(no='the hub: ' + repr(e)[:200])
        finally:
            self.asked -= q.get('do') == 'kit' and not self.stopping
            over[0] = True
            c.close()

    def dollars(self):
        return round(
            sum(
                (m['sec'] if m.get('gone') else time.time() - m.get('t', self.r['t'])) / 3600 * C.rate(m)
                for m in self.r['machines']
            )
            + C.data(self.r),
            2,
        )

    # ---- the computers
    def follow(self):
        """until the hours are over or nothing was asked for IDLE seconds; a computer that is lost is replaced"""
        ms = self.r['machines']
        beat = 0
        said = {}
        while True:
            time.sleep(2)
            now = time.time()
            try:
                V = C.lives(self.r)
                self.bad = 0
            except Exception as e:
                self.bad = getattr(self, 'bad', 0) + 1
                print('storage:', repr(e)[:150])
                if self.bad > 60:
                    return 'the storage does not answer'
                continue
            for m in [m for m in ms if not m.get('gone')]:
                k = str(m['k'])
                l = V.get(k)
                o = self.on.get(k)
                t = m.get('t', self.r['t'])
                dead = ''
                if l:
                    if not o or l['now'] != o['now']:
                        self.on[k] = {**l, 'heard': now, 'region': m['region']}
                    if not o:
                        print(
                            f'{clock()} computer {k} ({m["size"]}, {m["region"]}) has a network, {now - t:.0f} s after its order'
                        )
                    for x in l['log']:
                        if not (x in said.setdefault(k, set()) or said[k].add(x)):
                            print(f'  computer {k}: {x[:500]}')
                    if l['over']:
                        dead = 'has ended'
                    elif now - self.on[k]['heard'] > 90:
                        dead = 'does not answer'
                elif m.get('none'):
                    dead = 'could not be ordered'
                elif now - m.get('looked', t) > 15:
                    m['looked'] = now
                    d = C.deployment(m)
                    if d in ('Failed', 'Canceled'):
                        m['why'] = C.noroom(m)
                        m['none'] = True
                        dead = 'did not start: ' + m['why']
                    elif now - t > 900:
                        dead = 'gives no sign'
                    elif now - t > 240 and not self.on and not m.get('spare'):
                        m['spare'] = True
                        print(f'{clock()} computer {k} has no network yet: one more in another region')
                        self.more(1, {m['region']})
                if dead:
                    print(f'{clock()} computer {k} {dead}')
                    self.on.pop(k, None)
                    C.drop_all(self.r, V, [m])
                    if (
                        self.r['end'] - now > 1800
                        and len(ms) < self.r['first'] + 9
                        and len([x for x in ms if not x.get('gone')]) < self.r.get('want', self.r['first'])
                    ):
                        self.more(1, {m['region']} if m.get('none') else set())
            if x := self.spare():
                print(f'{clock()} computer {x["k"]} ({x["size"]}, {x["region"]}) is one too many: it goes')
                self.on.pop(str(x['k']), None)
                C.drop_all(self.r, V, [x])
            if not [m for m in ms if not m.get('gone')]:
                return 'no computer is left'
            if now - beat > 12:
                beat = now
                C.tried('head', self.head)
            if now > self.r['end']:
                return 'its hours are over'
            if self.run or self.asked:
                self.last = now
            if now - self.last > IDLE:
                return f'nobody has asked for anything for {IDLE / 60:.0f} minutes'

    def spare(self):
        """a computer that came late has got a second one beside it, and both would be paid for until the end. As soon as
        enough of them have a network and nobody is working, one goes: first one that still has no network, then the one
        farthest from your storage"""
        here = [m for m in self.r['machines'] if not m.get('gone')]
        want = self.r.get('want', self.r['first'])
        up = [m for m in here if str(m['k']) in self.on]
        if self.run or self.asked or len(here) <= want or len(up) < want:
            return None
        far = lambda m: REGIONS.index(m['region']) if m['region'] in REGIONS else 9
        return next((m for m in here if m not in up), None) or max(up, key=far)

    def more(self, n, away=()):
        o = choose(8 * n, None, self.r['machines'], away)
        new = [
            {
                'k': len(self.r['machines']) + i,
                'name': f'{C.NAME}{self.r["id"]}-{len(self.r["machines"]) + i}',
                'asked': False,
                't': time.time(),
                **x,
            }
            for i, x in enumerate(o)
        ]
        if not new:
            print('no other computer is free')
            return
        c, why = C.reserve({**self.r, 'minutes': max(10, int((self.r['end'] - time.time()) / 60))}, new, False)
        if why:
            print('REFUSED: ' + why)
            return
        with C.BK:
            self.r['machines'] += new
            C.state(run=self.r)
        for m in new:
            C.ask(self.r, m)


class Changed(Exception):
    pass


def choose(cores, region=None, have=(), away=()):
    """computers of 8 cores, by Azure's own limits: all in one region, so that the other two stay whole for the
    drawing groups"""
    o = []
    R = (
        [region]
        if region
        else sorted(
            REGIONS,
            key=lambda g: (g in away, not any(m['region'] == g and not m.get('gone') for m in have), REGIONS.index(g)),
        )
    )
    for g in R:
        U = {
            x['name']['value'].lower(): float(x['limit']) - float(x['currentValue'])
            for x in C.arm(
                'GET', f'/subscriptions/{C.vm().sub()}/providers/Microsoft.Compute/locations/{g}/usages', C.VER[0]
            )['value']
        }
        left = U['cores'] - (
            32 if (rd(f'{C.AZURE}/{C.FARMS.get(g)}/state.json') or {}).get('run') and U['cores'] > 10 else 0
        )
        for z, f in SIZES:
            if (
                cores > 0
                and left >= 8
                and U.get(f.lower(), 0) >= 8
                and not (region is None and len(o) == 2 and o[0]['region'] == g and cores > 0 and z == SIZES[2][0])
            ):
                o.append({'region': g, 'size': z, 'cores': 8})
                left -= 8
                cores -= 8
    return o


def small(b):
    """a program without its comments and explanations: Azure takes only 64 KB at the start of a computer"""
    t = ast.parse(b)
    for x in ast.walk(t):
        if (
            isinstance(x, (ast.FunctionDef, ast.ClassDef, ast.Module))
            and x.body
            and isinstance(x.body[0], ast.Expr)
            and isinstance(x.body[0].value, ast.Constant)
            and isinstance(x.body[0].value.value, str)
        ):
            x.body[0].value.value = ''
    return ast.unparse(t).encode()


def code():
    """this program and cutfarm.py as they go to a rented computer"""
    o = io.BytesIO()
    with tarfile.open(fileobj=o, mode='w:xz') as t:
        for p, b in (('opt/gpagent/bench.py', small(CODE)), ('opt/gpagent/cutfarm.py', small(CUTCODE))):
            i = tarfile.TarInfo(p)
            i.size = len(b)
            i.mode = 0o644
            t.addfile(i, io.BytesIO(b))
    return o.getvalue()


def renew(which=()):
    """the running computers get this program as it is now (Azure's run command), one after the other, each when it
    has nothing to do; the hub gives them no calls meanwhile"""
    r = C.state().get('run') or sys.exit('the bench is not up')
    K, v = C.key(r['id']), C.vm()
    v.S.put(C.prefix(r) + 'code', crypt(K, code()))
    script = 'systemctl stop bench.service; python3 -c "import sys, io, tarfile; sys.path.insert(0, \'/opt/gpagent\'); import bench as b; m = b.Bench(); tarfile.open(fileobj=io.BytesIO(b.crypt(m.C[\'key\'], m.S.get(m.P + \'code\'), back=True))).extractall(\'/\')"; rm -rf /b /dev/shm/b; systemctl start bench.service; sleep 2; systemctl is-active bench.service'
    for m in [m for m in r['machines'] if not m.get('gone') and (not which or str(m['k']) in which)]:
        k = str(m['k'])
        a = ask({'do': 'rest', 'k': k}, write, 900)
        if not a or a.get('end') != 0:
            print(f'computer {k}: {a}')
            continue
        x = v.az(
            'vm',
            'run-command',
            'invoke',
            '-g',
            C.RG,
            '-n',
            m['name'],
            '--command-id',
            'RunShellScript',
            '--scripts',
            script,
        )
        print(
            f'{clock()} computer {k}: '
            + ' '.join(str(y.get('message', '')) for y in x.get('value', []))[-200:].replace('\n', ' ')
        )
        a = ask({'do': 'work', 'k': k}, write, 300)
        print(
            f'{clock()} computer {k} '
            + ('works with the new program' if a and a.get('end') == 0 else f'did not come back: {a}')
        )


def cloudinit(conf):
    """as in cutfarm.py, with this program beside it"""
    F = {
        '/opt/gpagent/bench.py': small(CODE),
        '/opt/gpagent/cutfarm.py': small(CUTCODE),
        '/opt/gpagent/config.json': json.dumps(conf).encode(),
        **{f'/opt/gpagent/{n}': open(f'{os.path.dirname(H)}/vm/{n}', 'rb').read() for n in ('agent.py', 'watchdog.py')},
    }
    unit = (
        lambda what, cmd, more='': f'[Unit]\nDescription={what}\n[Service]\nEnvironment=HOME=/root\nEnvironment=PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\nLimitNOFILE=65536\nExecStart=/usr/bin/python3 /opt/gpagent/{cmd}\n{more}'.encode()
    )
    F['/etc/systemd/system/gpwatch.service'] = unit(
        'switches the machine off', 'watchdog.py', 'Restart=always\nRestartSec=5\n'
    )
    F['/etc/systemd/system/bench.service'] = unit('runs drawing commands', 'bench.py machine', 'Restart=no\n')
    o = io.BytesIO()
    with tarfile.open(fileobj=o, mode='w:xz') as t:
        for p, b in F.items():
            i = tarfile.TarInfo(p[1:])
            i.size = len(b)
            i.mode = 0o600 if p.endswith('config.json') else 0o644
            t.addfile(i, io.BytesIO(b))
    y = (
        '#cloud-config\npackage_update: false\npackage_upgrade: false\nbootcmd:\n'
        + ''.join(
            '- ' + json.dumps(x) + '\n'
            for x in (
                [
                    'python3',
                    '-c',
                    f"import base64, io, tarfile; tarfile.open(fileobj=io.BytesIO(base64.b64decode('{base64.b64encode(o.getvalue()).decode()}'))).extractall('/')",
                ],
                ['systemctl', 'daemon-reload'],
                ['systemctl', 'start', '--no-block', 'gpwatch.service', 'bench.service'],
            )
        )
        + 'runcmd:\n- [systemctl, stop, unattended-upgrades.service, apt-daily.timer, apt-daily-upgrade.timer]\n'
    )
    b = base64.b64encode(y.encode()).decode()
    assert len(b) < 87380, f'cloud-init is too large for Azure: {len(b)}'
    return b


C.cloudinit = cloudinit


def hub(opt):
    """the program behind the bench, for its whole life"""
    if n := C.hold():
        sys.exit(f'the bench is up already (pid {n})')
    # it needs little of this computer, but everybody waits for it
    C.tried('priority', lambda: open('/proc/self/autogroup', 'w').write('-10'))
    v = C.vm()
    [threading.Thread(target=lambda f=f: C.tried('sign-in', f), daemon=True).start() for f in (C.token, v.token)]
    r = C.state().get('run')
    old = r and r.get('ready') and not r.get('why') and r['end'] > time.time() + 600
    if r and not old:
        print('a bench from before is cleared away first')
        if r.get('ready'):
            C.finish(r, r.get('why') or 'its time is over')
        else:
            C.never(r)
            C.undo(r)
        C.ears()
        r = None
    if not r:
        hours = float(opt.get('hours', 3))
        mins = int(hours * 60)
        if not 0.3 <= hours <= 12:
            sys.exit('between half an hour and 12 hours')
        o = choose(int(opt.get('cores', 8)), opt.get('region'))
        if not o:
            sys.exit('no computer may be started now: the cores are in use')
        left = [x for x in C.resources() if x.startswith(C.NAME)] + sorted(
            {n.split('/')[2] for n in v.S.list(C.PRE + 'run/')}
        )
        if left:
            sys.exit('there is a rest of another bench: ' + ', '.join(left) + '. bench.py down clears it away')
        i = int(time.time())
        r = {
            'id': i,
            't': time.time(),
            'minutes': mins,
            'end': 0,
            'client': (v.base(o[0]['region']) or {}).get('client') or sys.exit('first, once and free: vm.py prep'),
            'pieces': [],
            'here': [],
            'sent': True,
            'first': len(o),
            'machines': [{'k': k, 'name': f'{C.NAME}{i}-{k}', 'asked': False, **m} for k, m in enumerate(o)],
        }
        C.key(i, True)
        C.keep(r)
        try:
            r['second'] = C.outside()
            c, why = C.reserve(r, r['machines'])
            if why:
                sys.exit('REFUSED: ' + why)
        except BaseException:
            C.deaf()
            C.tried('the book', C.never, r)
            C.undo(r)
            raise
        r.update(t=time.time(), end=time.time() + mins * 60, ready=True)
        C.keep(r)
        print(
            f'{clock()} {len(o)} computers: '
            + ', '.join(f'{m["size"]} in {m["region"]}' for m in o)
            + f'; {sum(map(C.rate, o)):.2f} dollars an hour, {c:.2f} reserved for {hours:g} hours'
        )
    r.setdefault('want', len([m for m in r['machines'] if not m.get('gone')]))
    C.keep(r)
    s = Hub(r)
    for f in [f'{settings.STATE}/{g}/sums.json' for g in settings.FARMS]:
        C.tried('sums', lambda: s.sums.update(rd(f, {})))
    C.tried('sums', lambda: s.new.update(rd(SUMS, {})))
    if old and (k := rd(KNOWN, {})).get('run') == r['id']:
        # not the bases: the list of the programs is made anew, so that a repair of it needs only "restart"
        s.have, s.packs, s.extra, s.n = k['have'], k['packs'], k['extra'], k['n'] + 1000
        s.calls.update(json.loads(s.S.get(s.P + 'head'))['calls'])
        print(f'{clock()} the bench goes on')
    why = 'stopped'

    def warm():
        """the programs first; then the bench is open, and what the films of a workshop need goes over there between
        the calls"""
        t = time.time()
        w = opt.get('warm') or next(
            (
                os.path.basename(os.path.dirname(x))
                for x in sorted(glob.glob(settings.where.WORK + '/*/kit.local.json'))
            ),
            None,
        )
        conf = f'{settings.where.shop(w)}/kit.local.json' if w else ''
        try:
            if w:
                s.base(ROOT, conf)
        except Exception:
            print('the programs: ' + traceback.format_exc()[-800:])
        while not any(l.get('phase') == 'work' for l in list(s.on.values())):
            if s.stopping:
                return
            time.sleep(1)
        if os.path.lexists(ROOM + '/kitr'):
            os.remove(ROOM + '/kitr')
        os.symlink(H + '/kitr', ROOM + '/kitr')
        open(READY + '.tmp', 'w').write(
            f'In place of "node news/kit/kit.mjs": {H}/kitr <workshop> check|stills|host|plan|captions <film> <language> ..., or vfx test|draw <film> <shot> <language> ...   (same arguments, same output, the files come back to their places)\nWhen the bench is not up or cannot do it, one line says so and the command runs here as before. State: python3 {SELF} state\n'
        )
        os.replace(READY + '.tmp', READY)
        print(f'{clock()} READY: kitr works on the bench')
        if not w:
            return
        try:
            D = os.path.join(os.path.dirname(conf), rd(conf)['data'])
            films = [
                (x, l)
                for x in os.listdir(D)
                for l in settings.where.LANGUAGES
                if os.path.exists(f'{D}/{x}/{l}/plan.json')
            ]
            films.sort(key=lambda x: (-(rd(FIRST, {}) or {}).get(x[0], 1), x))
            for x, l in films:
                while s.run or s.asked:
                    time.sleep(1)
                C.tried(
                    f'{x} {l}',
                    lambda: s.send(
                        s.digest(need(ROOT, ['plan', x, l], {'KIT_CONFIG': conf})[0].F),
                        lambda t: print(f'{clock()} {x} {l}: {t.strip()}'),
                    ),
                )
            print(f'{clock()} everything of {w} is there after {time.time() - t:.0f} s')
        except Exception:
            print('warming up: ' + traceback.format_exc()[-800:])

    try:
        s.head()
        threading.Thread(target=s.serve, daemon=True).start()
        threading.Thread(target=warm, daemon=True).start()
        with cf.ThreadPoolExecutor(4) as e:
            list(
                e.map(lambda m: C.ask(r, m), [m for m in r['machines'] if m['asked'] is not True and not m.get('gone')])
            )
        why = s.follow()
    except (KeyboardInterrupt, SystemExit):
        why = 'asked to stop'
    except Exception as e:
        why = 'the hub failed: ' + repr(e)[:300]
        print(traceback.format_exc()[-1500:])
    finally:
        s.stopping = True
        [os.remove(x) for x in (READY, SOCK) if os.path.exists(x)]
        C.deaf()
        C.tried('head', lambda: s.head(stop=True))
        code = C.finish(r, why)
        if os.path.exists(KNOWN):
            os.remove(KNOWN)
        if os.path.exists(READY):
            os.remove(READY)
    return code


# ================================================================ here: the commands
def ask(q, text, wait=25):
    """one question to the hub -> its answer; None: it is not there"""
    try:
        c = socket.socket(socket.AF_UNIX)
        c.settimeout(4)
        c.connect(SOCK)
        c.sendall(dumps(q) + b'\n')
        c.settimeout(wait)
    except OSError:
        return None
    b = b''
    while True:
        try:
            x = c.recv(1 << 16)
        except OSError:
            return {'no': 'the hub does not answer any more'}
        if not x:
            return {'no': 'the hub has gone'}
        b += x
        while b'\n' in b:
            l, b = b.split(b'\n', 1)
            d = json.loads(l)
            if 't' in d:
                text(d['t'])
            elif 'k' not in d:
                return d


def write(t):
    try:
        sys.stdout.write(t)
        sys.stdout.flush()
    except OSError:
        os._exit(1)


def up(opt, go=True):
    a = ask({'do': 'state'}, write)
    if a:
        if 'cores' in opt or 'hours' in opt:
            return bigger(a.get('state') or sys.exit(f'the hub does not answer: {a}'), opt, go)
        return show()
    os.makedirs(ROOM, exist_ok=True)
    a = [x for k, v in opt.items() for x in ('--' + k, str(v))]
    at = os.path.getsize(LOG) if os.path.exists(LOG) else 0
    with open(LOG, 'a') as f:
        p = subprocess.Popen(
            [sys.executable, SELF, 'hub', *a],
            cwd='/',
            stdin=subprocess.DEVNULL,
            stdout=f,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )
    end = time.time() + 1000
    with open(LOG) as f:
        f.seek(at)
        while time.time() < end:
            l = f.readline()
            if l:
                print(l.rstrip())
            if l and 'READY' in l:
                return 0
            if not l:
                if p.poll() is not None:
                    return p.returncode or 1
                time.sleep(0.5)
    print(f'not ready yet; it goes on by itself, see {LOG}')
    return 1


def lately(minutes=30):
    """command -> seconds of its calls in the last minutes, from asking to the last file, as the hub's log has them"""
    o = {}
    now = time.time() % 86400
    try:
        with open(LOG, errors='replace') as f:
            f.seek(max(0, os.path.getsize(LOG) - (1 << 20)))
            l = f.read().split('\n')
    except OSError:
        return o
    for m in (
        re.match(r'(\d\d):(\d\d):(\d\d) (check|stills|host|real|plan|captions|vfx) .*?: -?\d+, (\d+) s here', x)
        for x in l
    ):
        if m and (now - int(m[1]) * 3600 - int(m[2]) * 60 - int(m[3])) % 86400 <= minutes * 60:
            o.setdefault(m[4], []).append(int(m[5]))
    return dict(sorted(o.items()))


def bigger(now, opt, go):
    """a bench that runs gets more hours, then more computers. Without go it only says what that would cost"""
    code = longer(number(opt['hours']), go) if 'hours' in opt else 0
    if code or 'cores' not in opt:
        return code
    end = max(now['end'], time.time() + number(opt.get('hours', 0)) * 3600)
    here = [m for m in C.state()['run']['machines'] if not m.get('gone')]
    n = max(0, math.ceil((int(opt['cores']) - sum(m['cores'] for m in here)) / 8))
    c = n * max(C.rate({'size': z, 'cores': 8}) for z, _ in SIZES) * max(0, end - time.time()) / 3600
    if n:
        print(f'{n} more computers until {clock(end)} UTC: at most {c:.2f} dollars')
        if not go:
            print('NOTHING WAS CHANGED. The same call with --go does it')
            return 0
        # the hub writes them into the book and asks the limit once more, under the lock; here it is only said early
        if why := C.vm().guard().check(c):
            sys.exit('REFUSED: ' + why)
    if go:
        a = ask({'do': 'grow', 'cores': int(opt['cores']), 'hours': 0}, write, 120)
        if not (a and a.get('end') == 0):
            sys.exit(f'the hub does not answer: {a}')
    return show()


def number(x):
    """hours as a person gives them"""
    x = float(x)
    if not 0 <= x <= 24:
        sys.exit('between 0 and 24 hours')
    return x


def behind(rows, r, end):
    """the lines of the money book that end too early for a bench that runs until `end` -> [(line, minutes, limit)]"""
    ms = {m['name']: m for m in r['machines'] if not m.get('gone')}
    out = []
    for x in rows:
        data = x.get('job') == f'{C.NAME}{r["id"]}-data'
        if x.get('done') or not (data or x.get('job') in ms) or x['t'] + x['minutes'] * 60 >= end - 60:
            continue
        minutes = math.ceil((end - x['t']) / 60)
        out.append((x, minutes, x['limit'] if data else round((minutes + C.GRACE) / 60 * C.rate(ms[x['job']]), 3)))
    return out


def longer(hours=None, go=False):
    """the bench ends in so many hours from now (without a number: only what is behind is brought up to the bench's
    end): its line in the money book, the hub, every computer's own time limit. In this order: when the limit of the day
    refuses the added hours, or the book cannot be written, nothing has been changed yet"""
    r = C.state().get('run') or sys.exit('the bench is not up')
    v = C.vm()
    g = v.guard()
    end = max(r['end'], time.time() + number(hours) * 3600) if hours else r['end']
    ms = [m for m in r['machines'] if not m.get('gone')]
    price = lambda rows: sum(limit - x['limit'] for x, _, limit in behind(rows, r, end))
    c = price(rd(v.MONEY + '/ledger.json', []))
    print(f'the bench would end at {clock(end)} UTC, now at {clock(r["end"])}: at most {c:.2f} dollars more')
    if not go:
        print('NOTHING WAS CHANGED. The same call with --go does it')
        return 0
    with g.locked():
        b = g.books()
        b.sync(True)
        c = price(rd(v.MONEY + '/ledger.json', []))
        if c > 0 and (why := g.check(c)):
            sys.exit('REFUSED: ' + why)

        def fn(d):
            for x, minutes, limit in behind(d, r, end):
                x.update(
                    minutes=minutes,
                    limit=limit,
                    fixed='the bench runs longer, ' + time.strftime('%F %H:%M', time.gmtime()),
                )

        v.ledger(fn)
        b.sync()
    if hours:
        a = ask({'do': 'grow', 'cores': 8 * r.get('want', len(ms)), 'hours': (end - time.time()) / 3600}, write, 60)
        if not (a and a.get('end') == 0):
            sys.exit(f'the hub does not answer: {a}. The added hours stay reserved until "bench.py down"')

    def one(m):
        script = f'python3 -c "import json, time; p = \'/opt/gpagent/config.json\'; c = json.load(open(p)); c[\'end\'] = {end}; c[\'minutes\'] = int(({end} - time.time()) / 60) + 1; json.dump(c, open(p, \'w\'))"; systemctl restart gpwatch.service; sleep 1; journalctl -u gpwatch.service --no-pager -n 1 -o cat'
        x = v.az(
            'vm',
            'run-command',
            'invoke',
            '-g',
            C.RG,
            '-n',
            m['name'],
            '--command-id',
            'RunShellScript',
            '--scripts',
            script,
        )
        print(
            f'{clock()} computer {m["k"]}: '
            + ' '.join(str(y.get('message', '')) for y in x.get('value', []))[-160:].replace('\n', ' ')
        )

    with cf.ThreadPoolExecutor(4) as e:
        list(e.map(one, ms))
    print(f'the bench ends at {clock(end)} UTC')
    return 0


def show():
    a = ask({'do': 'state'}, write)
    if not a or 'state' not in a:
        r = C.state().get('run')
        print(
            'the bench is not up'
            if not r
            else 'THE HUB IS GONE BUT COMPUTERS MAY RUN: "bench.py up" goes on with them, "bench.py down" ends them'
        )
        return 0 if not r else 1
    a = a['state']
    for k, l in a['computers'].items():
        print(
            f'computer {k}: {l["size"]} in {l["region"]}, {l["phase"]}, last word {time.time() - l["heard"]:.0f} s ago; at work: '
            + ('; '.join(l['doing'].values()) or 'nothing')
        )
    for x in a['run']:
        print(f'  {" ".join(x["argv"])[:100]} (since {x["t"]} s, computer {x["k"]})')
    print(
        f'calls: {len(a["run"])} on the computers, {max(0, a.get("asked", 0) - len(a["run"]))} waiting'
        + (
            f'; mean of the last 30 minutes: '
            + ', '.join(f'{k} {sum(l) / len(l):.0f} s ({len(l)})' for k, l in lately().items())
            if lately()
            else ''
        )
    )
    print(
        f'{a["an_hour"]} dollars an hour, {a["dollars"]} until now; ends at {clock(a["end"])} UTC, or after {IDLE / 60:.0f} minutes without work (now {a["idle"] / 60:.0f})'
    )
    return 0


def main(a):
    C.ears()
    c = a.pop(0) if a else ''
    opt = {}
    if c == 'inside':
        inside(*a)
    if c == 'machine':
        return Bench().run()
    if c == 'kit':
        if len(a) < 2:
            sys.exit(__doc__)
        d = ask(
            {
                'do': 'kit',
                'cwd': ROOT,
                'argv': a[1:],
                'env': {
                    **{k: v for k, v in E.items() if k.startswith('KIT_')},
                    'KIT_CONFIG': f'{settings.where.shop(a[0])}/kit.local.json',
                },
                'whole': bool(E.get('BENCH_WHOLE')),
            },
            write,
        )
        if d and 'end' in d:
            return d['end']
        print('bench: ' + (d or {'no': 'it is not up'})['no'], file=sys.stderr)
        return 97
    for f in ('cores', 'hours', 'region', 'warm'):
        if '--' + f in a:
            i = a.index('--' + f)
            opt[f] = a[i + 1]
            del a[i : i + 2]
    go = '--go' in a
    a = [x for x in a if x != '--go']
    if a and c not in ('renew', 'longer'):
        sys.exit(__doc__)
    if c in ('up', 'hub', 'state', 'down', 'longer', 'renew', 'restart'):
        settings.need_azure()
    if c == 'up' and not go and not ask({'do': 'state'}, write):
        n, hours = max(1, int(opt.get('cores', 8)) // 8), float(opt.get('hours', 3))
        most = n * max(C.rate({'size': z, 'cores': 8}) for z, _ in SIZES) * hours + C.data({})
        print(
            f'NOTHING WAS STARTED. It would rent {n} computers for at most {hours:g} hours: at most {most:.2f} dollars. The same call with --go does it'
        )
        return 0
    if c == 'up':
        return up(opt, go)
    if c == 'hub':
        return hub(opt)
    if c == 'state':
        return show()
    if c == 'cost':
        return C.cost()
    if c == 'renew':
        return renew(a)
    if c == 'longer':
        return longer(a[0] if a else None, go)
    # kitr has found READY but no hub: when its computers still run, a new hub goes on with them. It never orders a
    # new bench
    if c == 'again':
        r = C.state().get('run')
        if r and r.get('ready') and not r.get('why') and r['end'] > time.time() + 600:
            return up({})
        if os.path.exists(READY):
            os.remove(READY)
        return 1
    # a new hub (after a change of this file), as soon as no call is running; the computers stay
    if c == 'restart':
        while (q := ask({'do': 'pause'}, write, 900)) and 'end' not in q:
            time.sleep(1)
        n = open(C.STATE + '.lock').read().strip()
        if C.works(n):
            os.kill(int(n), signal.SIGKILL)
        time.sleep(0.3)
        return up({})
    if c == 'down':
        return C.down()
    sys.exit(__doc__)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]) or 0)
