"""sync.py: how well do these lips belong to this sound? The measuring, used by lipjudge.py, setlate.py and lipclose.py.

FOUR NETWORKS, all on the processor, nothing leaves this computer (lips/setup.sh makes them):
  SyncNet, picture side and sound side     learned from real television which mouth belongs to which sound. Chung and
        Zisserman, "Out of time: automated lip sync in the wild", 2016; github.com/joonson/syncnet_python (MIT)
  S3FD face detector                       the crop that SyncNet expects was made with it; same page as SyncNet
  wav2vec2-lv-60-espeak-cv-ft              hears speech sounds in many languages: Facebook, Apache-2.0
  Face Landmarker                          478 points on a face: MediaPipe, Google, Apache-2.0
The crop, the features and the numbers are those of syncnet_python, written again with numpy: for the example of its
authors this file gives offset 3, distance 5.352, confidence 10.05 (their page: 3, 5.353, 10.021).

WHAT IS DIFFERENT FROM THE PAPERS. Only pictures during speech are counted: silence says nothing about lips and made
short sentences look bad. Time is measured in steps of 20 ms, not of whole pictures.
measure() takes about 8 seconds a clip and up to 0.8 GB of memory; it is kept in FAST/lips/cache.
"""

import ctypes
import gc
import hashlib
import json
import math
import os
import subprocess
import sys

# threads that wait without turning in circles: ten times faster on a busy machine
for _k, _v in (
    ('OMP_NUM_THREADS', '2'),
    ('OMP_WAIT_POLICY', 'PASSIVE'),
    ('KMP_BLOCKTIME', '0'),
    ('MALLOC_ARENA_MAX', '2'),
    ('GLOG_minloglevel', '3'),
    ('TF_CPP_MIN_LOG_LEVEL', '3'),
):
    os.environ.setdefault(_k, _v)

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import common as C  # noqa: E402

import cv2  # noqa: E402
import numpy as np  # noqa: E402

STORE = os.path.join(C.where.FAST, 'lips')
KEEP = STORE + '/cache'
FPS, SR = 25, 16000
SHIFT = 15  # the papers look 15 pictures to each side
MORE = 0.4  # so many seconds of sound more on both sides of a clip
THREADS = int(os.environ['OMP_NUM_THREADS'])
cv2.setNumThreads(1)

# ---- the networks

_nets = {}


def drop(*names):
    """Gives a network's memory back at once."""
    for n in names:
        _nets.pop(n, None)
    gc.collect()
    try:
        ctypes.CDLL('libc.so.6').malloc_trim(0)
    except (OSError, AttributeError):
        pass  # not Linux


def net(name):
    if name not in _nets:
        import onnxruntime as ort

        o = ort.SessionOptions()
        o.intra_op_num_threads, o.inter_op_num_threads = THREADS, 1
        o.enable_cpu_mem_arena = o.enable_mem_pattern = False
        o.log_severity_level = 3
        o.add_session_config_entry('session.use_device_allocator_for_initializers', '1')
        o.add_session_config_entry('session.intra_op.allow_spinning', '0')
        s = ort.InferenceSession(C.model(name + '.onnx'), o, providers=['CPUExecutionProvider'])
        k = s.get_inputs()[0].name
        _nets[name] = lambda x: s.run(None, {k: x})
    return _nets[name]


def overlap(a, b):
    """Two boxes: the common part of what both cover, 0 .. 1."""
    i = max(0, min(a[2], b[2]) - max(a[0], b[0])) * max(0, min(a[3], b[3]) - max(a[1], b[1]))
    return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i + 1e-9)


def faces(img, long=320):
    """img: H x W x 3, BGR -> boxes [x0, y0, x1, y1, how sure], best first, no face twice."""
    h, w = img.shape[:2]
    k = min(1.0, long / max(h, w))
    s = cv2.resize(img, (round(w * k), round(h * k)), interpolation=cv2.INTER_AREA).astype(np.float32)
    s = s - np.float32([104, 117, 123])
    r = net('face')(s[..., ::-1].transpose(2, 0, 1)[None].copy())
    H, W = s.shape[:2]
    found = []
    for i in range(6):  # six sizes of faces
        c, box = r[2 * i][0], r[2 * i + 1][0]
        c = np.stack([c[:-1].max(0), c[-1]])
        p = 1 / (1 + np.exp(c[0] - c[1]))
        step, m = 4 * 2**i, 16 * 2**i
        for y, x in zip(*np.where(p > 0.5)):
            v = box[:, y, x]
            a, b = (x + 0.5) * step + v[0] * 0.1 * m, (y + 0.5) * step + v[1] * 0.1 * m
            u, z = m * math.exp(v[2] * 0.2) / 2, m * math.exp(v[3] * 0.2) / 2
            found.append([(a - u) / W * w, (b - z) / H * h, (a + u) / W * w, (b + z) / H * h, p[y, x]])
    keep = []
    for x in sorted(found, key=lambda q: -q[4]):
        if all(overlap(x, y) < 0.1 for y in keep):
            keep.append(x)
    return [np.float64(x) for x in keep]


