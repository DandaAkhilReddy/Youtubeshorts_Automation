"""python3 tests/test_bench.py [Test.<name>]: bench.py and kitr without any account, 1 minute.

A toy workshop, a pretended storage and hub in a folder of /dev/shm. Nothing real is reached, started or paid. The drawing
of the kit is not tested here: that needs a computer of the bench. The painting of effects is (class Effects, only for root):
this computer stands in for the rented one, with a root folder of its own for every painter.
"""

import hashlib, importlib.util, io, json, os, shutil, socket, stat, subprocess, sys, tarfile, tempfile, threading, time, types, unittest, collections, concurrent.futures as cf
import contextlib
from unittest import mock

sys.dont_write_bytecode = True
H = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
T0 = tempfile.mkdtemp(dir='/dev/shm', prefix='bench-test-')
os.environ.update(
    NEWS_CLOUD=json.dumps({'azure': {'group': 'films', 'storage': 'stfilms', 'region': 'westus3'}}),
    NEWS_CLOUD_STATE=T0 + '/memory',
    NEWS_WORK=T0 + '/work',
    BENCH_ROOM=T0 + '/room',
    BENCH_STATE=T0 + '/state.json',
    BENCH_NAME='vm-benchunit-',
    BENCH_PRE='benchunit/',
)
os.makedirs(T0 + '/room')
sp = importlib.util.spec_from_file_location('bench', H + '/bench.py')
b = importlib.util.module_from_spec(sp)
sp.loader.exec_module(b)
sha = lambda x: hashlib.sha256(x).hexdigest()


class Store(dict):
    """a storage in memory; `slow` seconds for every file that is sent, `broken`: sending fails"""

    slow, broken, puts = 0, False, 0

    def put(self, n, x):
        if '/p/' in n:
            self.puts += 1
            time.sleep(self.slow)
        if self.broken and '/p/' in n:
            raise OSError('the line is broken')
        self[n] = x

    def get(self, n):
        return self[n]

    def list(self, p):
        return {n: {'size': len(x)} for n, x in self.items() if n.startswith(p)}


