"""Only known model files: what the card downloads is fixed, checked, and stops the start when it is another file. No internet."""

import glob
import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
import time
import types
import unittest

import made_up

import official
import pack
import render

T = tempfile.mkdtemp(prefix='known-files-test-')
A, B = b'the first model', b'the second one'


def want(data):
    return len(data), hashlib.sha256(data).hexdigest()


class Known(unittest.TestCase):
    def setUp(self):
        """A made-up page with two files, and a pretend huggingface_hub that gives them."""
        self.folder = tempfile.mkdtemp(dir=T)
        self.page = {'a.pth': A, 'sub/b.safetensors': B}
        self.asked, self.said = [], []
        old = official.PAGES, official.KNOWN, official.log, sys.modules.get('huggingface_hub')

        def back():
            official.PAGES, official.KNOWN, official.log = old[:3]
            if old[3]:
                sys.modules['huggingface_hub'] = old[3]
            else:
                sys.modules.pop('huggingface_hub', None)

        self.addCleanup(back)
        official.PAGES = {'some/page': 'c' * 40}
        official.KNOWN = {'some/page': {n: want(d) for n, d in self.page.items()}}
        official.log = self.said.append

        def download(repo_id, filename, revision, local_dir):
            self.asked.append((repo_id, filename, revision))
            path = f'{local_dir}/{filename}'
            if not os.path.exists(path):  # like the real one: what is there already is taken
                os.makedirs(os.path.dirname(path), exist_ok=True)
                with open(path, 'wb') as f:
                    f.write(self.page[filename])
            return path

        sys.modules['huggingface_hub'] = types.SimpleNamespace(hf_hub_download=download)

    def items(self):
        return [('some/page', n, self.folder) for n in self.page]

    def stopped(self, *parts):
        with self.assertRaises(SystemExit) as why:
            official.fetch_all(self.items())
        for part in parts:
            self.assertIn(str(part), str(why.exception))

    def test_the_right_files_pass(self):
        official.fetch_all(self.items())
        official.fetch_all(self.items())  # a second start: they are there and are checked again
        self.assertEqual({x[2] for x in self.asked}, {'c' * 40})
        self.assertEqual(sorted(os.listdir(self.folder)), ['a.pth', 'sub'])
        self.assertIn('every file is the known one', self.said[-1])

    def test_a_wrong_byte_stops(self):
        bad = b'The first model'
        self.page['a.pth'] = bad
        self.stopped('some/page/a.pth', want(A)[1], want(bad)[1], 'deleted')
        self.assertFalse(os.path.exists(self.folder + '/a.pth'))

    def test_a_wrong_size_stops(self):
        self.page['a.pth'] = A + b'!'
        self.stopped('some/page/a.pth', f'Expected {len(A)} bytes, found {len(A) + 1} bytes')
        self.assertFalse(os.path.exists(self.folder + '/a.pth'))

    def test_a_file_from_an_earlier_start_is_checked_too(self):
        with open(self.folder + '/a.pth', 'wb') as f:
            f.write(b'something else!')
        self.stopped('some/page/a.pth', want(A)[1])
        official.fetch_all(self.items())  # the wrong one is gone, so the next start gets the right one

    def test_a_missing_entry_stops_before_the_first_download(self):
        self.page['new.pth'] = b'x'
        self.stopped('some/page/new.pth', 'not in the list of known files')
        self.assertEqual(self.asked, [])

    def test_after_a_wrong_file_the_rest_is_not_downloaded(self):
        for i in range(40):
            self.page[f'more/{i}'] = b'%d' % i
            official.KNOWN['some/page'][f'more/{i}'] = want(b'%d' % i)
        self.page['a.pth'] = b'another'
        # a real download takes time. Made-up files that come at once can all be here before the wrong one is noticed
        hub = sys.modules['huggingface_hub']
        at_once = hub.hf_hub_download
        hub.hf_hub_download = lambda **a: (time.sleep(0.02), at_once(**a))[1]
        with self.assertRaises(SystemExit):
            official.fetch_all(self.items(), workers=1)
        self.assertLess(len(self.asked), 40)

    def test_an_interrupted_download_is_tried_again(self):
        right, slow = sys.modules['huggingface_hub'].hf_hub_download, official.time.sleep
        first = []

        def breaks(**a):
            if not first:
                first.append(1)
                raise OSError('gone')
            return right(**a)

        sys.modules['huggingface_hub'].hf_hub_download, official.time.sleep = breaks, lambda s: None
        try:
            self.assertEqual(official.fetch('some/page', 'a.pth', self.folder)[0], len(A))
        finally:
            official.time.sleep = slow


class List(unittest.TestCase):
    def test_the_list_is_exactly_what_is_downloaded(self):
        items = official.everything('X')
        self.assertEqual(len(items), len(set(items)))
        self.assertEqual({i[:2] for i in items}, {(r, n) for r, files in official.KNOWN.items() for n in files})
        self.assertEqual(set(official.PAGES), set(official.KNOWN))

    def test_the_list_is_whole(self):
        for commit in (*official.PAGES.values(), official.REPO_SHA):
            self.assertRegex(commit, r'^[0-9a-f]{40}$')
        for files in official.KNOWN.values():
            for size, sha in files.values():
                self.assertGreater(size, 0)
                self.assertRegex(sha, r'^[0-9a-f]{64}$')
        self.assertEqual(round(sum(s for f in official.KNOWN.values() for s, _ in f.values()) / 1e9), 94)