def see(c):
    """The pictures as SyncNet sees them, five at a time. c: T x 224 x 224 x 3 -> (T - 4) x 1024"""
    x, n = c.astype(np.float32).transpose(3, 0, 1, 2), len(c) - 4
    five = lambda j: x[:, j : j + 5].reshape(15, 224, 224)
    return np.concatenate(
        [net('lips')(np.stack([five(j) for j in range(i, min(i + 6, n))]))[0] for i in range(0, n, 6)]
    )


def mfcc(a):
    """The same numbers as python_speech_features.mfcc(a, 16000), which SyncNet was trained with."""
    a = a.astype(np.float64)
    a = np.append(a[0], a[1:] - 0.97 * a[:-1])
    n = 1 + max(0, math.ceil((len(a) - 400) / 160))
    a = np.append(a, np.zeros(max(0, (n - 1) * 160 + 400 - len(a))))
    P = np.abs(np.fft.rfft(a[np.arange(400)[None] + 160 * np.arange(n)[:, None]], 512)) ** 2 / 512
    E, eps = P.sum(1), np.finfo(float).eps
    b = np.floor(513 * 700 * (10 ** (np.linspace(0, 2595 * np.log10(1 + 8000 / 700), 28) / 2595) - 1) / 16000)
    K = np.zeros((26, 257))
    for j in range(26):
        for i in range(int(b[j]), int(b[j + 1])):
            K[j, i] = (i - b[j]) / (b[j + 1] - b[j])
        for i in range(int(b[j + 1]), int(b[j + 2])):
            K[j, i] = (b[j + 2] - i) / (b[j + 2] - b[j + 1])
    L = P @ K.T
    L, q = np.log(np.where(L == 0, eps, L)), np.arange(13)
    D = np.cos(np.pi * q[:, None] * (2 * np.arange(26)[None] + 1) / 52) * np.sqrt(2 / 26)
    D[0] /= np.sqrt(2)
    M = L @ D.T * (1 + 11 * np.sin(np.pi * q / 22))
    M[:, 0] = np.log(np.where(E == 0, eps, E))
    return M


def ears(a, step=1):
    """The sound as SyncNet hears it: 0.2 s at a time, every step x 10 ms -> N x 1024"""
    m = mfcc(a).T.astype(np.float32)
    x = np.stack([m[:, i : i + 20] for i in range(0, m.shape[1] - 19, step)])[:, None]
    return np.concatenate([net('sound')(x[i : i + 32])[0] for i in range(0, len(x), 32)])


def phones(a):
    """Which speech sounds are heard when -> [sound, second, how sure]"""
    with open(C.model('phones.json'), encoding='utf-8') as f:
        names = {i: k for k, i in json.load(f).items()}
    x = a.astype(np.float32)
    x = (x - x.mean()) / (x.std() + 1e-7)
    r = net('phones')(x[None])[0][0]
    r = np.exp(r - r.max(1, keepdims=True))
    r /= r.sum(1, keepdims=True)
    k, out = r.argmax(1), []
    for i, q in enumerate(k):
        if q < 4:  # no sound, or a sign that is none
            continue
        if i and k[i - 1] == q:
            out[-1][2:] = [max(out[-1][2], float(r[i, q])), i]
        else:
            out.append([names[q], i, float(r[i, q]), i])
    return [[p, round((i + j + 1) / 2 * 0.02, 3), round(c, 2)] for p, i, c, j in out]


# ---- pictures and sound


def ask(path, what):
    return subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', *what, path])


def probe(path):
    """Width and height as they are seen: a phone writes a tall video as a turned wide one."""
    s = json.loads(ask(path, ['stream=width,height:stream_side_data=rotation', '-of', 'json']))['streams'][0]
    turned = next((x['rotation'] for x in s.get('side_data_list', []) if 'rotation' in x), 0)
    w, h = s['width'], s['height']
    return (h, w) if abs(turned) % 180 == 90 else (w, h)


