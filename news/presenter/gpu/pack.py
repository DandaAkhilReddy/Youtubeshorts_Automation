"""pack.py: the ready-made model pack, written once and read at every start.

Folder: $MODELS/pack/
  dit-NN.safetensors   the big model with InfiniteTalk and the 4-step LoRA already in it, exactly as it is used
  wan/ wav2vec/ birefnet/ text/      the smaller models, as their makers give them
  repo.tar.gz          the official code
  ctx-<name>.pt .json  instructions that the text model has read already (render.py adds them)
  meta.json            sizes, checksums, sources

WHY. The original files are 95 GB, and putting them together needs about 120 GB of main memory and many minutes. Read
from the pack a start takes 2 to 4 minutes, and that is card time you pay for. Used by render.py, never by hand.
"""

import glob
import hashlib
import json
import os
import shutil
import time
from concurrent.futures import ThreadPoolExecutor

P = os.environ.get('MODELS', '') + '/pack'
MODEL = {}


def sha(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for block in iter(lambda: f.read(1 << 24), b''):
            h.update(block)
    return h.hexdigest()


def put(src, name, meta):
    """Copies one file into the pack, whole or not at all."""
    d = P + '/' + name
    os.makedirs(os.path.dirname(d), exist_ok=True)
    shutil.copyfile(src, d + '.tmp')
    os.replace(d + '.tmp', d)
    meta[name] = {'bytes': os.path.getsize(src), 'sha256': sha(src)}


def write_dit(sd, tmp, meta, log):
    """sd: name -> tensor in main memory, exactly as the pipeline uses them after loading."""
    from safetensors.torch import save_file

    os.makedirs(tmp, exist_ok=True)
    groups = {}
    for k, v in sd.items():
        p = k.split('.')
        n = int(p[1]) // 4 if p[0] == 'blocks' else 10
        groups.setdefault(n, {})[k] = v.contiguous()
    # a few sums, so that a start can see at once that the numbers came back right
    sums = {k: float(v.float().sum()) for k, v in list(sd.items())[::60]}

    def one(n):
        t = time.time()
        name = 'dit-%02d.safetensors' % n
        save_file(groups[n], f'{tmp}/{name}')
        put(f'{tmp}/{name}', name, meta)
        os.remove(f'{tmp}/{name}')
        log('pack: %s, %.1f GB in %.0f s' % (name, meta[name]['bytes'] / 1e9, time.time() - t))

    with ThreadPoolExecutor(4) as e:
        list(e.map(one, sorted(groups)))
    return {'sums': sums, 'dtypes': sorted({str(v.dtype) for v in sd.values()}), 'tensors': len(sd)}


def read_dit(log):
    from safetensors.torch import load

    t = time.time()
    m = json.load(open(P + '/meta.json'))

    def one(f):
        b = open(f, 'rb').read()
        assert len(b) == m['files'][os.path.basename(f)]['bytes'], f + ' has not its full size'
        return load(b)

    sd = {}
    with ThreadPoolExecutor(6) as e:
        for r in e.map(one, sorted(glob.glob(P + '/dit-*.safetensors'))):
            sd.update(r)
    assert len(sd) == m['dit']['tensors'], (len(sd), m['dit']['tensors'])
    bad = [k for k, s in m['dit']['sums'].items() if float(sd[k].float().sum()) != s]
    assert not bad, bad
    size = sum(v.numel() * v.element_size() for v in sd.values()) / 1e9
    log('pack: the big model, %.1f GB, read in %.0f s, sums right' % (size, time.time() - t))
    return sd


def read_files(dst, log):
    """The smaller files, copied to the fast disk and checked. The text model stays where it is until it is needed."""
    t = time.time()
    m = json.load(open(P + '/meta.json'))['files']
    names = [n for n in m if not n.startswith(('dit-', 'text/'))]

    def one(n):
        d = dst + '/' + n
        os.makedirs(os.path.dirname(d), exist_ok=True)
        if not os.path.exists(d) or os.path.getsize(d) != m[n]['bytes']:
            shutil.copyfile(P + '/' + n, d)
        assert sha(d) == m[n]['sha256'], n + ' is damaged'

    with ThreadPoolExecutor(8) as e:
        list(e.map(one, names))
    log(
        'pack: %d other files, %.1f GB in %.0f s, checksums right'
        % (len(names), sum(m[n]['bytes'] for n in names) / 1e9, time.time() - t)
    )


def load_model(cls, folder):
    """Called inside the official constructor in place of its own loading: no empty model is filled with random numbers."""
    import torch

    with torch.device('meta'):
        net = cls(weight_init=False, **json.load(open(folder + '/config.json')))
    net.load_state_dict(MODEL.pop('sd'), strict=True, assign=True)
    net.init_freqs()
    return net
