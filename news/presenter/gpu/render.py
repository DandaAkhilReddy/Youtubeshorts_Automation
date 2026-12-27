"""render.py: makes the talking clips. It runs on the machine with the graphics card, and only there.

  render.py pack                     once: downloads the open models (95 GB) and writes the ready-made pack (56 GB) to $MODELS/pack
  render.py make <orders> <clips>    every start: reads the pack, makes the clips. Nothing comes from the internet
  render.py check <orders>           looks at a folder of orders without a card and without the models. Free, runs anywhere
setup.sh and start.sh beside this file call it with the right Python.

IN   the folder of orders, as make.py writes it (news/presenter/make.py order):
       tasks.json        {"settings": {...}, "instructions": {name: text}, "clips": [ ... ]}
                         a clip: {"clip": its name, "voice": "v1.wav", "start": first picture in that file, "windows": pieces,
                         "frames25": pictures, "picture": "drive-me.png", "picture_sha256": "...", "instruction": name,
                         "seed": 42, "size": "layer-816", "shift": 1.5, "k": 0.8, "parts": {"mouth-800": 1.0}}
       v1.wav ...        the voices, 16 kHz, one channel
       drive-*.png       the pictures the model starts from, 1088 x 832
       ctx-<name>.pt     instructions that were read before (not needed: they are read here when they are missing)
       <part>.safetensors    trained parts (news/presenter/training), when a clip names them
OUT  the folder of clips:
       <clip>.mp4        1080 x 800, 25 pictures a second, no sound
       <clip>-m.mkv      its mask (white = person), without loss
       windows/          the single pieces: a run that was stopped goes on where it was
       ctx-<name>.pt     instructions that were read now; make.py keeps them, so that no machine has to read them again
       done.json         {clip: "made" or why not}, seconds and memory of every piece

ENVIRONMENT  MODELS (the folder of the pack, on a disk that stays), SCRATCH (a fast disk with 60 GB free, for "pack" 160 GB),
             DEADLINE (seconds since 1970: no clip is begun that does not fit before it).

THE CARD. 24 GB is enough: below 40 GB the 40 blocks of the model stay in main memory and come to the card one after the
other. Our times for one piece (816 x 624, 4 steps): A10 24 GB 231 s, A100 80 GB 78 s, H100 80 GB 40 to 49 s.

WHAT WAS HARD WON
  * One piece is 81 pictures. The next one starts from the last 9 of them, so it adds 72 (2.88 s). The official code
    makes a long voice in one go and cannot be stopped; here every piece is a file, so nothing is paid for twice.
  * make.py puts 8 silent pictures before every voice. The model needs them to start from a closed mouth; join() cuts
    them off again.
  * The voice reader listens to a whole file at once. The same sentence in another file gives a slightly different face.
    So a work keeps its own voice file, and files are never joined.
  * k = 0.8: the voice moves the face only 80 percent as strongly as the model was trained. With 1.0 the teeth came out
    as a comb. shift 1.5 at 816 px is what 2.0 is at 1088 px; 2.0 at 816 px brought wide smiles.
  * 1088 px costs more than twice as much as 816 px and was judged worse. 736 px is softer.
  * The colours are matched to the start picture after every piece; without it a long clip drifts to yellow.
The method and the model are InfiniteTalk's (Apache-2.0); all projects and licences stand in official.py.
"""

import json
import os
import shutil
import subprocess
import sys
import tarfile
import time
import traceback
import types
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import moments  # noqa: E402
import official as O  # noqa: E402

log = O.log
MODELS = os.path.abspath(os.environ.get('MODELS') or os.path.expanduser('~/infinitetalk'))
SCRATCH = os.path.abspath(os.environ.get('SCRATCH') or '/tmp/infinitetalk')
os.environ['MODELS'], os.environ['PYTORCH_CUDA_ALLOC_CONF'] = MODELS, 'expandable_segments:True'
import pack  # noqa: E402  (it reads MODELS)

SIZES = {'layer-816': (816, 624), 'layer-736': (736, 560), 'infinitetalk-720': (1088, 832)}
WINDOW, OVERLAP, LEAD = 81, 9, 8
STEP = WINDOW - OVERLAP