def length(video, seconds=None):
    """Pictures at 25 a second."""
    if seconds:
        return round(seconds * FPS)
    return round(float(ask(video, ['stream=duration', '-of', 'csv=p=0']).decode().split(',')[0]) * FPS)


def frames(path, start=0.0, seconds=None, long=1280, crop=None):
    """-> T x H x W x 3, BGR, 25 pictures a second. crop: x, y, width, height: only this part"""
    w, h = crop[2:] if crop else probe(path)
    k = min(1, long / max(w, h))
    W, H = (round(w * k / 2) * 2, round(h * k / 2) * 2) if k < 1 else (w, h)
    vf = f'fps={FPS}'
    vf += f',crop={crop[2]}:{crop[3]}:{crop[0]}:{crop[1]}' if crop else ''
    vf += f',scale={W}:{H}:flags=area' if (W, H) != (w, h) else ''
    at = ['-ss', f'{start:.4f}'] if start else []
    till = ['-t', f'{seconds:.4f}'] if seconds else []
    a = ['ffmpeg', '-v', 'error', '-threads', '2', *at, '-i', path, *till, '-vf', vf]
    b = subprocess.check_output([*a, '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-'])
    return np.frombuffer(b, np.uint8).reshape(-1, H, W, 3)


_sound = {}


def sound(path):
    """The whole sound, 16 kHz, on the clock of the pictures."""
    if path not in _sound:
        _sound.clear()
        af = f'aresample={SR}:async=1:first_pts=0'
        a = ['ffmpeg', '-v', 'error', '-i', path, '-vn', '-af', af, '-ac', '1', '-f', 's16le', '-']
        _sound[path] = np.frombuffer(subprocess.check_output(a), np.int16)
    return _sound[path]


def sound_under(path, at, n):
    """The sound under n pictures from second "at" on, with 0.4 s more on both sides."""
    A, i, m = sound(path), round(at * SR), round(MORE * SR)
    before = min(i, m)
    a = A[i - before : i + n * 640 + m]
    front, back = np.zeros(m - before, np.int16), np.zeros(max(0, n * 640 + m + before - len(a)), np.int16)
    return np.concatenate([front, a, back])


def same_clock(film, voice):
    """Does the voice track lie under the sound of the film? -> (ms beside it, how alike: 1 = the same). Both are laid over
    each other in the band of speech, for the whole film."""
    a, b = (sound(p).astype(np.float32).copy() for p in (film, voice))
    n = min(len(a), len(b))
    N = 1 << (2 * n - 1).bit_length()
    hz = np.fft.rfftfreq(N, 1 / SR)
    A, B = (np.fft.rfft(x[:n], N) * ((hz > 300) & (hz < 3400)) for x in (a, b))
    c, w = np.fft.irfft(A * np.conj(B), N), SR // 2
    c = np.concatenate([c[-w:], c[: w + 1]])
    k = int(np.argmax(c)) - w
    return 1000 * k / SR, float(c.max() / (np.sqrt((np.abs(A) ** 2).sum() * (np.abs(B) ** 2).sum()) + 1e-9) * N / 2)


def boxes(f, every=24, place=None, long=320, moves=None):
    """The face in every picture: middle x, middle y, half size. It is looked for in every 24th picture (the presenter
    sits still), between them a straight line, smoothed as in syncnet_python.
    place: x0, y0, x1, y1 in which the middle of the face must lie
    moves: (first, last) so many pictures at the beginning and at the end in which the presenter comes up or goes down: there
    every picture is looked at. Without it the crop stands beside the mouth for the whole first second."""
    at, found, last = [], [], None
    first, end = (min(len(f), moves[0]), max(0, len(f) - moves[1])) if moves else (0, len(f))
    for i in sorted({*range(0, len(f), every), len(f) - 1, *range(first), *range(end, len(f))}):
        q = [b for b in faces(f[i], long) if b[4] > 0.6]
        if place:
            q = [b for b in q if place[0] < (b[0] + b[2]) / 2 < place[2] and place[1] < (b[1] + b[3]) / 2 < place[3]]
        if last is not None:
            q = [b for b in q if overlap(b, last) > (0.05 if i < first or i >= end else 0.2)]
        if not q:
            continue
        size = lambda b: (b[2] - b[0]) * (b[3] - b[1])
        last = max(q, key=size if last is None else lambda b: overlap(b, last))
        at.append(i)
        found.append(last[:4])
    if not at or len(at) < 2 and len(f) > 1:
        return None
    B = np.float64(found)
    b = np.stack([np.interp(np.arange(len(f)), at, B[:, j]) for j in range(4)], 1)
    s = np.maximum(b[:, 3] - b[:, 1], b[:, 2] - b[:, 0]) / 2
    x, y = (b[:, 0] + b[:, 2]) / 2, (b[:, 1] + b[:, 3]) / 2
    calm = lambda v: np.array([np.median(np.pad(v, 6, 'edge')[i : i + 13]) for i in range(len(v))])
    return np.stack([calm(x), calm(y), calm(s)], 1)


