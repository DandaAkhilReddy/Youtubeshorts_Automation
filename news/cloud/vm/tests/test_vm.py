"""python3 tests/test_vm.py [<class>.<test>]: vm.py, agent.py, worker.py and watchdog.py without any account, 3 minutes.

Everything around them is pretended (storage, identity service, Azure's API, the az tool): it reaches no network, starts
nothing, spends nothing. The storage here is also the one of the tests of ../../farm and ../../cutfarm.
"""

import base64, gzip, hashlib, http.server, importlib.util, json, os, re, shutil, subprocess, sys, tempfile, threading, time, unittest, urllib.parse

H = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLOUD = os.path.dirname(H)
# never your own account or memory
os.environ.update(
    NEWS_CLOUD=json.dumps(
        {
            'limit_a_day': 100,
            'azure': {
                'group': 'films',
                'storage': 'stfilms',
                'region': 'southcentralus',
                'farms': {'farm': 'southcentralus', 'farm2': 'centralus', 'farm3': 'westus3'},
            },
        }
    ),
    NEWS_CLOUD_STATE=tempfile.mkdtemp(prefix='cloud-test-'),
)


def own_guard(folder):
    """the real guard.py with a book of its own in this folder (books.py beside it is a stand-in)"""
    g = open(CLOUD + '/money/guard.py').read()
    a = 'sys.path.insert(0, os.path.dirname(H))'
    assert g.count(a) == 1
    open(folder + '/guard.py', 'w').write(g.replace(a, f'sys.path.insert(0, {CLOUD!r})'))


DBX = CLOUD + '/dbx'
md5 = lambda b: base64.b64encode(hashlib.md5(b).digest()).decode()


class Store:
    """containers media and pack, the identity service and "deallocate" on one local port"""

    def __init__(self):
        self.b, self.parts, self.off, self.order, self.refuse, self.deny, self.asleep = {}, {}, [], [], 0, 0, 0
        me = self

        class R(http.server.BaseHTTPRequestHandler):
            protocol_version = 'HTTP/1.1'

            def log_message(*a):
                pass

            def out(q, code, b=b'', **h):
                q.send_response(code)
                for k, v in h.items():
                    q.send_header(k.replace('_', '-'), v)
                q.send_header('Content-Length', str(len(b)))
                q.end_headers()
                q.wfile.write(b)

            def go(q):
                body = q.rfile.read(int(q.headers.get('Content-Length') or 0))
                u = urllib.parse.urlsplit(q.path)
                a = dict(urllib.parse.parse_qsl(u.query))
                p = urllib.parse.unquote(u.path).lstrip('/')
                if p.startswith('metadata/') and me.asleep:
                    me.asleep -= 1
                    return q.out(400, b'{"error":"invalid_request","error_description":"Identity not found"}')
                if p.startswith('metadata/'):
                    return q.out(
                        200 if q.headers.get('Metadata') else 400,
                        json.dumps({'access_token': 'machine-token', 'expires_on': str(time.time() + 9999)}).encode(),
                    )
                if p.endswith('/deallocate'):
                    if me.refuse:
                        me.refuse -= 1
                        return q.out(403)
                    me.off.append(p)
                    return q.out(202)
                if q.headers.get('Authorization') not in ('Bearer machine-token', 'Bearer pretend-token'):
                    return q.out(401)
                if me.deny:
                    me.deny -= 1
                    return q.out(403)
                if a.get('comp') == 'list':
                    x = ''.join(
                        f'<Blob><Name>{n[len(p) + 1:]}</Name><Properties><Content-Length>{len(b)}</Content-Length><Etag>{md5(b)}</Etag><Content-MD5>{md5(b)}</Content-MD5></Properties></Blob>'
                        for n, b in sorted(me.b.items())
                        if n.startswith(p + '/' + a.get('prefix', ''))
                    )
                    return q.out(200, f'<?xml version="1.0"?><R><Blobs>{x}</Blobs><NextMarker/></R>'.encode())
                if q.command == 'PUT':
                    if q.headers.get('Content-MD5') not in (None, md5(body)):
                        return q.out(400)
                    if a.get('comp') == 'block':
                        me.parts[p, a['blockid']] = body
                    else:
                        me.b[p] = (
                            b''.join(me.parts.pop((p, i)) for i in re.findall('<Latest>(.*?)</Latest>', body.decode()))
                            if a.get('comp') == 'blocklist'
                            else body
                        )
                        me.order.append(p)
                    return q.out(201)
                if p not in me.b:
                    return q.out(404)
                if q.command == 'DELETE':
                    del me.b[p]
                    return q.out(202)
                b = me.b[p]
                r = q.headers.get('x-ms-range')
                if r:
                    x, y = map(int, r[6:].split('-'))
                    b = b[x : y + 1]
                q.out(200, b, ETag=md5(me.b[p]))

            do_GET = do_PUT = do_POST = do_DELETE = go

        self.s = http.server.ThreadingHTTPServer(('127.0.0.1', 0), R)
        self.url = f'http://127.0.0.1:{self.s.server_port}'
        threading.Thread(target=self.s.serve_forever, daemon=True).start()