# Four places of the official wan/multitalk.py are changed when it is unpacked. Each must be there exactly once.
EDITS = (
    (  # a name that Python 3.11 no longer has; the official code imports it and never uses it
        'from inspect import ArgSpec\n',
        '',
    ),
    (  # a piece may start from given last pictures, at a given place of the voice
        '        is_first_clip = True\n        arrive_last_frame = False\n        cur_motion_frames_num = 1\n'
        '        audio_start_idx = 0\n',
        '        is_first_clip = extra_args.resume is None\n        arrive_last_frame = False\n'
        '        cur_motion_frames_num = 1 if is_first_clip else motion_frame\n'
        '        cond_frame = extra_args.resume\n        audio_start_idx = extra_args.start\n',
    ),
    (  # smaller sizes of the same picture: 816 x 624 is exactly three quarters
        "        if size_buckget == 'infinitetalk-480':\n",
        "        if size_buckget.startswith('layer-'):\n"
        "            bucket_config = {'0.76': ({'layer-816': [624, 816], 'layer-736': [560, 736]}[size_buckget], 1)}\n"
        "        elif size_buckget == 'infinitetalk-480':\n",
    ),
    (  # the big model comes from the pack
        '            if dit_path is None:\n                init_contexts = [no_init_weights()]\n',
        "            if __import__('os').environ.get('FROM_PACK') == '1':\n"
        "                self.model = __import__('pack').load_model(WanModel, checkpoint_dir)\n"
        '            elif dit_path is None:\n                init_contexts = [no_init_weights()]\n',
    ),
)
ONCE = '        torch.backends.cudnn.deterministic = True\n'  # must be there too, else it is another version


def edit(repo):
    p = repo + '/wan/multitalk.py'
    t = open(p, encoding='utf-8').read()
    for old, new in EDITS:
        assert t.count(old) == 1, 'the official code is not the version this program knows'
        t = t.replace(old, new)
    assert t.count(ONCE) == 1, 'the official code is not the version this program knows'
    open(p, 'w', encoding='utf-8').write(t)


# ---- the orders


def read_orders(folder):
    """tasks.json, checked. Stops before a second of the card is paid for when something is missing or wrong."""
    J = json.load(open(folder + '/tasks.json', encoding='utf-8'))
    wrong, seen = [], set()
    there = lambda n: n == os.path.basename(n) and os.path.exists(f'{folder}/{n}')
    sums, voices = {}, {}
    for c in J['clips']:
        n = c['clip']
        wrong += [f'{n} is ordered twice'] * (n in seen)
        seen.add(n)
        if c['size'] not in SIZES:
            wrong.append(f'{n}: no such size: {c["size"]}')
        if c['instruction'] not in J['instructions']:
            wrong.append(f'{n}: the instruction {c["instruction"]} was not sent')
        if not there(c['picture']):
            wrong.append(f'{n}: the start picture {c["picture"]} was not sent')
        else:
            sums.setdefault(c['picture'], O.sha256(f'{folder}/{c["picture"]}'))
            if sums[c['picture']] != c['picture_sha256']:
                wrong.append(f'{n}: the start picture {c["picture"]} is not the one that was ordered')
        if not there(c['voice']):
            wrong.append(f'{n}: the voice {c["voice"]} was not sent')
        else:
            voices.setdefault(c['voice'], O.voice_frames(f'{folder}/{c["voice"]}'))
            if voices[c['voice']] < c['start'] + STEP * c['windows'] + OVERLAP:
                wrong.append(f'{n}: its voice file is too short')
        if LEAD + c['frames25'] > STEP * c['windows'] + OVERLAP:
            wrong.append(f'{n}: {c["frames25"]} pictures do not fit into {c["windows"]} pieces')
        wrong += [
            f'{n}: the trained part {p} was not sent' for p in c.get('parts') or {} if not there(p + '.safetensors')
        ]
    if wrong:
        sys.exit('NOTHING WAS MADE:\n  ' + '\n  '.join(wrong))
    return J


# ---- the model


