"""python3 tests/test_farm.py [Farm.<test>]: farm.py without any account, 4 minutes.

Storage, identity and Azure are pretended: it reaches no network, starts nothing, spends nothing. The "computers" are the
real `farm.py machine`, agent.py and watchdog.py as separate processes here, unpacked from the order's own start file.
They draw a toy film (toy.py): its pieces are text files. Needs root for two tests (a closed root folder, a full disk).
"""

import importlib.util, json, os, re, shutil, signal, subprocess, sys, tempfile, time, unittest

H = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sp = importlib.util.spec_from_file_location('test_vm', H + '/../vm/tests/test_vm.py')
V = importlib.util.module_from_spec(sp)
sp.loader.exec_module(V)
RENDER = '''import json, os, sys, time
i = sys.argv[1]; T = os.environ['TOY']; o = os.environ['SHM'] + '/out'; os.makedirs(o, exist_ok=True); w = json.load(open(T + '/ways.json')); open(T + '/log', 'a').write(i + '\\n')
if i in w.get('bad', []): sys.exit('this piece cannot be drawn')
if i in w.get('once', []) and not os.path.exists(T + '/once-' + i): open(T + '/once-' + i, 'w'); sys.exit('failed the first time')
time.sleep(w.get('slow', {}).get(i, w.get('time', .3))); open(f'{o}/{i}.mp4', 'w').write('picture ' + i)
'''


class Store(V.Store):
    """the storage of ../vm/tests, with the rule the common list needs: a name can be made only once (If-None-Match)"""

    def __init__(self, fake):
        import threading

        super().__init__()
        self.dead = {}
        me, L, R = self, threading.Lock(), self.s.RequestHandlerClass
        old = R.go

        def go(q):
            p = q.path.lstrip('/').split('?')[0]
            if q.headers.get('If-None-Match') == '*':
                b = q.rfile.read(int(q.headers['Content-Length']))
                with L:
                    if p in me.b:
                        return q.out(409)
                    me.b[p] = b
                    return q.out(201)
            # the real storage keeps what is deleted for 14 days
            if q.command == 'DELETE' and p in me.b:
                me.dead[p] = me.b[p]
            if p.endswith('/deallocate'):
                open(f'{fake}/deallocated-{p.split("/")[-2]}', 'w')
            old(q)

        R.do_GET = R.do_PUT = R.do_POST = R.do_DELETE = go


