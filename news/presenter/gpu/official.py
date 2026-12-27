"""official.py: what render.py needs around the official InfiniteTalk code: downloads, checks, loading, small helpers.

Used by render.py on the machine with the graphics card. Nothing here is called by hand.

THE OPEN PROJECTS (all of them are downloaded from their own place, nothing of them lies in this repository):
  InfiniteTalk, code            github.com/MeiGen-AI/InfiniteTalk, one fixed commit                    Apache-2.0
  InfiniteTalk, weights         huggingface.co/MeiGen-AI/InfiniteTalk, single/                         Apache-2.0
  Wan 2.1 image to video 14B    huggingface.co/Wan-AI/Wan2.1-I2V-14B-480P                              Apache-2.0
  lightx2v LoRA (4 steps)       huggingface.co/Kijai/WanVideo_comfy, Lightx2v/                         Apache-2.0
  chinese-wav2vec2-base         huggingface.co/TencentGameMate/chinese-wav2vec2-base                   MIT
  BiRefNet (cut-out)            huggingface.co/ZhengPeng7/BiRefNet                                     MIT
Read each page before you use a model: a licence can change.

WHERE THIS DIFFERS FROM THE OFFICIAL SCRIPT, and why:
  * kokoro, its text-to-speech option, is a stub: the voice is always a file.
  * The voice reader is loaded with attn_implementation="eager": with transformers 4.55 the official loader's default
    ("sdpa") makes the official forward fail.
  * A torch.compile error falls back to the plain function instead of stopping the run.
  * For one speaker the reference attention map is the constant 1 / (tokens of a picture). It is not computed: the model
    ignores it with one speaker, and computing it costs time.
  * With text scale 1 and audio scale 1 the official formula, a + 1 * (c - a), gives back the first prediction. So the
    second call of the model in every step is left out: half the price. TRAP: with another audio scale the second call
    is needed; render.py switches the shortcut off by itself then.
"""

import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
import types
import wave
from concurrent.futures import ThreadPoolExecutor, as_completed

os.environ.setdefault('HF_XET_HIGH_PERFORMANCE', '1')
os.environ.setdefault('HF_HUB_DISABLE_TELEMETRY', '1')
os.environ.setdefault('TOKENIZERS_PARALLELISM', 'false')

FPS = 25  # InfiniteTalk's own speed: 25 pictures a second
SR = 16000  # what its voice reader hears
T0 = time.time()

REPO_URL = 'https://github.com/MeiGen-AI/InfiniteTalk'
REPO_SHA = '50aa0a94184315407a991ae804d9b58d6d311ba8'
WAN = 'Wan-AI/Wan2.1-I2V-14B-480P'
TEXT_MODEL = 'models_t5_umt5-xxl-enc-bf16.pth'
TEXT_SMALL = [
    'google/umt5-xxl/special_tokens_map.json',
    'google/umt5-xxl/spiece.model',
    'google/umt5-xxl/tokenizer.json',
    'google/umt5-xxl/tokenizer_config.json',
]
PICTURE_SMALL = [
    'xlm-roberta-large/sentencepiece.bpe.model',
    'xlm-roberta-large/special_tokens_map.json',
    'xlm-roberta-large/tokenizer.json',
    'xlm-roberta-large/tokenizer_config.json',
]
WAN_DIT = ['diffusion_pytorch_model-%05d-of-00007.safetensors' % i for i in range(1, 8)]
WAN_KEEP = [
    'config.json',
    'models_clip_open-clip-xlm-roberta-large-vit-huge-14.pth',
    'Wan2.1_VAE.pth',
    *PICTURE_SMALL,
]  # goes into the pack as it is
TALK = ('MeiGen-AI/InfiniteTalk', 'single/infinitetalk.safetensors')
VOICE_READER = 'TencentGameMate/chinese-wav2vec2-base'
LORA = ('Kijai/WanVideo_comfy', 'Lightx2v/lightx2v_I2V_14B_480p_cfg_step_distill_rank64_bf16.safetensors', 1.0)
CUTOUT = 'ZhengPeng7/BiRefNet'
CUTOUT_FILES = ('config.json', 'birefnet.py', 'BiRefNet_config.py', 'model.safetensors')
SOURCES = {
    'InfiniteTalk code': f'{REPO_URL} {REPO_SHA} (Apache-2.0)',
    'transformer': f'{WAN} + {TALK[0]} single + lightx2v rank 64 LoRA {LORA[2]} (all Apache-2.0)',
    'voice reader': f'{VOICE_READER} (MIT)',
    'cut-out': f'{CUTOUT} (MIT)',
}