class Pack(unittest.TestCase):
    """The pack is made of the same files. It is asked before they are opened, too."""

    def setUp(self):
        old = pack.P, render.SCRATCH
        self.addCleanup(lambda: (setattr(pack, 'P', old[0]), setattr(render, 'SCRATCH', old[1])))
        d = tempfile.mkdtemp(dir=T)
        pack.P, render.SCRATCH = d + '/pack', d + '/scratch'
        os.makedirs(pack.P)
        self.files = {n: {'bytes': s, 'sha256': h} for n, (s, h) in official.in_pack().items()}
        self.files['dit-00.safetensors'] = self.files['repo.tar.gz'] = {'bytes': 1, 'sha256': 'made here'}

    def test_a_pack_of_known_files_passes(self):
        official.check_pack(self.files, pack.P)
        # a pack without the text model still makes clips whose instructions were read before
        official.check_pack({n: x for n, x in self.files.items() if not n.startswith('text/')}, pack.P)
        # everything that can run a program when it is opened is among them
        can_run = {n for f in official.KNOWN.values() for n in f if n.endswith(('.pth', '.py'))}
        self.assertEqual({n.split('/', 1)[1] for n in self.files if n.endswith(('.pth', '.py'))}, can_run)

    def test_another_file_in_the_pack_stops_a_start_before_it_reads(self):
        for change in ({'birefnet/birefnet.py': {'bytes': 91896, 'sha256': 'f' * 64}}, {'wan/Wan2.1_VAE.pth': None}):
            files = {k: v for k, v in {**self.files, **change}.items() if v}
            with open(pack.P + '/meta.json', 'w') as f:
                json.dump({'files': files}, f)
            with self.assertRaises(SystemExit) as why:
                render.Maker(T + '/orders', T + '/clips')
            self.assertIn(list(change)[0], str(why.exception))
            self.assertIn('run setup.sh again', str(why.exception))
            # a rented card has only a link to the pack
            self.assertIn('models/infinitetalk/pack in your storage', str(why.exception))

    def test_the_text_model_is_checked_before_it_is_opened(self):
        known, opened = official.KNOWN, []
        self.addCleanup(lambda: setattr(official, 'KNOWN', known))
        small = {n: want(n.encode()) for n in known[official.WAN]}
        official.KNOWN = {**known, official.WAN: small}
        for n in official.in_pack():
            if n.startswith('text/'):
                os.makedirs(os.path.dirname(f'{pack.P}/{n}'), exist_ok=True)
                with open(f'{pack.P}/{n}', 'w') as f:
                    f.write(n[len('text/') :])

        class Opened(Exception):
            pass

        def text_class(**k):
            opened.append(k['checkpoint_path'])
            raise Opened

        M = object.__new__(render.Maker)
        M.orders, M.out, M.nets, M.text_class = T, T, {}, text_class
        M.torch = types.SimpleNamespace(bfloat16=None, device=lambda x: x)
        with self.assertRaises(Opened):
            M.read_instruction('calm', 'A person speaks')
        self.assertEqual(opened, [f'{pack.P}/text/{official.TEXT_MODEL}'])
        with open(opened[0], 'r+') as f:
            f.write('X')
        with self.assertRaises(RuntimeError) as why:
            M.read_instruction('calm', 'A person speaks')
        self.assertIn(official.TEXT_MODEL, str(why.exception))
        self.assertIn('models/infinitetalk/pack in your storage', str(why.exception))
        os.remove(opened[0])
        with self.assertRaises(RuntimeError) as why:
            M.read_instruction('calm', 'A person speaks')
        self.assertIn('not there', str(why.exception))
        self.assertEqual(len(opened), 1)


class OnlyNumbers(unittest.TestCase):
    def test_our_own_code_never_opens_a_file_that_may_run_something(self):
        for f in glob.glob(made_up.HERE + '/gpu/*.py'):
            with open(f, encoding='utf-8') as g:
                for line in re.findall(r'.*torch\.load\(.*', g.read()):
                    self.assertIn('weights_only=True', line, f)

    def test_the_official_code_neither(self):
        self.assertEqual(os.environ['TORCH_FORCE_WEIGHTS_ONLY_LOAD'], '1')
        try:
            import torch
        except ImportError:
            self.skipTest('torch is not here')

        class Bad:
            def __reduce__(self):
                return os.mkdir, (T + '/it-ran',)

        torch.save([Bad()], T + '/bad.pth')
        with self.assertRaises(Exception):
            torch.load(T + '/bad.pth', map_location='cpu')  # as wan/modules/vae.py calls it
        self.assertFalse(os.path.exists(T + '/it-ran'))


def tearDownModule():
    shutil.rmtree(T, ignore_errors=True)


if __name__ == '__main__':
    unittest.main()