class Maker:
    """The loaded model and everything that makes one piece, one clip, one mask."""

    def __init__(self, orders, clips, from_pack=True):
        self.orders, self.out = orders, clips
        self.work = SCRATCH + '/run'
        for d in (self.work, *([clips + '/windows'] if clips else [])):
            os.makedirs(d, exist_ok=True)
        os.environ['FROM_PACK'] = '1' if from_pack else ''
        self.w = SCRATCH + ('/pack' if from_pack else '/original')
        repo = SCRATCH + '/InfiniteTalk'
        if from_pack:
            os.environ['HF_HUB_OFFLINE'] = '1'
            if not os.path.exists(pack.P + '/meta.json'):
                sys.exit(f'there is no model pack in {pack.P}: run setup.sh first')
            O.check_pack(json.load(open(pack.P + '/meta.json'))['files'], pack.P)
            pool = ThreadPoolExecutor(1)
            big = pool.submit(pack.read_dit, log)
            pack.read_files(self.w, log)
            shutil.rmtree(repo, ignore_errors=True)
            os.makedirs(repo)
            tarfile.open(self.w + '/repo.tar.gz').extractall(repo)
        else:
            pool = ThreadPoolExecutor(1)
            files = pool.submit(O.fetch_all, O.everything(self.w))
            O.get_repo(repo)
            shutil.rmtree(repo + '/.git', ignore_errors=True)
            with tarfile.open(self.work + '/repo.tar.gz', 'w:gz') as z:
                z.add(repo, arcname='.')
        edit(repo)
        self.mod = O.load(repo)
        import torch
        import wan
        import wan.multitalk as mt

        self.torch = torch
        torch.set_grad_enabled(False)
        card = torch.cuda.get_device_properties(0).total_memory / 1e9
        self.small = card < 40
        log(f'{torch.cuda.get_device_name()}, {card:.0f} GB, torch {torch.__version__}')
        self.wan, talk, lora = self.w + '/wan', self.w + '/talk/' + O.TALK[1], self.w + '/lora/' + O.LORA[1]
        if from_pack:
            pack.MODEL['sd'] = big.result()
        else:
            files.result()
            O.internet_off()
            wrong = O.check_weights(
                self.wan + '/config.json',
                [O.st_header(f'{self.wan}/{n}') for n in O.WAN_DIT],
                O.st_header(talk),
                O.st_header(lora),
            )
            assert not wrong, wrong
        O.install_const_map()
        self.text_class, mt.T5EncoderModel = (
            mt.T5EncoderModel,
            lambda **k: None,
        )  # the text model is loaded only when needed
        # nothing is filled with random numbers before the real ones come: saves minutes
        init = torch.nn.init
        keep = {
            n: getattr(init, n) for n in ('kaiming_uniform_', 'uniform_', 'normal_', 'xavier_uniform_', 'trunc_normal_')
        }
        for n in keep:
            setattr(init, n, lambda t, *a, **k: t)
        t = time.time()
        self.pipe = wan.InfiniteTalkPipeline(
            config=self.mod.WAN_CONFIGS['infinitetalk-14B'],
            checkpoint_dir=self.wan,
            quant_dir=None,
            device_id=0,
            rank=0,
            t5_fsdp=False,
            dit_fsdp=False,
            use_usp=False,
            t5_cpu=False,
            lora_dir=None if from_pack else [lora],
            lora_scales=None if from_pack else [O.LORA[2]],
            quant=None,
            dit_path=None,
            infinitetalk_dir=None if from_pack else talk,
        )
        for n, f in keep.items():
            setattr(init, n, f)
        log(f'models loaded in {time.time() - t:.0f} s')
        if from_pack:
            self.prepare(mt)

    def prepare(self, mt):
        """Everything around the model that the pieces need."""
        torch, pipe = self.torch, self.pipe
        self.words = None  # what the text model made of the instruction of this clip
        read = types.SimpleNamespace(to=lambda *a: None, cpu=lambda: None)
        pipe.text_encoder = type('Read', (), {'model': read, '__call__': lambda s, *a: list(self.words[1])})()
        if self.small:
            place = stream_blocks(torch, pipe)
        self.state = {'one_call': True, 'calls': []}
        O.skip_second_call(pipe, self.state)
        if self.small:
            inner = pipe.model.forward
            pipe.model.forward = lambda *a, **k: (place(), inner(*a, **k))[1]
        # k: how strongly the voice moves the face
        self.k = 1.0
        for b in pipe.model.blocks:
            b.audio_cross_attn.register_forward_hook(lambda m, a, o: o if self.k == 1.0 else o * self.k)
        # The official function that matches the colours is the last thing before its loop goes on to the next piece.
        # It is used as the way out: the piece is matched picture by picture on several cores, then handed over.
        match, pool = mt.match_and_blend_colors, ThreadPoolExecutor(min(24, os.cpu_count() or 8))

        def matched(x, ref, strength):
            x = x.float()
            parts = pool.map(lambda i: match(x[:, :, i : i + 1], ref, strength), range(x.shape[2]))
            done = Piece()
            done.video = torch.cat(list(parts), dim=2)
            raise done

        mt.match_and_blend_colors = matched
        import wear

        self.wear = wear.Dress(pipe.model, self.orders or '.', log)
        self.saver, self.raw, self.tail, self.report, self.nets, self.voices = ThreadPoolExecutor(2), {}, {}, [], {}, {}

    # ---- the instruction

    def read_instruction(self, name, text):
        """The written instruction becomes numbers once. After that nobody needs the 11 GB of the text model again."""
        torch, t, f = self.torch, time.time(), f'{pack.P}/ctx-{name}.pt'
        sent = f'{self.orders}/ctx-{name}.pt'
        if os.path.exists(f):
            assert json.load(open(f[:-3] + '.json'))['text'] == text, f'the pack has another text under the name {name}'
        elif os.path.exists(sent):
            shutil.copyfile(sent, f + '.tmp')
            json.dump({'text': text}, open(f[:-3] + '.json', 'w'))
            os.replace(f + '.tmp', f)
        else:
            if 'text' not in self.nets:
                O.check_text(pack.P)
                self.nets['text'] = self.text_class(
                    text_len=512,
                    dtype=torch.bfloat16,
                    device=torch.device('cpu'),
                    checkpoint_path=f'{pack.P}/text/{O.TEXT_MODEL}',
                    tokenizer_path=f'{pack.P}/text/google/umt5-xxl',
                )
            te = self.nets['text']
            te.model.to('cuda')
            both = [x.clone().cpu() for x in te([text, self.pipe.sample_neg_prompt], torch.device('cuda'))]
            te.model.cpu()
            torch.cuda.empty_cache()
            json.dump({'text': text}, open(f[:-3] + '.json', 'w'))
            for d in (f, f'{self.out}/ctx-{name}.pt'):
                torch.save(both, d + '.tmp')
                os.replace(d + '.tmp', d)
            log(f'instruction {name} read and kept, {time.time() - t:.0f} s')

    # ---- the voice as the model hears it (the official functions)

    def hear(self, name):
        if name not in self.voices:
            if 'reader' not in self.nets:
                self.nets['reader'] = self.mod.custom_init('cpu', self.w + '/wav2vec')
            f = f'{self.orders}/{name}'
            e = self.mod.get_embedding(self.mod.audio_prepare_single(f), *self.nets['reader'])
            assert e.shape[0] == O.voice_frames(f), (name, e.shape, O.voice_frames(f))
            self.voices[name] = f'{self.work}/{name}.pt'
            self.torch.save(e, self.voices[name])
            log(f'voice {name}: {tuple(e.shape)}')
        return self.voices[name]

    # ---- one piece

    def window(self, c, n):
        np, torch = __import__('numpy'), self.torch
        name, before = f'{c["clip"]}-w{n}', f'{c["clip"]}-w{n - 1}' if n > 1 else None
        f = f'{self.out}/windows/{name}'
        if os.path.exists(f + '.mp4') and os.path.exists(f + '.npy'):
            self.tail[name] = np.load(f + '.npy')
            return log('already there: ' + name)
        if not self.words or self.words[0] != c['instruction']:
            read = torch.load(f'{pack.P}/ctx-{c["instruction"]}.pt', weights_only=True)  # a list of two tensors
            self.words = (c['instruction'], [x.to('cuda') for x in read])
        S = self.settings
        self.k, scale = float(c['k']), float(S['audio_scale'])
        self.state.update(one_call=abs(scale - 1) < 1e-9 and abs(float(S['text_scale']) - 1) < 1e-9, calls=[])
        self.wear(c.get('parts'))
        args = types.SimpleNamespace(
            use_teacache=False,
            teacache_thresh=0.2,
            size=c['size'],
            use_apg=False,
            apg_momentum=-0.75,
            apg_norm_threshold=55,
            resume=None,
            start=c['start'] + STEP * (n - 1),
        )
        if before:
            last = self.tail[before] if before in self.tail else np.load(f'{self.out}/windows/{before}.npy')
            args.resume = (torch.from_numpy(last).float().permute(3, 0, 1, 2)[None] / 127.5 - 1).to('cuda')
        voice = self.hear(c['voice'])
        torch.cuda.reset_peak_memory_stats()
        torch.backends.cudnn.benchmark = False
        t = time.time()
        try:
            self.pipe.generate_infinitetalk(
                {'prompt': '', 'cond_video': f'{self.orders}/{c["picture"]}', 'cond_audio': {'person1': voice}},
                size_buckget=c['size'],
                motion_frame=OVERLAP,
                frame_num=WINDOW,
                shift=float(c['shift']),
                sampling_steps=int(S['steps']),
                text_guide_scale=float(S['text_scale']),
                audio_guide_scale=scale,
                n_prompt='',
                seed=int(c['seed']),
                offload_model=False,
                max_frames_num=100000,
                color_correction_strength=1.0,
                extra_args=args,
            )
        except Piece as p:
            x = O.to_frames(p.video[0])
            del p
        self.tail[name], self.raw[name] = x[-OVERLAP:].copy(), x
        r = {
            'piece': name,
            'seconds': round(time.time() - t, 1),
            'calls': self.state['calls'],
            'card_gb': round(torch.cuda.max_memory_allocated() / 2**30, 1),
        }
        self.report.append(r)
        log(f'PIECE {r}')
        self.saver.submit(self.save, name, x)

    def save(self, name, x):
        np, a, b = __import__('numpy'), f'{self.work}/{name}', f'{self.out}/windows/{name}'
        try:
            O.encode(x, a + '.mp4')
            np.save(a + '.npy', x[-OVERLAP:])
            for e in ('.npy', '.mp4'):
                shutil.copyfile(a + e, b + e + '.tmp')
                os.replace(b + e + '.tmp', b + e)
        except Exception:
            log(f'SAVE FAILED {name}\n{traceback.format_exc()}')

    def frames_of(self, name, size):
        if name in self.raw:
            return self.raw[name]
        np = __import__('numpy')
        f = f'{self.out}/windows/{name}.mp4'
        b = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', f, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
        return np.frombuffer(b, np.uint8).reshape(-1, size[1], size[0], 3)

    # ---- the pieces become a clip

    def join(self, c):
        t, size, N = time.time(), SIZES[c['size']], c['frames25']
        parts = [self.frames_of(f'{c["clip"]}-w{n}', size) for n in range(1, c['windows'] + 1)]
        x = on_canvas(crossfade(parts)[LEAD : LEAD + N])
        assert len(x) == N, (len(x), N)
        y = self.mask(x)
        a, b = f'{self.work}/{c["clip"]}', f'{self.out}/{c["clip"]}'
        O.encode(x, a + '.mp4')
        raw = ['-f', 'rawvideo', '-pix_fmt', 'gray', '-s', '1080x800', '-r', '25', '-i', '-']
        subprocess.run(
            ['ffmpeg', '-y', '-v', 'error', *raw, '-c:v', 'ffv1', a + '-m.mkv'], input=y.tobytes(), check=True
        )
        for e in ('-m.mkv', '.mp4'):  # the .mp4 comes last: when it is there, the clip is whole
            shutil.copyfile(a + e, b + e + '.tmp')
            os.replace(b + e + '.tmp', b + e)
        for n in range(1, c['windows'] + 1):
            self.raw.pop(f'{c["clip"]}-w{n}', None)
        log(f'{c["clip"]}: {c["windows"]} pieces, {N} pictures, laid together in {time.time() - t:.0f} s')

    def mask(self, f):
        """The person against the wall (BiRefNet). f: N x 800 x 1080 x 3 -> N x 800 x 1080"""
        import torch.nn.functional as F

        np, torch = __import__('numpy'), self.torch
        if 'mask' not in self.nets:
            from transformers import AutoModelForImageSegmentation as Net

            net = Net.from_pretrained(self.w + '/birefnet', trust_remote_code=True, local_files_only=True)
            self.nets['mask'] = net.eval().half()
        net, r = self.nets['mask'].to('cuda'), []
        mu, sd = (
            torch.tensor(v, device='cuda').view(1, 3, 1, 1) for v in ((0.485, 0.456, 0.406), (0.229, 0.224, 0.225))
        )
        for i in range(0, len(f), 2):
            x = torch.from_numpy(f[i : i + 2].copy()).to('cuda').permute(0, 3, 1, 2).float() / 255
            x = (F.interpolate(x, (1024, 1024), mode='bilinear', antialias=True) - mu) / sd
            y = F.interpolate(net(x.half())[-1].sigmoid().float(), f.shape[1:3], mode='bilinear')[:, 0]
            r.append((y * 255 + 0.5).clamp(0, 255).byte().cpu().numpy())
        net.cpu()
        torch.cuda.empty_cache()
        return np.concatenate(r)


