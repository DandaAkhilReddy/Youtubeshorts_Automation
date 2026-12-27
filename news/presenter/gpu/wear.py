"""wear.py: lays trained parts (LoRA files) into the loaded model, and takes them out again EXACTLY.

Used by render.py before every piece: wear({"mouth-800": 1.0, "look-400": 1.0}). Each part is a file <name>.safetensors
as SimpleTuner writes it (news/presenter/training), each number its strength. {} or None gives the model back as it was,
bit for bit: the untouched numbers of the changed layers are kept in main memory, and every change starts from them. So
one run can make the same sentence with several versions, which is what the blind tests need.
Needs torch and safetensors.
"""

import os
import re

import torch
from safetensors import safe_open

# the names of the layers in the training program (diffusers) -> in the official code
NAMES = {
    'attn1.to_q': 'self_attn.q',
    'attn1.to_k': 'self_attn.k',
    'attn1.to_v': 'self_attn.v',
    'attn1.to_out.0': 'self_attn.o',
    'attn2.to_q': 'cross_attn.q',
    'attn2.to_k': 'cross_attn.k',
    'attn2.to_v': 'cross_attn.v',
    'attn2.to_out.0': 'cross_attn.o',
    'audio_cross_attn.q_linear': 'audio_cross_attn.q_linear',
    'audio_cross_attn.kv_linear': 'audio_cross_attn.kv_linear',
    'audio_cross_attn.proj': 'audio_cross_attn.proj',
}
KEY = re.compile(
    r'(?:transformer\.|diffusion_model\.|base_model\.model\.)*(blocks\.\d+)\.(.+?)\.'
    r'(lora_A|lora_B|lora_down|lora_up)(?:\.default)?\.weight'
)


def read(path):
    """-> {official layer: (down, up)}. An alpha other than the rank goes into the numbers."""
    layers, alpha = {}, set()
    with safe_open(path, 'pt') as f:
        for k in f.keys():
            if k.endswith('.alpha'):
                alpha.add(float(f.get_tensor(k)))
                continue
            m = KEY.fullmatch(k)
            if not m or m[2] not in NAMES:
                raise ValueError('a layer that this program does not know: ' + k)
            side = 'down' if m[3] in ('lora_A', 'lora_down') else 'up'
            layers.setdefault(f'{m[1]}.{NAMES[m[2]]}', {})[side] = f.get_tensor(k).float()
    bad = [n for n, d in layers.items() if set(d) != {'down', 'up'}]
    assert layers and not bad and len(alpha) <= 1, (path, bad[:3], alpha)
    rank = next(iter(layers.values()))['down'].shape[0]
    scale = (alpha.pop() if alpha else rank) / rank
    return {n: (d['down'], d['up'] * scale) for n, d in layers.items()}


class Dress:
    def __init__(self, model, folder, log=print):
        self.weights, self.folder, self.log = dict(model.named_parameters()), folder, log
        self.untouched, self.parts, self.now = {}, {}, {}

    def __call__(self, wish):
        wish = {k: float(v) for k, v in (wish or {}).items() if float(v)}
        if wish == self.now:
            return
        for n in wish:
            if n not in self.parts:
                self.parts[n] = read(f'{self.folder}/{n}.safetensors')
                self.log(f'part {n}: {len(self.parts[n])} layers')
        change, whole = 0.0, 0.0
        device = 'cuda' if torch.cuda.is_available() else 'cpu'
        with torch.no_grad():
            for layer in sorted({x for n in [*wish, *self.now] for x in self.parts[n]}):
                w = self.weights[layer + '.weight']
                if layer not in self.untouched:
                    self.untouched[layer] = w.detach().to('cpu', copy=True)
                new, d = self.untouched[layer].to(device), 0
                for n, strength in wish.items():
                    if layer in self.parts[n]:
                        down, up = (x.to(device) for x in self.parts[n][layer])
                        d = d + strength * (up @ down)
                if torch.is_tensor(d):
                    assert d.shape == w.shape, (layer, d.shape, w.shape)
                    change += float(d.norm()) ** 2
                    whole += float(new.float().norm()) ** 2
                    new = (new.float() + d).to(w.dtype)
                w.copy_(new)
        self.now = wish
        size = f', change {100 * (change / whole) ** 0.5:.2f} % of these layers' if whole else ''
        self.log(f'the model wears {wish or "nothing"}{size}')