def until(fn, sec, what):
    end = time.time() + sec
    while time.time() < end:
        if r := fn():
            return r
        time.sleep(0.15)
    raise AssertionError('did not happen: ' + what)


UV = b'#!/bin/bash\n[ "$1" = venv ] && mkdir -p "${@: -1}/bin" || true\n'


class Base(unittest.TestCase):
    def setUp(self):
        self.T = tempfile.mkdtemp()
        self.S = Store()
        self.P = []
        os.makedirs(self.T + '/fake')
        os.makedirs(self.T + '/money')
        self.world()
        open(self.T + '/fake/calls', 'w').close()
        az = self.T + '/az'
        shutil.copy(H + '/tests/fake_az.py', az)
        os.chmod(az, 0o755)
        own_guard(self.T + '/money')
        open(self.T + '/money/books.py', 'w').write('import sys\ndef sync(must=False, names=()): return True\n')
        self.env = dict(
            os.environ,
            VM_RESULTS=self.T + '/results',
            AZ=az,
            FAKE=self.T + '/fake',
            VM_URL=self.S.url + '/media',
            VM_MONEY=self.T + '/money',
            VM_STATE=self.T + '/state.json',
            VM_SETTLE='0',
            VM_WAIT='0.1',
            VM_STEP='0.3',
            no_proxy='127.0.0.1',
            NO_PROXY='127.0.0.1',
        )

    def tearDown(self):
        for f in ('agent.out', 'watch.out', 'disk/worker.out'):
            if os.environ.get('SHOW') and os.path.exists(f'{self.T}/{f}'):
                print('==', f, open(f'{self.T}/{f}').read()[-2500:])
        [p.kill() for p in self.P if p.poll() is None]
        [p.wait() for p in self.P]
        self.S.s.shutdown()
        self.S.s.server_close()
        shutil.rmtree(self.T, ignore_errors=True)

    def limit(self, dollars):
        self.env['NEWS_CLOUD'] = json.dumps({**json.loads(os.environ['NEWS_CLOUD']), 'limit_a_day': dollars})

    def world(self, **k):
        json.dump(
            {
                'provider': 'Registered',
                'quota': {'lowPriorityCores': 3, 'StandardNCADSA100v4Family': 24, 'cores': 34},
                'there': [],
                'deployments': {},
                'power': 'running',
                **k,
            },
            open(self.T + '/fake/world.json', 'w'),
        )

    def change(self, **k):
        w = json.load(open(self.T + '/fake/world.json'))
        w.update(k)
        json.dump(w, open(self.T + '/fake/world.json', 'w'))

    def there(self):
        return json.load(open(self.T + '/fake/world.json'))['there']

    def calls(self):
        return open(self.T + '/fake/calls').read()

    def book(self):
        return json.load(open(self.T + '/money/ledger.json')) if os.path.exists(self.T + '/money/ledger.json') else []

    def vm(self, *a, code=0):
        r = subprocess.run(
            [sys.executable, '-I', H + '/vm.py', *map(str, a)],
            env=self.env,
            capture_output=True,
            text=True,
            stdin=subprocess.DEVNULL,
        )
        t = r.stdout + r.stderr
        if code is not None:
            self.assertEqual(r.returncode, code, t)
        return t


