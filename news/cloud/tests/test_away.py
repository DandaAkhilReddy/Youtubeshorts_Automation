"""python3 tests/test_away.py: store.py, away.sh and cloud.py with a stand-in storage and a stand-in az, free, half a minute."""

import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

CLOUD = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location('test_vm', CLOUD + '/vm/tests/test_vm.py')
V = importlib.util.module_from_spec(spec)
spec.loader.exec_module(V)
AZ = '''#!/bin/sh
case "$*" in
"account get-access-token"*) echo pretend-token ;;
"account show"*) echo '{"name": "pretend", "id": "S"}' ;;
"resource list"*) echo '[{"name": "vm-farm-1-0"}, {"name": "vnet-presenter-gpu-x"}]' ;;
*) echo '[]' ;;
esac
'''


class Away(unittest.TestCase):
    def setUp(self):
        self.T, self.S = tempfile.mkdtemp(), V.Store()
        with open(self.T + '/az', 'w') as f:
            f.write(AZ)
        os.chmod(self.T + '/az', 0o755)
        self.env = dict(os.environ, AZ=self.T + '/az', STORE_URL=self.S.url + '/media', NEWS_WORK=self.T + '/work')
        self.env.update(NEWS_FAST=self.T + '/fast', no_proxy='127.0.0.1', NO_PROXY='127.0.0.1')

    def tearDown(self):
        self.S.s.shutdown()
        self.S.s.server_close()
        shutil.rmtree(self.T)

    def run_(self, *a, code=0):
        r = subprocess.run(a, env=self.env, capture_output=True, text=True, stdin=subprocess.DEVNULL)
        self.assertEqual(r.returncode, code, r.stdout + r.stderr)
        return r.stdout + r.stderr

    def write(self, name, text):
        os.makedirs(os.path.dirname(f'{self.T}/work/{name}'), exist_ok=True)
        with open(f'{self.T}/work/{name}', 'w') as f:
            f.write(text)

    def test_clips_go_and_come_back(self):
        for w in 'ab':
            self.write(f'clips/n1/{w}/clips/M1.mp4', 'a clip of ' + w)
            self.write(f'clips/n1/{w}/job.json', '{}')
        self.run_(CLOUD + '/away.sh', 'clips', 'n1')
        self.assertEqual(sorted(os.listdir(self.T + '/work/clips/n1/a')), ['job.json'])
        self.assertEqual(self.S.b['media/work/clips/n1/b/clips/M1.mp4'], b'a clip of b')
        self.run_(CLOUD + '/away.sh', 'back', 'clips', 'n1', 'b')
        with open(self.T + '/work/clips/n1/b/clips/M1.mp4') as f:
            self.assertEqual(f.read(), 'a clip of b')

    def test_pictures_go_and_come_back(self):
        X = 'w1/data/film/en'
        for i in range(3):
            self.write(f'{X}/host/M1/f-{i:04d}.webp', f'picture {i}')
        self.write(X + '/hostfit/M1/f-0000.webp', 'made by the kit')
        self.write(X + '/plan.json', '{}')
        self.assertIn('3 pictures are in the storage', self.run_(CLOUD + '/away.sh', 'host', 'w1', 'film', 'en'))
        self.assertEqual(os.listdir(f'{self.T}/work/{X}'), ['plan.json'])
        self.assertIn('3 pictures are back', self.run_(CLOUD + '/away.sh', 'back', 'host', 'w1', 'film', 'en'))
        self.assertTrue(os.path.exists(f'{self.T}/work/{X}/host/M1/f-0002.webp'))

    def test_what_is_not_equal_stays(self):
        """the storage keeps something else than was sent: nothing leaves this computer"""
        self.write('clips/n1/a/clips/M1.mp4', 'a clip')
        real = dict.__setitem__

        class Wrong(dict):
            def __setitem__(self, k, v):
                real(self, k, v + b' damaged')

        self.S.b = Wrong()
        self.assertIn('NOT EQUAL', self.run_(CLOUD + '/away.sh', 'clips', 'n1', code=1))
        self.assertTrue(os.path.exists(self.T + '/work/clips/n1/a/clips/M1.mp4'))

    def table(self, *names):
        with open(self.T + '/list.tsv', 'w') as f:
            f.writelines(f'{self.T}/work/{n}\twork/{n}\n' for n in names)
        return self.T + '/list.tsv'

    def test_checksums_are_remembered(self):
        """a file that was not touched is not read again by put and by "check quick"; "check" always reads it"""
        self.write('days/a.txt', 'first')
        l = self.table('days/a.txt')
        self.assertIn('SENT 1 files', self.run_('python3', CLOUD + '/store.py', 'put', l, '24'))
        p = self.T + '/work/days/a.txt'
        s = os.stat(p)
        with open(p, 'r+') as f:
            f.write('other')  # changed without a trace in size and time: only reading it again can find that
        os.utime(p, ns=(s.st_atime_ns, s.st_mtime_ns))
        self.assertIn('already there: 1', self.run_('python3', CLOUD + '/store.py', 'put', l))
        self.assertIn(': 0 not equal', self.run_('python3', CLOUD + '/store.py', 'check', l, 'quick'))
        self.assertIn(': 1 not equal', self.run_('python3', CLOUD + '/store.py', 'check', l, code=1))
        self.write('days/a.txt', 'touched')
        self.assertIn('SENT 1 files', self.run_('python3', CLOUD + '/store.py', 'put', l))

    def test_the_list_of_everything(self):
        self.env['NEWS_CLOUD_STATE'] = self.T + '/work/cloud'
        for n in ('days/d/s/story.json', 'w1/data/robot/film.json', 'films.json'):
            self.write(n, '{}')
        for n in ('cloud/md5.tsv', 'venv/bin/x', 'w1/data/robot/en/host/M1/f.webp', 'w1/pieces/a/1.mp4', 'days/robot-uhd.mp4', 'my.pem'):
            self.write(n, 'no')
        os.symlink('/etc/hostname', self.T + '/work/days/link')
        t = self.run_('python3', CLOUD + '/offload.py', 'list', self.T + '/all.tsv')
        self.assertRegex(t, 'NEVER STORED: .*my.pem')
        with open(self.T + '/all.tsv') as f:
            got = sorted(l.rstrip('\n').split('\t')[1] for l in f)
        self.assertEqual(got, ['work/days/d/s/story.json', 'work/films.json', 'work/w1/data/robot/film.json'])

    def test_heavy_files_leave_only_after_the_check(self):
        big = 'x' * 30000
        for n in ('a.mp4', 'b.png', 'c.wav', 'two.jpg'):
            self.write('days/d/robot/' + n, big + n)
        self.write('days/d/robot/small.png', 'small')
        self.write('w1/x', '')
        os.link(self.T + '/work/days/d/robot/two.jpg', self.T + '/work/w1/two.jpg')  # its room is used there too
        run = lambda *a, **k: self.run_('python3', CLOUD + '/offload.py', 'files', *a, 'days/d/robot', **k)
        self.assertIn('2 files, 0 MB of room', run())
        here = lambda: sorted(os.listdir(self.T + '/work/days/d/robot'))
        self.assertEqual((len(here()), self.S.b), (5, {}))
        real, good = dict.__setitem__, self.S.b

        class Wrong(dict):
            def __setitem__(self, k, v):
                real(self, k, v[:-1] + b'?')

        self.S.b = Wrong()
        self.assertIn('nothing left this computer', run('--go', code=1))
        self.assertEqual(len(here()), 5)
        self.S.b = good
        self.assertIn('2 files left this computer', run('--go'))
        self.assertEqual(here(), ['c.wav', 'small.png', 'two.jpg'])
        self.run_('python3', CLOUD + '/store.py', 'get', 'work/days/d/robot', self.T + '/work/days/d/robot')
        with open(self.T + '/work/days/d/robot/a.mp4') as f:
            self.assertEqual(f.read(), big + 'a.mp4')
        self.run_('python3', CLOUD + '/offload.py', 'files', '../fast', code=1)

    def test_pieces_go_to_the_disk(self):
        """from the fast memory to the disk, with a link in their place"""
        if not os.path.isdir('/dev/shm') or os.stat('/dev/shm').st_dev == os.stat(self.T).st_dev:
            self.skipTest('no second disk here')
        fast = tempfile.mkdtemp(dir='/dev/shm')
        self.addCleanup(shutil.rmtree, fast)
        self.write('w1/kit.local.json', json.dumps({'work': fast}))
        os.makedirs(fast + '/pieces/robot-en-uhd')
        os.makedirs(fast + '/pieces/robot-washes-en-uhd')  # another film, perhaps drawn at this moment
        with open(fast + '/pieces/robot-en-uhd/01.mp4', 'w') as f:
            f.write('drawn')
        t = self.run_(CLOUD + '/away.sh', 'rest', 'w1', 'robot')
        if 'no room on the disk' in t:
            self.skipTest('the disk is full')
        self.assertTrue(os.path.islink(fast + '/pieces/robot-en-uhd'), t)
        self.assertFalse(os.path.islink(fast + '/pieces/robot-washes-en-uhd'), t)
        with open(fast + '/pieces/robot-en-uhd/01.mp4') as f:
            self.assertEqual(f.read(), 'drawn')
        self.assertNotIn('went', self.run_(CLOUD + '/away.sh', 'rest', 'w1', 'robot'))

    def test_strange_names_are_refused(self):
        for a in (('clips', '../x'), ('host', 'w1', '..', 'en'), ('clips',), ('other', 'x')):
            self.run_(CLOUD + '/away.sh', *a, code=2)

    def test_a_fleet_that_would_order_again_is_seen_and_ended(self):
        self.env['NEWS_CLOUD_STATE'] = self.T + '/state'
        one = f'import sys, time; sys.path.insert(0, {CLOUD + "/fleet"!r}); import fleet; f = fleet.hold("both"); '
        p = subprocess.Popen(
            [sys.executable, '-c', one + 'print("asks", flush=True); time.sleep(50)'],
            env=self.env,
            stdout=subprocess.PIPE,
        )
        self.addCleanup(p.stdout.close)
        self.addCleanup(p.kill)
        p.stdout.readline()
        t = self.run_('python3', CLOUD + '/cloud.py', 'running', code=1)
        self.assertIn('asks for a card: both', t)
        end = f'import sys; sys.path.insert(0, {CLOUD!r}); import cloud; cloud.end_fleets(20); print(cloud.fleets())'
        self.assertIn(f'(pid {p.pid}) is told to stop', self.run_('python3', '-c', end))
        self.assertEqual(p.wait(5), -15)
        self.assertEqual(self.run_('python3', '-c', end), '[]\n')

    def test_what_is_rented(self):
        t = self.run_('python3', CLOUD + '/cloud.py', 'running', code=1)
        self.assertIn('rented in Azure: vm-farm-1-0\n', t)
        t = self.run_('python3', CLOUD + '/cloud.py', 'check', code=1)
        self.assertIn('signed in to: pretend', t)
        self.assertIn('vm.py prep comes first', t)
        self.assertIn('YES: 1.00 dollars', self.run_('python3', CLOUD + '/cloud.py', 'fits', 'can', '1'))
        self.assertIn('0.00 dollars spent', self.run_('python3', CLOUD + '/money/guard.py', 'today'))


if __name__ == '__main__':
    unittest.main(verbosity=2, warnings='ignore')
