"""python3 tests/test_azure.py [<name of a test>]: the whole way on an A100 of your own, without any account, 2 minutes.

Real here: fleet.py, vm.py, agent.py, worker.py, watchdog.py, card.sh, feed.py and presenter/gpu/moments.py, as separate
processes; the "machine" is unpacked from the start file that vm.py ordered. Pretended: Azure, the storage, the model.
"""

import base64
import gzip
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
FLEET = os.path.dirname(HERE)
sys.path.insert(0, HERE)
import pretend  # noqa: E402

spec = importlib.util.spec_from_file_location('test_vm', FLEET + '/../vm/tests/test_vm.py')
V = importlib.util.module_from_spec(spec)
spec.loader.exec_module(V)
# uv is only asked for an empty environment of Python
UV = f'#!/bin/bash\n[ "$1" = venv ] && mkdir -p "${{@: -1}}/bin" && ln -sfn {sys.executable} "${{@: -1}}/bin/python" || true\n'


class Azure(V.Base):
    def setUp(self):
        super().setUp()
        with open(self.T + '/state.json', 'w') as f:
            json.dump({'bases': {'southcentralus': {'pack': 'stpack', 'client': 'cid', 'at': 0}}}, f)
        self.memory = tempfile.mkdtemp(prefix='cloud-test-')
        self.env.update(
            FLEET_GPU=pretend.programs(self.T + '/gpu'),
            FLEET_STEP='0.3',
            FLEET_TELL='0.5',
            VM_HUNT='0',
            NEWS_CLOUD_STATE=self.memory,
        )
        for n in ('uv', 'ffmpeg', 'ffprobe'):
            self.S.b['media/gpu/models/tools/' + n] = UV.encode() if n == 'uv' else b'#!/bin/sh\n'

    def tearDown(self):
        super().tearDown()
        shutil.rmtree(self.memory, ignore_errors=True)

    def begin(self, *a):
        self.said = open(self.T + '/said', 'a+')
        p = subprocess.Popen(
            [sys.executable, FLEET + '/../vm/vm.py', 'clips', *a],
            env=self.env,
            stdout=self.said,
            stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL,
        )
        self.P.append(p)
        return p

    def text(self):
        with open(self.T + '/said') as f:
            return f.read()

    def machine(self, **more):
        """what Azure would have made: the start file is unpacked and its programs run. Off means: Azure says so, too"""
        V.until(lambda: 'the machine is there' in self.text(), 60, 'the machine: ' + self.text()[-900:])
        with open(self.T + '/fake/params.json') as f:
            c = base64.b64decode(json.load(f)['customData']['value']).decode()
        d = tempfile.mkdtemp(dir=self.T)
        for p, x in re.findall(r'- path: (/opt/\S+)\n.*?content: (\S+)', c, re.S):
            with open(f'{d}/{os.path.basename(p)}', 'wb') as f:
                f.write(gzip.decompress(base64.b64decode(x)))
        with open(d + '/worker.py') as f:
            w = f.read()
        assert w.count("'/local_disk0/tmp/gp'") == 1
        with open(d + '/worker.py', 'w') as f:
            f.write(w.replace("'/local_disk0/tmp/gp'", repr(d + '/disk/tmp/gp')))
        with open(d + '/config.json') as f:
            C = json.load(f)
        u = self.S.url
        C.update(
            main=u + '/media',
            pack=u + '/pack',
            imds=u,
            arm=u,
            disk=d + '/disk',
            nodisk=True,
            beat=d + '/beat',
            last=d + '/off',
            step=0.2,
            again=0.3,
            threads=4,
            least=0,
            **more,
        )
        with open(d + '/config.json', 'w') as f:
            json.dump(C, f)
        e = dict(self.env, GPAGENT=d + '/config.json')
        log = open(self.T + '/agent.out', 'w')
        self.P.append(
            subprocess.Popen([sys.executable, d + '/agent.py', 'run'], env=e, stdout=log, stderr=subprocess.STDOUT)
        )
        self.P.append(
            subprocess.Popen(
                [sys.executable, d + '/watchdog.py', d + '/config.json'], env=e, stdout=log, stderr=subprocess.STDOUT
            )
        )
        return self.P[-2]

    def off(self):
        V.until(lambda: self.S.off, 90, 'the machine switches itself off: ' + self.text()[-1500:])
        self.change(power='deallocated')

    def clean(self):
        self.assertEqual(self.there(), [], self.text())
        self.assertTrue(all(x.get('done') for x in self.book()))
        self.assertFalse(os.path.exists(self.memory + '/fleet/running-azure.json'))

    def test_the_whole_way(self):
        """the first start loads the models and keeps them; two folders of orders; one clip that cannot be made"""
        a = pretend.orders(self.T + '/a', {'M1': 1, 'M2': 3})
        b = pretend.orders(self.T + '/b', {'N1': 1}, voice=b'BREAK')
        p = self.begin(a, b, '--go')
        self.machine()
        self.off()
        self.assertEqual(p.wait(60), 1, self.text())
        t = self.text()
        self.assertIn('the models are not there yet', t)
        self.assertRegex(t, r'NOT MADE \(1\): b/N1: piece 1: .*the model broke')
        self.assertEqual(
            sorted(x for x in os.listdir(a + '-clips') if x.startswith('M')),
            ['M1-m.mkv', 'M1.mp4', 'M2-m.mkv', 'M2.mp4'],
        )
        with open(a + '-clips/M2.mp4') as f:
            self.assertRegex(f.read(), r'^1:\d+\|2:\d+\|3:\d+$')
        with open(a + '-clips/ctx-calm.pt') as f:
            self.assertEqual(f.read(), 'reads the news')
        self.assertIn('pack/infinitetalk/pack/meta.json', self.S.b)
        self.assertIn('pack/tools/SHA256', self.S.b)
        self.clean()
        with open(self.T + '/state.json') as f:
            self.assertIn('southcentralus', json.load(f)['packs'])

    def test_killed_and_called_again(self):
        a = pretend.orders(self.T + '/a', {f'M{i}': 2 for i in range(5)})
        self.env['PRETEND_S'] = '1'
        p = self.begin(a, '--go')
        self.machine()
        V.until(lambda: os.path.exists(a + '-clips/M0.mp4') or 'of 5: ' in self.text(), 90, 'a first clip')
        p.kill()
        p.wait()
        q = self.begin(a, '--go')
        self.off()
        self.assertEqual(q.wait(60), 0, self.text())
        self.assertIn('is still on: going on with it', self.text())
        self.assertEqual(self.calls().count('deployment group create'), 1)
        self.assertEqual(len([x for x in os.listdir(a + '-clips') if x.endswith('.mp4')]), 5)
        self.clean()

    def test_a_further_order(self):
        """the same machine makes the orders of a second call as its next job: one start, and the model is loaded again"""
        a = pretend.orders(self.T + '/a', {f'M{i}': 1 for i in range(6)})
        b = pretend.orders(self.T + '/b', {'N1': 2}, voice=b'another voice')
        self.env['PRETEND_S'] = '1'
        p = self.begin(a, '--go')
        self.machine()
        V.until(lambda: 'of 6: ' in self.text(), 90, 'a first clip: ' + self.text()[-900:])
        r = subprocess.run(
            [sys.executable, FLEET + '/../vm/vm.py', 'clips', '--next', b], env=self.env, capture_output=True, text=True
        )
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn('2 of 2 pieces fit', r.stdout)
        self.off()
        self.assertEqual(p.wait(60), 0, self.text())
        self.assertIn('goes on with a further order', self.text())
        self.assertEqual(self.calls().count('deployment group create'), 1)
        with open(b + '-clips/N1.mp4') as f:
            self.assertRegex(f.read(), r'^1:\d+\|2:\d+$')
        self.assertEqual(sum(n.endswith('job.log') for n in self.S.b), 2)
        self.clean()

    def test_no_free_machine(self):
        self.world(noroom=True, says=True)
        p = self.begin(pretend.orders(self.T + '/a', {'M1': 1}), '--go', '--hunt', '0')
        self.assertEqual(p.wait(60), 1)
        self.assertIn('NO FREE MACHINE', self.text())
        self.assertEqual(sum(x['cost'] for x in self.book()), 0)
        self.clean()

    def test_the_plan(self):
        p = self.begin(pretend.orders(self.T + '/a', {'M1': 1}))
        self.assertEqual(p.wait(30), 0)
        self.assertIn('Nothing was started', self.text())
        self.assertEqual(
            (self.calls(), self.S.b.keys() - {'media/gpu/models/tools/' + n for n in ('uv', 'ffmpeg', 'ffprobe')}),
            ('', set()),
        )


if __name__ == '__main__':
    unittest.main(verbosity=2, warnings='ignore')