class Machine(Base):
    """the real agent.py, worker.py and watchdog.py against the pretend storage"""

    def start(self, seconds=150, idle=0.5, watch=True, **more):
        d = self.T + '/opt'
        os.makedirs(d)
        for n in ('agent.py', 'watchdog.py'):
            shutil.copy(f'{H}/{n}', d)
        w = open(DBX + '/worker.py').read()
        # only the place of the local disk
        assert w.count("R = '/local_disk0/tmp/gp'") == 1
        open(d + '/worker.py', 'w').write(w.replace("'/local_disk0/tmp/gp'", repr(self.T + '/disk/tmp/gp')))
        self.C = {
            'run': 7,
            'worker': 'a100',
            'minutes': seconds / 60,
            'idle': idle,
            'end': time.time() + seconds,
            'client': 'cid',
            'vmid': '/subscriptions/S/vm-7',
            'main': self.S.url + '/media',
            'pack': self.S.url + '/pack',
            'imds': self.S.url,
            'arm': self.S.url,
            'disk': self.T + '/disk',
            'nodisk': True,
            'reserve': 0.1,
            'beat': self.T + '/beat',
            'last': self.T + '/off',
            'step': 0.3,
            'again': 0.3,
            'once': False,
            'threads': 4,
            **more,
        }
        json.dump(self.C, open(d + '/config.json', 'w'))
        e = dict(self.env, GPAGENT=d + '/config.json')
        self.log = open(self.T + '/agent.out', 'w')
        self.P.append(
            subprocess.Popen([sys.executable, d + '/agent.py', 'run'], env=e, stdout=self.log, stderr=subprocess.STDOUT)
        )
        if watch:
            self.P.append(
                subprocess.Popen(
                    [sys.executable, d + '/watchdog.py', d + '/config.json'],
                    env=e,
                    stdout=open(self.T + '/watch.out', 'w'),
                    stderr=subprocess.STDOUT,
                )
            )

    def packed(self):
        big = os.urandom(1 << 20) * 35
        self.S.b.update(
            {
                'pack/infinitetalk/pack/big.bin': big,
                'pack/infinitetalk/pack/wan/small': b'x',
                'pack/infinitetalk/pack/meta.json': json.dumps(
                    {'files': {'big.bin': {'bytes': len(big)}, 'wan/small': {'bytes': 1}}}
                ).encode(),
            }
        )
        self.tools()
        return big

    def tools(self):
        self.S.b.update(
            {
                'pack/tools/uv': UV,
                'pack/tools/ffmpeg': b'#!/bin/sh\n',
                'pack/tools/ffprobe': b'#!/bin/sh\n',
                'pack/tools/SHA256': b'z',
            }
        )

    def blob(self, n):
        return self.S.b.get('media/gpu/' + n)

    def test_mirror_job_log_stop(self):
        big = self.packed()
        self.S.deny = 0
        open(self.T + '/in.txt', 'w').write('from your computer')
        open(self.T + '/go.sh', 'w').write(
            'echo hello from the job; cat $VOL/in/in.txt; cmp $VOL/models/infinitetalk/pack/big.bin $VOL/models/infinitetalk/pack/big.bin && echo pack is here\nmkdir -p $VOL/out/itk; head -c 20000000 /dev/urandom > $VOL/out/itk/x.mp4; md5sum < $VOL/out/itk/x.mp4\necho new > $VOL/models/infinitetalk/pack/ctx-new.pt\n'
        )
        self.start()
        self.vm('put', self.T + '/in.txt', 'in/in.txt')
        self.vm('code', 'j1', self.T + '/go.sh')
        i = self.vm('send', 'a100', 'j1', 1, '3.10', 'bash code/go.sh').split()[-1]
        r = json.loads(until(lambda: self.blob('out/j1/exit.json'), 40, 'the job'))
        self.assertEqual((r['id'], r['code']), (i, 0))
        t = self.vm('log', 'j1')
        self.assertIn('hello from the job', t)
        self.assertIn('from your computer', t)
        self.assertIn('pack is here', t)
        self.assertIn(hashlib.md5(self.blob('out/itk/x.mp4')).hexdigest(), t)
        self.assertLess(self.S.order.index('media/gpu/out/itk/x.mp4'), self.S.order.index('media/gpu/out/j1/exit.json'))
        self.assertEqual(open(self.T + '/disk/V/models/infinitetalk/pack/big.bin', 'rb').read(), big)
        until(
            lambda: self.blob(f'queue/a100/did-job-{i}.json') and not self.blob(f'queue/a100/job-{i}.json'),
            10,
            'the job is taken from the queue',
        )
        until(
            lambda: self.S.b.get('pack/infinitetalk/pack/ctx-new.pt') == b'new\n',
            10,
            'a new file of the pack is stored in the region',
        )
        self.assertIn(f'"id": "{i}"', self.vm('done', 'j1', i, 5))
        open(self.T + '/in.txt', 'w').write('second, longer text')
        self.vm('put', self.T + '/in.txt', 'in/in.txt')
        until(lambda: open(self.T + '/disk/V/in/in.txt').read() == 'second, longer text', 10, 'a changed file arrives')
        self.vm('get', 'out/itk/x.mp4', self.T + '/back')
        self.assertEqual(open(self.T + '/back', 'rb').read(), self.blob('out/itk/x.mp4'))
        self.vm('get', 'out/none', self.T + '/n', code=1)
        self.assertEqual(self.S.off, [])
        self.vm('stop', 'a100')
        until(lambda: self.S.off, 25, 'the machine switches itself off after stop')
        self.assertEqual(open(self.T + '/off').read(), 'the work is done')
        self.assertEqual(json.loads(self.blob('out/vm-7/agent.json'))['phase'], 'ended')

    def test_job_limit_and_kill(self):
        self.packed()
        for j in ('slow', 'k'):
            self.S.b.update({f'media/gpu/code/{j}/x': b'x'})
        self.start(watch=False)
        a = self.vm('send', 'a100', 'slow', 0.07, '3.10', 'echo begun; sleep 60').split()[-1]
        r = json.loads(until(lambda: self.blob('out/slow/exit.json'), 40, 'the time limit of a job'))
        self.assertEqual((r['id'], r['code']), (a, 124))
        i = self.vm('send', 'a100', 'k', 2, '3.10', 'echo begun; sleep 60').split()[-1]
        until(lambda: b'begun' in (self.blob('out/k/job.log') or b''), 25, 'the log arrives while the job runs')
        self.vm('kill', 'a100', i)
        self.assertEqual(json.loads(until(lambda: self.blob('out/k/exit.json'), 15, 'kill'))['code'], 124)

    def test_first_start_stores_the_pack(self):
        """no pack yet: the job makes it, the agent stores it, meta.json last; fetch reads it back"""
        # half a pack of a broken start is not taken
        self.S.b['media/gpu/models/tools/uv'] = UV
        self.S.b.update({'pack/infinitetalk/pack/meta.json': b'{"files": {"dit": {"bytes": 5}}}'})
        open(self.T + '/b.sh', 'w').write(
            'P=$VOL/models; mkdir -p $P/infinitetalk/pack; head -c 18000000 /dev/zero > $P/infinitetalk/pack/dit; echo \'{"files": {"dit": {"bytes": 18000000}}}\' > $P/infinitetalk/pack/meta.json; echo t > $P/tools/SHA256\n'
        )
        for n in ('ffmpeg', 'ffprobe'):
            self.S.b.update({'media/gpu/models/tools/' + n: b'#!/bin/sh\n'})
        self.vm('code', 'b', self.T + '/b.sh')
        self.vm('code', 'f', self.T + '/b.sh')
        self.vm('send', 'a100', 'b', 1, '3.10', 'bash code/b.sh')
        self.S.deny = 1
        self.start()
        until(lambda: not self.S.deny, 10, 'the machine asked and was refused once')
        self.vm(
            'send',
            'a100',
            'f',
            1,
            '3.10',
            f'{sys.executable} {self.T}/opt/agent.py fetch && ls -l $VOL/models/infinitetalk/pack',
        )
        r = json.loads(until(lambda: self.blob('out/f/exit.json'), 60, 'reading the pack back'))
        self.assertEqual(r['code'], 0, self.blob('out/f/job.log'))
        self.assertIn('18000000', self.vm('log', 'f'))
        O = [x for x in self.S.order if x.startswith('pack/inf')]
        self.assertEqual(O[-1], 'pack/infinitetalk/pack/meta.json')
        self.assertIn('pack/tools/SHA256', self.S.order)
        self.assertIn('the stored pack is not whole', open(self.T + '/agent.out').read())

    def test_identity_service_sleeps_at_first(self):
        """in its first seconds a machine can hear "Identity not found" (400) from the sign-in service: it asks again
        and tells the reason"""
        self.packed()
        self.S.asleep = 3
        self.start(idle=0.05, patience=0.3)
        until(lambda: self.blob('out/vm-7/agent.json'), 15, 'the first sign of the machine')
        until(lambda: b'Identity not found' in (self.blob('out/vm-7/agent.log') or b''), 15, 'the reason is told')
        until(
            lambda: json.loads(self.blob('out/vm-7/agent.json'))['phase'] in ('worker', 'storing', 'ended'),
            20,
            'the work begins',
        )

    def test_idle_worker_ends_and_switches_off(self):
        self.packed()
        self.start(idle=0.05)
        until(lambda: self.S.off, 45, 'off when nobody sends a job')
        self.assertEqual(open(self.T + '/off').read(), 'the work is done')

    def watch(self, beat, **k):
        C = {
            'minutes': 1000,
            'idle': 6,
            'end': time.time() + 1000,
            'client': 'c',
            'vmid': '/v',
            'imds': self.S.url,
            'arm': self.S.url,
            'beat': self.T + '/beat',
            'last': self.T + '/off',
            'step': 0.05,
            'again': 0.1,
            'minute': 0.1,
            'once': True,
            **k,
        }
        json.dump(C, open(self.T + '/c.json', 'w'))
        n = time.time()
        if beat is not None:
            json.dump({'t': n + beat[0], 'active': n + beat[1]}, open(self.T + '/beat', 'w'))
        p = subprocess.Popen(
            [sys.executable, H + '/watchdog.py', self.T + '/c.json'], env=self.env, stdout=subprocess.PIPE, text=True
        )
        self.P.append(p)
        return p

    def test_watchdog_reasons(self):
        for beat, k, want in (
            ((99, 99), {'minutes': 5}, 'its minutes are over'),
            ((99, 99), {'end': time.time() + 1}, 'its minutes are over'),
            ((99, -1.2), {}, 'nothing happened for 10 minutes'),
            ((-1, 99), {}, 'the agent does not answer'),
        ):
            self.assertEqual(self.watch(beat, **k).wait(10), 0)
            self.assertEqual(open(self.T + '/off').read(), want)
        os.remove(self.T + '/beat')
        self.watch(None).wait(10)
        self.assertEqual(open(self.T + '/off').read(), 'the agent never came up')
        self.assertEqual(len(self.S.off), 5)

    def test_watchdog_waits_while_all_is_well_and_asks_until_accepted(self):
        p = self.watch((99, 99))
        time.sleep(1)
        self.assertIsNone(p.poll())
        self.assertEqual(self.S.off, [])
        p.kill()
        self.S.refuse = 3
        self.watch((99, 99), minutes=1, once=False)
        until(lambda: self.S.off, 10, 'asked again after three refusals')


