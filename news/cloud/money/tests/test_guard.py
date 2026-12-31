"""python3 tests/test_guard.py [<class>.<test>]: guard.py, books.py and dbx.py without any account, 2 minutes.

No network, nothing is spent. Two computers that order at the same moment, a storage that goes away, a machine that
nobody has booked. The last tests play thousands of days the way Azure bills them (PLAYS=200 makes that quicker):
whoever asks as often as they like, the bill of every day stays under the limit.
"""

import calendar, contextlib, hashlib, importlib.util, io, json, os, random, shutil, subprocess, sys, tempfile, time, unittest, urllib.error

H = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLOUD = os.path.dirname(H)
# nothing here may reach Azure or your own books
os.environ.update(
    AZ='/bin/false',
    NEWS_CLOUD=json.dumps({'azure': {'group': 'films'}}),
    NEWS_CLOUD_STATE=tempfile.mkdtemp(prefix='cloud-test-'),
)
D1, D2 = '2027-03-01', '2027-03-02'
T = calendar.timegm(time.strptime(D1, '%Y-%m-%d'))
BOOKS = '''import json, os, sys
BROKEN = False; CALLS = []
def wr(p, x): json.dump(x, open(p, 'w'))
def sync(must=False, names=()):
    CALLS.append(must)
    if BROKEN and must: sys.exit('REFUSED: the shared money book cannot be read')
    return not BROKEN
'''
PLAYS = int(os.environ.get('PLAYS', 3000))