class Test(unittest.TestCase):
    def setUp(self):
        self.T = tempfile.mkdtemp(dir=T0)
        self.W = self.T + '/wt'
        self.D = self.T + '/data'
        self.P = self.D + '/public'
        self.E = {'KIT_CONFIG': self.T + '/kit.local.json'}
        w = self.write
        w(
            self.W + '/news/kit/kit.mjs',
            "const {opt, words} = lib.args(rest, [\n  'three',\n  'again',\n  ...(command === 'check' ? [] : ['only']),\n  'zones',\n  'bare',\n]);",
        )
        w(self.W + '/news/kit/shots/clip.tsx', 'clip')
        w(self.W + '/news/kit/.node-1.mjs', 'rest')
        w(self.W + '/news/kit/real/import.py', 'x')
        w(self.W + '/news/tools/where.mjs', 'where')
        w(
            self.T + '/kit.local.json',
            json.dumps({'data': 'data', 'work': self.T + '/work', 'lines': self.T + '/lines'}),
        )
        w(self.D + '/photos.json', json.dumps({'plates': {'a': {'n': 1}}, 'tall': {}}))
        w(self.D + '/one/film.json', json.dumps({'film': 'one'}))
        w(self.D + '/one/en/plan.json', '{}')
        w(self.D + '/one/te/plan.json', '{}')
        w(self.D + '/one/en/voice.wav', 'sound')
        w(self.D + '/one/en/out/stills/x/f1.jpg', 'old')
        w(self.D + '/one/en/host/M1/f-0000.webp', 'face')
        w(self.T + '/lines/en/bye/cut/f-0000.webp', 'bye')
        os.symlink(self.T + '/lines/en/bye/cut', self.D + '/one/en/host/M2')
        w(self.T + '/library/p.webp', 'photo')
        os.makedirs(self.P + '/film/one-en')
        os.symlink(self.T + '/library', self.P + '/library')
        os.symlink(self.D + '/one/en/host', self.P + '/film/one-en/host')
        w(self.T + '/work/checked/1.json', '{}')
        w(self.D + '/full/day.json', json.dumps({'format': 'wide', 'chapters': [{'film': 'one'}]}))
        os.makedirs(self.D + '/full/en')
        h = self.h = object.__new__(b.Hub)
        h.S, h.K, h.P = Store(), 'ab' * 32, 'benchunit/run/1/'
        h.LK, h.HL, h.PL, h.BL = threading.RLock(), threading.Lock(), threading.Lock(), threading.Lock()
        h.sums, h.new, h.have, h.packs, h.calls, h.cancel, h.extra, h.bases, h.sent, h.n, h.r = (
            {},
            {},
            {},
            [],
            collections.Counter(),
            [],
            {},
            {},
            {},
            0,
            {'id': 1},
        )
        h.pool, h.net, h.hash = cf.ThreadPoolExecutor(3), cf.ThreadPoolExecutor(3), cf.ThreadPoolExecutor(2)

    def write(self, p, x):
        os.makedirs(os.path.dirname(p), exist_ok=True)
        open(p, 'w').write(x)

    def need(self, *a):
        f, i = b.need(self.W, list(a), self.E)
        return (
            {p.replace(self.T, '') for p in f.F},
            {p.replace(self.T, ''): t.replace(self.T, '') for p, t in f.L.items()},
            i,
        )

    def test_the_options_of_the_real_kit(self):
        t = open(H + '/../../kit/kit.mjs').read()
        self.assertIn('three', b.kitflags(t, 'check'))
        self.assertNotIn('only', b.kitflags(t, 'check'))
        self.assertIn('only', b.kitflags(t, 'stills'))

    # ---- which files
    def test_files_of_a_call(self):
        F, L, i = self.need('check', 'one', 'en', '--again')
        self.assertLessEqual(
            {
                '/wt/news/kit/kit.mjs',
                '/wt/news/kit/shots/clip.tsx',
                '/wt/news/tools/where.mjs',
                '/kit.local.json',
                '/data/photos.json',
                '/data/one/film.json',
                '/data/one/en/plan.json',
                '/data/one/en/host/M1/f-0000.webp',
                '/lines/en/bye/cut/f-0000.webp',
                '/library/p.webp',
                '/work/checked/1.json',
            },
            F,
        )
        self.assertEqual(
            {x for x in F if 'voice' in x or '/out/' in x or '.node-' in x or '/te/' in x or '/full/' in x}, set()
        )
        self.assertEqual(
            (L['/data/one/en/host/M2'], L['/data/public/library'], L['/data/public/film/one-en/host']),
            ('/lines/en/bye/cut', '/library', '/data/one/en/host'),
        )
        self.assertEqual((i['film'], i['pass'], i['work']), (['one', 'en'], ['--again'], self.T + '/work'))
        F, _, i = self.need('stills', 'full', 'en', 'all', '--scale', '0.3', '--out', '/x/../y')
        self.assertIn('/data/one/film.json', F)
        self.assertEqual((i['pass'], i['out'], i['films']), (['--scale', '0.3'], '/y', ['full', 'one']))
        for a in (['render', 'one', 'en'], ['words', 'one', 'en'], ['check', 'none', 'en'], ['check', 'one'], []):
            self.assertRaises(b.Nope, b.need, self.W, a, self.E)
        self.assertRaises(b.Nope, b.need, self.T, ['check', 'one', 'en'], {})

    def test_files_of_the_importer(self):
        M = self.T + '/mat'
        self.write(M + '/a/a.mp4', 'film')
        self.write(
            M + '/material.json',
            json.dumps(
                {
                    'film': 'one',
                    'items': [
                        {'id': 'a', 'kind': 'clip', 'file': 'a/a.mp4'},
                        {'id': 'b', 'kind': 'photo', 'file': 'b.jpg'},
                        {'id': 'c', 'kind': 'set', 'of': ['a', 'b']},
                    ],
                }
            ),
        )
        self.write(self.P + '/real/one/a/f-0000.webp', 'x')
        f, i = b.need_real(self.W, ['real', '../mat', '--again'], self.E, self.W)
        F = {p.replace(self.T, '') for p in f.F}
        self.assertLessEqual(
            {'/mat/a/a.mp4', '/data/photos.json', '/data/public/real/one/a/f-0000.webp', '/wt/news/kit/real/import.py'},
            F,
        )
        self.assertFalse([x for x in F if 'host' in x or 'library' in x])
        self.assertEqual(
            ([x['id'] for x in i['items']], i['at'].replace(self.T, ''), i['merge'], i['pass']),
            (['a', 'b'], '/data/public/real/one', self.D + '/photos.json', ['--again']),
        )
        self.assertEqual([x['id'] for x in b.need_real(self.W, ['real', M, 'b'], self.E, self.W)[1]['items']], ['b'])
        self.assertRaises(b.Nope, b.need_real, self.W, ['real', self.T], self.E, self.W)

    # ---- contents
    def test_a_file_is_known_by_its_content(self):
        p = self.T + '/x'
        self.write(p, 'one')
        a = self.h.digest({p: os.stat(p)})[p]
        self.assertEqual(a[0], sha(b'one'))
        t = os.stat(p)
        self.write(p, 'two')
        os.utime(p, ns=(t.st_atime_ns, t.st_mtime_ns + 1))
        self.assertEqual(self.h.digest({p: os.stat(p)})[p][0], sha(b'two'))

    def test_two_teams_send_one_photograph_once(self):
        p = self.T + '/x'
        self.write(p, 'photo')
        self.h.S.slow = 0.5
        M = self.h.digest({p: os.stat(p)})
        with cf.ThreadPoolExecutor(2) as e:
            a, c = e.map(lambda _: self.h.send(M), range(2))
        self.assertEqual((a, self.h.S.puts, len(self.h.packs)), (c, 1, 1))
        t = tarfile.open(fileobj=io.BytesIO(b.crypt(self.h.K, self.h.S[a[0]], back=True)))
        self.assertEqual(t.getnames(), [sha(b'photo')])
        self.assertNotIn(b'photo', self.h.S[a[0]])

    def test_what_was_not_sent_is_not_known(self):
        p = self.T + '/x'
        self.write(p, 'photo')
        M = self.h.digest({p: os.stat(p)})
        self.h.S.broken = True
        self.assertRaises(OSError, self.h.send, M)
        self.assertEqual((self.h.have, self.h.packs), ({}, []))
        self.h.S.broken = False
        self.assertEqual(len(self.h.send(M)), 1)

    # ---- what comes back
    def back(self, files, argv=('check', 'one', 'en'), **k):
        t = io.BytesIO()
        T = tarfile.open(fileobj=t, mode='w')
        was = k.pop('was', None)
        t0 = k.pop('t0', time.time() + 5)
        for x in {sha(x.encode()): x for x in files.values()}.items():
            i = tarfile.TarInfo(x[0])
            i.size = len(x[1])
            T.addfile(i, io.BytesIO(x[1].encode()))
        T.close()
        self.h.S['r'] = b.crypt(self.h.K, t.getvalue())
        i = b.need(self.W, list(argv), self.E)[1]
        i.update(k.pop('info', {}))
        self.h.back(
            {
                'files': {p: [sha(x.encode()), 0o644, 10**18, len(x)] for p, x in files.items()},
                'links': {},
                'gone': [],
                'pack': 'r',
                **k,
            },
            i,
            list(argv),
            t0,
            was,
        )

    def test_files_come_back(self):
        A, B, C, W = (
            self.D + '/one/en/hostfit/M1/f-0000.webp',
            self.D + '/one/en/plan.json',
            self.D + '/one/film.json',
            self.T + '/work',
        )
        self.write(C, 'newer')
        self.back(
            {A: 'light', B: 'plan', C: 'older', W + '/site-1/index.html': 'site'},
            t0=time.time() - 60,
            links={self.P + '/film/one-en/fit': self.D + '/one/en/hostfit', W + '/site-1/public': self.P},
        )
        self.assertEqual((open(A).read(), os.stat(A).st_mtime_ns), ('light', 10**18))
        self.assertEqual(open(C).read(), 'newer')
        self.assertEqual(os.readlink(self.P + '/film/one-en/fit'), self.D + '/one/en/hostfit')
        self.assertFalse(os.path.exists(W + '/site-1'))
        self.assertEqual(list(self.h.extra[W]['files']), [W + '/site-1/index.html'])
        self.assertEqual(self.h.digest({A: os.stat(A)})[A][0], sha(b'light'))
        self.assertIn(sha(b'light'), self.h.have)

    def test_old_stills_go(self):
        d = self.T + '/mine'
        for n in ('f0001-a.jpg', 'sheet-1.jpg', 'sheet-2.jpg', 'notes.txt'):
            self.write(f'{d}/{n}', 'old')
        self.back({d + '/f0009-b.jpg': 'new', d + '/sheet-1.jpg': 'sheet'}, ('stills', 'one', 'en', '9', '--out', d))
        self.assertEqual(sorted(os.listdir(d)), ['f0009-b.jpg', 'notes.txt', 'sheet-1.jpg'])
        self.assertEqual(open(d + '/sheet-1.jpg').read(), 'sheet')

    def test_only_its_own_things_are_taken_away(self):
        self.write(self.D + '/two/film.json', '{}')
        f = self.D + '/one/en/host/M1'
        self.write(f + '/f-0001.webp', 'x')
        self.back(
            {f + '/f-0000.webp': 'new face'},
            gone=[self.D + '/one/en/plan.json', self.D + '/two/film.json', '/etc/hostname'],
            fresh=[f, self.D + '/two'],
        )
        self.assertEqual(os.listdir(f), ['f-0000.webp'])
        self.assertFalse(os.path.exists(self.D + '/one/en/plan.json'))
        self.assertTrue(os.path.exists(self.D + '/two/film.json') and os.path.exists('/etc/hostname'))

    def test_a_piece_drawn_again_keeps_no_old_layer(self):
        d = self.T + '/vfx/pieces/hook-en'
        info = {'info': {'anew': {'with': d + '.mp4', 'folders': [d + '-front', d + '-behind']}}}
        old = [d + x for x in ('-front/0003.png', '-front/0004.png', '-behind/0003.png')]
        old.append(self.T + '/vfx/pieces/hook-te-front/0003.png')
        for x in old:
            self.write(x, 'old')
        self.back({self.T + '/vfx/room/log.txt': 'it failed'}, **info)
        self.assertTrue(all(os.path.exists(x) for x in old))
        self.back({d + '.mp4': 'new', d + '-front/0004.png': 'new'}, **info)
        self.assertEqual([os.path.exists(x) for x in old], [False, True, False, True])
        self.assertEqual(open(old[1]).read(), 'new')

    def test_the_photo_list_belongs_to_all(self):
        p = self.D + '/photos.json'
        was = json.load(open(p))
        json.dump({'plates': {'a': {'n': 1}, 'theirs': 1}, 'tall': {}}, open(p, 'w'))
        self.back({p: json.dumps({'plates': {'a': {'n': 2}, 'mine': 1}, 'tall': {}})}, was=was, info={'merge': p})
        self.assertEqual(json.load(open(p))['plates'], {'a': {'n': 2}, 'theirs': 1, 'mine': 1})

    def test_a_damaged_file_is_not_written(self):
        p = self.D + '/one/en/plan.json'
        real = b.sha256
        b.sha256 = lambda x: 'other'
        try:
            self.assertRaises(b.Nope, self.back, {p: 'plan'})
        finally:
            b.sha256 = real
        self.assertEqual(open(p).read(), '{}')

    # ---- who comes first, the program for the computers, the log
    def test_cores_by_weight(self):
        t = b.Turns(3)
        t.weight = {'a': 4, 'b': 1}
        got = []
        t('x')
        t('x')
        t('x')
        L = [threading.Thread(target=lambda c=c: (t(c), got.append(c)), daemon=True) for c in 'bbbaaaaa']
        for x in L:
            x.start()
            time.sleep(0.02)
        for _ in range(3):
            t.give('x')
            time.sleep(0.05)
        for _ in range(3):
            t.give(got[-1])
            time.sleep(0.05)
        self.assertEqual(collections.Counter(got[:5])['a'] >= 3, True, got)

    def test_the_program_fits(self):
        c = {
            'run': 1,
            'k': 0,
            'size': 'Standard_F8als_v7',
            'minutes': 480,
            'idle': 4,
            'end': 1798190278.123,
            'client': 'x' * 36,
            'vmid': 'y' * 160,
            'main': 'https://' + 'z' * 60,
            'pre': 'bench/',
            'key': os.urandom(32).hex(),
        }
        self.assertLess(len(b.cloudinit(c)), 87380)
        compile(b.small(b.CODE), 'x', 'exec')
        compile(b.small(b.CUTCODE), 'x', 'exec')

    def test_means_of_the_log(self):
        t = lambda d: time.strftime('%H:%M:%S', time.gmtime(time.time() - d))
        self.write(
            b.LOG,
            f'{t(4000)} check one en : 0, 900 s here (x)\n{t(60)} check one en : 1, 50 s here (x)\n{t(30)} check two te : 0, 70 s here (x)\n{t(5)} stills one en 3 --out /a: 0, 7 s here (x)\n{t(4)} asked: stills x\n',
        )
        self.assertEqual(b.lately(), {'check': [50, 70], 'stills': [7]})
        os.remove(b.LOG)

    # ---- money
    def money(self, *argv, allowed=1e9):
        """a call of bench.py while a bench of two computers runs for one more hour -> (what was said, the money book,
        what the hub was asked, the computers whose own time limit was moved, the dollars the guard was asked for)"""
        now, asked, moved, dollars = time.time(), [], [], []
        name = lambda k: f'{b.C.NAME}7-{k}'
        ms = [{'k': k, 'name': name(k), 'size': 'Standard_F8as_v7', 'cores': 8, 'region': 'x'} for k in (0, 1)]
        r = {'id': 7, 't': now - 3600, 'end': now + 3600, 'machines': ms, 'pieces': [], 'want': 2}
        rows = [{'t': now - 3600, 'job': m['name'], 'minutes': 120, 'limit': 1.453} for m in ms]
        rows += [{'t': now - 3600, 'job': f'{b.C.NAME}7-data', 'minutes': 120, 'limit': 0.02}]
        book = self.T + '/ledger.json'
        json.dump(rows, open(book, 'w'))

        def check(c):
            dollars.append(round(c, 2))
            return 'OVER YOUR LIMIT' if c > allowed else None

        def ledger(fn):
            d = json.load(open(book))
            fn(d)
            json.dump(d, open(book, 'w'))

        guard = types.SimpleNamespace(
            locked=contextlib.nullcontext, check=check, books=lambda: types.SimpleNamespace(sync=lambda *a: None)
        )
        vm = types.SimpleNamespace(
            MONEY=self.T, guard=lambda: guard, ledger=ledger, az=lambda *a: moved.append(a[6]) or {}
        )
        state = {'computers': {}, 'run': [], 'asked': 0, 'end': r['end'], 'idle': 0, 'dollars': 1, 'an_hour': 1.4}

        def ask(q, *_):
            if q['do'] != 'state':
                asked.append(q)
            return {'state': state} if q['do'] == 'state' else {'end': 0}

        out = io.StringIO()
        with (
            mock.patch.object(b.settings, 'need_azure', lambda: None),
            mock.patch.object(b, 'ask', ask),
            mock.patch.object(b.C, 'vm', lambda: vm),
            mock.patch.object(b.C, 'state', lambda **k: {'run': r}),
            mock.patch.object(b.C, 'ears', lambda: None),
            mock.patch.object(b, 'print', lambda *a, **k: print(*a, file=out)),
        ):
            try:
                b.main(list(argv))
            except SystemExit as e:
                print(e, file=out)
        return out.getvalue(), json.load(open(book)), asked, moved, dollars

    def test_more_hours_and_more_computers_need_go(self):
        for argv in (['longer', '5'], ['up', '--cores', '24', '--hours', '6'], ['up', '--hours', '6'], ['longer']):
            said, rows, asked, moved, _ = self.money(*argv)
            self.assertIn('NOTHING WAS CHANGED', said, argv)
            self.assertIn('dollars', said)
            self.assertEqual((asked, moved, {x['minutes'] for x in rows}), ([], [], {120}), argv)
        # 4 more hours for two computers at 0.698 dollars an hour
        self.assertRegex(self.money('longer', '5')[0], r'at most 5\.[56]')

    def test_the_limit_of_the_day_holds_for_added_hours_and_computers(self):
        for argv in (['longer', '5', '--go'], ['up', '--hours', '5', '--cores', '24', '--go']):
            said, rows, asked, moved, dollars = self.money(*argv, allowed=5)
            self.assertIn('REFUSED: OVER YOUR LIMIT', said)
            self.assertAlmostEqual(dollars[0], 5.58, delta=0.1)
            self.assertEqual((asked, moved, {x['minutes'] for x in rows}), ([], [], {120}), argv)
        # only the third computer is new: one hour of the dearest size
        said, _, asked, _, dollars = self.money('up', '--cores', '24', '--go', allowed=0.5)
        self.assertIn('REFUSED', said)
        self.assertEqual((asked, dollars), ([], [0.89]))

    def test_added_hours_are_in_the_book_before_the_hub_and_the_computers_know(self):
        said, rows, asked, moved, dollars = self.money('longer', '5', '--go')
        self.assertTrue({x['minutes'] for x in rows} <= {360, 361}, rows)
        self.assertAlmostEqual(sum(x['limit'] for x in rows) - 2 * 1.453 - 0.02, dollars[0], delta=0.01)
        self.assertEqual((asked[0]['do'], asked[0]['cores'], round(asked[0]['hours'], 1)), ('grow', 16, 5.0))
        self.assertEqual(sorted(moved), [f'{b.C.NAME}7-0', f'{b.C.NAME}7-1'])
        # an end that is reached anyway costs nothing and moves nothing back
        said, rows, asked, _, dollars = self.money('longer', '0.5', '--go')
        self.assertEqual((dollars, {x['minutes'] for x in rows}), ([], {120}))
        self.assertGreater(asked[0]['hours'], 0.99)

    # ---- kitr
    def kitr(self, *a, hub=None, ready=True, later=0, **e):
        self.write(self.T + '/bin/node', '#!/bin/sh\necho "here: $* ${KIT_CONFIG##*/work/}"; exit 5\n')
        os.chmod(self.T + '/bin/node', 0o755)
        R = self.T + '/room'
        os.makedirs(R, exist_ok=True)
        if ready:
            self.write(R + '/READY', 'x')

        def serve():
            time.sleep(later)
            l = socket.socket(socket.AF_UNIX)
            l.bind(R + '/hub.sock')
            l.listen(4)
            c, _ = l.accept()
            self.asked = json.loads(c.makefile('rb').readline())
            for x in hub:
                c.sendall(json.dumps(x).encode() + b'\n')
            c.close()
            l.close()

        if hub is not None:
            t = threading.Thread(target=serve, daemon=True)
            t.start()
            if not (later):
                time.sleep(0.2)
        r = subprocess.run(
            [H + '/kitr', 'w1', *a],
            cwd=self.T,
            env={
                **os.environ,
                'PATH': self.T + '/bin:' + os.environ['PATH'],
                'BENCH_ROOM': R,
                'BENCH_STATE': self.T + '/nostate.json',
                **e,
            },
            capture_output=True,
            text=True,
            stdin=subprocess.DEVNULL,
            timeout=60,
        )
        return r.returncode, r.stdout + r.stderr

    def test_kitr_passes_everything_through(self):
        self.assertEqual(
            self.kitr('check', 'one', 'en', hub=[{'t': 'fine\n'}, {'k': 1}, {'t': 'all clear\n'}, {'end': 3}]),
            (3, 'fine\nall clear\n'),
        )
        self.assertEqual(
            (self.asked['argv'], self.asked['cwd'], self.asked['env']['KIT_CONFIG']),
            (['check', 'one', 'en'], os.path.realpath(H + '/../../..'), T0 + '/work/w1/kit.local.json'),
        )

    def test_kitr_goes_on_here(self):
        self.assertEqual(
            self.kitr('check', 'one', 'en', ready=False),
            (
                5,
                'kitr: the bench is not up; it runs on this computer\nhere: news/kit/kit.mjs check one en w1/kit.local.json\n',
            ),
        )
        self.assertEqual(
            self.kitr('words', 'one', 'en'), (5, 'here: news/kit/kit.mjs words one en w1/kit.local.json\n')
        )
        c, t = self.kitr('stills', 'one', 'en', hub=[{'no': 'no film'}])
        self.assertEqual(c, 5)
        self.assertIn('could not do it (no film)', t)
        os.remove(self.T + '/room/hub.sock')
        c, t = self.kitr('stills', 'one', 'en', hub=[{'t': 'half'}])
        self.assertEqual(c, 5)
        self.assertIn('has stopped answering', t)

    def test_kitr_waits_while_the_hub_is_changed(self):
        self.assertEqual(self.kitr('check', 'one', 'en', hub=[{'end': 0}], later=3), (0, ''))

    # "again" finds no bench and takes READY away
    def test_kitr_without_any_hub(self):
        t = time.time()
        c, x = self.kitr('check', 'one', 'en')
        self.assertEqual(c, 5, x)
        self.assertLess(time.time() - t, 40)
        self.assertFalse(os.path.exists(self.T + '/room/READY'))