def cut(img, x, y, up, down, side, size):
    """A piece around a point, grey where the picture ends."""
    q = int(max(up, down, side)) + 2
    p = cv2.copyMakeBorder(img, q, q, q, q, cv2.BORDER_CONSTANT, value=(110, 110, 110))
    y, x = y + q, x + q
    c = p[int(y - up) : int(y + down), int(x - side) : int(x + side)]
    return cv2.resize(c, size, interpolation=cv2.INTER_AREA if c.shape[0] > size[1] else cv2.INTER_LINEAR)


def crops(f, b):
    """What SyncNet expects: from the top of the face to below the chin."""
    return np.stack([cut(f[i], x, y, s, s * 1.8, s * 1.4, (224, 224)) for i, (x, y, s) in enumerate(b)])


INNER = [(13, 14), (82, 87), (312, 317)]  # three pairs of points on the inner edges of the lips
_face = []


def face_points(img, x, y, s):
    """The 478 points of the face in the box x, y, s -> on the whole picture, and the opening of the mouth (in parts of the
    distance of the eyes), and the picture and points of the piece that was looked at. None when there is no face."""
    if not _face:
        _face.append(C.Face())
    h = s * 1.7
    g = cut(img, x, y, h, h, h, (512, 512))[..., ::-1]
    r = _face[0].look(g).face_landmarks
    if not r:
        return None
    q = np.float32([[p.x, p.y, p.z] for p in r[0]]) * 512
    d = lambda u, v: float(np.linalg.norm(q[u] - q[v]))
    whole = np.float32([[p.x * 2 * h + x - h, p.y * 2 * h + y - h] for p in r[0]])
    return whole, float(np.mean([d(*k) for k in INNER]) / d(*C.EYES)), g, q


def mouths(f, b):
    """Every picture by itself, without smoothing: opening, width, distance of the eyes in px, opening of the eyes; and a
    small picture of every mouth."""
    R = np.full((len(f), 4), np.nan, np.float32)
    small = np.zeros((len(f), 48, 64, 3), np.uint8)
    for i, (x, y, s) in enumerate(b):
        r = face_points(f[i], x, y, s)
        if not r:
            continue
        _, o, g, q = r
        d = lambda u, v: float(np.linalg.norm(q[u] - q[v]))
        e = d(*C.EYES)
        R[i] = o, d(61, 291) / e, e, (d(159, 145) + d(386, 374)) / 2 / e
        cx, cy = (q[61, :2] + q[291, :2]) / 2
        small[i] = cut(g, cx, cy, e * 0.42, e * 0.42, e * 0.56, (64, 48))
    return R, small


# ---- everything that takes time, kept in the cache

MADE = 4  # goes up when the measuring changes, so that old results are not used again


def name(video, voice, at=0.0, seconds=None, place=None, long=320, crop=None, moves=None):
    k = [MADE, at, seconds, place, long, crop, *([moves] if moves else [])]
    for p in (video, voice):
        s = os.stat(p)
        k += [os.path.realpath(p), s.st_size, s.st_mtime_ns]
    return f'{KEEP}/{hashlib.sha1(json.dumps(k).encode()).hexdigest()[:16]}'


def hear(o, voice, at, n):
    """The speech sounds. Done before the pictures, so that the biggest network is gone when the pictures come."""
    f = f'{o}-{n}.json'
    if not os.path.exists(f):
        os.makedirs(KEEP, exist_ok=True)
        C.write_json(f, phones(sound_under(voice, at, n)))
    return C.read_json(f)


