"""python3 tests/test_fleet.py [<name of a test>]: fleet.py and feed.py with a stand-in cloud: no card, no account, no money. 1 minute.

The orders are checked by the real presenter/gpu/render.py. The "cards" are threads that take the files of the fleet from a
folder in memory, as worker.py and feed.py do it. test_azure.py goes the whole way with the real programs.
"""

import importlib.util
import json
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.dirname(HERE)]
os.environ.update(
    NEWS_CLOUD=json.dumps({'databricks': {'host': 'pretend.example'}}),
    NEWS_CLOUD_STATE=tempfile.mkdtemp(prefix='cloud-test-'),
    FLEET_STEP='0.05',
    FLEET_TELL='0.2',
)
import feed  # noqa: E402
import fleet  # noqa: E402
import pretend  # noqa: E402


class Fake:
    """come: seconds until each card comes (None: never); dies: {card: after so many clips}; fails: clips that fail once"""

    name = 'databricks'

    def __init__(self, come, dies=None, fails=(), always=(), models=True, pace=0.03, minutes=60):
        self.come, self.dies, self.fails, self.always, self.pace = come, dies or {}, set(fails), always, pace
        self.f, self.made, self.runs, self.lock, self.asked = {}, [], {}, threading.RLock(), 0
        self.jobs, self.minutes = [], minutes
        if models:
            self.f[fleet.PACK + '/meta.json'] = b'{}'

    def put(self, n, b):
        with self.lock:
            self.f[n] = b

    def get(self, n):
        return self.f[n]

    def text(self, n):
        return self.f.get(n, b'').decode()

    def ls(self, d):
        with self.lock:
            return {k[len(d) + 1 :]: len(v) for k, v in self.f.items() if k.startswith(d + '/')}

    def cancel(self, run):
        self.runs[run]['state'] = 'TERMINATED'

    def state(self, run):
        return {'state': self.runs[run]['state'], 'run_s': 60, 'why': ''}

    def downloads(self):
        self.asked += 1

    def start(self, worker, card, minutes):
        k = len(self.runs)
        self.runs[k + 100] = r = {'state': 'RUNNING', 'worker': worker}
        threading.Thread(target=self.live, args=(k, worker, r), daemon=True).start()
        return k + 100

    def live(self, k, worker, r):
        if self.come[k] is None:
            return
        time.sleep(self.come[k])
        k_, did, got = f'queue/{worker}', set(), 0
        while r['state'] == 'RUNNING':  # as worker.py: job after job, until "stop"
            jobs = sorted(n for n in list(self.f) if n.startswith(k_ + '/job-') and n not in did)
            if not jobs:
                if k_ + '/stop' in self.f:
                    r['state'] = 'TERMINATED'
                time.sleep(0.02)
                continue
            did.add(jobs[0])
            got = self.job(k, r, json.loads(self.f[jobs[0]])['job'], k_, got)

    def job(self, k, r, job, queue, got):
        n, log = 1, ''
        self.jobs.append(job)
        assert f'code/{job}/render.py' in self.f and f'code/{job}/feed.py' in self.f
        J = json.loads(self.f[f'code/{job}/orders/tasks.json'])
        self.put(queue + '/alive.txt', json.dumps({'job': job + ' 1', 'minutes_left': self.minutes}).encode())
        while r['state'] == 'RUNNING':
            b = self.f.get(f'in/feed/{job}/{n:02d}.json')
            if not b:
                time.sleep(0.02)
                continue
            n, x = n + 1, json.loads(b)
            if x.get('stop'):
                break
            for c in x['clips']:
                assert f'code/{job}/orders/{c["voice"]}' in self.f and c['instruction'] in J['instructions']
                time.sleep(self.pace * c['windows'])
                if self.dies.get(k) == got:
                    r['state'] = 'INTERNAL_ERROR'
                    return got
                name = c['clip'].rsplit('-', 1)[0]
                if name in self.fails or name in self.always:
                    self.fails.discard(name)
                    log += f'CLIP {c["clip"]} FAILED: a test\n'
                    self.put(f'out/{job}/job.log', log.encode())
                    continue
                self.put(f'out/clips/windows/{c["clip"]}-w1.mp4', b'piece')
                self.put(f'out/clips/{c["clip"]}-m.mkv', b'mask')
                self.put(f'out/clips/{c["clip"]}.mp4', name.encode())
                self.made.append(name)
                got += 1
        return got