class Spare(unittest.TestCase):
    """a computer that came late has got a second one beside it: one of them goes as soon as nobody works"""

    def hub(self, want, machines, on, run=(), asked=0):
        r = {'first': want, 'want': want, 'machines': machines}
        return types.SimpleNamespace(r=r, on={k: {} for k in on}, run=dict.fromkeys(run), asked=asked)

    def test_which_one_goes(self):
        m = lambda k, region, **x: {'k': k, 'region': region, **x}
        near, far = b.REGIONS[0], 'somewhere'
        a, c = m(0, near), m(1, far)
        go = lambda *x, **y: b.Hub.spare(self.hub(*x, **y))
        self.assertIsNone(go(1, [a], ['0']))
        self.assertIsNone(go(1, [a, c], []))  # nobody has a network yet: wait
        self.assertIs(go(1, [a, c], ['0']), c)  # the second one never came so far
        self.assertIs(go(1, [a, c], ['1']), a)  # the first one still has none
        self.assertIs(go(1, [a, c], ['0', '1']), c)  # both came: the one far from the storage
        self.assertIsNone(go(1, [a, c], ['0', '1'], run=['c1']))  # somebody works
        self.assertIsNone(go(1, [a, c], ['0', '1'], asked=1))
        self.assertIsNone(go(2, [a, c], ['0', '1']))  # two are wanted
        self.assertIsNone(go(1, [m(0, near, gone=True), c], ['1']))


