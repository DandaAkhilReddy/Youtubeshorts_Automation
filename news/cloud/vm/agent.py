"""agent.py: runs ON the rented graphics card: the link between your storage and the program there. Standard library only.

vm.py, ../farm and ../cutfarm use its class Blob (a small client for Azure's storage, every piece with its checksum).
  agent.py run      started by the machine itself: local disk, models, mirror gpu/ <-> V, worker.py, logs, new models to
                    the storage in the region, then "done" for watchdog.py
  agent.py fetch    inside a job: waits until the models are stored, then reads them back as a later start would
  agent.py worker <minutes> <idle>     runs ../dbx/worker.py unchanged, with a stand-in for Databricks' dbutils
Mirror: gpu/in, gpu/code, gpu/models, gpu/queue/<worker> come to V; V/out and V/queue/<worker> go to gpu/. Files that are
still written (.tmp, .part) stay away. Hard won: in its first seconds a machine can hear "Identity not found" (400) from
Azure's sign-in service, and a new right can take minutes until it works, so every trouble is asked again.
"""

import base64, concurrent.futures as cf, hashlib, json, os, shutil, subprocess, sys, threading, time, traceback, urllib.error, urllib.parse, urllib.request, xml.etree.ElementTree as ET

PIECE = 16 << 20
md5 = lambda b: base64.b64encode(hashlib.md5(b).digest()).decode()
quote = urllib.parse.quote