def measure(video, voice, at=0.0, seconds=None, place=None, long=320, crop=None, moves=None):
    """-> v: the pictures as SyncNet sees them; a, a4: the sound as it hears it, every 20 and every 40 ms; box: the face;
    m: the mouths; say, when, sure: the speech sounds; loud: dB, every 10 ms. None when there is no face."""
    o = name(video, voice, at, seconds, place, long, crop, moves)
    if os.path.exists(o + '.npz'):
        return dict(np.load(o + '.npz'))
    C.need('ffmpeg', 'ffprobe')
    n = length(video, seconds)
    h = hear(o, voice, at, n)
    drop('phones')
    f = frames(video, at, seconds, crop=crop)[:n]
    b = boxes(f, place=place, long=long, moves=moves)
    drop('face')
    if b is None:
        return None
    n, m = len(f), round(MORE * SR)
    a = sound_under(voice, at, n)
    c = crops(f, b)
    M, _ = mouths(f, b)
    del f
    drop()
    k = len(a) // 160
    loud = 20 * np.log10(np.sqrt((a[: k * 160].astype(np.float32).reshape(k, 160) ** 2).mean(1)) + 1)
    r = dict(
        v=see(c),
        a=ears(a, 2),
        a4=ears(a[m : m + n * 640], 4),
        box=b,
        m=M,
        say=np.array([p for p, _, _ in h]),
        when=np.float32([t - MORE for _, t, _ in h]),
        sure=np.float32([s for _, _, s in h]),
        loud=np.float32(loud),
    )
    np.savez(o + '.tmp.npz', **r)
    os.replace(o + '.tmp.npz', o + '.npz')
    drop()
    return r


# ---- from the measured to the numbers

CLOSED = {'m', 'b', 'p', 'mʲ', 'bʲ', 'pʲ', 'pː', 'bː', 'bʰ', 'pʰ', 'ph', 'mː'}  # the lips must touch
NEAR = 0.08


def classic(M):
    """The numbers of the papers: offset in pictures, confidence (LSE-C), distance (LSE-D)."""
    v, a = M['v'], M['a4']
    n = min(len(v), len(a))
    p = np.pad(a[:n], ((SHIFT, SHIFT), (0, 0)))
    m = np.array([np.linalg.norm(v[:n] - p[j : j + n] + 1e-6, axis=1).mean() for j in range(2 * SHIFT + 1)])
    k = int(m.argmin())
    return SHIFT - k, float(np.median(m) - m[k]), float(m[k])


def curve(M):
    """How far every group of five pictures is from the sound that lies d x 20 ms later, d = -20 .. 20 (+: lips first)."""
    k = round(MORE * 50) + 2 * np.arange(len(M['v']))
    at = lambda d: M['a'][np.clip(k + d, 0, len(M['a']) - 1)]
    return np.array([np.linalg.norm(M['v'] - at(d) + 1e-6, axis=1) for d in range(-20, 21)])


def best(c):
    """The lowest place of such a curve in ms, finer than its steps."""
    i, p = int(c.argmin()), 0
    if 0 < i < len(c) - 1:
        p = (c[i - 1] - c[i + 1]) / (2 * (c[i - 1] - 2 * c[i] + c[i + 1]) + 1e-9)
    return float((i - 20 + np.clip(p, -1, 1)) * 20)


def talking(M, own):
    """For every group of five pictures: is there speech in the 0.2 s of sound that belong to it?"""
    e = M['loud']
    on = (e > np.percentile(e[40:-40], 95) - 22).astype(float)
    at = 40 + 4 * np.arange(len(M['v'])) + round(own / 10)
    return np.array([on[max(0, k) : k + 20].mean() if k < len(on) else 0 for k in at]) >= 0.6


def fit(M):
    """Where somebody speaks -> best place in ms (+: the lips come first), confidence, distance, groups counted"""
    c = curve(M)
    own = best(c.mean(1))
    for _ in range(2):
        w = talking(M, own)
        x = c[:, w].mean(1) if w.sum() >= 8 else c.mean(1)
        own = best(x)
    return own, float(np.median(x) - x.min()), float(x.min()), int(w.sum())


def events(M, kind, sure=0.35):
    return [(str(p), float(t)) for p, t, s in zip(M['say'], M['when'], M['sure']) if str(p) in kind and s >= sure]


def near(M, t, lead):
    """The pictures within 80 ms of a sound at second t, when the lips come "lead" ms early -> numbers, openings"""
    T = (np.arange(len(M['m'])) + 0.5) / FPS
    i = np.where(np.abs(T - (t - lead / 1000)) <= NEAR + 1e-6)[0]
    i = i[np.isfinite(M['m'][i, 0])]
    return i, M['m'][i, 0]


def works_clips(W):
    """The clips of a work folder -> [(id, clip, voice)]"""
    d, W = W.rstrip('/') + '/clips', W.rstrip('/')
    names = sorted(f[:-4] for f in os.listdir(d) if f.endswith('.mp4')) if os.path.isdir(d) else []
    return [(n, f'{d}/{n}.mp4', f'{W}/voice/{n}.wav') for n in names]
