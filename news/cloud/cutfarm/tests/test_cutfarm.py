"""python3 tests/test_cutfarm.py [Test.<name>]: cutfarm.py without any account, 8 minutes.

Everything is pretended (Azure, storage, identity, money, the two cutting programs): it reaches no network, starts
nothing, spends nothing. The computers are the real `cutfarm.py machine` and watchdog.py as separate processes here.
"""

import base64, importlib.util, io, json, os, re, shutil, signal, subprocess, sys, tarfile, tempfile, threading, time, unittest, urllib.parse

sys.dont_write_bytecode = True
H = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sp = importlib.util.spec_from_file_location('test_vm', H + '/../vm/tests/test_vm.py')
V = importlib.util.module_from_spec(sp)
sp.loader.exec_module(V)
CUT = r'''import json, os, sys, time, hashlib
clip, mask, n, late, out = sys.argv[1:6]; b = open(clip, 'rb').read(); T = os.environ['TOY']; open(T + '/log', 'a').write(b.decode() + ' ' + late + '\n'); w = json.load(open(T + '/ways.json')); time.sleep(w.get('time', .3)); print('words of the program')
if b'BAD' in b: sys.exit('this clip cannot be cut')
assert open(mask, 'rb').read() == b'mask'; who = open(sys.argv[6] + '/portrait.png', 'rb').read().decode(); assert sys.argv[7:] == ['--neck', '600']; os.makedirs(out)
for i in range(int(n) - (b'SHORT' in b)): open(f'{out}/f-{i:04d}.webp', 'wb').write(f'{b.decode()} late {late} {who} {i} '.encode() * 20)
print(json.dumps({'canvas': [1200, 1290]}))
'''
SOFT = 'import sys, json, os; assert sys.argv[1] == "soften"; f = sys.argv[2] + "/f-0000.webp"; b = open(f, "rb").read(); open(f, "wb").write(b + b"soft"); print(json.dumps({"0000": [.3, .2]}))\n'
FAM = {
    'Standard_F8as_v7': 'StandardFasv7Family',
    'Standard_F8als_v7': 'StandardFalsv7Family',
    'Standard_F8ams_v7': 'StandardFamsv7Family',
    'Standard_F8ams_v6': 'StandardFamsv6Family',
    'Standard_F2as_v7': 'StandardFasv7Family',
    'Standard_F2ams_v7': 'StandardFamsv7Family',
    'Standard_F2ams_v6': 'StandardFamsv6Family',
}