class Blob:
    """one container; token: a function that gives a sign-in token (new=True: a fresh one)"""

    def __init__(self, base, token):
        self.base, self.token = base, token

    def call(self, method, name='', q='', data=None, head=None, tries=6):
        for n in range(tries):
            t = ''
            try:
                h = {
                    'Authorization': 'Bearer ' + self.token(),
                    'x-ms-version': '2023-11-03',
                    'x-ms-date': time.strftime('%a, %d %b %Y %H:%M:%S GMT', time.gmtime()),
                    **(head or {}),
                }
                if data is not None:
                    h['Content-Length'] = str(len(data))
                    h.setdefault('Content-Type', 'application/octet-stream')
                with urllib.request.urlopen(
                    urllib.request.Request(
                        self.base + ('/' + quote(name) if name else '') + q, data=data, headers=h, method=method
                    ),
                    timeout=120,
                ) as r:
                    b = r.read()
                    if method == 'GET' and len(b) != int(r.headers.get('Content-Length') or len(b)):
                        raise OSError('cut off')
                    return b, r.headers
            except urllib.error.HTTPError as e:
                if e.code == 401:
                    self.token(True)
                elif e.code not in (408, 429, 500, 502, 503, 504):
                    raise
                t = 'HTTP %d' % e.code
            except OSError as e:
                t = repr(e)[:200]
            if n + 1 < tries:
                time.sleep(min(2**n, 15) * 0.5)
        raise OSError(f'{method} {name}: {t}')

    def list(self, prefix):
        o, mark = {}, ''
        while True:
            r = ET.fromstring(
                self.call(
                    'GET',
                    '',
                    '?restype=container&comp=list&maxresults=5000&prefix='
                    + quote(prefix, safe='')
                    + ('&marker=' + quote(mark, safe='') if mark else ''),
                )[0].decode('utf-8-sig')
            )
            for b in r.iter('Blob'):
                p = b.find('Properties')
                o[b.findtext('Name')] = {
                    'size': int(p.findtext('Content-Length')),
                    'etag': p.findtext('Etag'),
                    'md5': p.findtext('Content-MD5') or '',
                }
            mark = r.findtext('NextMarker') or ''
            if not mark:
                return o

    def get(self, name):
        return self.call('GET', name)[0]

    def put(self, name, b):
        self.call(
            'PUT',
            name,
            data=b,
            head={'x-ms-blob-type': 'BlockBlob', 'Content-MD5': md5(b), 'x-ms-blob-content-md5': md5(b)},
        )
        return len(b)

    def delete(self, name):
        try:
            self.call('DELETE', name)
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise

    def getfile(self, name, dst, i, tmp=None, pool=None, tick=lambda n: None):
        """i: the entry of list(); written beside and moved into place"""
        p = tmp or dst + '.part'
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        n = i['size']
        if n <= PIECE:
            b = self.get(name)
            if i['md5'] and md5(b) != i['md5']:
                raise OSError('damaged or changed meanwhile: ' + name)
            open(p, 'wb').write(b)
            tick(len(b))
        else:
            f = os.open(p, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o644)
            os.ftruncate(f, n)

            def one(a):
                b = self.call(
                    'GET', name, head={'x-ms-range': f'bytes={a}-{min(a + PIECE, n) - 1}', 'If-Match': i['etag']}
                )[0]
                if len(b) != min(PIECE, n - a):
                    raise OSError('short piece of ' + name)
                os.pwrite(f, b, a)
                tick(len(b))

            try:
                run(pool, one, range(0, n, PIECE))
            finally:
                os.close(f)
        os.replace(p, dst)
        return n

    def putfile(self, src, name, pool=None, tick=lambda n: None):
        n = os.path.getsize(src)
        if n <= PIECE:
            b = open(src, 'rb').read()
            self.put(name, b)
            tick(len(b))
            return len(b)
        L = range(0, n, PIECE)
        bid = lambda a: base64.b64encode(b'%08d' % (a // PIECE)).decode()
        f = os.open(src, os.O_RDONLY)

        def one(a):
            b = os.pread(f, min(PIECE, n - a), a)
            self.call('PUT', name, '?comp=block&blockid=' + quote(bid(a), safe=''), b, {'Content-MD5': md5(b)})
            tick(len(b))

        try:
            run(pool, one, L)
        finally:
            os.close(f)
        self.call(
            'PUT',
            name,
            '?comp=blocklist',
            (
                '<?xml version="1.0" encoding="utf-8"?><BlockList>'
                + ''.join(f'<Latest>{bid(a)}</Latest>' for a in L)
                + '</BlockList>'
            ).encode(),
            {'Content-Type': 'application/xml'},
        )
        return n


def run(pool, fn, L):
    if pool:
        for f in [pool.submit(fn, x) for x in L]:
            f.result()
    else:
        [fn(x) for x in L]


def imds(C):
    T = {'t': None, 'end': 0}
    L = threading.Lock()
    u = (
        C.get('imds', 'http://169.254.169.254')
        + '/metadata/identity/oauth2/token?api-version=2018-02-01&resource='
        + quote('https://storage.azure.com/', safe='')
        + '&client_id='
        + C['client']
    )

    def token(new=False):
        with L:
            if new or time.time() > T['end'] - 300:
                r = json.load(
                    urllib.request.urlopen(urllib.request.Request(u, headers={'Metadata': 'true'}), timeout=20)
                )
                T.update(t=r['access_token'], end=float(r['expires_on']))
            return T['t']

    return token


def files(d):
    for a, _, n in os.walk(d):
        for x in n:
            if not x.endswith(('.tmp', '.part')):
                yield os.path.join(a, x)


class Agent:
    def __init__(self, C):
        # large files; the mirror (logs never wait behind 44 GB)
        self.C, self.D, self.V, self.W = C, C['disk'], C['disk'] + '/V', C['worker']
        t = imds(C)
        self.main, self.pack = Blob(C['main'], t), Blob(C['pack'], t)
        self.came, self.sent, self.kept, self.stored = {}, {}, {}, {}
        self.pool, self.few = cf.ThreadPoolExecutor(C.get('threads', 32)), cf.ThreadPoolExecutor(8)
        self.S = {'run': C['run'], 'phase': 'start', 'started': time.time(), 'end': C['end'], 'phases': {}}
        self.active = time.time()
        self.lines = []
        self.one = threading.Lock()
        self.over = False
        self.Q = f'{self.V}/queue/{self.W}'
        self.stop = False

    def say(self, m):
        self.lines.append(time.strftime('%H:%M:%S ', time.gmtime()) + m)
        print(self.lines[-1], flush=True)

    def phase(self, p):
        self.S['phase'] = p
        self.S['phases'][p] = round(time.time() - self.S['started'], 1)
        self.say('phase ' + p)
        self.active = time.time()
        self.beat()
        self.tell()

    def beat(self):
        b = self.C.get('beat', '/run/gpagent.json')
        with self.one:
            with open(b + '.tmp', 'w') as f:
                json.dump({'t': time.time(), 'active': self.active, 'done': self.over}, f)
            os.replace(b + '.tmp', b)

    def beating(self):
        while not self.stop:
            try:
                self.beat()
            except Exception:
                pass
            time.sleep(5)

    def tell(self):  # what your own computer reads: gpu/out/vm-<run>/
        try:
            self.main.put(
                f'gpu/out/vm-{self.C["run"]}/agent.json',
                json.dumps(dict(self.S, now=time.time(), active=self.active)).encode(),
            )
            self.main.put(f'gpu/out/vm-{self.C["run"]}/agent.log', '\n'.join(self.lines[-400:]).encode())
        except Exception as e:
            print('status not sent:', repr(e)[:200], flush=True)

    def tick(self, n):
        self.active = time.time()

    # the 960 GB local NVMe disk of this machine size arrives without a file system
    def disk(self):
        D = self.D
        os.makedirs(D, exist_ok=True)
        if self.C.get('nodisk') or self.C.get('small') or os.path.ismount(D):
            return
        best = None
        for x in json.loads(
            subprocess.check_output(['lsblk', '-J', '-b', '-o', 'NAME,SIZE,TYPE,MOUNTPOINT,FSTYPE'], text=True)
        )['blockdevices']:
            if x['type'] == 'disk' and x['name'].startswith('nvme') and int(x['size']) > 400e9:
                best = x
                break
        if not best:
            raise RuntimeError('no local NVMe disk')
        kids = [k for k in best.get('children') or []] + [best]
        there = next((k['mountpoint'] for k in kids if k.get('mountpoint')), None)
        if there:
            subprocess.check_call(['mount', '--bind', there, D])
            self.say('local disk was mounted at ' + there)
            return
        if best.get('children') or best.get('fstype'):
            raise RuntimeError('the local disk is in use by something else')
        subprocess.check_call(['mkfs.xfs', '-q', '-f', '-K', '/dev/' + best['name']])
        subprocess.check_call(['mount', '-o', 'noatime', '/dev/' + best['name'], D])
        self.say('local disk %s, %.0f GB' % (best['name'], int(best['size']) / 1e9))

    # stops early when the machine is not what the program needs
    def system(self):
        if self.C.get('nodisk') or self.C.get('small'):
            return  # tests; the rehearsal machine has no GPU
        for n in range(12):
            r = subprocess.run(
                [
                    'nvidia-smi',
                    '--query-gpu=name,memory.total,driver_version,pcie.link.gen.max',
                    '--format=csv,noheader',
                ],
                capture_output=True,
                text=True,
            )
            if not r.returncode:
                break
            time.sleep(10)
        else:
            raise RuntimeError('the GPU does not answer: ' + (r.stdout + r.stderr)[-300:])
        self.S['gpu'] = r.stdout.strip()
        self.say('GPU ' + self.S['gpu'])
        L = subprocess.run(['ldconfig', '-p'], capture_output=True, text=True).stdout
        need = [
            p
            for f, p in (
                ('libGL.so.1', 'libgl1'),
                ('libgthread-2.0.so.0', 'libglib2.0-0'),
                ('libsndfile.so.1', 'libsndfile1'),
            )
            if f not in L
        ]
        if need:
            r = subprocess.run(
                'apt-get -o DPkg::Lock::Timeout=120 -qq update && apt-get -o DPkg::Lock::Timeout=120 -qq install -y --no-install-recommends '
                + ' '.join(need),
                shell=True,
                env=dict(os.environ, DEBIAN_FRONTEND='noninteractive'),
                stdout=subprocess.DEVNULL,
            )
            self.say('system libraries %s: %d' % (need, r.returncode))

    def down(self, first=False):
        """storage -> V. The queue is listed first and fetched last: a job is only seen when its code and inputs are
        here."""
        w = f'gpu/queue/{self.W}/'
        q = self.main.list(w)
        L = {}
        for p in ('gpu/in/', 'gpu/code/', 'gpu/models/'):
            L.update(self.main.list(p))
        # single pieces made before: the clip goes on from them
        if first:
            L.update(
                {n: i for n, i in self.main.list('gpu/out/clips/windows/').items() if n.endswith(('.npy', '.mp4'))}
            )

        def one(x):
            n, i = x
            r = n[4:]
            assert '..' not in r.split('/')
            d = f'{self.V}/{r}'
            self.main.getfile(n, d, i, f'{self.D}/coming/{hashlib.md5(n.encode()).hexdigest()}', None, self.tick)
            self.came[n] = i['etag']
            if r.startswith(('out/', 'queue/')):
                t = os.stat(d)
                self.sent[r] = (t.st_size, t.st_mtime_ns)

        new = [x for x in L.items() if self.came.get(x[0]) != x[1]['etag']]
        run(self.few, one, new)
        mine = [
            x
            for x in sorted(q.items())
            if self.came.get(x[0]) != x[1]['etag'] and os.path.basename(x[0]).startswith(('job-', 'kill-', 'stop'))
        ]
        for x in mine:
            one(x)
        if new or mine:
            self.say(f'came: {len(new)} files' + ''.join(', ' + os.path.basename(x[0]) for x in mine))

    def changed(self):
        o = []
        for d in (self.V + '/out', self.Q):
            for p in files(d):
                r = p[len(self.V) + 1 :]
                try:
                    t = os.stat(p)
                except FileNotFoundError:
                    continue
                if self.sent.get(r) != (t.st_size, t.st_mtime_ns):
                    o.append((r, (t.st_size, t.st_mtime_ns)))
        return o

    def up(self):
        """V -> storage. exit.json, the sign that a job is over, goes last, after everything that was written before
        it."""
        L = self.changed()
        end = [x for x in L if x[0].endswith('/exit.json')]
        if end:
            L = self.changed()

        def one(x):
            r, k = x
            try:
                self.main.putfile(f'{self.V}/{r}', 'gpu/' + r)
            except FileNotFoundError:
                return
            self.sent[r] = k
            b = os.path.basename(r)
            # done: never again on a later machine
            if b.startswith('did-job-'):
                self.main.delete(f'gpu/queue/{self.W}/{b[4:]}')

        run(self.few, one, [x for x in L if not x[0].endswith('/exit.json')])
        [one(x) for x in end]
        return len(L)

    def fetch(self):
        """the pack from the storage in this region -> V/models; meta.json last, so that half a pack is never taken
        for a whole one"""
        L = self.pack.list('')
        t = time.time()
        n = [0, 0]
        lock = threading.Lock()
        if 'infinitetalk/pack/meta.json' not in L:
            return False
        want = json.loads(self.pack.get('infinitetalk/pack/meta.json'))['files']
        bad = [k for k, v in want.items() if (L.get('infinitetalk/pack/' + k) or {}).get('size') != v['bytes']]
        # 'whole' in itself, but not the models
        if sum(v['bytes'] for v in want.values()) < self.C.get('least', 0):
            bad = ['only %.2f GB (left by the rehearsal)' % (sum(v['bytes'] for v in want.values()) / 1e9)]
        if bad:
            self.say('the stored pack is not whole: ' + ', '.join(bad[:5]))
            return False

        def tick(k):
            with lock:
                n[0] += k
                self.active = time.time()

        small = cf.ThreadPoolExecutor(12)

        def one(k):
            self.pack.getfile(k, f'{self.V}/models/{k}', L[k], None, self.pool, tick)
            self.kept[k] = L[k]['size']

        run(small, one, [k for k in L if not k.endswith('/meta.json')])
        one('infinitetalk/pack/meta.json')
        self.S['pack_read'] = {'gb': round(n[0] / 1e9, 1), 's': round(time.time() - t, 1)}
        self.say('pack: %.1f GB from the storage in the region in %.0f s' % (n[0] / 1e9, time.time() - t))
        return True

    def keep(self):
        """a new pack (or new files in it) -> the storage in the region; the file that says "whole" goes last. True
        when everything is stored."""
        ok = True
        for d, mark in (('infinitetalk/pack', 'meta.json'), ('tools', 'SHA256')):
            D = f'{self.V}/models/{d}'
            if not os.path.exists(f'{D}/{mark}'):
                ok = ok and d == 'tools'
                continue  # the tools are only a help
            if d != 'tools':
                try:
                    want = json.load(open(f'{D}/{mark}'))['files']
                except ValueError:
                    ok = False
                    continue
                if any(
                    not os.path.exists(f'{D}/{k}') or os.path.getsize(f'{D}/{k}') != v['bytes'] for k, v in want.items()
                ):
                    ok = False
                    continue
            new = []
            for p in files(D):
                k = p[len(self.V) + 8 :]
                try:
                    z = os.path.getsize(p)
                except FileNotFoundError:
                    ok = False
                    continue
                if self.kept.get(k) != z:
                    new.append((k, z))
            new.sort(key=lambda x: x[0].endswith('/' + mark))
            t = time.time()
            for k, z in new:
                self.pack.putfile(f'{self.V}/models/{k}', k, self.pool, self.tick)
                self.kept[k] = z
            if new:
                self.S.setdefault('pack_written', []).append(
                    {'what': d, 'gb': round(sum(z for _, z in new) / 1e9, 1), 's': round(time.time() - t, 1)}
                )
                self.say(
                    'stored in the region: %s, %d files, %.1f GB in %.0f s'
                    % (d, len(new), sum(z for _, z in new) / 1e9, time.time() - t)
                )
        if ok and not self.S.get('pack'):
            self.S['pack'] = 'stored'
            open(self.D + '/pack-stored', 'w').write('1')
        return ok

    def keeping(self):
        while not self.stop:
            try:
                self.keep()
            except Exception:
                self.say('pack not stored yet: ' + traceback.format_exc()[-300:])
            time.sleep(self.C.get('step', 3))

    def run(self):
        C = self.C
        code = 1
        threading.Thread(target=self.beating, daemon=True).start()
        try:
            self.phase('storage')
            end = time.time() + 360
            # a new role can need some minutes until it works; and in the first seconds of a machine its sign-in
            # service or the network may not answer yet (400 "Identity not found"): every trouble is asked again
            while True:
                try:
                    self.main.list('gpu/in/')
                    self.pack.list('tools/')
                    break
                except Exception as e:
                    if time.time() > end:
                        raise
                    try:
                        m = (
                            'HTTP %d %s' % (e.code, e.read()[:160].decode('utf-8', 'replace'))
                            if isinstance(e, urllib.error.HTTPError)
                            else repr(e)[:200]
                        )
                    except Exception:
                        m = repr(e)[:200]
                    self.say('the storage is not open yet, asking again: ' + m)
                    time.sleep(C.get('patience', 10))
            self.tell()
            self.phase('disk')
            self.disk()
            self.system()
            for d in (self.Q, self.V + '/out', self.V + '/in/feed', self.V + '/code', self.V + '/models/tools'):
                os.makedirs(d, exist_ok=True)
            self.phase('pack')
            self.S['pack'] = 'stored' if self.fetch() else ''
            self.phase('files')
            self.down(True)
            if self.S['pack']:
                open(self.D + '/pack-stored', 'w').write('1')
            if not os.path.exists(self.V + '/models/tools/uv') and not C.get('nodisk'):
                subprocess.run(
                    # one fixed release, checked against its sum
                    'curl -fsSL --retry 3 -o /tmp/uv.tar.gz https://github.com/astral-sh/uv/releases/download/0.14.0/uv-x86_64-unknown-linux-gnu.tar.gz && '
                    'echo "5ef099434875a9c9178db4c6d058b829f9b0619aaf9258ee38dec848acc216b9  /tmp/uv.tar.gz" | sha256sum -c --quiet && '
                    'tar xzf /tmp/uv.tar.gz -C /tmp && install -m 755 /tmp/uv-x86_64-unknown-linux-gnu/uv '
                    + self.V
                    + '/models/tools/uv',
                    shell=True,
                    executable='/bin/bash',
                )
            self.phase('worker')
            left = (C['end'] - time.time()) / C.get('minute', 60) - C.get('reserve', 4)
            w = subprocess.Popen(
                [sys.executable, os.path.abspath(__file__), 'worker', str(left), str(C['idle'])],
                stdout=open(self.D + '/worker.out', 'w'),
                stderr=subprocess.STDOUT,
                env=dict(os.environ, GPAGENT=C['_']),
            )
            k = threading.Thread(target=self.keeping, daemon=True)
            k.start()
            told = 0
            off = C.get('last', '/run/gpagent.off')
            while w.poll() is None:
                time.sleep(C.get('step', 3))
                for f in (self.down, self.up):
                    try:
                        f()
                    except Exception as e:
                        self.say('mirror: ' + repr(e)[:200])
                try:
                    if json.load(open(self.Q + '/alive.txt')).get('job'):
                        self.active = time.time()
                except Exception:
                    pass
                if os.path.exists(off):
                    self.say('watchdog: ' + open(off).read())
                if time.time() - told > 10 or os.path.exists(off):
                    self.tell()
                    told = time.time()
            self.S['worker'] = w.returncode
            self.say(
                'worker.py ended: %s %s'
                % (w.returncode, open(self.D + '/worker.out').read()[-300:] if w.returncode else '')
            )
            self.phase('storing')
            self.up()
            while (
                self.S.get('pack') != 'stored'
                and os.path.exists(self.V + '/models/infinitetalk/pack/meta.json')
                and time.time() < C['end'] - 45
            ):
                time.sleep(2)
            code = 0
        except Exception:
            self.say('STOPPED: ' + traceback.format_exc()[-1500:])
        self.S['ended'] = time.time()
        self.phase('ended')
        self.stop = self.over = True
        self.beat()
        return code


def config():
    p = os.environ.get('GPAGENT', '/opt/gpagent/config.json')
    C = json.load(open(p))
    C['_'] = p
    C.setdefault('disk', '/local_disk0')
    return C


def worker(minutes, idle):
    class D:
        class widgets:
            get = staticmethod(
                lambda n: {
                    'volume': config()['disk'] + '/V',
                    'worker': config()['worker'],
                    'minutes': minutes,
                    'idle': idle,
                }[n]
            )

        class notebook:
            exit = staticmethod(lambda m: print('worker.py says', m, flush=True))

    p = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'worker.py')
    exec(compile(open(p).read(), p, 'exec'), {'__name__': '__main__', '__file__': p, 'dbutils': D})


def fetch():
    C = config()
    a = Agent(C)
    t = time.time()
    while not os.path.exists(C['disk'] + '/pack-stored'):
        if time.time() - t > 900:
            sys.exit('the pack was not stored within 15 minutes')
        time.sleep(1)
    print('waited %.0f s until the pack was stored' % (time.time() - t), flush=True)
    for d in ('infinitetalk', 'tools'):
        shutil.rmtree(f'{a.V}/models/{d}', ignore_errors=True)
    sys.exit(0 if a.fetch() else 'the pack could not be read back')


if __name__ == '__main__':
    c = sys.argv[1] if len(sys.argv) > 1 else ''
    if c == 'run':
        sys.exit(Agent(config()).run())
    elif c == 'worker':
        worker(sys.argv[2], sys.argv[3])
    elif c == 'fetch':
        fetch()
    else:
        sys.exit(__doc__)
