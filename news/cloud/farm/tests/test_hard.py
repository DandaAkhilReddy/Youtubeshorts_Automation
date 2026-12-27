"""python3 tests/test_hard.py [Hard.<test>]: the nasty cases of farm.py, pretended as in test_farm.py, 6 minutes.

Stopped while it packs, a full disk, an order that Azure carries out late or does not cancel, a lost state file, two
programs at once, a computer that draws other pictures, a storage that is away. Each test says what SHOULD be true.
"""

import importlib.util, json, os, signal, subprocess, time, unittest

sp = importlib.util.spec_from_file_location('test_farm', os.path.dirname(os.path.abspath(__file__)) + '/test_farm.py')
T = importlib.util.module_from_spec(sp)
sp.loader.exec_module(T)


class Review(T.Farm):
    def out(self):
        return open(self.T + '/out').read()

    def test_down_while_the_package_is_made(self):
        """the stop button while `run --go` still packs (minutes, for 1 GB): afterwards nothing may start"""
        x = self.T + '/slow.py'
        open(x, 'w').write(
            open(self.env['FARM_EXTRA']).read()
            + '\n_f = Toy.files\ndef _slow(s, t): time.sleep(6); _f(s, t)\nToy.files = _slow\n'
        )
        self.env['FARM_EXTRA'] = x
        self.ways(time=1)
        p = self.begin('--budget', '5')
        T.V.until(lambda: os.path.exists(self.T + '/state.json'), 30, 'packing')
        time.sleep(0.5)
        t = self.farm('down', code=None)
        print('\ndown said:', t.strip()[-300:])
        p.wait(90)
        self.assertNotIn(
            'deployment group create', open(self.F + '/calls').read(), 'machines were ordered AFTER farm.py down'
        )

    def test_full_disk(self):
        """the disk with state.json fills up while machines run: the machines must be deleted all the same"""
        d = self.T + '/small'
        os.mkdir(d)
        subprocess.check_call(['mount', '-t', 'tmpfs', '-o', 'size=256k', 'tmpfs', d])
        try:
            self.env.update(FARM_STATE=d + '/state.json', FARM_BACK=d + '/back')
            self.ways(time=2)
            p = self.begin('--budget', '5')
            T.V.until(lambda: len(self.drawn()) >= 6, 60, 'work')
            try:
                with open(d + '/fill', 'wb', buffering=0) as f:
                    while True:
                        f.write(b'x' * 4096)
            except OSError:
                pass
            p.wait(100)
            print('\nended with', p.returncode, self.out()[-260:].strip())
            self.assertEqual(self.w()['there'], [], 'left in Azure after a full disk')
            os.remove(d + '/fill')
            t = self.farm('down', code=None)
            print(
                'state.json has',
                os.path.getsize(d + '/state.json'),
                'bytes; down after making room said:',
                t.strip()[-300:],
            )
            self.assertNotIn('Traceback', t)
            self.clean()
        finally:
            subprocess.call(['umount', '-l', d])

    def test_stop_while_the_order_is_carried_out(self):
        """Azure carries out orders later than it takes them: a card/address that is being made when the order is
        cancelled appears a moment after the look"""
        w = self.w()
        w['slow'] = 4
        json.dump(w, open(self.F + '/world.json', 'w'))
        self.env['FARM_GAP'] = '5'
        p = self.begin('--budget', '5')
        T.V.until(
            lambda: os.path.exists(self.F + '/calls')
            and open(self.F + '/calls').read().count('deployment group create') == 4,
            30,
            'orders',
        )
        time.sleep(1.2)
        p.terminate()
        p.wait(60)
        time.sleep(5)
        subprocess.run([self.T + '/az', 'account', 'show'], env=self.env, capture_output=True)
        print('\nended with', p.returncode, self.out()[-330:].strip())
        self.assertEqual(self.w()['there'], [], 'addresses left in Azure that no book knows')

    def test_state_file_lost(self):
        """state.json is gone (a new session): down must find what is in Azure or at least fail loudly"""
        self.ways(time=3)
        p = self.begin('--budget', '5')
        T.V.until(lambda: len(self.drawn()) >= 4, 60, 'work')
        p.kill()
        p.wait()
        os.remove(self.T + '/state.json')
        t = self.farm('down')
        print('\ndown said:', t.strip())
        self.clean()
        self.assertEqual(sum(x['seconds'] > 0 for x in self.book()), 4)

    def test_two_runs_at_once(self):
        """the same command given twice while the first still packs: one farm, not two"""
        x = self.T + '/slow.py'
        open(x, 'w').write(
            open(self.env['FARM_EXTRA']).read()
            + '\n_f = Toy.files\ndef _slow(s, t): time.sleep(6); _f(s, t)\nToy.files = _slow\n'
        )
        self.env['FARM_EXTRA'] = x
        self.ways(time=1)
        p = self.begin('--budget', '5')
        T.V.until(lambda: os.path.exists(self.T + '/state.json'), 30, 'packing')
        time.sleep(1.2)
        q = self.begin('--budget', '5')
        p.wait(100)
        q.wait(100)
        n = open(self.F + '/calls').read().count('deployment group create')
        print(
            '\nmachines ordered:',
            n,
            'reserved entries:',
            len(self.book()),
            'pieces drawn:',
            len(self.drawn()),
            'ended with',
            p.returncode,
            q.returncode,
        )
        self.assertLessEqual(n, 4)
        self.assertIn('already working', self.out())
        self.assertEqual((p.returncode, q.returncode), (0, 1))
        self.clean()

    def test_down_ends_a_running_program(self):
        self.ways(time=4)
        p = self.begin('--budget', '5')
        T.V.until(lambda: len(self.drawn()) >= 4, 60, 'work')
        before = open(self.T + '/state.json').read()
        t = self.farm('state')
        self.assertIn('only looks', t)
        t = self.farm('down', code=None)
        p.wait(5)
        self.assertIn('told to stop', t)
        self.clean()
        self.assertEqual(open(self.F + '/calls').read().count('deployment group create'), 4)

    def test_an_order_on_its_way(self):
        """the program is killed while its az still gives the orders: down has to wait for them"""
        self.env['FAKE_SLOW'] = '1'
        p = self.begin('--budget', '5')
        T.V.until(lambda: os.path.exists(self.F + '/begun') and len(open(self.F + '/begun').read()) == 4, 60, 'orders')
        p.kill()
        p.wait()
        t = self.farm('down', code=None)
        time.sleep(5)
        self.assertEqual(open(self.F + '/calls').read().count('deployment group create'), 4)
        self.clean()

    def test_the_cancel_fails(self):
        """Azure does not cancel: the order goes on and is finished some seconds later"""
        w = self.w()
        w.update(slow=6, nocancel=True)
        json.dump(w, open(self.F + '/world.json', 'w'))
        self.env['VM_WAIT'] = '1'
        p = self.begin('--budget', '5')
        T.V.until(
            lambda: os.path.exists(self.F + '/calls')
            and open(self.F + '/calls').read().count('deployment group create') == 4,
            60,
            'orders',
        )
        time.sleep(1)
        p.terminate()
        p.wait(90)
        self.assertEqual(self.w().get('late'), [])
        self.clean()

    def test_a_limit_for_the_day(self):
        """FARM_DAY=5: 4.20 are gone, .80 are left, whatever --budget says"""
        self.env['FARM_DAY'] = '5'
        old = [
            {
                't': time.time() - 1,
                'job': 'vm-farm-1-0',
                'gpu': 'VM-farm-Standard_F8as_v6',
                'minutes': 90,
                'limit': 5,
                'run': 10,
                'done': True,
                'seconds': 1,
                'cost': 4.2,
            }
        ]
        json.dump(old, open(self.T + '/money/ledger.json', 'w'))
        t = self.farm('run', '--go', '--budget', 50, 'toy')
        self.assertIn('at most 0.80', t)
        self.assertLessEqual(sum(x['limit'] for x in self.ledger()[1:]), 0.8)
        self.clean()
        old[0]['cost'] = 4.8
        json.dump(old, open(self.T + '/money/ledger.json', 'w'))
        os.remove(self.T + '/film/pieces/03.mp4')
        self.assertIn('not possible', self.farm('run', '--go', '--budget', 5, 'toy', code=1))
        self.assertEqual(len(self.ledger()), 1)

    def test_a_machine_that_draws_differently(self):
        self.ways(other=2, time=0.5)
        t = self.farm('run', '--go', '--budget', 5, 'toy')
        self.assertIn('TOO MUCH', t)
        self.assertIn('draws other pictures', t)
        self.assertEqual(t.count('it takes no pieces'), 1)
        self.assertNotIn('on machine 2', t)
        self.assertEqual(len(self.here()), 12)
        self.clean()

    def test_every_machine_draws_differently(self):
        self.ways()
        x = self.T + '/slow.py'
        open(x, 'w').write(open(self.env['FARM_EXTRA']).read().replace("c['k'] == w.get('other')", 'True'))
        self.env['FARM_EXTRA'] = x
        t = self.farm('run', '--go', '--budget', 5, 'toy', code=1)
        self.assertIn('NOT rendered', t)
        self.assertEqual(self.here(), [])
        self.clean()

    def test_storage_is_away_when_the_time_ends(self):
        """the storage says nothing and the time is over: the machines are deleted at once, not after 30 tries"""
        self.ways(time=30)
        p = self.begin('--budget', '1')
        T.V.until(lambda: len(self.drawn()) >= 2, 60, 'work')
        p.kill()
        p.wait()
        r = json.load(open(self.T + '/state.json'))
        r['run']['end'] = time.time() + 3
        json.dump(r, open(self.T + '/state.json', 'w'))
        self.env['VM_URL'] = 'http://127.0.0.1:9/media'
        t0 = time.time()
        t = self.farm('run', '--go', '--budget', 1, 'toy', code=1)
        self.assertIn('used up', t)
        self.assertEqual(self.w()['there'], [])
        self.assertLess(time.time() - t0, 60)
        self.env['VM_URL'] = self.S.url + '/media'
        self.farm('down', code=1)
        self.clean()

    def test_az_hangs(self):
        self.env['FAKE_HANGS'] = '1'
        self.assertIn('no answer in time', self.farm('run', '--go', '--budget', 5, 'toy', code=1, FARM_AZ='3'))

    def test_what_a_killed_render_leaves(self):
        F = T.importlib.util
        sp_ = F.spec_from_file_location('farm', T.H + '/farm.py')
        f = F.module_from_spec(sp_)
        sp_.loader.exec_module(f)
        m = f.Machine.__new__(f.Machine)
        m.C = {}
        R, shm = self.T + '/root', self.T + '/shm'
        keep = ['/out/state.json', '/news/kit-w1/site-1/index.html', '/news/kit-w1/pieces/a.mp4']
        go = ['/render-ab/x', '/news/kit-w1/render-1/x', '/news/kit-w1/build-turn-1', '/news/kit-w1/bundling-2/x']
        for x in [shm + x for x in keep + go] + [R + '/a/render.lock']:
            os.makedirs(os.path.dirname(x), exist_ok=True)
            open(x, 'w').write('1')
        m.clean(R, shm, '/a/render.lock')
        self.assertFalse(os.path.exists(R + '/a/render.lock'))
        self.assertTrue(all(os.path.exists(shm + x) for x in keep))
        self.assertFalse(any(os.path.exists(shm + x) for x in go))