class Piece(Exception):
    """A finished piece on its way out of the official code."""


def crossfade(parts):
    """The last 9 pictures of a piece and the first 9 of the next one show the same moment: one fades into the other."""
    import numpy as np

    a = parts[0]
    for f in parts[1:]:
        assert len(f) == WINDOW, len(f)
        w = (np.arange(1, OVERLAP + 1) / (OVERLAP + 1)).reshape(OVERLAP, 1, 1, 1).astype(np.float32)
        both = (a[-OVERLAP:] * (1 - w) + f[:OVERLAP] * w + 0.5).astype(np.uint8)
        a = np.concatenate([a[:-OVERLAP], both, f[OVERLAP:]])
    return a


def on_canvas(a):
    """Every size is laid on the same 1080 x 800 canvas, so that the cut-out does not have to know it."""
    import numpy as np

    n, h, w = a.shape[:3]
    k = w / 1088
    # some sizes lose a few rows at the top against 1088 x 832; they are filled with the wall
    off = round((832 * k - h) / 2 / k * 1080 / 1088)
    fill = f'pad=1080:ih+{off}:0:{off}:color=white,fillborders=top={off}:mode=smear,' if off > 0 else ''
    vf = f'scale=1080:{round(h / k * 1080 / 1088)}:flags=lanczos+accurate_rnd+full_chroma_int,{fill}crop=1080:800:0:0'
    raw = ['-f', 'rawvideo', '-pix_fmt', 'rgb24']
    b = subprocess.run(
        ['ffmpeg', '-v', 'error', *raw, '-s', f'{w}x{h}', '-r', '25', '-i', '-', '-vf', vf, *raw, '-'],
        input=a.tobytes(),
        stdout=subprocess.PIPE,
        check=True,
    ).stdout
    return np.frombuffer(b, np.uint8).reshape(n, 800, 1080, 3)