class Farm(unittest.TestCase):
    def setUp(self):
        self.T = tempfile.mkdtemp()
        self.F = self.T + '/fake'
        for x in ('/fake', '/money', '/film/pieces'):
            os.makedirs(self.T + x)
        self.S = Store(self.F)
        az = self.T + '/az'
        shutil.copy(H + '/tests/fake_az.py', az)
        os.chmod(az, 0o755)
        self.world()
        self.P = []
        V.own_guard(self.T + '/money')
        open(self.T + '/money/books.py', 'w').write('def sync(must=False, names=()): return True\n')
        json.dump(
            {'bases': {r: {'pack': 'p', 'client': 'cid', 'at': 0} for r in ('southcentralus', 'centralus')}},
            open(self.T + '/vm.json', 'w'),
        )
        open(self.T + '/film/render.py', 'w').write(RENDER)
        open(self.T + '/film/face.txt', 'w').write('a private picture')
        self.film({f'{i:02d}': 30 + 10 * i for i in range(12)})
        self.ways()
        u = self.S.url
        self.conf = {
            'imds': u,
            'arm': u,
            'plain': self.T,
            'step': 0.2,
            'tell': 0.4,
            'look': 0.3,
            'own': 1,
            'wait': 6,
            'minute': 2,
            'again': 0.3,
            'slots': 2,
        }
        self.env = dict(
            os.environ,
            AZ=az,
            FAKE=self.F,
            TOY=self.T + '/film',
            FARM_EXTRA=H + '/tests/toy.py',
            VM_URL=u + '/media',
            VM_MONEY=self.T + '/money',
            VM_STATE=self.T + '/vm.json',
            VM_WAIT='0.1',
            FARM_STATE=self.T + '/state.json',
            FARM_BACK=self.T + '/back',
            FARM_SUMS=self.T + '/sums.json',
            FARM_STEP='0.4',
            FARM_GAP='0.3',
            FARM_QUIET='5',
            FARM_BOOT='20',
            FARM_CONF=json.dumps(self.conf),
            no_proxy='127.0.0.1',
            NO_PROXY='127.0.0.1',
        )

    def tearDown(self):
        [p.kill() for p in self.P if p.poll() is None]
        [p.wait() for p in self.P]
        w = self.w()
        for l in w['pids'].values():
            for p in l:
                try:
                    os.killpg(p, signal.SIGKILL)
                except OSError:
                    pass
        self.S.s.shutdown()
        self.S.s.server_close()
        shutil.rmtree(self.T, ignore_errors=True)

    def world(self, **k):
        json.dump(
            {
                'quota': {
                    'StandardDsv6Family': 10,
                    'StandardFalsv6Family': 10,
                    'StandardFasv6Family': 10,
                    'standardFSv2Family': 10,
                    'cores': 34,
                },
                'there': [],
                'deployments': {},
                'notfree': [],
                'pids': {},
                'vms': {},
                **k,
            },
            open(self.F + '/world.json', 'w'),
        )

    def w(self):
        return json.load(open(self.F + '/world.json'))

    def film(self, d):
        json.dump(d, open(self.T + '/film/film.json', 'w'))

    def ways(self, **k):
        json.dump(k, open(self.T + '/film/ways.json', 'w'))

    def drawn(self):
        return open(self.T + '/film/log').read().split() if os.path.exists(self.T + '/film/log') else []

    def here(self):
        return sorted(f[:-4] for f in os.listdir(self.T + '/film/pieces'))

    def book(self):
        return [x for x in self.ledger() if not x['job'].endswith('-data')]

    def ledger(self):
        return json.load(open(self.T + '/money/ledger.json')) if os.path.exists(self.T + '/money/ledger.json') else []

    def farm(self, *a, code=0, **e):
        r = subprocess.run(
            [sys.executable, H + '/farm.py', *map(str, a)],
            env={**self.env, **e},
            capture_output=True,
            text=True,
            stdin=subprocess.DEVNULL,
            timeout=150,
        )
        t = r.stdout + r.stderr
        if os.environ.get('SHOW'):
            print(t)
        if code is not None:
            self.assertEqual(r.returncode, code, t)
        return t

    def begin(self, *a):
        p = subprocess.Popen(
            [sys.executable, H + '/farm.py', 'run', '--go', *a, 'toy'],
            env=self.env,
            stdout=open(self.T + '/out', 'a'),
            stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL,
        )
        self.P.append(p)
        return p

    def clean(self):
        """nothing left behind: no machine, disk, card or address, no process, nothing private in the container,
        everything booked, no run in the book"""
        w = self.w()
        self.assertEqual((w['there'], w['pids']), ([], {}))
        self.assertEqual([n for n in self.S.b if '/run/' in n], [])
        A = b''.join([*self.S.b.values(), *self.S.dead.values()])
        [self.assertNotIn(x, A) for x in (b'a private picture', b'picture 0', b'"wa' + b'nt"')]
        self.assertFalse(os.path.exists(self.env['FARM_STATE'] + '.key'))
        self.assertTrue(all(x['done'] for x in self.ledger()))
        self.assertIsNone(json.load(open(self.env['FARM_STATE']))['run'])
        self.assertFalse(os.path.exists(self.T + '/back') and os.listdir(self.T + '/back'))

    def test_plan_starts_nothing(self):
        t = self.farm('run', 'toy')
        self.assertIn('Nothing was started', t)
        self.assertIn('12 pieces, 1020 frames', t)
        self.assertEqual((self.S.b, self.book()), ({}, []))
        self.assertFalse(os.path.exists(self.F + '/calls'))
        self.farm('run', '--go', 'toy', code=1)
        self.assertEqual(self.book(), [])

    def test_normal(self):
        t = self.farm('run', '--go', '--budget', 5, 'toy')
        self.assertIn('every piece is done', t)
        self.assertEqual(self.here(), [f'{i:02d}' for i in range(12)])
        self.assertEqual(sorted(self.drawn()), self.here())
        self.assertEqual(sorted(self.drawn()[:3])[-1], '11')
        self.clean()
        B = self.book()
        self.assertEqual(len(B), 4)
        self.assertAlmostEqual(B[0]['limit'], 1.11, 2)
        self.assertTrue(all(0 < x['seconds'] < 60 for x in B))
        self.assertEqual(len([n for n in self.S.b if n.endswith('.tar')]), 2)
        self.assertIn('nothing to render', self.farm('run', '--go', '--budget', 5, 'toy', code=1))
        self.assertIn('real', self.farm('cost'))
        T, P = json.load(open([f'{self.F}/{f}' for f in os.listdir(self.F) if f.startswith('order-')][0]))
        m = next(x for x in T['resources'] if x['type'].endswith('virtualMachines'))['properties']['storageProfile']
        self.assertEqual(m['imageReference']['publisher'], 'Canonical')
        self.assertNotIn('pretend-token', P['customData'])
        self.assertEqual(T['parameters']['customData']['type'], 'secureString')
        self.assertEqual([x['cost'] for x in self.ledger() if x['job'].endswith('-data')], [0.15])
        # beside the storage, so less for data than in the other regions
        os.remove(self.T + '/film/pieces/03.mp4')
        t = self.farm('run', '--go', '--budget', 1, 'toy')
        self.assertIn('programs: all there', t)
        self.assertIn('photographs: all there', t)
        self.assertEqual(self.drawn().count('03'), 2)
        self.assertEqual(len(self.drawn()), 13)
        self.clean()

    def test_a_size_that_is_not_offered(self):
        """news/config.json names it: it is not even asked for, and only in that region"""
        cloud = {'azure': {'farms': {'farm': 'here', 'farm2': 'there'}, 'not_offered': {'there': ['Standard_F8s_v2']}}}
        said = []
        for g in ('farm', 'farm2'):
            r = subprocess.run(
                [
                    sys.executable,
                    '-c',
                    f'import sys; sys.path.insert(0, {H!r}); import farm; print(*[s[0] for s in farm.SIZES])',
                ],
                env={**os.environ, 'NEWS_CLOUD': json.dumps(cloud), 'FARM_GROUP': g},
                capture_output=True,
                text=True,
            )
            said.append('Standard_F8s_v2' in r.stdout.split())
            self.assertIn('Standard_F8as_v6', r.stdout, r.stderr)
        self.assertEqual(said, [True, False])

    def test_the_closed_root_folder(self):
        """the way of a real machine: layers from the storage, two root folders, chroot without network. The piece
        writes down what it can see"""
        open(self.T + '/film/render.sh', 'w').write(
            'mkdir -p /dev/shm/out; { echo "pid $$"; cat "$0" > /dev/null && echo own files; cat '
            + self.T
            + '/film/face.txt; echo; cat '
            + self.T
            + '/film/ways.json '
            + self.T
            + '/az /proc/net/route; } > /dev/shm/out/$1.mp4 2>&1; true\n'
        )
        self.conf.pop('plain')
        t = self.farm('run', '--go', '--budget', 5, 'toy', TOY_CLOSED='1', FARM_CONF=json.dumps(self.conf))
        self.assertEqual(len(self.here()), 12, t)
        x = open(self.T + '/film/pieces/07.mp4').read()
        self.assertIn('pid 1\nown files\na private picture', x)
        self.assertEqual(x.count('No such file'), 2, x)
        self.assertNotIn('eth', x)
        self.clean()

    def test_a_size_is_not_free(self):
        self.world(notfree=['Standard_F8as_v6', 'Standard_F8s_v2'])
        self.ways(time=3)
        t = self.farm('run', '--go', '--budget', 5, 'toy')
        self.assertEqual(t.count('did not start: AllocationFailed'), 2)
        self.assertEqual(len(self.here()), 12)
        self.clean()
        self.assertEqual(sorted(x['cost'] > 0 or x['seconds'] > 0 for x in self.book()), [False, False, True, True])

    def test_no_size_is_free(self):
        self.world(notfree=['Standard_F8as_v6', 'Standard_F8als_v6', 'Standard_D8s_v6', 'Standard_F8s_v2'])
        t = self.farm('run', '--go', '--budget', 5, 'toy', code=1)
        self.assertIn('no machine is left', t)
        self.clean()
        self.assertEqual(sum(x['cost'] for x in self.ledger()), 0)
        self.assertIn('NOT rendered', t)

    def test_only_the_cores_there_are(self):
        w = self.w()
        w['quota']['cores'] = 10
        json.dump(w, open(self.F + '/world.json', 'w'))
        t = self.farm('run', '--go', '--budget', 5, 'toy')
        self.assertEqual(len(self.book()), 1)
        self.assertEqual(len(self.here()), 12)
        self.clean()

    def test_a_machine_dies(self):
        # agent and watchdog both gone: the worst case
        self.env['FARM_CONF'] = json.dumps({**self.conf, 'wait': 40})
        self.ways(time=1.2)
        p = self.begin('--budget', '5')
        V.until(lambda: len(self.drawn()) >= 9, 40, 'work on all machines')
        w = self.w()
        n = sorted(w['pids'])[1]
        for x in w['pids'][n]:
            os.killpg(x, signal.SIGKILL)
        p.wait(90)
        t = open(self.T + '/out').read()
        self.assertIn('machine 1 does not answer', t)
        self.assertIn('is given out again', t)
        self.assertEqual(p.returncode, 0, t)
        self.assertEqual(len(self.here()), 12)
        self.clean()

    def test_a_machine_loses_contact(self):
        """its agent dies: watchdog.py switches it off by itself, the farm sees that and deletes it"""
        # one piece takes longer than the 40 s after which the watchdog acts: there is always work left when the machine goes
        self.ways(time=1.5, slow={'11': 75})
        self.env['FARM_QUIET'] = '40'
        self.env['FARM_CONF'] = json.dumps({**self.conf, 'wait': 40})
        p = self.begin('--budget', '5')
        V.until(lambda: len(self.drawn()) >= 9, 40, 'work on all machines')
        w = self.w()
        n = sorted(w['pids'])[2]
        os.killpg(w['pids'][n][0], signal.SIGKILL)
        p.wait(240)
        t = open(self.T + '/out').read()
        self.assertIn('machine 2 has switched itself off', t)
        self.assertEqual(len(self.here()), 12, t)
        self.clean()

    def test_a_piece_fails_once(self):
        self.ways(once=['05'])
        t = self.farm('run', '--go', '--budget', 5, 'toy')
        self.assertEqual(len(self.here()), 12)
        self.assertEqual(self.drawn().count('05'), 2)
        self.clean()

    def test_a_piece_fails_twice(self):
        self.ways(bad=['05'])
        t = self.farm('run', '--go', '--budget', 5, 'toy', code=1)
        self.assertIn('NOT rendered: toy 05', t)
        self.assertIn('this piece cannot be drawn', t)
        self.assertEqual(self.drawn().count('05'), 2)
        self.assertEqual(len(self.here()), 11)
        self.clean()

    def test_time_and_budget_used_up(self):
        """the clock of the book is put forward while pieces are drawn"""
        self.ways(slow={'11': 60, '10': 60})
        p = self.begin('--budget', '1')
        V.until(lambda: len(self.here()) >= 6, 60, 'some pieces are here')
        p.kill()
        p.wait()
        r = json.load(open(self.T + '/state.json'))
        for k in ('t', 'end'):
            r['run'].__setitem__(k, r['run'][k] - 7200)
        json.dump(r, open(self.T + '/state.json', 'w'))
        t = self.farm('run', '--go', '--budget', 1, 'toy', code=1)
        self.assertIn('used up', t)
        self.assertIn('toy 11', t[t.index('NOT rendered') :])
        self.clean()
        self.assertLessEqual(sum(x['cost'] for x in self.book()), 4 * 0.6 * 40 / 60 + 2.4)

    def test_price_covers_azures_bill(self):
        """our price is on the safe side: the dearest size at about 0.65 dollars an hour, a P6 disk at 9.28 a month, an
        address at 0.005 an hour (list prices of December 2026)"""
        sp = importlib.util.spec_from_file_location('farm', H + '/farm.py')
        m = importlib.util.module_from_spec(sp)
        sp.loader.exec_module(m)
        self.assertGreater(m.PRICE, 0.655 + 9.28 / 730 + 0.005)

    def test_somebody_else_orders_at_the_same_moment(self):
        open(self.T + '/money/books.py', 'w').write(
            'import json, os, time\nN = []\ndef sync(must=False, names=()):\n    N.append(1); p = os.path.dirname(os.path.abspath(__file__)) + "/ledger.json"\n    if must and os.path.exists(p) and "else" not in (d := open(p).read()): d = json.loads(d); d.append({"t": time.time(), "job": "else", "gpu": "A10", "minutes": 60, "limit": 96, "run": 1}); json.dump(d, open(p, "w"))\n    return True\n'
        )
        self.assertIn(
            'REFUSED: somebody else ordered at the same moment', self.farm('run', '--go', '--budget', 5, 'toy', code=1)
        )
        self.assertNotIn('deployment group create', open(self.F + '/calls').read())
        self.assertTrue(all(x['done'] and x['cost'] == 0 for x in self.ledger() if x['job'] != 'else'))
        self.assertEqual(json.load(open(self.env['FARM_STATE']))['run'], None)

    def test_a_second_group(self):
        """the same program for another region: names and files of its own, so both can work at the same time"""
        self.farm('run', '--go', '--budget', 5, '--group', 'farm2', 'toy')
        self.assertEqual(len(self.here()), 12)
        self.clean()
        o = [f for f in os.listdir(self.F) if f.startswith('order-')]
        self.assertTrue(all(f.startswith('order-vm-farm2-') for f in o))
        self.assertEqual(json.load(open(f'{self.F}/{o[0]}'))[1]['location'], 'centralus')
        self.assertIn('no group "farm9"', self.farm('state', '--group', 'farm9', code=1))

    def test_films_in_a_line(self):
        """next.sh: two orders for one group at the same time; the second waits, then finds nothing left to do"""
        x = self.T + '/line.py'
        open(x, 'w').write(open(H + '/tests/toy.py').read() + '\nKit = lambda *a: Toy()\n')
        e = {**self.env, 'FARM_EXTRA': x, 'NEWS_WORK': self.T + '/work', 'NEWS_FAST': self.T + '/fast'}
        self.ways(time=0.5)
        c = [H + '/next.sh', 'farm', 'w1', '5', '90', 'film', 'en']
        r = subprocess.run(c, env=e, capture_output=True, text=True)
        self.assertIn('Nothing was started', r.stdout, r.stderr)
        self.assertEqual(self.ledger(), [])
        P = [
            subprocess.Popen([*c, '--go'], env=e, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            for _ in range(2)
        ]
        self.P += P
        o = sorted(p.communicate(timeout=150)[0] for p in P)
        self.assertEqual(sorted(p.returncode for p in P), [0, 1], o)
        self.assertTrue(any('every piece is done' in x for x in o))
        self.assertTrue(any('nothing to render' in x for x in o), o)
        self.assertEqual(os.listdir(self.T + '/fast/line-farm'), [])
        self.clean()

    def test_budget_makes_fewer_machines(self):
        t = self.farm('run', '--go', '--budget', 0.6, 'toy')
        B = self.book()
        self.assertLessEqual(sum(x['limit'] for x in self.ledger()), 0.6001)
        self.assertEqual(len(B), 1)
        self.clean()

    def test_guard_refuses(self):
        json.dump(
            [{'t': time.time(), 'job': 'x', 'gpu': 'A10', 'minutes': 1, 'limit': 98, 'run': 1}],
            open(self.T + '/money/ledger.json', 'w'),
        )
        self.assertIn('REFUSED', self.farm('run', '--go', '--budget', 5, 'toy', code=1))
        self.assertNotIn('create', open(self.F + '/calls').read())
        self.assertEqual(self.S.b, {})
        self.assertEqual(len(self.book()), 1)

    def test_killed_and_called_again(self):
        self.ways(time=1)
        p = self.begin('--budget', '5')
        V.until(lambda: len(self.here()) >= 3, 60, 'some pieces are here')
        p.kill()
        p.wait()
        n = len(self.here())
        self.assertEqual(len(self.w()['vms']), 4)
        self.assertIn('pieces are done', self.farm('state'))
        t = self.farm('run', '--go', '--budget', 5, 'toy')
        self.assertIn('goes on', t)
        self.assertEqual(len(self.here()), 12, t)
        self.assertEqual(sorted(self.drawn()), self.here())
        self.assertEqual(len(self.book()), 4)
        self.assertEqual(open(self.F + '/calls').read().count('deployment group create'), 4)
        self.clean()

    def test_killed_at_any_moment(self):
        """killed again and again from the first moment on, called again each time"""
        self.ways(time=0.6)
        for sec in (0.25, 0.45, 0.7, 1.0, 1.4, 2.0):
            p = self.begin('--budget', '5')
            time.sleep(sec)
            p.kill()
            p.wait()
        for _ in range(2):
            t = self.farm('run', '--go', '--budget', 5, 'toy', code=None)
            if len(self.here()) == 12:
                break
        self.assertEqual(self.here(), [f'{i:02d}' for i in range(12)], t)
        self.assertEqual(sorted(self.drawn()), self.here())
        self.clean()
        self.assertEqual(open(self.F + '/calls').read().count('deployment group create'), 4)

    def test_nobody_calls_again(self):
        """the program is killed for good: the machines finish the list and switch themselves off; the next call
        brings the pieces and deletes them"""
        p = self.begin('--budget', '5')
        V.until(lambda: len(self.w()['vms']) == 4, 40, 'four machines')
        p.kill()
        p.wait()
        V.until(
            lambda: sum(f.startswith('deallocated-') for f in os.listdir(self.F)) == 4,
            60,
            'all switched themselves off',
        )
        t = self.farm('state', code=None)
        self.assertEqual(len(self.here()), 12, t)
        self.clean()

    def test_asked_to_stop_and_down(self):
        self.ways(time=5)
        p = self.begin('--budget', '5')
        V.until(lambda: len(self.drawn()) >= 6, 60, 'work')
        p.terminate()
        p.wait(60)
        self.clean()
        p = self.begin('--budget', '5')
        V.until(lambda: len(self.drawn()) >= 14, 60, 'work again')
        p.kill()
        p.wait()
        self.farm('down', code=1)
        self.clean()


class Plates(unittest.TestCase):
    def test_every_picture_of_a_shot_travels(self):
        """the piece itself, the soft picture under a page, and what our effects draw over the edge; nothing else"""
        from unittest import mock

        sys.path.insert(0, H)
        sp = importlib.util.spec_from_file_location('farm_plates', H + '/farm.py')
        f = importlib.util.module_from_spec(sp)
        sp.loader.exec_module(f)
        d = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, d)
        names = ('piece', 'other', 'under', 'front', 'behind', 'elsewhere')
        os.makedirs(d + '/data/toy/en')
        os.makedirs(d + '/public')
        for n in names:
            open(f'{d}/public/{n}.webp', 'w').write(n)
        shots = [{'plate': 'toy.piece', 'extra': {k: 'toy.' + k for k in names[1:5]}}]
        json.dump({'shots': shots, 'moments': []}, open(d + '/data/toy/en/plan.json', 'w'))
        plates = {f'toy.{n}': {'photo': n + '.webp'} for n in names}
        said = {'data': d + '/data', 'work': d, 'public': d + '/public', 'lines': d, 'browser': 'none'}
        said['photos'] = {'plates': plates, 'tall': {}}
        with (
            mock.patch.object(f, 'kit_says', lambda: said),
            mock.patch.object(f, 'kit_env', lambda: {'KIT_CONFIG': d + '/none.json'}),
        ):
            t = f.Tree()
            f.Kit('toy', 'en').files(t)
        here = {os.path.basename(p)[:-5] for p in t.files if p.startswith(d + '/public/')}
        self.assertEqual(here, set(names) - {'elsewhere'})


if __name__ == '__main__':
    unittest.main(verbosity=2, warnings='ignore')