class Test(unittest.TestCase):
    def setUp(self):
        self.T = tempfile.mkdtemp()
        self.a = pretend.orders(self.T + '/a', {'M1': 1, 'M2': 2, 'M3': 1, 'M4': 3})
        self.b = pretend.orders(self.T + '/b', {'N1': 1, 'N2': 2, 'N3': 1})
        self.want = ['M1', 'M2', 'M3', 'M4', 'N1', 'N2', 'N3']

    def tearDown(self):
        shutil.rmtree(self.T)
        for n in ('running', 'next'):
            if os.path.exists(fleet.memory('databricks', n)):
                os.remove(fleet.memory('databricks', n))

    def go(self, cloud, *more):
        return fleet.main([self.a, self.b, '--go', *map(str, more)], cloud)

    def here(self):
        return sorted(
            f[:-4]
            for w in 'ab'
            for f in (os.listdir(f'{self.T}/{w}-clips') if os.path.exists(f'{self.T}/{w}-clips') else [])
            if f.endswith('.mp4')
        )

    def whole(self, C):
        self.assertEqual(self.here(), self.want)
        self.assertEqual(len(C.made), len(set(C.made)), 'a clip was made twice')
        self.assertTrue(all(r['state'] != 'RUNNING' for r in C.runs.values()), 'a card stayed on')
        self.assertEqual(fleet.recall('databricks'), {})
        with open(self.T + '/a-clips/M4.mp4') as f:
            self.assertEqual(f.read(), 'M4')

    def test_the_plan_is_free(self):
        self.assertEqual(fleet.main([self.a, self.b]), 0)
        self.assertEqual(self.here(), [])

    def test_three_cards(self):
        C = Fake([0, 0.1, 0.2])
        self.assertEqual(self.go(C, '--cards', 3), 0)
        self.whole(C)
        self.assertEqual((C.asked, len(C.runs)), (0, 3))

    def test_one_card_makes_the_first_order_first(self):
        C = Fake([0])
        self.assertEqual(self.go(C), 0)
        self.whole(C)
        self.assertEqual((len(C.runs), C.made), (1, ['M4', 'M2', 'M1', 'M3', 'N2', 'N1', 'N3']))

    def test_the_first_start_loads_the_models_with_one_card(self):
        C = Fake([0], models=False)
        self.assertRaises(SystemExit, self.go, C, '--minutes', 60)
        self.assertEqual(self.go(C), 0)
        self.whole(C)
        self.assertEqual((C.asked, len(C.runs)), (1, 1))

    def test_one_never_comes(self):
        C = Fake([0, None, 0.1])
        self.assertEqual(self.go(C, '--cards', 3), 0)
        self.whole(C)

    def test_one_dies(self):
        C = Fake([0, 0.05, 0.1], dies={1: 1})
        self.assertEqual(self.go(C, '--cards', 3), 0)
        self.whole(C)

    def test_all_die(self):
        C = Fake([0, 0], dies={0: 1, 1: 1})
        self.assertEqual(self.go(C, '--cards', 2), 1)
        self.assertEqual(len(self.here()), 2)
        C2 = Fake([0])
        C2.f.update(C.f)  # the same call again makes only the rest
        self.assertEqual(self.go(C2, '--cards', 1), 0)
        self.assertEqual(sorted(C.made + C2.made), self.want)

    def test_the_line_breaks(self):
        class Broken(Fake):
            n = 0

            def ls(self, d):
                self.n += d == 'out/clips'
                if d == 'out/clips' and 4 <= self.n < 10:
                    raise OSError('no answer (a test)')
                return super().ls(d)

        C = Broken([0, 0.05], pace=0.1)
        self.assertEqual(self.go(C, '--cards', 2), 0)
        self.whole(C)
        self.assertGreater(C.n, 10)

    def test_a_clip_fails_once_and_one_always(self):
        C = Fake([0, 0], fails=['M2'], always=['N1'])
        self.assertEqual(self.go(C, '--cards', 2), 1)
        self.assertEqual(self.here(), [x for x in self.want if x != 'N1'])

    def test_none_is_ordered(self):
        class No(Fake):
            def start(self, *a):
                sys.exit('REFUSED: your limit')

        C = No([])
        self.assertEqual(self.go(C), 1)
        self.assertEqual((self.here(), C.runs), ([], {}))

    def test_the_program_was_cut_off(self):
        """killed while the cards work: the next call finds them, asks for no new one, and nothing is made twice"""
        C, F = Fake([0, 0], pace=0.15), fleet.Fleet
        real = F.round

        def dies(self):
            real(self)
            if len(C.made) >= 2:
                raise SystemError('killed')

        F.round, F.off, off, F.finish, finish = dies, lambda *a: None, F.off, lambda *a: 0, F.finish
        try:
            self.assertRaises(SystemError, self.go, C, '--cards', 2)
        finally:
            F.round, F.off, F.finish = real, off, finish
        self.assertEqual(len(fleet.recall('databricks')['cards']), 2)
        self.assertEqual(self.go(C), 0)
        self.whole(C)
        self.assertEqual(len(C.runs), 2)

    def test_a_changed_voice_is_another_clip(self):
        C = Fake([0])
        self.go(C, '--cards', 1)
        first = {n for n in C.f if n.startswith('out/clips/M1')}
        shutil.rmtree(self.T + '/a')
        shutil.rmtree(self.T + '/a-clips')
        self.a = pretend.orders(self.T + '/a', {'M1': 1}, voice=b'other')
        C.runs, C.come = {}, [0]
        self.assertEqual(self.go(C, '--cards', 1), 0)
        self.assertEqual(len({n for n in C.f if n.startswith('out/clips/M1')}), 2 * len(first))

    def test_orders_that_are_wrong_cost_nothing(self):
        os.remove(self.a + '/drive-me.png')
        C = Fake([0])
        with self.assertRaises(SystemExit) as e:
            self.go(C)
        self.assertIn('was not sent', str(e.exception))
        self.assertEqual(C.runs, {})

    def test_pieces_are_kept_for_the_next_call(self):
        O = fleet.Orders([self.a])
        far = next(c.far for c in O.clips if c.name == 'M4')
        C = Fake([None])
        C.f.update({f'out/clips/windows/{far}-w1{e}': b'piece' for e in ('.npy', '.mp4')})
        F = fleet.Fleet(C, O, 'H100', 60)
        F.finish()
        self.assertEqual(sorted(os.listdir(self.T + '/a-clips/windows')), [f'{far}-w1.mp4', f'{far}-w1.npy'])
        C2 = Fake([None])
        fleet.Fleet(C2, O, 'H100', 60).pieces_from_here()
        self.assertIn(f'out/clips/windows/{far}-w1.npy', C2.f)

    def test_stopped_from_outside(self):
        C = Fake([None, None, None])
        old = signal.signal(signal.SIGTERM, fleet.stopped)
        threading.Timer(1, lambda: os.kill(os.getpid(), signal.SIGTERM)).start()
        try:
            with self.assertRaises(KeyboardInterrupt):
                self.go(C, '--cards', 3)
        finally:
            signal.signal(signal.SIGTERM, old)
            signal.signal(signal.SIGINT, signal.default_int_handler)
        self.assertEqual({r['state'] for r in C.runs.values()}, {'TERMINATED'}, 'an order was left open')
        self.assertEqual(C.made, [])

    # ---- a further order for a card that is at work

    def later(self, sec, folder, *more):
        """fleet.py --next as somebody else calls it, while the first program runs"""
        self.said = []

        def call():
            time.sleep(sec)
            r = subprocess.run(
                [sys.executable, os.path.dirname(HERE) + '/fleet.py', '--next', folder, *more],
                capture_output=True,
                text=True,
            )
            self.said += [r.returncode, r.stdout + r.stderr]

        t = threading.Thread(target=call)
        t.start()
        self.addCleanup(t.join)
        return t

    def test_a_further_order(self):
        """the same card makes it as its next job: no second start; the first program ends with all clips here"""
        c = pretend.orders(self.T + '/c', {'P1': 2, 'P2': 1}, voice=b'another voice')
        C = Fake([0], pace=0.4)
        t = self.later(0.5, c)
        self.assertEqual(fleet.main([self.a, '--go'], C), 0)
        t.join()
        self.assertEqual(self.said[0], 0, self.said)
        self.assertRegex(self.said[1], '3 of 3 pieces fit .*\\nORDERED')
        self.assertEqual((len(C.runs), C.made), (1, ['M4', 'M2', 'M1', 'M3', 'P1', 'P2']))
        self.assertEqual([j[-2:] for j in C.jobs], ['j1', 'j2'])
        self.assertTrue(os.path.exists(self.T + '/c-clips/P1.mp4'))
        self.assertEqual((fleet.recall('databricks'), fleet.recall('databricks', 'next')), ({}, {}))
        self.assertIn('no card is at work', self.after(c, {'Q': 1}))

    def after(self, near, clips):
        r = subprocess.run(
            [sys.executable, os.path.dirname(HERE) + '/fleet.py', '--next', pretend.orders(near + '-more', clips)],
            capture_output=True,
            text=True,
        )
        self.assertEqual(r.returncode, 1)
        return r.stdout

    def test_a_card_that_waits_for_a_further_order(self):
        c = pretend.orders(self.T + '/c', {'P1': 1}, voice=b'another voice')
        C = Fake([0])
        t0, t = time.time(), self.later(2, c)
        self.assertEqual(fleet.main([self.a, '--go', '--wait', '0.1'], C), 0)  # 6 seconds
        t.join()
        self.assertEqual(self.said[0], 0, self.said)
        self.assertEqual((len(C.runs), C.made[-1]), (1, 'P1'))
        self.assertGreater(time.time() - t0, 7, 'it waits once more after the second order')

    def test_a_further_order_that_does_not_fit(self):
        """a card with 11 minutes: 4 of them are kept for the end, 2 are for the new start"""
        c = pretend.orders(self.T + '/c', {'P1': 9}, voice=b'another voice')
        C = Fake([0], pace=0.4, minutes=11)
        t = self.later(0.7, c)
        self.assertEqual(fleet.main([self.a, '--go'], C), 0)
        t.join()
        self.assertEqual(self.said[0], 1)
        self.assertRegex(self.said[1], 'NOT ORDERED: 0 of 9 pieces fit')
        self.assertNotIn('P1', C.made)

    def test_a_further_order_after_the_program_was_cut_off(self):
        """killed while the card is at its second job: the next call knows both orders and what the card has"""
        c = pretend.orders(self.T + '/c', {'P1': 1, 'P2': 1, 'P3': 1, 'P4': 1}, voice=b'another voice')
        C, F = Fake([0], pace=0.3), fleet.Fleet
        real = F.round

        def dies(me):
            real(me)
            if len(C.made) >= 5:
                raise SystemError('killed')

        self.later(0.2, c)
        F.round, F.off, off, F.finish, finish = dies, lambda *a: None, F.off, lambda *a: 0, F.finish
        try:
            self.assertRaises(SystemError, fleet.main, [self.a, '--go'], C)
        finally:
            F.round, F.off, F.finish = real, off, finish
        self.assertEqual(fleet.main([self.a, '--go'], C), 0)
        self.assertEqual(
            (len(C.runs), len(C.jobs), sorted(C.made)), (1, 2, ['M1', 'M2', 'M3', 'M4', 'P1', 'P2', 'P3', 'P4'])
        )
        self.assertTrue(os.path.exists(self.T + '/c-clips/P4.mp4'))

    def test_the_first_film_can_go_on(self):
        """--ready ends when the clips of the first order are here, not when the card is through"""
        C, seen = Fake([0], pace=0.2), []

        def wait():
            time.sleep(0.5)
            r = subprocess.run([sys.executable, os.path.dirname(HERE) + '/fleet.py', '--ready', self.a])
            seen.append((r.returncode, len(C.made)))

        t = threading.Thread(target=wait)
        t.start()
        self.assertEqual(self.go(C), 0)
        t.join()
        self.assertEqual(seen[0][0], 0)
        self.assertLess(seen[0][1], 7)
        self.assertEqual(fleet.main(['--ready', self.a]), 0)
        self.assertEqual(fleet.main(['--ready', pretend.orders(self.T + '/z', {'Z': 1})]), 1)

    def test_only_one_program_for_a_cloud(self):
        f = fleet.hold('databricks')
        try:
            with self.assertRaises(SystemExit) as e:
                self.go(Fake([0]))
            self.assertIn('--next', str(e.exception))
        finally:
            f.close()

    # ---- both kinds of cards at the same time

    def test_both(self):
        """whoever has a card first makes everything; an order that ends without one is given again"""
        T, me = self.T, fleet.__file__
        with open(T + '/fleet.py', 'w') as f:
            f.write(TWO)
        for first, other in (('azure', 'databricks'), ('databricks', 'azure')):
            for n in os.listdir(T):
                if n.startswith('did-'):
                    os.remove(f'{T}/{n}')
            fleet.__file__, old = T + '/fleet.py', {s: signal.getsignal(s) for s in (signal.SIGTERM, signal.SIGINT)}
            os.environ['FIRST'] = first
            try:
                self.assertEqual(fleet.both([self.a, '--go'], 1), 0)
            finally:
                fleet.__file__ = me
                [signal.signal(*x) for x in old.items()]
            did = sorted(n for n in os.listdir(T) if n.startswith('did-'))
            self.assertEqual(
                did,
                sorted(
                    [f'did-{first}-1', f'did-{first}-2', f'did-{first}-made', f'did-{other}-1', f'did-{other}-stopped']
                ),
            )

    def test_both_order_one_card_as_the_plan_says(self):
        for on in ('both', 'azure'):
            with self.assertRaises(SystemExit) as e:
                fleet.main([self.a, '--on', on, '--cards', '3'])
            self.assertIn('--on databricks', str(e.exception))
            self.assertEqual(fleet.main([self.a, '--on', on, '--cards', '1']), 0)

    def test_only_one_asks_for_both(self):
        f = fleet.hold('both')
        try:
            self.assertRaises(SystemExit, fleet.both, [self.a, '--go'], 1)
        finally:
            f.close()

    def test_both_are_refused(self):
        T, me = self.T, fleet.__file__
        with open(T + '/fleet.py', 'w') as f:
            f.write('import sys; print("REFUSED: your limit"); sys.exit(1)')
        fleet.__file__, old = T + '/fleet.py', {s: signal.getsignal(s) for s in (signal.SIGTERM, signal.SIGINT)}
        try:
            self.assertEqual(fleet.both([self.a, '--go'], 1), 1)
        finally:
            fleet.__file__ = me
            [signal.signal(*x) for x in old.items()]