def log(text):
    print('[%7.1f] %s' % (time.time() - T0, text), flush=True)


def sh(command, timeout=600, check=False):
    """Runs a command. -> (exit code, what it said)"""
    p = subprocess.run(
        command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=timeout, text=True, errors='replace'
    )
    if check and p.returncode:
        raise RuntimeError(f'{command} -> {p.returncode}\n{p.stdout[-3000:]}')
    return p.returncode, p.stdout


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for block in iter(lambda: f.read(1 << 22), b''):
            h.update(block)
    return h.hexdigest()


# ---- the machine


def memory_gb():
    """The main memory this program may use: a container often gets less than the machine has."""
    found = []
    for p in ('/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes'):
        try:
            v = open(p).read().strip()
            if v.isdigit() and int(v) < 1 << 60:
                found.append(int(v) / 2**30)
        except OSError:
            pass
    try:
        found.append(os.sysconf('SC_PAGE_SIZE') * os.sysconf('SC_PHYS_PAGES') / 2**30)
    except (ValueError, OSError):
        pass
    return min(found) if found else 0


def machine(folder):
    """What this machine is: card, memory, room in a folder."""
    os.makedirs(folder, exist_ok=True)
    card = None
    if shutil.which('nvidia-smi'):
        code, out = sh(['nvidia-smi', '--query-gpu=name,memory.total,driver_version', '--format=csv,noheader'], 60)
        card = out.strip() if code == 0 else None
    return {
        'card': card,
        'memory_gb': round(memory_gb()),
        'room_gb': round(shutil.disk_usage(folder).free / 2**30),
        'python': sys.version.split()[0],
    }


# ---- downloads


def get_repo(dst):
    """The official code at the one commit that everything here was measured with."""
    if not shutil.which('git'):
        raise RuntimeError('git is not installed: apt-get install git')
    shutil.rmtree(dst, ignore_errors=True)
    sh(['git', 'init', '-q', dst], check=True)
    sh(['git', '-C', dst, 'remote', 'add', 'origin', REPO_URL + '.git'], check=True)
    sh(['git', '-C', dst, 'fetch', '-q', '--depth', '1', 'origin', REPO_SHA], check=True)
    sh(['git', '-C', dst, 'checkout', '-q', 'FETCH_HEAD'], check=True)
    head = sh(['git', '-C', dst, 'rev-parse', 'HEAD'])[1].strip()
    if head != REPO_SHA:
        raise RuntimeError(f'the official code is at {head}, wanted {REPO_SHA}')


def fetch(repo, name, folder, revision=None, tries=4):
    from huggingface_hub import hf_hub_download

    error = None
    for i in range(tries):
        try:
            t = time.time()
            path = hf_hub_download(repo_id=repo, filename=name, revision=revision, local_dir=folder)
            return path, os.path.getsize(path), time.time() - t
        except Exception as e:
            error = e
            log(f'download of {repo}/{name} failed ({type(e).__name__}: {str(e)[:300]}), try {i + 1} of {tries}')
            time.sleep(5 * (i + 1))
    raise RuntimeError(f'could not download {repo}/{name}: {error}')


def fetch_all(items, workers=8):
    t, total = time.time(), 0
    with ThreadPoolExecutor(workers) as pool:
        wait = {pool.submit(fetch, *item): item for item in items}
        for f in as_completed(wait):
            _, size, seconds = f.result()
            total += size
            if size > 1e8:
                log(f'downloaded {wait[f][1]}: {size / 1e9:.2f} GB in {seconds:.0f} s')
    log(f'downloads done: {total / 1e9:.1f} GB in {time.time() - t:.0f} s')