class Money(Base):
    def setUp(self):
        super().setUp()
        json.dump(
            {'bases': {'southcentralus': {'pack': 'stpack', 'client': 'cid', 'at': 0}}},
            open(self.T + '/state.json', 'w'),
        )

    def back(self, sec):
        for p in (self.T + '/state.json', self.T + '/money/ledger.json'):
            d = json.load(open(p))
            x = d['vm'] if isinstance(d, dict) else d[-1]
            x['t'] -= sec
            if 'end' in x:
                x['end'] -= sec
                x['off'] -= sec
            json.dump(d, open(p, 'w'))

    def test_up_state_down_books(self):
        self.S.b['media/gpu/queue/a100/stop'] = b'1'
        t = self.vm('up', 55, '--go')
        self.assertNotIn('media/gpu/queue/a100/stop', self.S.b)
        b = self.book()[-1]
        self.assertAlmostEqual(b['limit'], 4.45, 2)
        self.assertFalse(b.get('done'))
        self.assertEqual(len(self.there()), 4)
        P = json.load(open(self.T + '/fake/params.json'))
        c = base64.b64decode(P['customData']['value']).decode()
        self.assertTrue(c.startswith('#cloud-config\n'))
        f = {
            p: gzip.decompress(base64.b64decode(x)) for p, x in re.findall(r'- path: (\S+)\n.*?content: (\S+)', c, re.S)
        }
        self.assertEqual(f['/opt/gpagent/worker.py'], open(DBX + '/worker.py', 'rb').read())
        C = json.loads(f['/opt/gpagent/config.json'])
        self.assertEqual(C['minutes'], 55)
        self.assertTrue(C['vmid'].endswith(P['vmName']['value']))
        self.assertNotIn('token', json.dumps(C))
        self.assertFalse(P['base']['value'])
        self.assertNotIn('pretend-token', open(self.T + '/state.json').read() + c)
        self.assertRegex(P['shutdownTime']['value'], r'^\d{4}$')
        self.assertIn('"state": "STARTING"', self.vm('state'))
        self.assertIn('is still in the book', self.vm('up', 20, '--go', code=1))
        self.back(1800)
        t = self.vm('down')
        self.assertEqual(self.there(), [])
        b = self.book()[-1]
        self.assertTrue(b['done'])
        self.assertAlmostEqual(b['cost'], 0.5 * 4.45, 1)
        self.assertIn('"TERMINATED"', self.vm('state', b['run']))
        self.assertIn('30.', self.vm('cost'))

    def test_switched_itself_off(self):
        self.vm('up', 55, '--go')
        self.back(3000)
        r = self.book()[-1]['run']
        t0 = self.book()[-1]['t']
        self.S.b[f'media/gpu/out/vm-{r}/agent.json'] = json.dumps({'ended': t0 + 1080}).encode()
        self.change(power='deallocated')
        self.assertIn('"TERMINATED"', self.vm('state', r))
        b = self.book()[-1]
        self.assertAlmostEqual(b['seconds'], 1200, delta=2)
        self.assertEqual(self.there(), [])

    def test_refused_reservation_starts_nothing(self):
        self.limit(25)
        json.dump(
            [{'t': time.time(), 'job': 'x', 'gpu': 'A10', 'minutes': 1, 'limit': 22, 'run': 1}],
            open(self.T + '/money/ledger.json', 'w'),
        )
        for a in (('up', 55, '--go'),):
            self.assertIn('REFUSED', self.vm(*a, code=1))
            self.assertNotIn('create', self.calls())
            self.assertEqual(self.there(), [])
            self.assertEqual(len(self.book()), 1)
            self.assertEqual(self.S.b, {})

    def test_two_orders_in_one_second_have_two_numbers(self):
        n = int(time.time())
        json.dump(
            [
                {
                    't': time.time() - 9,
                    'job': f'vm-presenter-{x}',
                    'gpu': 'VM-A100',
                    'minutes': 55,
                    'limit': 4.45,
                    'run': x,
                    'done': True,
                    'seconds': 0,
                    'cost': 0,
                }
                for x in range(n - 1, n + 30)
            ],
            open(self.T + '/money/ledger.json', 'w'),
        )
        self.vm('up', 55, '--go')
        b = self.book()[-1]
        self.assertEqual(b['run'], n + 30)
        self.vm('down')
        self.assertEqual(self.there(), [])

    def test_book_cannot_be_read(self):
        open(self.T + '/money/books.py', 'w').write(
            'import sys\ndef sync(must=False, names=()):\n    if must: sys.exit("REFUSED: no shared book")\n'
        )
        self.assertIn('REFUSED', self.vm('up', 55, '--go', code=1))
        self.assertNotIn('create', self.calls())

    def test_somebody_else_orders_at_the_same_moment(self):
        self.limit(25)
        """another computer fills the day while the entry is written: nothing is ordered, the entry is taken back"""
        open(self.T + '/money/books.py', 'w').write(
            'import json, os, time\nN = []\ndef sync(must=False, names=()):\n    N.append(1); p = os.path.dirname(os.path.abspath(__file__)) + "/ledger.json"\n    if len(N) == 2: d = json.load(open(p)); d.append({"t": time.time(), "job": "far", "gpu": "A10", "minutes": 60, "limit": 21, "run": 1}); json.dump(d, open(p, "w"))\n    return True\n'
        )
        t = self.vm('up', 55, '--go', code=1)
        self.assertIn('REFUSED: somebody else ordered at the same moment', t)
        self.assertNotIn('create', self.calls())
        b = self.book()
        self.assertEqual([(x['job'], x.get('done'), x.get('cost')) for x in b][1:], [('far', None, None)])
        self.assertEqual((b[0]['done'], b[0]['cost']), (True, 0))

    def test_a_forgotten_machine_stops_every_order(self):
        self.vm('up', 55, '--go')
        self.back(9000)
        t = subprocess.run(
            [sys.executable, self.T + '/money/guard.py', 'ask', 'picture', '1'],
            capture_output=True,
            text=True,
            env=self.env,
        ).stdout
        self.assertIn('is past its time', t)
        self.vm('down')
        t = subprocess.run(
            [sys.executable, self.T + '/money/guard.py', 'ask', 'picture', '1'],
            capture_output=True,
            text=True,
            env=self.env,
        ).stdout
        self.assertIn('allowed', t)

    def test_second_switch_in_azure(self):
        """when the service is registered for your subscription, Azure switches the machine off too; its entry goes
        with the machine"""
        self.world(schedules=True)
        self.assertIn('Azure switches it off too', self.vm('up', 55, '--go'))
        P = json.load(open(self.T + '/fake/params.json'))
        self.assertTrue(P['autoShutdown']['value'])
        self.assertEqual(len(self.there()), 5)
        self.vm('down')
        self.assertEqual(self.there(), [])
        self.world(provider='NotRegistered')
        self.assertIn('only the machine can switch itself off', self.vm('up', 55, '--go'))
        self.assertFalse(json.load(open(self.T + '/fake/params.json'))['autoShutdown']['value'])
        self.vm('down')

    def test_spot_needs_quota(self):
        self.assertIn('3 more of "lowPriorityCores"', self.vm('up', 55, '--spot', '--go', code=1))
        self.assertNotIn('create', self.calls())
        self.assertEqual(self.book(), [])
        self.world(quota={'lowPriorityCores': 24})
        self.vm('up', 55, '--spot', '--go')
        self.assertTrue(json.load(open(self.T + '/fake/params.json'))['spot']['value'])
        self.assertAlmostEqual(self.book()[-1]['limit'], 1.09, 2)
        self.vm('down')

    def test_no_capacity_leaves_nothing(self):
        self.change(noroom=True)
        self.assertIn('NOT STARTED', self.vm('up', 55, '--go', code=1))
        self.assertEqual(self.there(), [])
        b = self.book()[-1]
        self.assertTrue(b['done'])
        self.assertLess(b['cost'], 0.05)

    def test_not_deleted_is_said_loudly_and_not_booked(self):
        self.vm('up', 55, '--go')
        self.change(stuck='-os')
        self.assertIn('!!! NOT DELETED', self.vm('down', code=1))
        self.assertFalse(self.book()[-1].get('done'))
        self.change(broken=True)
        self.assertNotIn('are deleted', self.vm('down', code=1))
        self.assertFalse(self.book()[-1].get('done'))
        self.change(stuck=None, broken=False)
        self.vm('down')
        self.assertTrue(self.book()[-1]['done'])

    def test_the_guard_warns(self):
        self.vm('up', 55, '--go')
        self.back(9000)
        t = subprocess.run(
            [sys.executable, self.T + '/money/guard.py', 'today'], capture_output=True, text=True, env=self.env
        ).stdout
        self.assertIn('!!! LOOK: the machine vm-', t)
        self.vm('down')

    def test_works_as_dbx_for_make_py(self):
        t = self.vm('worker', 'w1', 'A10', 30, 2, '--go')
        self.assertRegex(t, r'run (\d+)\s*$')
        self.assertEqual(json.load(open(self.T + '/state.json'))['vm']['minutes'], 39)
        self.assertEqual(re.search(r'run (\d+)', t)[1], str(self.book()[-1]['run']))
        self.vm('down')