class Books(unittest.TestCase):
    def test_full_disk_keeps_every_book(self):
        """the four programs that write the money book, and farm.py: on a full disk the old file stays and the error
        is seen"""
        import shutil, sys, tempfile

        d = tempfile.mkdtemp()
        A = T.H + '/..'
        subprocess.check_call(['mount', '-t', 'tmpfs', '-o', 'size=200k', 'tmpfs', d])
        try:
            T.V.own_guard(d)
            g = open(A + '/money/books.py').read()
            open(d + '/books.py', 'w').write(
                g.replace('sys.path.insert(0, os.path.dirname(H))', f'sys.path.insert(0, {os.path.abspath(A)!r})')
            )
            old = [{'t': 1, 'job': 'x', 'gpu': 'A10', 'minutes': 1, 'limit': 1, 'run': 1}]
            json.dump(old, open(d + '/ledger.json', 'w'))
            L = lambda n, p: (lambda q: (q.loader.exec_module(m := importlib.util.module_from_spec(q)), m)[1])(
                importlib.util.spec_from_file_location(n, p)
            )
            b = L('books', d + '/books.py')
            os.environ.update(VM_MONEY=d)
            v = L('vm', A + '/vm/vm.py')
            f = L('farm', T.H + '/farm.py')
            try:
                with open(d + '/fill', 'wb', buffering=0) as o:
                    while True:
                        o.write(b'x' * 4096)
            except OSError:
                pass
            for w in (
                lambda: b.wr(d + '/ledger.json', old * 200),
                lambda: v.ledger(lambda x: x.extend(old * 200)),
                lambda: f.wr(d + '/ledger.json', old * 200),
            ):
                self.assertRaises(OSError, w)
                self.assertEqual(json.load(open(d + '/ledger.json')), old)
        finally:
            os.environ.pop('VM_MONEY', None)
            subprocess.call(['umount', '-l', d])
            os.rmdir(d)


for n in dir(T.Farm):
    if n.startswith('test_') and n not in vars(Review):
        setattr(Review, n, None)
if __name__ == '__main__':
    unittest.main(
        verbosity=2, warnings='ignore', defaultTest=None if __import__('sys').argv[1:] else ('Review', 'Books')
    )