class Programs(unittest.TestCase):
    """which programs count as "over there already" """

    def test_only_what_really_lies_in_the_packet_counts(self):
        """Python has moved since the packet was made: its new files are sent, not taken for contents of the old packet"""
        T = tempfile.mkdtemp(dir=T0)
        for n in ('old', 'new', 'kit.mjs'):
            with open(f'{T}/{n}', 'w') as f:
                f.write('content of ' + n)
        with open(T + '/programs.json', 'w') as f:
            json.dump({'files': {T + '/old': [1, 1]}}, f)
        h = object.__new__(b.Hub)
        h.S, h.K, h.P, h.n, h.r = Store(), 'ab' * 32, 'benchunit/run/1/', 0, {'id': 1}
        h.LK, h.HL, h.PL, h.BL = threading.RLock(), threading.Lock(), threading.Lock(), threading.Lock()
        h.sums, h.new, h.packs, h.extra, h.bases, h.sent = {}, {}, [], {}, {}, {}
        h.calls, h.cancel = collections.Counter(), []
        # from an earlier hub, which had believed it
        h.have = {sha(b'content of new'): 'fixed/programs-1.tar.gz'}
        h.pool = h.net = h.hash = cf.ThreadPoolExecutor(3)
        # the packet of ../cutfarm as it is asked for now: old and new; the farm's programs: only the kit
        there = types.SimpleNamespace(files=[T + '/old', T + '/new'], links={})
        farm = types.SimpleNamespace(
            kit_env=lambda: {},
            Tree=lambda: types.SimpleNamespace(files={T + '/kit.mjs': 'P'}, links={}),
            programs=lambda t: None,
            kit_says=lambda: {'browser': '/b'},
            shared=lambda t: None,
            MADE={},
            ENV={},
        )
        with (
            mock.patch.object(b, 'load', lambda *a: farm),
            mock.patch.object(b.C, 'programs', lambda: there),
            mock.patch.object(b.C, 'layer', lambda S: 'fixed/programs-1.tar.gz'),
            mock.patch.object(b.C, 'python_says', lambda: {'site': ['/s']}),
            mock.patch.object(b.C, 'WORK', T),
        ):
            name, packs, _ = h.base(T, T + '/kit.local.json')
        self.assertEqual(h.have[sha(b'content of old')], 'fixed/programs-1.tar.gz')
        self.assertIn('/p/', h.have[sha(b'content of new')])
        sent = b''.join(b.crypt(h.K, h.S[n], back=True) for n in packs if '/p/' in n)
        self.assertIn(b'content of new', sent)
        self.assertNotIn(b'content of old', sent)
        self.assertIn(name, h.S)