class Orders(Base):
    """the hunt for a free machine and what costs nothing"""

    def test_nothing_without_go(self):
        for a in (('up', 55), ('worker', 'w', 'A10', 30), ('rehearse',)):
            t = self.vm(*a)
            self.assertIn('NOTHING WAS STARTED', t)
            self.assertIn('dollars', t)
        self.assertEqual((self.calls(), self.book(), self.S.b), ('', [], {}))

    def test_an_empty_config_says_what_to_do(self):
        self.env['NEWS_CLOUD'] = '{}'
        t = self.vm('up', 55, '--go', code=1)
        self.assertIn('az group create', t)
        self.assertIn('az storage account create', t)
        self.assertEqual(self.calls(), '')

    def test_prep_makes_every_region_ready(self):
        self.vm('prep')
        c = self.calls()
        self.assertEqual(
            [c.count(f'presenter-gpu-base-{r} ') for r in ('southcentralus', 'centralus', 'westus3')], [1, 1, 1]
        )
        self.assertEqual(
            sorted(json.load(open(self.T + '/state.json'))['bases']), ['centralus', 'southcentralus', 'westus3']
        )

    def hunt(self, regions, minutes=5):
        os.environ.update(self.env, VM_HUNT='0', VM_REGIONS=regions)
        out = self.T + '/said'
        P = f'import importlib.util\nq = importlib.util.spec_from_file_location("vm", {H + "/vm.py"!r}); v = importlib.util.module_from_spec(q); q.loader.exec_module(v)\nprint("run", v.hunting(False, 55, {minutes}))'
        r = subprocess.run(
            [sys.executable, '-c', P],
            env={**self.env, 'VM_HUNT': '0', 'VM_REGIONS': regions},
            capture_output=True,
            text=True,
            stdin=subprocess.DEVNULL,
        )
        return r.returncode, r.stdout + r.stderr

    def test_hunts_for_a_free_machine(self):
        self.world(noroom=4, says=True)
        c, t = self.hunt('southcentralus')
        self.assertEqual(c, 0, t)
        self.assertEqual(json.load(open(self.T + '/fake/params.json'))['zone']['value'], '2')
        self.assertEqual([round(x['cost'], 2) for x in self.book()[:-1]], [0] * 4)
        self.assertEqual(t.count('no free machine: AllocationFailed'), 4)
        self.vm('down')
        self.assertEqual(self.there(), [])

    def test_no_free_machine_at_all(self):
        self.world(noroom=True, says=True)
        c, t = self.hunt('southcentralus', 0)
        self.assertEqual(c, 1)
        self.assertIn('NO FREE MACHINE', t)
        self.assertEqual(self.there(), [])
        self.assertEqual(sum(x['cost'] for x in self.book()), 0)

    def test_a_stop_ends_the_search(self):
        """a stop that comes while Azure says "no room": the search ends (once it went on for half an hour)"""
        for what in ('SystemExit', 'KeyboardInterrupt'):
            self.world(noroom=True, says=True)
            P = f'''import importlib.util
q = importlib.util.spec_from_file_location("vm", {H + "/vm.py"!r}); v = importlib.util.module_from_spec(q); q.loader.exec_module(v)
real, n = v.az, [0]
def az(*a, **k):
    n[0] += a[:3] == ("deployment", "group", "create") and "base" not in str(a[6])
    try: return real(*a, **k)
    except RuntimeError:
        if n[0] == 3: n[0] = 99; raise {what}("asked to stop")
        raise
v.az = az
v.hunting(False, 55, 60)'''
            r = subprocess.run(
                [sys.executable, '-c', P],
                env={**self.env, 'VM_HUNT': '0'},
                capture_output=True,
                text=True,
                stdin=subprocess.DEVNULL,
                timeout=60,
            )
            self.assertEqual(r.returncode, 1)
            self.assertIn('ASKED TO STOP', r.stderr)
            self.assertEqual(self.there(), [])
            self.assertTrue(all(x['done'] and not x['cost'] for x in self.book()))

    def test_a_stop_never_breaks_the_clearing_away(self):
        """a stop that comes after the entry in the book, or while a failed start is cleared away (each time twice, as with
        Ctrl-C): nothing stays behind, neither here nor in Azure, and the search ends"""
        for where, how in (('reserve', 'TERM'), ('noroom', 'TERM'), ('noroom', 'INT'), ('power', 'TERM')):
            self.world(noroom=True, says=True)
            P = f'''import importlib.util, os, signal, sys
q = importlib.util.spec_from_file_location("vm", {H + "/vm.py"!r}); v = importlib.util.module_from_spec(q); q.loader.exec_module(v)
real, asked = v.{where}, []
def f(*a):
    r = real(*a)
    if not asked: asked.extend(os.kill(os.getpid(), signal.SIG{how}) for _ in "12")
    return r
v.{where} = f
signal.signal(signal.SIGTERM, lambda *_: sys.exit("asked to stop"))
v.hunting(False, 55, 60)'''
            r = subprocess.run(
                [sys.executable, '-c', P],
                env={**self.env, 'VM_HUNT': '0'},
                capture_output=True,
                text=True,
                stdin=subprocess.DEVNULL,
                timeout=60,
            )
            self.assertIn('ASKED TO STOP', r.stderr, (where, how))
            self.assertEqual(r.returncode, 1)
            self.assertEqual(self.there(), [])
            self.assertTrue(self.book() and all(x['done'] and not x['cost'] for x in self.book()))
            with open(self.T + '/state.json') as f:
                self.assertIsNone(json.load(f).get('vm'))

    def test_would_azure_take_an_order(self):
        self.assertIn('prep comes first', self.vm('ask', code=1))
        self.vm('prep', 'southcentralus')
        self.assertIn('would take an order', self.vm('ask'))
        with open(self.T + '/fake/asked.json') as f:
            P = json.load(f)
        self.assertEqual((P['machine']['value'], P['autoShutdown']['value']), (True, False))
        self.change(factor=True)
        self.assertIn('az login', self.vm('ask', code=1))
        self.assertEqual((self.there(), self.book()), ([], []))

    def test_second_region(self):
        self.world(noroom=3, says=True)
        c, t = self.hunt('southcentralus,centralus')
        self.assertEqual(c, 0, t)
        P = json.load(open(self.T + '/fake/params.json'))
        self.assertEqual((P['location']['value'], P['zone']['value']), ('centralus', '1'))
        self.assertIn('location=centralus', self.calls())
        self.vm('down')
        self.assertEqual(self.there(), [])


if __name__ == '__main__':
    unittest.main(verbosity=2, warnings='ignore')
