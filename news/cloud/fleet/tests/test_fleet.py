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

    def __init__(self, come, dies=None, fails=(), always=(), models=True, pace=0.03):
        self.come, self.dies, self.fails, self.always, self.pace = come, dies or {}, set(fails), always, pace
        self.f, self.made, self.runs, self.lock, self.asked = {}, [], {}, threading.RLock(), 0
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
        while r['state'] == 'RUNNING' and not (
            jobs := [n for n in list(self.f) if n.startswith(f'queue/{worker}/job-')]
        ):
            time.sleep(0.02)
        if r['state'] != 'RUNNING':
            return
        job, n, got, log = json.loads(self.f[jobs[0]])['job'], 1, 0, ''
        assert f'code/{job}/render.py' in self.f and f'code/{job}/feed.py' in self.f
        J = json.loads(self.f[f'code/{job}/orders/tasks.json'])
        self.put(f'queue/{worker}/alive.txt', json.dumps({'job': job + ' 1'}).encode())
        while r['state'] == 'RUNNING':
            b = self.f.get(f'in/feed/{job}/{n:02d}.json')
            if not b:
                time.sleep(0.02)
                continue
            n, x = n + 1, json.loads(b)
            if x.get('stop'):
                r['state'] = 'TERMINATED'
                return
            for c in x['clips']:
                assert f'code/{job}/orders/{c["voice"]}' in self.f and c['instruction'] in J['instructions']
                time.sleep(self.pace * c['windows'])
                if self.dies.get(k) == got:
                    r['state'] = 'INTERNAL_ERROR'
                    return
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


class Test(unittest.TestCase):
    def setUp(self):
        self.T = tempfile.mkdtemp()
        self.a = pretend.orders(self.T + '/a', {'M1': 1, 'M2': 2, 'M3': 1, 'M4': 3})
        self.b = pretend.orders(self.T + '/b', {'N1': 1, 'N2': 2, 'N3': 1})
        self.want = ['M1', 'M2', 'M3', 'M4', 'N1', 'N2', 'N3']

    def tearDown(self):
        shutil.rmtree(self.T)
        if os.path.exists(fleet.MEMORY):
            os.remove(fleet.MEMORY)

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
        self.assertFalse(os.path.exists(fleet.MEMORY))
        with open(self.T + '/a-clips/M4.mp4') as f:
            self.assertEqual(f.read(), 'M4')

    def test_the_plan_is_free(self):
        self.assertEqual(fleet.main([self.a, self.b]), 0)
        self.assertEqual(self.here(), [])

    def test_three_cards(self):
        C = Fake([0, 0.1, 0.2])
        self.assertEqual(self.go(C), 0)
        self.whole(C)
        self.assertEqual(C.asked, 0)

    def test_the_first_start_loads_the_models_with_one_card(self):
        C = Fake([0], models=False)
        self.assertRaises(SystemExit, self.go, C, '--minutes', 60)
        self.assertEqual(self.go(C), 0)
        self.whole(C)
        self.assertEqual((C.asked, len(C.runs)), (1, 1))

    def test_one_never_comes(self):
        C = Fake([0, None, 0.1])
        self.assertEqual(self.go(C), 0)
        self.whole(C)

    def test_one_dies(self):
        C = Fake([0, 0.05, 0.1], dies={1: 1})
        self.assertEqual(self.go(C), 0)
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
        self.assertTrue(os.path.exists(fleet.MEMORY))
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
                self.go(C)
        finally:
            signal.signal(signal.SIGTERM, old)
            signal.signal(signal.SIGINT, signal.default_int_handler)
        self.assertEqual({r['state'] for r in C.runs.values()}, {'TERMINATED'}, 'an order was left open')
        self.assertEqual(C.made, [])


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