# stands in for fleet.py --on azure and --on databricks: the first order of the winner ends without a card
TWO = '''
import os, signal, sys, time
on, here = sys.argv[-1], os.path.dirname(os.path.abspath(__file__))
def did(x): open(f'{here}/did-{on}-{x}', 'w').close()
def stop(*a): did('stopped'); sys.exit(1)
signal.signal(signal.SIGTERM, stop)
n = 1 + sum(x.startswith(f'did-{on}-') for x in os.listdir(here))
did(n)
time.sleep(0.3)
if on != os.environ['FIRST']: time.sleep(60)
if n == 1: print('NO FREE MACHINE'); sys.exit(1)
print('the machine is there after 34 s' if on == 'azure' else 'card x1 is here after 2 min', flush=True)
time.sleep(1)
did('made')
'''


class Feed(unittest.TestCase):
    def test_a_list_that_grows(self):
        d, got = tempfile.mkdtemp(), []
        live = feed.Live(d, wait=0.02)
        t = threading.Thread(target=lambda: got.extend(live), daemon=True)
        t.start()
        for n, x in enumerate(({'clips': [1]}, {'clips': [2, 3]}, {'stop': True}), 1):
            time.sleep(0.1)
            with open(f'{d}/{n:02d}.json', 'w') as f:
                json.dump(x, f)
        t.join(5)
        self.assertEqual((got, list(live)), ([1, 2, 3], [1, 2, 3]))
        self.assertEqual(list(feed.Live(d, end=0)), [], 'no clip after the time is over')

    def test_the_program_on_the_card(self):
        """feed.py as a process of its own, with the real moments.py and a pretended model"""
        d = tempfile.mkdtemp()
        code = pretend.programs(d + '/code')
        shutil.copy(os.path.dirname(HERE) + '/feed.py', code)
        O = fleet.Orders([pretend.orders(d + '/x', {'A': 2}), pretend.orders(d + '/y', {'B': 1}, voice=b'BREAK')])
        os.makedirs(code + '/orders')
        for n, p in O.files.items():
            shutil.copy(p, f'{code}/orders/{n}')
        for p, x in (
            ('code/orders/tasks.json', O.tasks()),
            ('models/pack/meta.json', '{}'),
            ('vol/in/feed/j/01.json', json.dumps({'clips': [c.task for c in O.clips]})),
            ('vol/in/feed/j/02.json', '{"stop": true}'),
        ):
            os.makedirs(os.path.dirname(f'{d}/{p}'), exist_ok=True)
            with open(f'{d}/{p}', 'w') as f:
                f.write(x)
        r = subprocess.run(
            [sys.executable, code + '/feed.py', 'j'],
            env={**os.environ, 'VOL': d + '/vol', 'MODELS': d + '/models'},
            capture_output=True,
            text=True,
            timeout=30,
        )
        a, b = (c.far for c in O.clips)
        self.assertEqual(r.returncode, 1, r.stdout + r.stderr)
        self.assertIn(f'CLIP {a} MADE', r.stdout)
        self.assertRegex(r.stdout, f'CLIP {b} FAILED: piece 1: .*the model broke')
        self.assertTrue(
            os.path.exists(f'{d}/vol/out/clips/{a}.mp4') and not os.path.exists(f'{d}/vol/out/clips/{b}.mp4')
        )

    def test_the_real_programs_have_what_feed_uses(self):
        """render.py cannot run here (no card), but every name that feed.py takes from it must be there"""
        with open(pretend.REAL + '/render.py', encoding='utf-8') as f:
            t = f.read()
        for x in (
            'class Maker',
            'def __init__(self, orders, clips',
            'def read_instruction(self, name, text)',
            'def window(self, c, n)',
            'def join(self, c)',
            'M.settings',
            'self.saver',
            'self.small',
            'self.torch',
            "\nlog = ",
        ):
            self.assertIn(x, t)
        with open(pretend.REAL + '/moments.py', encoding='utf-8') as f:
            self.assertIn(
                'def run(clips, window, join, log, clean=lambda: None, unread=None, end=9e12, first=90', f.read()
            )


if __name__ == '__main__':
    unittest.main(verbosity=2)