def stream_blocks(torch, pipe):
    """For cards with 24 GB: the blocks of the model stay in main memory (pinned). Two places on the card take turns: while
    one block computes, the next one is copied. Costs little time, because copying and computing happen side by side."""
    dit = pipe.model
    groups = [list(b.parameters()) + list(b.buffers()) for b in dit.blocks]
    in_blocks = {id(x) for g in groups for x in g}
    for x in list(dit.parameters()) + list(dit.buffers()):
        if id(x) not in in_blocks:
            x.data = x.data.to('cuda')
    if torch.is_tensor(getattr(dit, 'freqs', None)):
        dit.freqs = dit.freqs.to('cuda')

    def pin(g):
        for x in g:
            x.data = x.data.contiguous().pin_memory()

    with ThreadPoolExecutor(8) as ex:
        list(ex.map(pin, groups))
    cpu = [[x.data for x in g] for g in groups]
    N, side, st = len(groups), torch.cuda.Stream(), {'slots': None}
    kind = lambda g: [(x.shape, x.dtype) for x in g]
    assert all(kind(g) == kind(groups[0]) for g in groups)

    def place():
        if st['slots'] is None:
            slots = [[torch.empty_like(x, device='cuda') for x in cpu[0]] for _ in range(2)]
            st.update(slots=slots, holds=[None, None], came=[None, None], free=[None, None])

    def leave():
        torch.cuda.synchronize()
        st['slots'] = None
        torch.cuda.empty_cache()

    def bring(i):
        k = i % 2
        if st['holds'][k] == i:
            return
        with torch.cuda.stream(side):
            if st['free'][k] is not None:
                side.wait_event(st['free'][k])
            for d, c in zip(st['slots'][k], cpu[i]):
                d.copy_(c, non_blocking=True)
            st['came'][k] = side.record_event()
        st['holds'][k] = i

    def before(m, a, k=None):
        i = m._i
        bring(i)
        torch.cuda.current_stream().wait_event(st['came'][i % 2])
        for x, d in zip(groups[i], st['slots'][i % 2]):
            x.data = d
        bring((i + 1) % N)

    def after(m, a, o):
        i = m._i
        st['free'][i % 2] = torch.cuda.current_stream().record_event()
        for x, c in zip(groups[i], cpu[i]):
            x.data = c

    for i, b in enumerate(dit.blocks):
        b._i = i
        b.register_forward_pre_hook(before)
        b.register_forward_hook(after)
    dit.to = lambda *a, **k: dit
    dit.cpu = lambda: dit
    encode, visual = pipe.vae.encode, pipe.clip.visual
    pipe.vae.encode = lambda *a, **k: (leave(), encode(*a, **k))[1]
    pipe.clip.visual = lambda *a, **k: (visual(*a, **k), pipe.clip.model.cpu(), torch.cuda.empty_cache())[0]

    def decode(zs):
        """The official decoder, four pictures at a time; the finished pictures are collected in main memory."""
        leave()
        v, r = pipe.vae, []
        m = v.model
        for u in zs:
            m.clear_cache()
            z = u.unsqueeze(0).float()
            z = z / v.scale[1].view(1, 16, 1, 1, 1) + v.scale[0].view(1, 16, 1, 1, 1)
            x, o = m.conv2(z), []
            for i in range(x.shape[2]):
                m._conv_idx = [0]
                o.append(m.decoder(x[:, :, i : i + 1], feat_cache=m._feat_map, feat_idx=m._conv_idx).float().cpu())
            m.clear_cache()
            r.append(torch.cat(o, 2).clamp_(-1, 1).squeeze(0))
        torch.cuda.empty_cache()
        return r

    pipe.clip.model.cpu()
    pipe.vae.decode = decode
    log('the model is streamed: %d blocks of %.2f GB' % (N, sum(x.numel() * x.element_size() for x in cpu[0]) / 1e9))
    return place