class Guard(unittest.TestCase):
    LIMIT = 20.0  # dollars for one day

    def setUp(self):
        self.d = tempfile.mkdtemp()
        self.real_time = time.time
        self.put('books.py', BOOKS)
        self.g = self.fresh()

    def mod(self, p):
        sp = importlib.util.spec_from_file_location('m' + str(random.random())[2:], p)
        m = importlib.util.module_from_spec(sp)
        sp.loader.exec_module(m)
        return m

    def place(self, g, d):
        """a guard.py whose books lie in the folder d; one lock for all of a test"""
        os.makedirs(d, exist_ok=True)
        g.B = d
        g.M, g.L, g.Y = d + '/money.json', d + '/ledger.json', d + '/allow.json'
        g.LOCK = self.d + '/lock'
        g.DAY = self.LIMIT
        return g

    def fresh(self, d=None):
        g = self.place(self.mod(H + '/guard.py'), d or self.d)
        stand_in = self.mod(self.d + '/books.py')
        g.books = lambda: stand_in
        return g

    def put(self, n, x):
        with open(f'{self.d}/{n}', 'w') as f:
            f.write(x)

    def tearDown(self):
        time.time = self.real_time
        shutil.rmtree(self.d)

    def ledger(self, *x):
        self.put('ledger.json', json.dumps([{'job': f'j{i}', 'gpu': 'A10', 'run': i, **y} for i, y in enumerate(x)]))

    def bill(self, d, *c):
        self.put(
            f'bill-{d}.json',
            json.dumps(
                {'at': 'x', 'lines': [v if isinstance(v, list) else [v, 'Premium Model Training DBU', 1] for v in c]}
            ),
        )

    def test_empty_day(self):
        self.assertAlmostEqual(self.g.most(D1), 0.8)
        self.assertAlmostEqual(self.g.rest(T + 9), (20 - 0.5 - 0.8) / 1.05)
        self.assertIsNone(self.g.check(17.8, T + 9))
        self.assertIn('OVER YOUR LIMIT', self.g.check(17.9, T + 9))

    def test_finished_and_open(self):
        self.ledger({'t': T + 43200, 'minutes': 60, 'limit': 14, 'done': True, 'seconds': 1800, 'cost': 10})
        self.assertAlmostEqual(self.g.most(D1), 0.8 + 10.5)
        self.assertIsNone(self.g.check(7.8, T + 50000))
        self.assertTrue(self.g.check(7.9, T + 50000))
        self.ledger({'t': T + 43200, 'minutes': 60, 'limit': 14})
        self.assertAlmostEqual(self.g.most(D1), 0.8 + 14.7)
        self.assertTrue(self.g.check(4, T + 50000))
        self.assertEqual(self.g.most(D2), 0.8)

    def test_over_midnight(self):
        self.ledger({'gpu': 'VM-A100', 't': T + 86400 - 1800, 'minutes': 60, 'limit': 6})
        self.assertAlmostEqual(self.g.most(D1), 0.8 + 6.3 * 0.5)
        self.assertAlmostEqual(self.g.most(D2), 0.8 + 6.3 * 0.75)
        self.ledger({'gpu': 'VM-A100', 't': T + 86400 - 60, 'minutes': 60, 'limit': 6})
        self.assertAlmostEqual(self.g.most(D2), 0.8 + 6.3)

    def test_databricks_job_that_waits_past_midnight(self):
        """dbx.py lets a job wait 90 minutes: it counts on every day it can touch; once it has ended, its real hours
        decide"""
        n = T + 80640
        self.ledger(*[{'t': n + i, 'minutes': 60, 'limit': 5.9} for i in range(3)])
        self.assertAlmostEqual(self.g.most(D2, n + 9), 0.8 + 17.7 * 1.05)
        self.assertTrue(self.g.check(1, T + 86460))
        d = [{'t': n + i, 'minutes': 60, 'limit': 5.9, 'done': True, 'seconds': 3600, 'cost': 5.9} for i in range(3)]
        self.ledger(*d)
        self.assertTrue(self.g.check(1, T + 86460))
        self.ledger(*[dict(x, began=T + 86400 + 600) for x in d])
        self.assertAlmostEqual(self.g.most(D1), 0.8)
        self.assertAlmostEqual(self.g.most(D2), 0.8 + 17.7 * 1.05)
        self.ledger(*[dict(x, began=T + 80700) for x in d])
        self.assertAlmostEqual(self.g.most(D2), 0.8)
        self.ledger(
            {
                't': T + 80000,
                'minutes': 60,
                'limit': 2,
                'done': True,
                'seconds': 3600,
                'cost': 2,
                'began': T + 86400 - 1800,
            }
        )
        self.assertAlmostEqual(self.g.most(D1), 0.8 + 1.05, 2)
        self.assertGreaterEqual(self.g.most(D2), 0.8 + 1.05)
        self.ledger()
        self.assertAlmostEqual(self.g.rest(n), 18.7 / 1.05)
        self.ledger({'t': T + 86400 + 5, 'minutes': 60, 'limit': 17})
        self.assertTrue(self.g.check(3, T + 86400 - 5 * 3600))

    def test_bill_decides_when_higher(self):
        self.ledger(
            {'t': T + 100, 'minutes': 60, 'limit': 5, 'done': True, 'seconds': 3000, 'cost': 4},
            {'t': T + 9000, 'minutes': 60, 'limit': 2},
        )
        own = 0.8 + 4.2 + 2.1
        self.assertAlmostEqual(self.g.most(D1), own)
        self.bill(D1, 1, 2)
        self.assertAlmostEqual(self.g.most(D1), own)
        self.bill(D1, 10, 5.5)
        self.assertAlmostEqual(self.g.most(D1), 15.5 + 2.1)
        self.assertTrue(self.g.check(2, T + 19000))
        self.assertIsNone(self.g.check(1.8, T + 19000))
        self.put(f'bill-{D1}.json', '{"lines": [[')
        self.assertAlmostEqual(self.g.most(D1), own)
        self.assertIn('cannot be read', self.g.check(0.1, T + 19000))
        self.assertEqual(self.g.rest(T + 19000), 0)
        self.put(f'bill-{D1}.json', '{"lines": 5}')
        self.assertIn('cannot be read', self.g.check(0.1, T + 19000))

    def test_late_runs_have_to_fit_into_tomorrow_too(self):
        n = T + 86400 - 600
        self.assertAlmostEqual(self.g.rest(n), (20 - 0.5 - 0.8) / 1.05)
        self.ledger({'t': n, 'minutes': 120, 'limit': 12})
        self.assertLess(self.g.most(D1), 3)
        self.assertTrue(self.g.check(6, n + 60))
        self.assertIsNone(self.g.check(5.7, n + 60))
        self.assertIn(D2, self.g.check(6, n + 60))
        self.ledger({'t': T + 100, 'minutes': 60, 'limit': 17, 'done': True, 'seconds': 3600, 'cost': 17})
        self.assertIn(D1, self.g.check(1, n))
        self.assertIsNone(self.g.check(17, T + 86400 + 9))

    def test_strange_numbers(self):
        for x in (0, -1, float('nan'), float('inf'), 1e9):
            self.assertTrue(self.g.check(x, T + 9), x)

    def test_pictures(self):
        time.time = lambda: T + 3600
        n = 0
        while self.g.note('picture', 0.4, 'x') is None:
            n += 1
            self.assertLess(n, 99)
        self.assertEqual(n, len(json.load(open(self.d + '/money.json'))))
        self.assertLessEqual(self.g.most(D1), 19.5 + 1e-6)
        self.assertEqual(n, 46)
        time.time = lambda: T + 90000
        self.assertIsNone(self.g.note('picture', 0.4, 'x'))

    def test_no_shared_book_no_money(self):
        self.put('books.py', BOOKS.replace('BROKEN = False', 'BROKEN = True'))
        self.g = self.fresh()
        with self.assertRaises(SystemExit):
            self.g.note('picture', 0.4, 'x')
        self.assertFalse(os.path.exists(self.d + '/money.json'))

    def test_command_line(self):
        self.assertEqual(self.g.main(['rest']), 0)
        self.assertEqual(self.g.main(['ask', 'picture', '99', '--what', 'x']), 1)
        self.assertFalse(self.g.main(['today', D1]))

    def test_what_only_the_bill_knows_is_added(self):
        """downloads nobody announced: the runs that end later must not cover them"""
        nat = [8, 'Standard Data Processed', 180]
        self.bill(D1, nat)
        self.assertAlmostEqual(self.g.most(D1), 8.8)
        run = {'t': T + 9000, 'minutes': 120, 'limit': 9.8, 'done': True, 'seconds': 6600, 'cost': 9}
        self.ledger(run)
        self.assertAlmostEqual(self.g.most(D1), 8.8 + 9.45)
        self.assertTrue(self.g.check(1.3, T + 30000))
        self.assertIsNone(self.g.check(1.1, T + 30000))
        # announced: counted once
        self.put('money.json', json.dumps([{'t': T + 50, 'kind': 'download', 'dollars': 8, 'what': 'x'}]))
        self.assertAlmostEqual(self.g.most(D1), 8.8 + 9.45)
        # hidden once is hidden for ever
        self.put('money.json', '[]')
        self.ledger()
        G = [5, 'Premium Model Training DBU', 1]
        self.put(f'bill-{D1}.json', '{"lines": []}')
        self.g.keep(D1, '2027-03-01 09:00', [G])
        self.assertAlmostEqual(self.g.most(D1), 5.8)
        self.ledger(run)
        self.assertAlmostEqual(self.g.most(D1), 0.8 + 9.45 + 5)
        self.g.keep(D1, '2027-03-01 12:00', [[14.5, G[1], 3]])
        self.assertAlmostEqual(self.g.most(D1), 0.8 + 9.45 + 5.05, 1)
        self.bill(D2, [0.5, 'P6 LRS Disk', 1], [0.2, 'Hot LRS Data Stored', 1])
        self.assertAlmostEqual(self.g.most(D2), 0.8)
        self.bill(D2, [1.5, 'P6 LRS Disk', 1], [0.2, 'Hot LRS Data Stored', 1])
        self.assertAlmostEqual(self.g.most(D2), 1.7)

    def test_kinds_of_the_real_bill(self):
        for m, k in (
            ('Premium Model Training DBU', 'gpu'),
            ('Standard Data Processed', 'download'),
            ('Image 2 img opt Gl 1M Tokens', 'picture'),
            ('F8as v6', 'computer'),
            ('NC24ads A100 v4', 'computer'),
            ('P6 LRS Disk', 'computer'),
            ('Standard IPv4 Static Public IP', 'computer'),
            ('Intra Continent Data Transfer Out', 'computer'),
            ('Hot LRS Write Operations', 'rest'),
            ('Premium Databricks Storage Unit DSU', 'rest'),
        ):
            self.assertEqual(self.g.kind(m), k, m)

    def test_a_machine_past_its_time_stops_everything(self):
        n = T + 3600
        self.ledger({'gpu': 'VM-A100', 't': n, 'minutes': 55, 'limit': 4.45, 'run': 9})
        self.assertIsNone(self.g.check(3, n + 3300))
        why = self.g.check(0.1, n + 20 * 3600)
        self.assertIn('vm.py down 9', why)
        self.assertEqual(self.g.rest(n + 20 * 3600), 0)
        self.assertGreater(self.g.most(D1, n + 20 * 3600), 90)
        self.assertGreater(self.g.most(D2, n + 47 * 3600), 100)
        self.assertTrue(self.g.check(0.1, n + 47 * 3600))
        self.ledger({'t': n, 'minutes': 60, 'limit': 5})
        self.assertIsNone(self.g.check(0.1, n + 3600 + 5400))
        self.assertIn('dbx.py settle', self.g.check(0.1, n + 3600 + 5400 + 1900))
        self.assertAlmostEqual(self.g.most(D1, n + 80000), 0.8 + 5.25 * 2.5)
        self.ledger({'gpu': 'VM-farm-Standard_F8as_v6', 't': n, 'minutes': 60, 'limit': 1})
        self.assertIn('farm.py down', self.g.check(0.1, n + 9000))

    def test_wrong_entries_stop_everything(self):
        good = {'t': T + 100, 'minutes': 60, 'limit': 5, 'done': True, 'seconds': 3000, 'cost': 4}
        self.ledger(good)
        self.assertIsNone(self.g.check(1, T + 9000))
        for w in (
            {'cost': None},
            {'cost': -17},
            {'cost': float('nan')},
            {'cost': '17'},
            {'t': (T + 100) * 1000},
            {'t': None},
            {'t': T + 9 * 86400},
            {'minutes': None},
            {'seconds': float('nan')},
            {'done': False, 'limit': float('nan')},
            {'done': False, 'limit': None},
            {'done': False, 'minutes': 0},
            {'began': 5},
        ):
            self.ledger(dict(good, **w))
            self.assertIn('makes no sense', self.g.check(1, T + 9000), w)
            self.assertEqual(self.g.rest(T + 9000), 0)
        x = dict(good)
        del x['t']
        self.ledger(x)
        self.assertIn('makes no sense', self.g.check(1, T + 9000))
        self.ledger()
        self.put('money.json', json.dumps([{'t': T, 'kind': 'picture', 'dollars': float('nan'), 'what': 'x'}]))
        self.assertIn('makes no sense', self.g.check(1, T + 9000))

    def test_small_downloads_are_not_free(self):
        time.time = lambda: T + 3600
        for _ in range(20):
            self.assertIsNone(self.g.note('download', 0.011 * 0.045, 'x'))
        self.assertAlmostEqual(self.g.spent(D1), 0.02)
        self.assertTrue(self.g.note('download', 0, 'x'))

    def test_the_bill_is_read_before_an_order(self):
        time.time = lambda: T + 50000
        seen = []
        self.g.ask = lambda d, w: seen.append(d) or [[19, 'Standard Data Processed', 1]]
        self.assertIn('could already cost', self.g.note('picture', 0.4, 'x'))
        self.assertEqual(seen, [D1])
        self.assertIn('could already cost', self.g.note('picture', 0.4, 'x'))
        self.assertEqual(len(seen), 1)
        os.remove(f'{self.d}/bill-{D1}.json')
        os.remove(self.d + '/bill-asked')
        self.g.ask = lambda d, w: None
        self.assertIsNone(self.g.note('picture', 0.4, 'x'))

    # ---- the shared book: the real books.py, two computers, a pretend storage
    def cloud(self, *names, **start):
        C = {'v': 0, 'b': {n + '.json': (json.dumps(x).encode(), '0') for n, x in start.items()}, 'fail': None}
        r = []

        def call(method, name, data=None, etag=None):
            if C['fail'] == method:
                raise OSError('no network')
            b = C['b'].get(name)
            if method == 'GET':
                if not b:
                    raise urllib.error.HTTPError(name, 404, 'x', {}, io.BytesIO())
                return b
            if (b and b[1]) != etag:
                raise urllib.error.HTTPError(name, 412, 'x', {}, io.BytesIO())
            C['v'] += 1
            C['b'][name] = (data, str(C['v']))
            return b'', None

        for n in names:
            d = f'{self.d}/{n}'
            g = self.fresh(d)
            b = self.mod(H + '/books.py')
            self.place(b.G, d)
            b.NAME, b.BOOK, b._call, b.LEAST = 'pretend', d, call, {}
            g.books = lambda b=b: b
            g.renew = lambda: None
            g.dir, g.b = d, b
            r.append(g)
        time.time = lambda: T + 3600
        C['read'] = lambda n: json.loads(C['b'][n + '.json'][0])
        return C, r

    E = lambda s, job, c=9.8, **k: {
        't': time.time() + random.random() / 100,
        'job': job,
        'gpu': 'A10',
        'minutes': 120,
        'limit': c,
        'run': None,
        **k,
    }

    def test_two_computers_order_at_the_same_moment(self):
        for second in ('gpu', 'picture'):
            C, (a, b) = self.cloud('a' + second, 'b' + second)
            real, said = a.check, []

            # a has looked and is allowed; in this moment b orders from the first to the last step
            def check(c, now=None):
                w = real(c, now)
                if not (said):
                    said.append(b.order(b.L, [self.E('b')], 9.8) if second == 'gpu' else b.note('picture', 9.8, 'b'))
                return w

            a.check = check
            why = a.order(a.L, [self.E('a')], 9.8)
            self.assertIn('at the same moment', why)
            self.assertEqual(said, [None])
            self.assertLess(b.most(D1), 19.5)
            self.assertLess(a.most(D1), 19.5)
            self.assertEqual([x['cost'] for x in C['read']('ledger') if x['job'] == 'a'], [0])

    def test_two_orders_on_one_computer_wait_for_each_other(self):
        """two real programs, one asks for a machine and one for pictures: one lock"""
        P = f"import importlib.util, sys, time, types\nsp = importlib.util.spec_from_file_location('g', {H + '/guard.py'!r}); g = importlib.util.module_from_spec(sp); sp.loader.exec_module(g); d = {self.d!r}; g.B, g.M, g.L, g.Y, g.LOCK, g.DAY = d, d + '/money.json', d + '/ledger.json', d + '/allow.json', d + '/lock', 20.0; g.renew = lambda: None; g.books = lambda: types.SimpleNamespace(sync=lambda *a, **k: True); c = g.check\ndef slow(*a): w = c(*a); time.sleep(.7); return w\ng.check = slow; t = time.time()\nprint(g.order(g.L, [{{'t': t, 'job': 'j', 'gpu': 'A10', 'minutes': 60, 'limit': 9.8, 'run': None}}], 9.8) if sys.argv[1] == 'gpu' else g.note('picture', 9.8, 'x'))"
        q = [
            subprocess.Popen([sys.executable, '-c', P, k], stdout=subprocess.PIPE, text=True)
            for k in ('gpu', 'picture')
        ]
        o = [x.communicate()[0].strip() for x in q]
        self.assertEqual(sorted(x == 'None' for x in o), [False, True], o)

    def test_the_network_goes_away_after_the_entry(self):
        C, (a,) = self.cloud('a', ledger=[], money=[])
        C['fail'] = 'PUT'
        with self.assertRaises(SystemExit):
            a.order(a.L, [self.E('a')], 9.8)
        x = json.load(open(a.L))
        self.assertEqual([(y['done'], y['cost']) for y in x], [(True, 0)])
        C['fail'] = 'GET'
        self.assertRaises(SystemExit, a.note, 'picture', 0.4, 'x')
        C['fail'] = None
        self.assertIsNone(a.order(a.L, [self.E('b')], 9.8))
        self.assertEqual(len(C['read']('ledger')), 2)

    def test_an_entry_written_while_another_program_reads(self):
        """a sync that has read the copy may not write over an entry that was noted meanwhile"""
        C, (a, b) = self.cloud(
            'a',
            'a',
            ledger=[
                {
                    't': T + 5,
                    'job': 'far',
                    'gpu': 'A10',
                    'minutes': 9,
                    'limit': 1,
                    'done': True,
                    'cost': 1,
                    'seconds': 9,
                }
            ],
        )
        old, once = b.b.join, []

        def join(x, y):
            if not once:
                once.append(1)
                q = subprocess.Popen(
                    [
                        sys.executable,
                        '-c',
                        f"import fcntl, sys; f = open({self.d + '/lock'!r}, 'a')\ntry: fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)\nexcept OSError: sys.exit(7)",
                    ]
                )
                once.append(q.wait())
            return old(x, y)

        b.b.join = join
        b.b.sync(True)
        self.assertEqual(once[1], 7, 'the lock is held between reading and writing')

    def test_a_lost_or_short_shared_book(self):
        for x in (
            [],
            [{'t': T, 'job': 'a', 'gpu': 'A10', 'minutes': 9, 'limit': 1, 'done': True, 'cost': 1}],
            None,
            {'a': 1},
        ):
            C, (a,) = self.cloud('n' + str(random.random())[2:8], **({} if x is None else {'ledger': x}))
            a.b.LEAST = {'ledger.json': 106}
            self.assertRaises(SystemExit, a.order, a.L, [self.E('a')], 1)
            self.assertNotIn('"a"', json.dumps([y for y in a.load(a.L) if y.get('run') is None and not y.get('done')]))
        # the computer that has everything gives it back
        C, (a,) = self.cloud('full')
        a.b.LEAST = {'ledger.json': 3}
        a.wr(a.L, [self.E(f'o{i}', 1, done=True, cost=0.1, seconds=5) for i in range(3)])
        self.assertIsNone(a.order(a.L, [self.E('a')], 1))
        self.assertEqual(len(C['read']('ledger')), 4)

    def test_the_dearer_of_two_finished_entries_wins(self):
        j = self.cloud('a')[1][0].b.join
        x = {'t': T, 'job': 'a', 'done': True}
        self.assertEqual(j([dict(x, cost=0)], [dict(x, cost=9)])[0]['cost'], 9)
        self.assertEqual(j([dict(x, cost=9)], [dict(x, cost=0)])[0]['cost'], 9)
        self.assertEqual(j([dict(x, cost=9)], [dict(x, cost=0, fixed='a person')])[0]['cost'], 0)
        self.assertEqual(j([{'t': T, 'job': 'a', 'limit': 9}], [dict(x, cost=2)])[0]['cost'], 2)

    def test_the_bill_is_shared(self):
        C, (a, b) = self.cloud('a', 'b')
        a.keep(D1, '2027-03-01 01:00', [[16, 'Standard Data Processed', 1]])
        self.assertIsNone(b.real(D1))
        self.assertIn('could already cost', b.order(b.L, [self.E('b')], 9.8))
        self.assertAlmostEqual(b.most(D1), 16.8)
        b.keep(D1, '2027-03-01 02:00', [[3, 'Standard Data Processed', 1]])
        a.b.sync(True)
        self.assertAlmostEqual(a.most(D1), 16.8)

    def test_a_wrong_clock(self):
        from email.utils import formatdate

        c = self.cloud('a')[1][0].b._clock
        c(formatdate(T + 3600 - 60))
        c(None)
        self.assertRaises(RuntimeError, c, formatdate(T + 3600 - 1200))

    # ---- dbx.py with a pretend Databricks
    def dbx(self, *answers):
        d = self.d
        self.put('books.py', BOOKS)
        self.put('state.json', json.dumps({'home': '/U/x', 'volume': '/V'}))
        m = self.mod(CLOUD + '/dbx/dbx.py')
        m.LEDGER, m.STATE = d + '/ledger.json', d + '/state.json'
        g = self.fresh()
        g.renew = lambda: None
        m.guard = lambda: g
        m.time = type(
            't',
            (),
            {
                'time': staticmethod(lambda: time.time()),
                'sleep': staticmethod(lambda x: None),
                'strftime': time.strftime,
                'gmtime': time.gmtime,
            },
        )
        q = list(answers)
        m.sent = []

        def call(method, path, body=None, quiet=False, **k):
            m.sent.append((path, body))
            if 'workspace/import' in path:
                return {}
            x = q.pop(0) if len(q) > 1 else q[0]
            if isinstance(x, BaseException):
                raise x
            return x

        m.call = call
        m.asked = lambda: [b for p, b in m.sent if p.endswith('submit')]
        return m

    def last(self):
        return json.load(open(self.d + '/ledger.json'))[-1]

    def test_dbx_zero_minutes(self):
        for n in (0, -5, 2, 181, 9999):
            m = self.dbx({'run_id': 5})
            self.assertRaises(SystemExit, m.submit, 'n', 'n', 'A10', n, {})
            self.assertEqual(m.sent, [])
            self.assertFalse(os.path.exists(self.d + '/ledger.json'))

    def test_dbx_order(self):
        m = self.dbx({'run_id': 5})
        self.assertEqual(m.submit('worker-w', 'worker', 'A10', 79, {'worker': 'w'}), 5)
        b = m.asked()[0]
        x = self.last()
        self.assertEqual((x['run'], x['token']), (5, b['idempotency_token']))
        self.assertAlmostEqual(x['limit'], 82 / 60 * 4.9, 2)
        self.assertGreater(b['timeout_seconds'], 0)
        self.assertIn('workspace/import', m.sent[0][0])
        self.assertIn('os._exit', __import__('base64').b64decode(m.sent[0][1]['content']).decode())
        r = {
            'status': {'state': 'TERMINATED'},
            'tasks': [{'setup_duration': 19000, 'execution_duration': 4296000, 'end_time': (T + 90000) * 1000}],
        }
        m = self.dbx(r)
        m.status(5)
        x = self.last()
        self.assertEqual((x['done'], x['seconds'], x['began']), (True, 4315, T + 90000 - 4315))
        self.assertAlmostEqual(x['cost'], 5.873, 3)

    def test_dbx_order_without_a_clear_answer(self):
        H5 = lambda c: {'_error': c, '_text': 'x'}
        m = self.dbx(H5(504), {'run_id': 6})
        m.submit('n', 'n', 'A10', 60, {})
        self.assertEqual(self.last()['run'], 6)
        self.assertEqual(len({b['idempotency_token'] for b in m.asked()}), 1)
        self.assertEqual(len(m.asked()), 2)
        for a in ((H5(504),), (OSError('reset'),), (H5(502), H5(403)), ({},)):
            os.remove(self.d + '/ledger.json')
            m = self.dbx(*a)
            self.assertRaises(SystemExit, m.submit, 'n', 'n', 'A10', 60, {})
            x = self.last()
            self.assertFalse(x.get('done'), a)
            self.assertIsNone(x['run'])
        for a in (H5(400), H5(403), SystemExit('no Azure sign-in token')):
            os.remove(self.d + '/ledger.json')
            m = self.dbx(a)
            self.assertRaises(SystemExit, m.submit, 'n', 'n', 'A10', 60, {})
            self.assertEqual((self.last()['done'], self.last()['cost']), (True, 0), a)

    def test_dbx_settle(self):
        o = {'t': time.time() - 2000, 'job': 'j', 'gpu': 'A10', 'minutes': 60, 'limit': 5, 'run': None}
        end = {'status': {'state': 'TERMINATED'}, 'tasks': [{'execution_duration': 60000}]}
        self.ledger(o)
        self.dbx({'runs': [{'run_id': 8, 'run_name': 'j0'}, {'run_id': 9, 'run_name': 'j'}]}, end).settle()
        self.assertEqual((self.last()['run'], self.last()['done'], self.last()['seconds']), (9, True, 60))
        self.ledger(o)
        self.dbx({}).settle()
        self.assertEqual((self.last()['done'], self.last()['cost']), (True, 0))
        self.ledger(o)
        self.dbx({'has_more': True}).settle()
        self.assertFalse(self.last().get('done'))
        self.ledger(dict(o, t=time.time() - 60))
        self.dbx({}).settle()
        self.assertFalse(self.last().get('done'))

    def test_dbx_cancels_what_is_past_its_time(self):
        n = time.time()
        run = {'status': {'state': 'RUNNING'}, 'tasks': [{}]}
        x = {'job': 'worker-w', 't': n - 4500, 'minutes': 60, 'limit': 5, 'run': 5}
        for began, yes in ((n - 4400, True), (n - 600, False), (None, False), (n - 90000, False)):
            self.ledger(x)
            m = self.dbx(run, {'began': began} if began else {'_error': 404}, {})
            m.status(5)
            self.assertEqual(any('cancel' in p for p, _ in m.sent), yes, began)
        self.ledger(dict(x, t=n - 600))
        m = self.dbx(run)
        m.status(5)
        self.assertEqual(len(m.sent), 1)

    def test_dbx_downloads_are_announced(self):
        m = self.dbx({})
        self.assertRaises(SystemExit, m.download, ['send', 'w', 'j', '9', '3.12', 'MODE=build bash x'])
        self.assertRaises(
            SystemExit, m.download, ['send', 'w', 'j', '9', '3.12', 'MODE=build bash x', '--download', '5']
        )
        self.assertRaises(SystemExit, m.download, ['launch', 'j', 'A10', '9', '3.12', 'x'], True)
        a = ['send', 'w', 'j', '9', '3.12', 'MODE=pack bash x']
        self.assertEqual(m.download(a), a)
        self.assertFalse(os.path.exists(self.d + '/money.json'))
        self.assertEqual(m.download([*a[:-1], 'MODE=build bash x', '--download', '98']), [*a[:-1], 'MODE=build bash x'])
        self.assertAlmostEqual(json.load(open(self.d + '/money.json'))[0]['dollars'], 4.41)

    def test_worker_ends_itself_when_copying_hangs(self):
        """the real worker.py and launch.py: the copy of the files never ends; the whole program ends 1 minute after
        its time (here: 3 s)"""
        for n, a, b in (('worker', 'END + 60', "def fresh(src, dst):"), ('launch', 'END + 80', None)):
            v = f'{self.d}/v{n}'
            os.makedirs(v + '/queue/w')
            w = open(f'{CLOUD}/dbx/{n}.py').read()
            self.assertEqual(w.count(a), 1)
            w = w.replace(a, 'T0 + 3').replace("'/local_disk0/tmp/gp'", repr(v + '/disk')).replace('curl -fsSL', 'true')
            w = (
                w.replace(b, 'def fresh(src, dst): time.sleep(99)\ndef fresh_(src, dst):')
                if b
                else w.replace('shutil.copytree(', 'time.sleep(99); shutil.copytree(', 1)
            )
            json.dump(
                {'id': '1', 'job': 'j', 'minutes': '1', 'python': '3', 'cmd': 'true'},
                open(v + '/queue/w/job-1.json', 'w'),
            )
            [
                os.makedirs(v + '/models/tools', exist_ok=True),
                *[open(f'{v}/models/tools/{x}', 'w').close() for x in ('uv', 'ffmpeg', 'ffprobe')],
            ]
            g = {'volume': v, 'worker': 'w', 'minutes': '3', 'idle': '3', 'job': 'w', 'python': '3', 'cmd': 'true'}
            t0 = self.real_time()
            p = subprocess.run(
                [sys.executable, '-c', f"class dbutils:\n    class widgets: get = staticmethod({g!r}.get)\n" + w],
                timeout=40,
                capture_output=True,
                text=True,
            )
            self.assertEqual(p.returncode, 1, p.stderr)
            self.assertGreater(self.real_time() - t0, 2.5)
            self.assertGreater(json.load(open(v + '/queue/w/alive.txt'))['began'], T - 9e9)

    def test_days_as_azure_bills_them(self):
        """whoever asks as often as they like, for whatever: the simulated bill of every day stays under 20 dollars,
        although every machine begins late (a Databricks job up to 90 minutes), uses its whole time and is billed 3.4
        % dearer, some are never booked, and storage and data come on top"""
        R = random.Random(7)
        top = no = 0
        g = self.g
        led, mon = [], []
        g.load = lambda p: led if p == g.L else mon
        for play in range(PLAYS):
            led.clear()
            mon.clear()
            t = T + R.random() * 86400
            true = {}
            ends = []

            def pay(a, b, c):
                while a < b:
                    e = min(b, (a // 86400 + 1) * 86400)
                    d = g.day(a)
                    true[d] = true.get(d, 0) + c * (e - a)
                    a = e

            for _ in range(R.randint(5, 60)):
                t += R.choice((5, 300, 3600, 20000)) * R.random()
                if t > T + 3 * 86400:
                    break
                for z in [z for z in ends if z[0] < t]:
                    z[1].update(z[2])
                    ends.remove(z)
                if R.random() < 0.3:
                    if g.check(0.4, t) is None:
                        mon.append({'t': t, 'kind': 'picture', 'dollars': 0.4, 'what': 'x'})
                        true[g.day(t)] = true.get(g.day(t), 0) + 0.4
                    continue
                m = R.choice((10, 20, 45, 60, 90, 120))
                c = m / 60 * R.choice((0.6, 1.8, 4.45, 5.3)) if R.random() < 0.7 else g.rest(t) * R.random() * 1.02
                if g.check(c, t) is None:
                    dbx = R.random() < 0.6
                    used = R.choice((1, 1, R.random()))
                    a = t + R.random() * (5400 if dbx and R.random() < 0.5 else 900)
                    q = max(1, used * m * 60)
                    e = {'t': t, 'job': 'j', 'gpu': 'A10' if dbx else 'VM-A100', 'minutes': m, 'limit': c, 'run': 1}
                    pay(a, a + q, c * 1.034 / (m * 60))
                    led.append(e)
                    if R.random() < 0.97:
                        ends.append(
                            (
                                a + q + 60,
                                e,
                                {'done': True, 'seconds': q, 'cost': c * q / (m * 60), **({'began': a} if dbx else {})},
                            )
                        )
                else:
                    no += 1
            for d, c in true.items():
                top = max(top, c + 0.55)
                self.assertLess(c + 0.55, 20, (play, d))
        self.assertGreater(top, 18.5)
        print(f'\n{PLAYS} plays, {no} orders refused: the dearest simulated day cost {top:.2f} dollars')


class NoLimit(unittest.TestCase):
    """limit_a_day: null. The book goes on, nothing is refused for its price"""

    LIMIT = 1e6
    setUp, tearDown, place, mod, put, fresh, ledger, bill = (
        Guard.setUp,
        Guard.tearDown,
        Guard.place,
        Guard.mod,
        Guard.put,
        Guard.fresh,
        Guard.ledger,
        Guard.bill,
    )

    def test_everything_goes_and_is_written_down(self):
        self.put(
            'bill-2027-03-01.json',
            json.dumps({'at': '2027-05-05 10:00', 'lines': [[900.0, 'Premium Model Training DBU', 1]]}),
        )
        self.assertIsNone(self.g.check(500, T + 9))
        self.assertGreater(self.g.rest(T + 9), 9e5)
        self.assertGreater(self.g.month(D1, T + 9), 899)

    def test_a_forgotten_machine_still_stops(self):
        self.ledger({'gpu': 'VM-A100', 't': T, 'minutes': 55, 'limit': 4.45, 'run': 9})
        self.assertIn('vm.py dow', self.g.check(0.1, T + 20 * 3600))


class Rule(unittest.TestCase):
    """100 dollars a day"""

    LIMIT = 100.0
    setUp, tearDown, place, mod, put, fresh, ledger, bill, cloud, E = (
        Guard.setUp,
        Guard.tearDown,
        Guard.place,
        Guard.mod,
        Guard.put,
        Guard.fresh,
        Guard.ledger,
        Guard.bill,
        Guard.cloud,
        Guard.E,
    )

    # a day whose bill is final
    def past(self, d, c):
        self.put(
            f'bill-{d}.json', json.dumps({'at': '2027-05-05 10:00', 'lines': [[c, 'Premium Model Training DBU', 1]]})
        )

    def test_one_day(self):
        self.assertEqual(self.g.limits(D1), (100, float('inf'), float('inf')))
        self.assertAlmostEqual(self.g.rest(T + 9), (100 - 0.5 - 0.8) / 1.05)
        self.assertIsNone(self.g.check(93.9, T + 9))
        w = self.g.check(94.1, T + 9)
        self.assertIn('OVER YOUR LIMIT', w)
        self.assertIn(f'allow 101 --day {D1}', w)

    def test_no_limit_on_an_average_or_a_month(self):
        [self.past(f'2027-03-{x:02d}', 95.0) for x in range(1, 30)]
        n = T + 29 * 86400 + 9
        self.assertAlmostEqual(self.g.rest(n), (100 - 0.5 - 0.8) / 1.05)
        self.assertIsNone(self.g.check(93.9, n))
        self.assertIn('OVER', self.g.check(94.1, n))
        self.assertEqual([len(self.g.rooms(x)) for x in ('2027-03-30', '2027-04-01')], [1, 1])
        # the sum is only told; a bill that is not final yet: the safe side
        self.assertAlmostEqual(self.g.month('2027-03-30', n), 29 * 95 + 0.8)
        self.bill(D1, 12)
        self.assertAlmostEqual(self.g.cost(D1, T + 86400 + 9), 12.8)

    def test_nothing_known_is_nothing(self):
        self.g.BEGAN = '2027-03-20'
        self.assertEqual(self.g.cost('2027-03-10', T + 25 * 86400), 0)

    def test_numbers_bring_the_other_limits_back(self):
        self.g.BEGAN = '2026-12-24'
        self.g.DAY, self.g.MONTH = 30.0, 600.0
        self.assertEqual(len(self.g.rooms(D1, T + 9)), 3)
        self.past(D1, 40.0)
        self.assertIn('on average', self.g.check(25, T + 86400 + 9))
        self.g.PACE = False
        self.assertEqual(len(self.g.rooms(D1, T + 9)), 2)
        self.assertIsNone(self.g.check(25, T + 86400 + 9))

    def test_a_day_that_may_cost_more(self):
        for a in (
            (130, '', D1, None),
            (130, 'yes', None, None),
            (0, 'yes', D1, None),
            (1001, 'yes', D1, None),
            (130, 'yes', '1 March', None),
            (130, 'yes', D1, '2027-03'),
            (1001, 'yes', None, '2027-03'),
        ):
            self.assertTrue(self.g.allow(*a), a)
        self.assertFalse(os.path.exists(self.g.Y))
        self.assertIsNone(self.g.allow(130, 'yes, 130 is ok', D1))
        self.assertIsNone(self.g.check(122, T + 9))
        self.assertIn('OVER', self.g.check(123, T + 9))
        self.past(D1, 129.0)
        n = T + 86400 + 9
        # the next day is a normal day again
        self.assertAlmostEqual(self.g.rest(n), (100 - 0.5 - 0.8) / 1.05)
        self.assertTrue(self.g.check(95, n))
        self.assertEqual(json.load(open(self.g.Y))[0]['words'], 'yes, 130 is ok')
        for w in (
            [{'day': D1, 'dollars': 'x', 'words': 'y'}],
            [{'day': D1, 'dollars': 9000, 'words': 'y'}],
            [{'day': D1, 'dollars': 130, 'words': ' '}],
        ):
            self.put('allow.json', json.dumps(w))
            self.assertIn('allow.json', self.g.check(1, n))

    def test_what_was_allowed_is_shared(self):
        C, (a, b) = self.cloud('a', 'b', ledger=[], money=[])
        self.assertIsNone(b.order(b.L, [self.E('x')], 9.8))
        self.assertNotIn('allow.json', C['b'])
        self.assertIsNone(a.allow(140, 'ok', D1))
        self.assertIn('allow.json', C['b'])
        self.assertIsNone(b.order(b.L, [self.E('y')], 24))
        self.assertEqual(b.yes('day', D1), 140)

    def test_command_line(self):
        self.assertEqual(self.g.main(['allow', '28', '--day', D1, '--why', 'yes go']), 0)
        self.assertEqual(self.g.main(['allow', '28', '--day', D1]), 1)
        self.assertFalse(self.g.main(['today', D1]))
        time.time = lambda: T + 9
        self.assertEqual(self.g.main(['ask', 'picture', '8', '--what', 'x']), 0)
        self.assertEqual(self.g.main(['ask', 'picture', '399', '--what', 'x']), 1)

    def test_a_greedy_month(self):
        """somebody orders all that is allowed, every three hours of a whole month: no day over 100"""
        led = []
        g = self.g
        g.load = lambda p: led if p == g.L else []
        R = random.Random(3)
        t = T
        true = {}
        while t < T + 31 * 86400:
            c = g.rest(t) * R.random()
            if c > 0.3 and g.check(c, t) is None:
                m = min(240, c / 5 * 60)
                a = t + 60
                b = a + m * 60
                led.append(
                    {
                        't': t,
                        'job': 'j',
                        'gpu': 'VM-A100',
                        'minutes': m,
                        'limit': c,
                        'done': True,
                        'seconds': m * 60,
                        'cost': c,
                        'run': 1,
                    }
                )
                while a < b:
                    e = min(b, (a // 86400 + 1) * 86400)
                    true[g.day(a)] = true.get(g.day(a), 0) + c * 1.034 * (e - a) / (m * 60)
                    a = e
            t += 3600 * 3
        for d, v in true.items():
            self.assertLess(v + 0.5, 100, d)
        self.assertGreater(max(true.values()), 80)
        print(f'\na greedy month: its dearest day {max(true.values()) + .5:.2f}')


class Months(unittest.TestCase):
    """a limit for the day and one for the month, spread over its days"""

    LIMIT = 20.0
    J = calendar.timegm((2027, 7, 1, 0, 0, 0))
    setUp, tearDown, mod, put, ledger, bill = (
        Guard.setUp,
        Guard.tearDown,
        Guard.mod,
        Guard.put,
        Guard.ledger,
        Guard.bill,
    )
    fresh = Guard.fresh

    def place(self, g, d):
        Guard.place(self, g, d)
        g.MONTH, g.PACE, g.BEGAN = 600.0, True, '2027-06-24'
        return g

    def past(self, d, c):
        """a day whose bill is final"""
        at = time.gmtime(calendar.timegm(time.strptime(d, '%Y-%m-%d')) + 3 * 86400)
        lines = [[c, 'Premium Model Training DBU', 1]]
        self.put(f'bill-{d}.json', json.dumps({'at': time.strftime('%Y-%m-%d %H:%M', at), 'lines': lines}))

    def test_the_numbers(self):
        self.assertEqual([round(x, 2) for x in self.g.limits('2027-07-01')], [20.0, round(590 / 31, 2), 590.0])
        self.assertEqual([round(x, 2) for x in self.g.limits('2027-02-10')], [20.0, round(590 / 28, 2), 590.0])
        one = 'import json, os; os.environ["NEWS_CLOUD"] = json.dumps({"limit_a_month": 300}); '
        one += f'import sys; sys.path.insert(0, {H!r}); import guard; print(guard.DAY, guard.limits("2027-04-01")[2])'
        r = subprocess.run([sys.executable, '-c', one], capture_output=True, text=True)
        self.assertEqual(r.stdout.split(), ['20.0', '295.0'], r.stderr)

    def test_a_normal_day(self):
        n = self.J + 15 * 3600
        self.assertIsNone(self.g.check(17.0, n))
        w = self.g.check(19.0, n)
        self.assertIn('OVER YOUR LIMIT', w)
        self.assertIn('--day 2027-07-01', w)

    def test_the_money_can_never_be_gone_too_early(self):
        """twenty days of 19.90: the pace stops it, long before the month does"""
        for x in range(1, 21):
            self.past(f'2027-07-{x:02d}', 19.9)
        n = self.J + 20 * 86400 + 15 * 3600
        w = self.g.check(5.0, n)
        self.assertIn('on average', w)
        self.assertIn('guard.py allow 7 --day 2027-07-21', w)
        self.assertIsNone(self.g.allow(7, 'yes, 7', '2027-07-21'))
        self.assertIsNone(self.g.check(5.0, n))
        self.assertIn('OVER', self.g.check(7.0, n))

    def test_the_pace_holds_without_a_limit_for_the_day(self):
        self.g.DAY = 1e6
        n = self.J + 15 * 3600
        self.assertIsNone(self.g.check(16.0, n))
        self.assertIn('on average', self.g.check(300, n))
        for x in range(1, 11):
            self.past(f'2027-07-{x:02d}', 12.0)
        self.assertAlmostEqual(self.g.rest(n + 10 * 86400), (11 * 590 / 31 - 10 * 12 - 0.5 - 0.8) / 1.05, 2)

    def test_a_short_bill_never_makes_a_day_cheaper_than_the_book(self):
        n = self.J + 5 * 86400
        x = {'gpu': 'H100', 't': self.J + 15 * 3600, 'minutes': 90, 'limit': 11, 'run': 1}
        self.ledger({**x, 'done': True, 'seconds': 5400, 'cost': 10.0})
        for c, want in ((None, 7.35), (2.0, 7.35), (9.6, 9.6)):
            lines = [] if c is None else [[c, 'Premium Model Training DBU', 1]]
            self.put('bill-2027-07-01.json', json.dumps({'at': '2027-07-03 06:00', 'lines': lines}))
            self.assertAlmostEqual(self.g.cost('2027-07-01', n), want, 2)
        self.put('bill-2027-07-01.json', json.dumps({'at': '2027-07-09 06:00', 'lines': []}))
        self.assertAlmostEqual(self.g.cost('2027-07-01', n), 5.25, 2)

    def test_your_own_card_is_not_counted_twice(self):
        n = self.J + 20 * 3600
        x = {'gpu': 'VM-A100', 't': self.J + 15 * 3600, 'minutes': 100, 'limit': 7.4, 'run': 1}
        self.ledger({**x, 'done': True, 'seconds': 5400, 'cost': 6.7})
        a = self.g.cost('2027-07-01', n)
        lines = [[6.7, 'NC24ads_A100_v4', 1.5]]
        self.put('bill-2027-07-01.json', json.dumps({'at': '2027-07-01 19:50', 'lines': lines}))
        self.assertAlmostEqual(self.g.cost('2027-07-01', n), a, 2)

    def test_a_cheap_day_leaves_something_over(self):
        for x in range(1, 11):
            self.past(f'2027-07-{x:02d}', 12.0)
        self.assertAlmostEqual(self.g.rest(self.J + 10 * 86400 + 15 * 3600), (20 - 0.5 - 0.8) / 1.05, 2)

    def test_a_dearer_day_does_not_open_the_month(self):
        for x in range(1, 31):
            self.past(f'2027-07-{x:02d}', 19.0)
        n = self.J + 30 * 86400 + 15 * 3600
        self.assertIsNone(self.g.allow(60, 'yes, 60 today', '2027-07-31'))
        self.assertIsNone(self.g.check(15, n))
        w = self.g.check(25, n)
        self.assertIn('the month 2027-07', w)
        said = int(w.split('guard.py allow ')[1].split()[0])
        self.assertIn('--month 2027-07', w)
        self.assertIsNone(self.g.allow(said, 'the number it names is enough', None, '2027-07'))
        self.assertIsNone(self.g.check(25, n))

    def test_a_greedy_month(self):
        """somebody orders all that is allowed, every two hours of the whole month: Azure bills less than 600, no day
        more than 20, and the last days still have their share"""
        led, true, g = [], {}, self.g
        g.load = lambda p: led if p == g.L else []
        R, t = random.Random(5), self.J
        while t < self.J + 31 * 86400:
            c = g.rest(t) * R.random()
            if c > 0.2 and g.check(c, t) is None:
                m = min(240, c / 7 * 60)
                a = t + 60
                b = a + m * 60
                x = {'t': t, 'job': 'j', 'gpu': 'VM-A100', 'minutes': m, 'limit': c, 'run': 1}
                led.append({**x, 'done': True, 'seconds': m * 60, 'cost': c})
                while a < b:
                    e = min(b, (a // 86400 + 1) * 86400)
                    true[g.day(a)] = true.get(g.day(a), 0) + c * 1.04 * (e - a) / (m * 60)
                    a = e
            t += 3600 * 2
        jan = {d: v + 0.8 for d, v in true.items() if d.startswith('2027-07')}
        self.assertLess(max(jan.values()), 20)
        self.assertLess(sum(jan.values()), 590)
        self.assertGreater(sum(jan.values()), 450)
        self.assertGreater(min(sum(v for d, v in jan.items() if a <= int(d[8:]) < a + 5) for a in (1, 11, 21, 27)), 60)
        print(f'\na greedy July: {sum(jan.values()):.2f} dollars, its dearest day {max(jan.values()):.2f}')

    def test_what_it_says(self):
        time.time = lambda: self.J + 15 * 3600
        o = io.StringIO()
        with contextlib.redirect_stdout(o):
            self.g.main(['today'])
        self.assertIn('the day 2027-07-01 (UTC) 0.80 of 20', o.getvalue())
        self.assertIn('the month 2027-07 0.80 of 590', o.getvalue())


if __name__ == '__main__':
    unittest.main(warnings='ignore')