def everything(folder):
    """What the first start downloads, about 95 GB."""
    wan, reader = folder + '/wan', folder + '/wav2vec'
    items = [(WAN, n, wan) for n in [*WAN_DIT, TEXT_MODEL, *WAN_KEEP, *TEXT_SMALL]]
    items += [(TALK[0], TALK[1], folder + '/talk'), (LORA[0], LORA[1], folder + '/lora')]
    # the safetensors file of the voice reader is only in pull request 1 of its page (as InfiniteTalk's README says)
    items += [(VOICE_READER, 'model.safetensors', reader, 'refs/pr/1')]
    items += [(VOICE_READER, n, reader) for n in ('config.json', 'preprocessor_config.json')]
    return items + [(CUTOUT, n, folder + '/birefnet') for n in CUTOUT_FILES]


def internet_off():
    """After the downloads nothing needs the internet. Make sure that nothing can ask it."""
    os.environ['HF_HUB_OFFLINE'] = os.environ['TRANSFORMERS_OFFLINE'] = '1'
    try:
        import huggingface_hub.constants as c

        c.HF_HUB_OFFLINE = True
        import transformers.utils.hub as h

        h._is_offline_mode = True
    except Exception:
        pass


# ---- do the files fit together? Asked before 40 GB are loaded


def st_header(path):
    with open(path, 'rb') as f:
        head = json.loads(f.read(int.from_bytes(f.read(8), 'little')))
    head.pop('__metadata__', None)
    return {k: (v['dtype'], tuple(v['shape'])) for k, v in head.items()}


def lora_targets(keys):
    """Which numbers of the model each entry of the LoRA changes: the same rules as wan/wan_lora.py."""
    prefix, pairs = 'diffusion_model.', {}
    for key in keys:
        if not key.startswith(prefix):
            continue
        name = key[len(prefix) :]
        if key.endswith('lora_down.weight'):
            up = key.replace('lora_down.weight', 'lora_up.weight')
            if up in keys:
                pairs[name.replace('lora_down.weight', 'weight')] = (key, up)
        elif key.endswith('diff_b'):
            pairs[name.replace('diff_b', 'bias')] = key
        elif key.endswith('diff'):
            pairs[name.replace('diff', 'weight')] = key
    return pairs


def check_weights(config, dit_headers, talk_header, lora_header):
    """Repeats the look-ups of the official loader on an empty model. -> a list of what is wrong"""
    import accelerate
    from wan.modules.multitalk_model import WanModel

    with accelerate.init_empty_weights():
        model = WanModel(weight_init=False, **json.load(open(config)))
    want = {k: tuple(v.shape) for k, v in model.state_dict().items()}
    have = {k: shape for head in [*dit_headers, talk_header] for k, (_, shape) in head.items()}
    wrong = [f'missing: {k}' for k in sorted(set(want) - set(have))[:9]]
    wrong += [f'unknown: {k}' for k in sorted(set(have) - set(want))[:9]]
    wrong += [f'other shape: {k}' for k in sorted(want) if k in have and want[k] != have[k]][:9]
    params = {k: tuple(v.shape) for k, v in model.named_parameters()}
    pairs = lora_targets(lora_header)
    for base, src in pairs.items():
        if base not in params:
            wrong.append('LoRA, no such place: ' + base)
        elif isinstance(src, tuple):
            down, up = lora_header[src[0]][1], lora_header[src[1]][1]
            if len(params[base]) != 2 or (up[0], down[1]) != params[base] or up[1] != down[0]:
                wrong.append('LoRA, other shape: ' + base)
        elif lora_header[src][1] != params[base]:
            wrong.append('LoRA, other shape: ' + base)
    return wrong + ([] if pairs else ['the LoRA changes nothing'])


# ---- sound and pictures


def write_wav(path, pcm):
    with wave.open(path, 'wb') as o:
        o.setnchannels(1)
        o.setsampwidth(2)
        o.setframerate(SR)
        o.writeframes(pcm)


def voice_frames(path):
    """How many pictures the model will make of a voice file, counted as its own code counts them."""
    with wave.open(path, 'rb') as w:
        if (w.getframerate(), w.getnchannels(), w.getsampwidth()) != (SR, 1, 2):
            raise RuntimeError(f'{path} must be 16 kHz, one channel, 16 bit')
        return int(w.getnframes() / SR * FPS)