# ---- the three commands


def write_pack():
    if os.path.exists(pack.P + '/meta.json'):
        return log(f'the pack is there already: {pack.P}')
    os.makedirs(MODELS, exist_ok=True)
    m = O.machine(SCRATCH)
    room = round(shutil.disk_usage(MODELS).free / 2**30)
    log(f'this machine: {m}')
    if m['memory_gb'] < 100:
        sys.exit(f'the official loader needs about 120 GB of main memory, this machine has {m["memory_gb"]}')
    if m['room_gb'] < 160:
        sys.exit(f'{SCRATCH} needs 160 GB free, there are {m["room_gb"]}: name a bigger disk with SCRATCH=')
    if room < 60:
        sys.exit(f'{MODELS} needs 60 GB free, there are {room}: name a bigger disk with MODELS=')
    M, meta, t = Maker(None, None, from_pack=False), {}, time.time()
    sd = {k: v.detach().cpu() for k, v in M.pipe.model.state_dict().items()}
    dit = pack.write_dit(sd, M.work + '/tmp', meta, log)
    pack.put(M.work + '/repo.tar.gz', 'repo.tar.gz', meta)
    for n in O.WAN_KEEP:
        pack.put(f'{M.wan}/{n}', 'wan/' + n, meta)
    for n in (O.TEXT_MODEL, *O.TEXT_SMALL):
        pack.put(f'{M.wan}/{n}', 'text/' + n, meta)
    for d in ('wav2vec', 'birefnet'):
        for n in os.listdir(f'{M.w}/{d}'):
            if os.path.isfile(f'{M.w}/{d}/{n}'):
                pack.put(f'{M.w}/{d}/{n}', f'{d}/{n}', meta)
    O.check_pack(meta, pack.P)
    made = time.strftime('%F %TZ', time.gmtime())
    json.dump(
        {'files': meta, 'dit': dit, 'made': made, 'sources': O.SOURCES}, open(pack.P + '/meta.tmp', 'w'), indent=1
    )
    os.replace(pack.P + '/meta.tmp', pack.P + '/meta.json')
    size = sum(x['bytes'] for x in meta.values()) / 1e9
    log(f'PACK DONE: {len(meta)} files, {size:.1f} GB in {time.time() - t:.0f} s. {M.w} may be deleted now')