class Cloud(V.Store):
    """the storage of ../vm/tests with the rule the common list needs (If-None-Match), and Azure itself: orders,
    computers, limits. A computer is a folder with two processes"""

    def __init__(self, T):
        super().__init__()
        self.T, self.there, self.dep, self.vms, self.pids, self.dead, self.params, self.calls = (
            T,
            [],
            {},
            {},
            {},
            {},
            {},
            [],
        )
        self.notfree, self.late, self.conflict, self.used, self.stuck = set(), {}, 0, {}, ''
        me, L, R = self, threading.RLock(), self.s.RequestHandlerClass
        old = R.go

        def go(q):
            u = urllib.parse.urlsplit(q.path)
            p = u.path
            if p.startswith('/subscriptions/') and not p.endswith('/deallocate'):
                body = q.rfile.read(int(q.headers.get('Content-Length') or 0))
                with L:
                    c, x = me.azure(q.command, p, json.loads(body or b'null'))
                return q.out(c, json.dumps(x).encode())
            if p.endswith('/deallocate'):
                me.kill(p.split('/')[-2])
                me.vms.get(p.split('/')[-2], {}).update(power='deallocated')
            n = p.lstrip('/')
            if q.headers.get('If-None-Match') == '*':
                b = q.rfile.read(int(q.headers['Content-Length']))
                with L:
                    if n in me.b:
                        return q.out(409)
                    me.b[n] = b
                    return q.out(201)
            # the real storage keeps what is deleted for 14 days
            if q.command == 'DELETE' and n in me.b:
                me.dead[n] = me.b[n]
            old(q)

        # a computer that is switched off does not wait for its answer
        R.do_GET = R.do_PUT = R.do_POST = R.do_DELETE = go
        self.wrong = []
        self.s.handle_error = lambda *a: isinstance(e := sys.exc_info()[1], ConnectionError) or self.wrong.append(
            repr(e)
        )

    def kill(self, n):
        for x in self.pids.pop(n, []):
            try:
                os.killpg(x.pid, signal.SIGKILL)
            except OSError:
                pass
            x.wait()

    def azure(self, how, p, body):
        self.calls.append(how + ' ' + p)
        no = (404, {'error': {'code': 'ResourceNotFound'}})
        x = p.split('/')
        n = x[-1]
        props = lambda d: {'name': d, 'properties': {'provisioningState': self.dep[d]}}
        if p.endswith('/usages'):
            u = dict(self.used.get(x[-2], {}))
            for v in self.vms.values():
                if v['region'] == x[-2]:
                    u['cores'] = u.get('cores', 0) + v['cores']
                    u[FAM[v['size']]] = u.get(FAM[v['size']], 0) + v['cores']
            return 200, {
                'value': [
                    {'name': {'value': k}, 'limit': 34 if k == 'cores' else 10, 'currentValue': u.get(k, 0)}
                    for k in ['cores', *sorted(set(FAM.values()))]
                ]
            }
        if n == 'Microsoft.DevTestLab':
            return 200, {'registrationState': 'NotRegistered'}
        if n == 'resources':
            return 200, {'value': [{'name': r.split('/')[-1]} for r in self.there]}
        if n == 'deployments':
            return 200, {'value': [props(d) for d in self.dep]}
        if n == 'operations':
            return 200, {
                'value': (
                    [{'properties': {'statusMessage': {'error': {'code': 'AllocationFailed'}}}}]
                    if self.dep.get(x[-2]) == 'Failed'
                    else []
                )
            }
        if '/deployments/' in p:
            if how == 'GET':
                return (200, props(n)) if n in self.dep else (404, {'error': {'code': 'DeploymentNotFound'}})
            if how == 'PUT':
                return self.make(n, body['properties'])
            self.dep[x[-2]] = 'Canceled'
            return 200, {}
        if n == 'instanceView':
            return (
                (200, {'statuses': [{'code': 'PowerState/' + self.vms[x[-2]]['power']}]}) if x[-2] in self.vms else no
            )
        if how == 'GET':
            return (200, {}) if p in self.there else no
        if how == 'DELETE':
            if p not in self.there:
                return no
            if self.conflict:
                self.conflict -= 1
                return 409, {'error': {'code': 'Conflict', 'message': 'concurrent request'}}
            if self.stuck and self.stuck in p:
                return 409, {'error': {'code': 'OperationNotAllowed'}}
            self.there.remove(p)
            if '/virtualMachines/' in p:
                self.kill(n)
                self.vms.pop(n)
                self.there[:] = [r for r in self.there if not r.split('/')[-1].startswith(n + '-')]
            return 202, {}
        raise AssertionError(how + p)

    def make(self, n, d):
        assert n not in self.dep, 'the same order twice'
        P = {k: v['value'] for k, v in d['parameters'].items()}
        self.params[n] = (d['template'], P)
        b = '/subscriptions/S/resourceGroups/films/providers/'
        self.there += [
            b + f'Microsoft.Network/publicIPAddresses/{n}-ip',
            b + f'Microsoft.Network/networkInterfaces/{n}-nic',
        ]
        if P['vmSize'] in self.notfree or P['location'] in self.notfree:
            self.dep[n] = 'Failed'
            return 201, {}
        self.there += [b + f'Microsoft.Compute/virtualMachines/{n}', b + f'Microsoft.Compute/disks/{n}-os']
        self.dep[n] = 'Succeeded'
        self.vms[n] = {
            'region': P['location'],
            'size': P['vmSize'],
            'cores': 2 if '_F2' in P['vmSize'] else 8,
            'power': 'running',
        }
        D = f'{self.T}/{n}'
        os.makedirs(D)
        y = base64.b64decode(P['customData']).decode()
        assert y.startswith('#cloud-config\n')
        t = re.search(r"b64decode\('([^']+)'\)", y)[1]
        with tarfile.open(fileobj=io.BytesIO(base64.b64decode(t))) as f:
            f.extractall(D, filter='data')
        A = D + '/opt/gpagent'
        C = json.load(open(A + '/config.json'))
        C.update(root=D + '/root', beat=D + '/beat', last=D + '/off')
        json.dump(C, open(A + '/config.json', 'w'))
        w = self.late.get(P['location'], 0)
        e = dict(os.environ, GPAGENT=A + '/config.json', TOY=self.T)
        self.pids[n] = [
            subprocess.Popen(
                ['sh', '-c', f'sleep {w}; exec "$@"', 'x', sys.executable, A + '/' + x[0], *x[1:]],
                env=e,
                stdout=open(f'{D}/{i}.out', 'w'),
                stderr=subprocess.STDOUT,
                stdin=subprocess.DEVNULL,
                start_new_session=True,
            )
            for i, x in enumerate((['cutfarm.py', 'machine'], ['watchdog.py', A + '/config.json']))
        ]
        return 201, {}


