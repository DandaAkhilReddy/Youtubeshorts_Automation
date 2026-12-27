"""python3 tests/test_away.py: store.py, away.sh and cloud.py with a stand-in storage and a stand-in az, free, half a minute."""

import importlib.util
import json
import os
import shutil
import subprocess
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

    def test_strange_names_are_refused(self):
        for a in (('clips', '../x'), ('host', 'w1', '..', 'en'), ('clips',), ('other', 'x')):
            self.run_(CLOUD + '/away.sh', *a, code=2)

    def test_what_is_rented(self):
        t = self.run_('python3', CLOUD + '/cloud.py', 'running', code=1)
        self.assertIn('rented in Azure: vm-farm-1-0\n', t)
        self.assertIn('signed in to: pretend', self.run_('python3', CLOUD + '/cloud.py', 'check'))
        self.assertIn('0.00 dollars spent', self.run_('python3', CLOUD + '/money/guard.py', 'today'))


if __name__ == '__main__':
    unittest.main(verbosity=2, warnings='ignore')