class Effects(unittest.TestCase):
    """kitr w1 vfx test|draw: the files that a call needs, and the painting on "the rented computer" """

    @classmethod
    def setUpClass(cls):
        """the example of ../../vfx: a robot with its mattes, drawn by a program"""
        cls.wt = os.path.realpath(H + '/../../..')
        e = {**os.environ, 'NEWS_FAST': T0 + '/fast'}
        vfx = cls.wt + '/news/vfx'
        one = f'import sys; sys.path[:0] = [{vfx!r}, {vfx + "/example/shots"!r}, {vfx + "/moves"!r}]; '
        one += 'import example, film, run; example.prepare("en"); run.cuts(film.Film("plates"))'
        r = subprocess.run([b.PY, '-B', '-c', one], env=e, capture_output=True, text=True)
        if r.returncode:
            raise unittest.SkipTest('the example of news/vfx cannot be made here: ' + r.stderr[-300:])
        cls.shop = T0 + '/work/vfx-example'
        with open(cls.shop + '/kit.local.json', 'w') as f:
            json.dump({'data': 'data', 'work': T0 + '/kitwork'}, f)
        cls.E = {'KIT_CONFIG': cls.shop + '/kit.local.json'}

    def need(self, *a):
        with mock.patch.object(b.settings.where, 'FAST', T0 + '/fast'):
            return b.need_vfx(self.wt, ['vfx', *a], self.E, self.wt)

    def test_files_of_an_effect(self):
        f, i = self.need('test', 'plates', 'hook', 'en', '0,40,9999')
        F = {p.replace(self.shop, '') for p in f.F}
        self.assertLessEqual({'/vfx/plates/shots/hook.py', '/vfx/plates/cuts.json', '/data/plates/en/words.json'}, F)
        self.assertTrue([p for p in F if p.startswith('/data/public/real/plates/robot/')])
        self.assertFalse([p for p in F if '/pieces/' in p])
        self.assertEqual((i['shot'], i['pictures'][:2]), (['plates', 'hook', 'en'], [0, 40]))
        self.assertEqual(self.need('draw', 'plates', 'hook', 'en')[1]['pictures'], list(range(i['pictures'][2] + 1)))
        self.assertIsNone(i['anew'])
        new = self.need('draw', 'plates', 'hook', 'en')[1]['anew']
        self.assertTrue(new['with'].endswith('/pieces/hook-en.mp4'))
        self.assertTrue(new['folders'][0].endswith('/pieces/hook-en-front'))
        for a in (('test', 'plates', 'none', 'en'), ('lay', 'plates', 'hook', 'en'), ('test', 'none', 'hook', 'en')):
            self.assertRaises(b.Nope, self.need, *a)

    @unittest.skipUnless(os.geteuid() == 0, 'only for root')
    def test_painted_over_there_and_here_is_the_same(self):
        f, i = self.need('test', 'plates', 'hook', 'en', '0,40', '--full')
        me = object.__new__(b.Bench)
        me.cores, me.cancel, me.stop, me.procs, me.turns = 2, set(), False, set(), b.Turns(2)
        c = f'unit-{os.getpid()}'
        me.calls = {c: set()}
        low = tempfile.mkdtemp(dir=T0)
        for p in f.F:
            os.makedirs(low + os.path.dirname(p), exist_ok=True)
            shutil.copy2(p, low + p)
        # a Python that lies behind a link in /dev/shm: that folder is a new one over there
        way = b.Files()
        way.real(b.PY)
        # and the links of the call itself, such as a node_modules that lies elsewhere
        for p, x in [*way.L.items(), *f.L.items()]:
            if (p in f.L or p.startswith('/dev/shm/')) and not os.path.lexists(low + p):
                os.makedirs(low + os.path.dirname(p), exist_ok=True)
                os.symlink(x, low + p)
        env = {k: os.environ[k] for k in ('PATH', 'NEWS_WORK')}
        env.update(NEWS_FAST=T0 + '/fast', NEWS_PYTHON=b.PY, HOME='/root')
        call = {'id': c, 'argv': ['vfx', 'test', 'plates', 'hook', 'en', '0,40', '--full'], 'cwd': self.wt, 'env': env}
        said, before = [], set(os.listdir(T0))
        self.addCleanup(shutil.rmtree, '/dev/shm/b/' + c, True)
        try:
            code, ups, parts = me.vfx({**call, **i}, [low, '/'], said.append, lambda k: None)
        except RuntimeError as e:
            self.skipTest(f'no root folder of its own here: {e}')
        said = ''.join(said)
        if 'mount' in said and code:
            self.skipTest('no overlay here: ' + said[-200:])
        self.assertEqual((code, parts), (0, 2), said)
        self.assertIn('0 drawn', said, 'the last run found every picture painted')
        self.assertTrue(os.path.exists(ups[-1] + i['folder'].rsplit('/', 2)[0] + '/hook-en-test.jpg'), said)
        self.assertFalse(os.path.exists(i['folder']), 'nothing was painted into this computer itself')
        # the same picture painted here, by the program itself
        subprocess.run(
            [b.PY, '-B', i['tool'], *call['argv'][1:-2], '40'],
            env={**os.environ, 'NEWS_FAST': T0 + '/fast'},
            check=True,
            capture_output=True,
        )
        with open(f'{ups[0]}{i["folder"]}/0040.png', 'rb') as x, open(i['folder'] + '/0040.png', 'rb') as y:
            self.assertEqual(x.read(), y.read())
        self.assertTrue(os.path.exists(f'{ups[0]}{i["folder"]}/front/0040.webp'), 'what goes over the edge came along')
        self.assertTrue(os.path.exists(f'{ups[0]}{i["folder"]}/0040.read'), 'how strongly its small lines stand came along')
        self.assertLessEqual(before, set(os.listdir(T0)))


if __name__ == '__main__':
    try:
        unittest.main(verbosity=1, warnings='ignore')
    finally:
        shutil.rmtree(T0, ignore_errors=True)