class Test(unittest.TestCase):
    def setUp(self):
        self.T = tempfile.mkdtemp(dir='/dev/shm', prefix='cutfarm-test-')
        self.S = Cloud(self.T)
        self.P = []
        az = self.T + '/az'
        open(az, 'w').write('#!/bin/sh\necho pretend-token\n')
        os.chmod(az, 0o755)
        self.ways()
        [os.makedirs(self.T + x) for x in ('/money', '/works', '/shop/data', '/azure', '/lines')]
        V.own_guard(self.T + '/money')
        open(self.T + '/money/books.py', 'w').write('_T = [None, 0]\ndef sync(must=False, names=()): return True\n')
        json.dump(
            {
                'bases': {
                    r: {'pack': 'p', 'client': 'cid', 'at': 0} for r in ('southcentralus', 'centralus', 'westus3')
                },
                'sub': 'S',
            },
            open(self.T + '/vm.json', 'w'),
        )
        open(self.T + '/cutout.py', 'w').write(CUT)
        open(self.T + '/mouth.py', 'w').write(SOFT)
        C = self.T + '/character'
        [os.makedirs(C + x) for x in ('/face', '/outfits/blue/lines/en/bye/cut', '/lines/en/bye/cut')]
        [open(f'{C}/{n}', 'w').write('soften.py') for n in ('face/cutout.py', 'face/mouth.py', 'face.task')]
        open(C + '/character.example.json', 'w').write('{}')
        [
            open(C + d + '/' + n, 'w').write('blue' if d else 'suit')
            for d in ('', '/outfits/blue')
            for n in ('portrait.png', 'portrait-mask.npz')
        ]
        [
            open(f'{C}{d}/lines/en/bye/cut/f-{i:04d}.webp', 'w').write(f'line {d} {i} ' * 20)
            for d in ('', '/outfits/blue')
            for i in range(9)
        ]
        [
            json.dump({'frames': 9, 'canvas': [1200, 1290]}, open(f'{C}{d}/lines/en/bye/line.json', 'w'))
            for d in ('', '/outfits/blue')
        ]
        open(C + '/common.py', 'w').write(f'''import json, os
H, K, LATE, FROM = {C!r}, {{'soften': {{'knee': 1}}, 'neck': 600}}, -2, {{'x.onnx': 1, 'face.task': 1}}
def character(): return K
def model(n): return f'{{H}}/{{n}}'
def outfit_folder(o=None): return f'{{H}}/outfits/{{o}}' if o else H
def line_folder(n, o=None): return f'{{outfit_folder(o)}}/lines/{{n}}'
def write_json(p, d): json.dump(d, open(p + '.tmp', 'w'), indent=1); os.replace(p + '.tmp', p)
''')
        self.work('aen', 'news-a', 'en', {'M1': {}, 'M2': {'late': -2.75}, 'M3': {'frames': 12}}, 'blue')
        self.work('ate', 'news-a', 'te', {'M1': {}, 'M2': {}})
        u = self.S.url
        self.conf = {
            'imds': u,
            'arm': u,
            'plain': self.T,
            'step': 0.2,
            'tell': 0.4,
            'look': 0.3,
            'own': 1,
            'wait': 25,
            'minute': 2,
            'again': 0.3,
            'slots': 2,
        }
        self.env = dict(
            os.environ,
            AZ=az,
            VM_URL=u + '/media',
            VM_MONEY=self.T + '/money',
            VM_STATE=self.T + '/vm.json',
            CUT_ARM=u,
            CUT_PRESENTER=C,
            NEWS_WORK=self.T + '/news',
            CUT_WORK=self.T + '/tmp',
            CUT_STATE=self.T + '/state.json',
            CUT_DONE=self.T + '/done.json',
            CUT_LOGS=self.T + '/logs',
            CUT_STARTS=self.T + '/starts.json',
            CUT_AZURE=self.T + '/azure',
            CUT_NOPROGRAMS='1',
            CUT_STEP='0.3',
            CUT_GAP='0.3',
            CUT_LOOK='0.2',
            CUT_QUIET='5',
            CUT_BOOT='25',
            CUT_SLOW='30',
            CUT_CONF=json.dumps(self.conf),
            no_proxy='127.0.0.1',
            NO_PROXY='127.0.0.1',
        )
        [self.env.pop(x, 0) for x in ('CUT_NAME', 'CUT_PRE')]

    def tearDown(self):
        [p.kill() for p in self.P if p.poll() is None]
        [p.wait() for p in self.P]
        for n in list(self.S.pids):
            self.S.kill(n)
        self.S.s.shutdown()
        self.S.s.server_close()
        shutil.rmtree(self.T, ignore_errors=True)

    def ways(self, **k):
        json.dump(k, open(self.T + '/ways.json', 'w'))

    def work(self, w, film, lang, ms, outfit=None):
        W = f'{self.T}/works/{w}'
        os.makedirs(W + '/clips')
        os.makedirs(f'{self.T}/shop/data/{film}/{lang}', exist_ok=True)
        json.dump(
            {
                'video': w,
                **({'outfit': outfit} if outfit else {}),
                'moments': [
                    {'id': i, 'frames': 6, **({} if m.get('line') else {'state': 'made'}), **m} for i, m in ms.items()
                ],
            },
            open(W + '/job.json', 'w'),
        )
        for i in ms:
            open(f'{W}/clips/{i}.mp4', 'w').write(f'private {w} {i}')
            open(f'{W}/clips/{i}-m.mkv', 'w').write('mask')

    def host(self, film, lang):
        return f'{self.T}/shop/data/{film}/{lang}/host'

    def J(self, film='news-a', lang='en'):
        p = self.host(film, lang) + '/host.json'
        return {k: v['version'] for k, v in json.load(open(p)).items()} if os.path.exists(p) else {}

    def pic(self, film, lang, i, n=1):
        return open(f'{self.host(film, lang)}/{i}/f-{n:04d}.webp').read().replace('private ', '')[:40]

    def cut(self):
        return sorted(open(self.T + '/log').read().split('\n')[:-1]) if os.path.exists(self.T + '/log') else []

    def ledger(self):
        return json.load(open(self.T + '/money/ledger.json')) if os.path.exists(self.T + '/money/ledger.json') else []

    def farm(self, *a, code=0, **e):
        r = subprocess.run(
            [sys.executable, H + '/cutfarm.py', *map(str, a)],
            env={**self.env, **e},
            capture_output=True,
            text=True,
            stdin=subprocess.DEVNULL,
            timeout=200,
        )
        t = r.stdout + r.stderr
        if os.environ.get('SHOW'):
            print(t)
        if code is not None:
            self.assertEqual(r.returncode, code, t)
        return t

    def go(self, *a, **k):
        return self.farm(
            'run', self.T + '/works', self.T + '/shop', *(a or ('aen:news-a:en', 'ate:news-a:te')), '--go', **k
        )

    def begin(self, *a, **e):
        p = subprocess.Popen(
            [
                sys.executable,
                H + '/cutfarm.py',
                'run',
                self.T + '/works',
                self.T + '/shop',
                *(a or ('aen:news-a:en', 'ate:news-a:te')),
                '--go',
            ],
            env={**self.env, **e},
            stdout=open(self.T + '/out', 'a'),
            stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL,
        )
        self.P.append(p)
        return p

    def clean(self):
        """nothing left behind: no computer, disk, card or address, no process, nothing private in the storage,
        everything booked, no run in the book, no half folder in a film"""
        self.assertEqual((self.S.there, self.S.pids, self.S.wrong), ([], {}, []))
        self.assertEqual([n for n in self.S.b if '/run/' in n], [])
        A = b''.join([*self.S.b.values(), *self.S.dead.values()])
        [self.assertNotIn(x, A) for x in (b'private', self.T.encode() + b'/works', b'soften.py')]
        self.assertFalse(os.path.exists(self.T + '/state.json.key'))
        self.assertTrue(all(x.get('done') for x in self.ledger()))
        self.assertIsNone(json.load(open(self.T + '/state.json'))['run'])
        self.assertEqual([d for a, ds, _ in os.walk(self.T + '/shop') for d in ds if 'cutfarm' in d], [])

    def test_plan_starts_nothing(self):
        t = self.farm('run', self.T + '/works', self.T + '/shop', 'aen:news-a:en', 'ate:news-a:te')
        self.assertIn('Nothing was started', t)
        self.assertIn('5 clips to cut', t)
        self.assertIn('no own lip measure yet', t)
        self.assertEqual((self.S.b, self.S.dep, self.ledger()), ({}, {}, []))
        self.assertFalse(os.path.exists(self.host('news-a', 'en')))
        for a, w in (
            ('aen:-:en', 'must be <work>:<film>:<lang>'),
            ('aen:news-a', 'must be'),
            ('aen:news-b:en', 'there is no film'),
            ('x:news-a:en', 'there is no work'),
            ('aen:news-a:en:M9', 'has no clip M9'),
        ):
            self.assertIn(w, self.farm('run', self.T + '/works', self.T + '/shop', a, '--go', code=1))
        self.assertEqual(self.S.dep, {})

    def test_normal(self):
        os.makedirs(self.host('news-a', 'en') + '/M1')
        open(self.host('news-a', 'en') + '/M1/f-0000.webp', 'w').write('old')
        open(self.host('news-a', 'en') + '/M1/f-0099.webp', 'w').write('old')
        json.dump(
            {'M1': {'frames': 6, 'version': 4, 'canvas': [1, 1]}, 'M7': {'frames': 9, 'version': 2, 'canvas': [1, 1]}},
            open(self.host('news-a', 'en') + '/host.json', 'w'),
        )
        L = self.env['CUT_PRESENTER'] + '/lines/en/bye/cut'
        os.symlink(L, self.host('news-a', 'en') + '/M2')
        # the link went, the line stayed
        t = self.go()
        self.assertIn('every clip is done', t)
        self.assertEqual(self.J(), {'M1': 5, 'M2': 1, 'M3': 1, 'M7': 2})
        self.assertEqual(self.J('news-a', 'te'), {'M1': 1, 'M2': 1})
        self.assertEqual(len(os.listdir(L)), 9)
        self.assertEqual(self.pic('news-a', 'en', 'M2'), 'aen M2 late -2.75 blue 1 aen M2 late -2.75 bl'[:40])
        self.assertEqual(self.pic('news-a', 'te', 'M1')[:22], 'ate M1 late -2 suit 1 ')
        self.assertEqual(sorted(os.listdir(self.host('news-a', 'en') + '/M3')), [f'f-{i:04d}.webp' for i in range(12)])
        self.assertEqual(sorted(os.listdir(self.host('news-a', 'en') + '/M1')), [f'f-{i:04d}.webp' for i in range(6)])
        self.assertTrue(open(self.host('news-a', 'en') + '/M1/f-0000.webp').read().endswith('soft'))
        self.assertEqual(
            json.load(open(self.host('news-a', 'en') + '/host.json'))['M3'],
            {'frames': 12, 'version': 1, 'canvas': [1200, 1290]},
        )
        self.clean()
        l = self.ledger()
        self.assertEqual(len(l), 3)
        self.assertTrue(all(x['gpu'].startswith('VM-cut-') for x in l))
        self.assertTrue(0 < sum(x['cost'] for x in l) < 0.06)
        regions = {P['location'] for _, P in self.S.params.values()}
        self.assertEqual(len(regions), 2)
        T, P = next(iter(self.S.params.values()))
        self.assertEqual(T['parameters']['customData']['type'], 'secureString')
        self.assertNotIn('pretend-token', base64.b64decode(P['customData']).decode())
        self.assertIn('VM', self.farm('cost') + 'VM')
        # nothing has changed
        t = self.go()
        self.assertIn('nothing to cut', t)
        self.assertEqual(len(self.cut()), 5)
        self.assertEqual(self.J()['M1'], 5)
        J = json.load(open(self.T + '/works/aen/job.json'))
        J['moments'][0]['late'] = -3.25
        json.dump(J, open(self.T + '/works/aen/job.json', 'w'))
        t = self.go()
        self.assertIn('1 clips to cut: aen M1', t)
        self.assertEqual(self.J()['M1'], 6)
        self.assertIn('late -3.25', self.pic('news-a', 'en', 'M1'))
        self.go('ate:news-a:te:M2', '--again')
        self.assertEqual(self.J('news-a', 'te'), {'M1': 1, 'M2': 2})
        self.clean()

    def test_finished_lines_and_what_is_not_made(self):
        self.work(
            'ben', 'news-b', 'en', {'M1': {}, 'M2': {'state': 'to make'}, 'M7': {'line': 'en/bye', 'frames': 9}}, 'blue'
        )
        os.makedirs(self.host('news-b', 'en'))
        os.symlink(self.env['CUT_PRESENTER'] + '/lines/en/bye/cut', self.host('news-b', 'en') + '/M7')
        t = self.go('ben:news-b:en', code=1)
        self.assertIn('ben M2 is not made yet', t)
        self.assertEqual(self.J('news-b'), {'M1': 1, 'M7': 1})
        self.assertIn('line /outfits/blue 1', self.pic('news-b', 'en', 'M7'))
        self.assertFalse(os.path.islink(self.host('news-b', 'en') + '/M7'))
        t = self.go('ben:news-b:en', code=1)
        self.assertIn('is there already', t)
        self.assertEqual(self.J('news-b'), {'M1': 1, 'M7': 1})
        self.clean()

    def test_bad_clips_are_named_and_the_others_kept(self):
        open(self.T + '/works/aen/clips/M2.mp4', 'w').write('BAD')
        open(self.T + '/works/ate/clips/M1.mp4', 'w').write('SHORT')
        t = self.go(code=1)
        self.assertIn('failed twice: ', t)
        self.assertRegex(t, r'aen M2 \(news-a en\):.*this clip cannot be cut')
        self.assertRegex(t, r'ate M1 \(news-a te\):.*5 pictures in place of 6')
        self.assertEqual((self.J(), self.J('news-a', 'te')), ({'M1': 1, 'M3': 1}, {'M2': 1}))
        self.clean()
        self.assertEqual(len([x for x in self.cut() if x.startswith('BAD')]), 2)
        time.sleep(0.05)
        for w, b in (('aen/clips/M2.mp4', 'aen M2'), ('ate/clips/M1.mp4', 'ate M1')):
            open(f'{self.T}/works/{w}', 'w').write(b)
        t = self.go()
        self.assertIn('2 clips to cut', t)
        self.assertEqual(self.J(), {'M1': 1, 'M2': 1, 'M3': 1})
        self.clean()

    def test_a_clip_is_changed_meanwhile(self):
        self.ways(time=4)
        p = self.begin()
        V.until(lambda: len(self.cut()) >= 4, 60, 'the clips are being cut')
        open(self.T + '/works/aen/clips/M1.mp4', 'w').write('aen M1 repaired')
        self.assertEqual(p.wait(90), 1)
        t = open(self.T + '/out').read()
        self.assertIn('CHANGED MEANWHILE, call again for: aen M1', t)
        self.assertEqual(self.J(), {'M2': 1, 'M3': 1})
        self.clean()
        self.ways()
        self.go()
        self.assertIn('repaired', self.pic('news-a', 'en', 'M1'))
        self.clean()

    def test_a_computer_dies(self):
        self.ways(time=5)
        p = self.begin()
        n = V.until(
            lambda: next(
                (n for n in self.S.vms if len([x for x in self.S.b if '/q/' in x and x.endswith('.claim')]) >= 4), None
            ),
            60,
            'clips are taken',
        )
        self.S.kill(n)
        p.wait(150)
        t = open(self.T + '/out').read()
        self.assertIn('is given out again', t)
        self.assertEqual((p.returncode, len(self.J()), len(self.J('news-a', 'te'))), (0, 3, 2), t)
        self.clean()

    def test_no_room_for_a_kind(self):
        self.S.notfree = {'Standard_F8als_v7'}
        t = self.go()
        self.assertIn('did not start: AllocationFailed', t)
        self.assertEqual(len(self.J()), 3)
        self.clean()
        self.assertEqual(sorted(x['cost'] > 0 for x in self.ledger())[0], False)

    def test_no_room_anywhere(self):
        self.S.notfree = {'westus3', 'centralus', 'southcentralus'}
        t = self.go(code=1)
        self.assertIn('no computer is left', t)
        self.assertIn('NOT CUT', t)
        self.assertIn('no computer came to it', t)
        self.clean()
        self.assertEqual(sum(x['cost'] for x in self.ledger()), 0)

    def test_slow_networks(self):
        self.S.late = {'southcentralus': 25, 'centralus': 25}
        t = self.go(CUT_SLOW='2')
        self.assertIn('2 of the computers gave no sign for 2 s', t)
        self.assertEqual(len(self.J()), 3)
        self.clean()
        self.assertEqual({k.split()[0] for k in json.load(open(self.T + '/starts.json'))}, {'westus3'})

    def test_killed_and_called_again(self):
        self.ways(time=2.5)
        p = self.begin()
        V.until(lambda: len([x for x in self.S.b if x.endswith('.claim')]) >= 3, 60, 'clips are taken')
        p.kill()
        p.wait()
        n = len(self.S.dep)
        self.assertIn('NO PROGRAM FOLLOWS', self.farm('state'))
        t = self.go()
        self.assertIn('was interrupted: it goes on first', t)
        self.assertIn('nothing to cut', t)
        self.assertEqual((len(self.S.dep), len(self.cut()), len(self.J())), (n, 5, 3))
        self.clean()

    def test_killed_for_good(self):
        """nobody calls again: the computers finish and switch themselves off"""
        p = self.begin()
        V.until(lambda: len([x for x in self.S.b if x.endswith('.claim')]) >= 1, 60, 'clips are taken')
        p.kill()
        p.wait()
        V.until(lambda: all(v['power'] == 'deallocated' for v in self.S.vms.values()), 60, 'they switch themselves off')
        t = self.farm('down')
        self.assertEqual(len(self.J()), 3, t)
        self.clean()

    def test_asked_to_stop(self):
        self.ways(time=20)
        p = self.begin()
        V.until(lambda: len(self.cut()) >= 2, 60, 'the clips are being cut')
        p.terminate()
        p.wait(60)
        t = open(self.T + '/out').read()
        self.assertIn('asked to stop', t)
        self.assertEqual(p.returncode, 1)
        self.clean()

    def test_down_ends_another_program(self):
        self.ways(time=20)
        p = self.begin()
        V.until(lambda: len(self.cut()) >= 2, 60, 'the clips are being cut')
        t = self.farm('down')
        p.wait(5)
        self.assertIn('is told to stop', t)
        self.clean()

    def test_the_state_is_lost(self):
        self.ways(time=20)
        p = self.begin()
        V.until(lambda: len(self.cut()) >= 2, 60, 'the clips are being cut')
        p.kill()
        p.wait()
        for x in ('/state.json', '/state.json.key'):
            os.remove(self.T + x)
        self.assertIn('there is a rest of another run', self.go(code=1))
        self.farm('state')
        t = self.farm('down')
        self.assertIn('a run that no file here knows', t)
        self.clean()

    def test_two_at_once(self):
        self.ways(time=2)
        a = self.begin('aen:news-a:en')
        V.until(lambda: self.S.dep, 30, 'an order')
        t = self.go('ate:news-a:te')
        self.assertIn('this one waits until it has ended', t)
        self.assertEqual(a.wait(5), 0)
        self.assertEqual((len(self.J()), len(self.J('news-a', 'te'))), (3, 2))
        self.clean()

    def test_the_disk_is_full(self):
        t = self.go(CUT_FREE='1e15', code=1)
        self.assertIn('waits in', t)
        self.assertIn('Make room', t)
        self.assertEqual(self.J(), {})
        self.clean()
        t = self.farm('bring')
        self.assertEqual((len(self.J()), len(self.J('news-a', 'te'))), (3, 2))
        self.assertIn('nothing to cut', self.go())

    def test_azure_does_not_take_an_order(self):
        self.S.conflict = 3
        t = self.go()
        self.clean()
        self.assertNotIn('Conflict', t)

    def test_not_deleted(self):
        self.S.stuck = '/virtualMachines/'
        t = self.go(code=1, CUT_LONG='4')
        self.assertIn('!!! NOT DELETED', t)
        self.assertEqual(len(self.J()), 3)
        self.S.stuck = ''
        self.farm('down')
        self.clean()

    def test_the_money_book_says_no(self):
        g = open(self.T + '/money/guard.py').read()
        open(self.T + '/money/guard.py', 'w').write(g + '\ndef order(*a, **k): return "the pretended book says no"\n')
        t = self.go(code=1)
        self.assertIn('REFUSED: the pretended book says no', t)
        self.assertEqual(self.S.dep, {})
        self.clean()

    def test_a_drawing_group_keeps_its_cores(self):
        for f in ('farm', 'farm2'):
            os.makedirs(f'{self.T}/azure/{f}')
            json.dump({'run': {'id': 1}}, open(f'{self.T}/azure/{f}/state.json', 'w'))
        t = self.farm('run', self.T + '/works', self.T + '/shop', 'aen:news-a:en')
        self.assertIn('its drawing group is at work: at most 2', t)
        self.assertIn('2 computers: Standard_F8als_v7 in westus3, Standard_F8as_v7 in westus3', t)
        os.makedirs(self.T + '/azure/farm3')
        json.dump({'run': {'id': 1}}, open(self.T + '/azure/farm3/state.json', 'w'))
        self.S.used = {'westus3': {'cores': 32}}
        self.go()
        self.assertEqual(
            sorted((P['location'], P['vmSize']) for _, P in self.S.params.values()),
            [(g, 'Standard_F2as_v7') for g in ('centralus', 'southcentralus', 'westus3')],
        )
        self.assertEqual(len(self.J()), 3)
        self.clean()
        self.S.used = {g: {'cores': 34} for g in ('westus3', 'centralus', 'southcentralus')}
        self.assertIn('no computer may be started now', self.go('--again', 'aen:news-a:en', code=1))


if __name__ == '__main__':
    unittest.main(verbosity=2, warnings='ignore')
