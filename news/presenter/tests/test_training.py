"""The training's own sums: settings, rounds, grades, and (when torch is there) parts laid in and taken out again."""

import json
import os
import shutil
import tempfile
import unittest

import made_up  # noqa: F401  (sets the paths)
import numpy as np

import common as C
import cut_look
import make_config
import round as rounds
import verdict

T = tempfile.mkdtemp(prefix='training-test-')


class Training(unittest.TestCase):
    def test_config(self):
        make_config.main(T)
        c = json.load(open(T + '/config-mouth.json'))
        self.assertTrue(all('audio' in x for x in c['peft_lora_target_modules']))
        self.assertEqual(len(json.load(open(T + '/data-look.json'))), 4)

    def test_starts(self):
        self.assertEqual(cut_look.starts(41), [0])
        self.assertEqual(cut_look.starts(73), [0, 32])
        self.assertEqual(cut_look.starts(145), [0, 52, 104])

    def test_names_of_versions_differ(self):
        m = {'name': 'a.S1.12345678'}
        names = {rounds.clip_of(m, 5, w) for w in ({}, {'mouth-800': 1.0}, {'mouth-800': 2.0}, {'_k': 1.0})}
        self.assertEqual(len(names), 4)

    def test_verdict(self):
        C.write_json(T + '/key.json', {'T1': {'A': 'new', 'B': 'old'}, 'T2': {'A': 'old', 'B': 'new'}})
        g = lambda s, x, h: {'sheet': s, 'letter': x, 'human': h, 'mouth': h, 'same': 8, 'fault': 'none'}
        judge = {'grades': [g('T1.jpg', 'A', 7), g('T1.jpg', 'B', 5), g('T2.jpg', 'A', 5), g('T2.jpg', 'B', 8)]}
        r = verdict.blind(T, [judge, judge])
        self.assertEqual((r['new'][0], r['old'][0]), (7.5, 5))

    def test_parts_in_and_out(self):
        try:
            import torch
            from safetensors.torch import save_file
        except ImportError:
            self.skipTest('torch and safetensors are not installed here')
        import wear

        class Net(torch.nn.Module):
            def __init__(self):
                super().__init__()
                self.blocks = torch.nn.ModuleList(
                    [torch.nn.ModuleDict({'self_attn': torch.nn.ModuleDict({'q': torch.nn.Linear(4, 4)})})]
                )

        net = Net()
        w = net.blocks[0]['self_attn']['q'].weight
        before = w.detach().clone()
        k = 'transformer.blocks.0.attn1.to_q.lora_{}.weight'
        save_file({k.format('A'): torch.ones(2, 4), k.format('B'): torch.ones(4, 2)}, T + '/p.safetensors')
        dress = wear.Dress(net, T, lambda t: None)
        dress({'p': 0.5})
        self.assertTrue(np.allclose((w - before).detach().numpy(), 1.0, atol=1e-5))
        dress({})
        self.assertTrue(torch.equal(w, before))


def tearDownModule():
    shutil.rmtree(T, ignore_errors=True)
    shutil.rmtree(os.environ['NEWS_WORK'], ignore_errors=True)


if __name__ == '__main__':
    unittest.main()