def make(orders, clips):
    orders, clips = os.path.abspath(orders), os.path.abspath(clips)
    J = read_orders(orders)
    os.makedirs(clips, exist_ok=True)
    todo = [c for c in J['clips'] if not os.path.exists(f'{clips}/{c["clip"]}.mp4')]
    log(f'{len(J["clips"])} clips are ordered, {len(todo)} are to be made')
    result = {c['clip']: 'made' for c in J['clips'] if c not in todo}
    if todo:
        M = Maker(orders, clips)
        M.settings, unread = J['settings'], {}
        for n in dict.fromkeys(
            c['instruction'] for c in todo
        ):  # before the first piece: a text that cannot be read stops only its clips
            try:
                M.read_instruction(n, J['instructions'][n])
            except Exception as e:
                unread[n] = repr(e)[:300]
                log(f'FAILED instruction {n}\n{traceback.format_exc()}')
        log('READY')
        end = float(os.environ.get('DEADLINE') or 9e12)
        first = float(os.environ.get('PIECE_S') or (240 if M.small else 90))
        result.update(moments.run(todo, M.window, M.join, log, M.torch.cuda.empty_cache, unread, end, first))
        M.saver.shutdown(wait=True)
        json.dump({'clips': result, 'pieces': M.report}, open(clips + '/done.json', 'w'), indent=1)
    bad = {k: v for k, v in result.items() if v != 'made'}
    log(
        f'ALL DONE: {len(result) - len(bad)} clips are made'
        + (f'; NOT MADE: {json.dumps(bad, indent=1)}' if bad else '')
    )
    return bool(bad)


if __name__ == '__main__':
    a = sys.argv[1:]
    if a[:1] == ['check'] and len(a) == 2:
        J = read_orders(os.path.abspath(a[1]))
        print(f'the orders are right: {len(J["clips"])} clips, {sum(c["windows"] for c in J["clips"])} pieces')
        sys.exit(0)
    if a != ['pack'] and not (a[:1] == ['make'] and len(a) == 3):
        sys.exit(__doc__)
    for program in ('ffmpeg', 'nvidia-smi'):
        if not shutil.which(program):
            why = 'no graphics card can be used here' if program == 'nvidia-smi' else 'apt-get install ffmpeg'
            sys.exit(f'{program} is not installed: {why}')
    code = 1
    try:
        code = write_pack() if a == ['pack'] else make(*a[1:])
    except SystemExit as e:
        log(e.code if isinstance(e.code, str) else 'stopped')
    except BaseException:
        traceback.print_exc()
    # leave at once: a thread that still waits for something must not keep a paid machine busy
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(int(bool(code)))