def encode(frames, path, crf=10):
    """Pictures [T, H, W, 3] (uint8, RGB) as H.264, 25 a second, almost without loss."""
    _, h, w, _ = frames.shape
    raw = ['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{w}x{h}', '-r', str(FPS), '-i', '-']
    # setparams: since ffmpeg 8 the options alone lose two of the four colour marks when the pictures come raw
    marks = 'setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709'
    colour = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv']
    p = subprocess.run(
        [
            'ffmpeg',
            '-v',
            'error',
            '-y',
            *raw,
            '-vf',
            f'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setsar=1,{marks}',
        ]
        + ['-c:v', 'libx264', '-preset', 'medium', '-crf', str(crf), *colour, '-an', path],
        input=frames.tobytes(),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )
    if p.returncode:
        raise RuntimeError('ffmpeg: ' + p.stdout.decode(errors='replace')[-2000:])


def to_frames(x):
    """The model's result, float [C, T, H, W] in -1 .. 1, as uint8 [T, H, W, 3]."""
    import torch

    v = ((x.detach().float().cpu().clamp(-1, 1) + 1) * 127.5).round().to(torch.uint8)
    return v.permute(1, 2, 3, 0).contiguous().numpy()


# ---- the official code


def load(repo):
    """Imports generate_infinitetalk.py as a module: its imports run, its main does not."""
    import importlib.util

    import torch
    import torch._dynamo

    torch._dynamo.config.suppress_errors = True
    if not torch.cuda.is_available():
        raise RuntimeError('torch does not see the graphics card')
    stub = types.ModuleType('kokoro')

    class KPipeline:
        def __init__(self, *a, **k):
            raise RuntimeError('text-to-speech is not part of this program')

    stub.KPipeline = KPipeline
    sys.modules['kokoro'] = stub
    sys.path.insert(0, repo)
    os.chdir(repo)
    spec = importlib.util.spec_from_file_location('it_generate', repo + '/generate_infinitetalk.py')
    mod = importlib.util.module_from_spec(spec)
    sys.modules['it_generate'] = mod
    spec.loader.exec_module(mod)

    def custom_init(device, folder):
        reader = mod.Wav2Vec2Model.from_pretrained(folder, local_files_only=True, attn_implementation='eager')
        reader = reader.to(device)
        reader.feature_extractor._freeze_parameters()
        return mod.Wav2Vec2FeatureExtractor.from_pretrained(folder, local_files_only=True), reader

    mod.custom_init = custom_init
    return mod


def install_const_map():
    """One speaker: the reference map is the same number everywhere (see the top of this file)."""
    import torch
    import wan.modules.multitalk_model as mm

    seen = []

    def const_map(visual_q, ref_k, shape, ref_target_masks=None, split_num=2, enable_sp=False):
        if not seen and not bool((ref_target_masks > 0).all()):
            raise RuntimeError('the reference masks are not all ones: this is not a run with one speaker')
        seen.append(1) if not seen else None
        value = 1.0 / (int(shape[1]) * int(shape[2]))
        size = (ref_target_masks.shape[0], visual_q.shape[1])
        return torch.full(size, value, device=visual_q.device, dtype=visual_q.dtype)

    mm.get_attn_map_with_target = const_map


def skip_second_call(pipe, state):
    """Leaves out the model call without sound when state["one_call"] says so, and notes how long the others take."""
    import torch

    forward = pipe.model.forward

    def timed(x, t, context, seq_len, clip_fea=None, y=None, audio=None, ref_target_masks=None):
        if state['one_call'] and audio is not None and not bool(audio.any()):
            return torch.zeros_like(x[0]).float().unsqueeze(0)
        torch.cuda.synchronize()
        t0 = time.time()
        out = forward(
            x,
            t=t,
            context=context,
            seq_len=seq_len,
            clip_fea=clip_fea,
            y=y,
            audio=audio,
            ref_target_masks=ref_target_masks,
        )
        torch.cuda.synchronize()
        state.setdefault('calls', []).append(round(time.time() - t0, 2))
        return out

    pipe.model.forward = timed
