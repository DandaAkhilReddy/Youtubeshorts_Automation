"""common.py: what the presenter's tools share: the character, the models on this computer, sound, pictures, face points.

Not called by hand, except:  python3 common.py models     downloads the small models that run on this computer (once, 45 MB):
      face_landmarker.task   478 points on a face: MediaPipe Face Landmarker, Google, Apache-2.0
      modnet.onnx            cuts a person out of a photograph: MODNet, github.com/ZHKKKe/MODNet, Apache-2.0, as ONNX by Xenova
They go to WORK/models, or to $PRESENTER_MODELS. The bigger ones for judging lips are made by lips/setup.sh.
"""

import atexit
import hashlib
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import urllib.request
import wave

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'tools'))
import where  # noqa: E402

# Every tool of this folder imports this file BEFORE cv2 and numpy: without them it is started again with the right Python.
for _p in ('numpy', 'cv2'):
    if importlib.util.find_spec(_p) is None and hasattr(sys.modules['__main__'], '__file__'):
        where.again(_p)

MODELS = os.environ.get('PRESENTER_MODELS') or os.path.join(where.WORK, 'models')
FROM = {
    'face_landmarker.task': (
        'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
        '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',
    ),
    'modnet.onnx': (
        'https://huggingface.co/Xenova/modnet/resolve/main/onnx/model.onnx',
        '07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9',
    ),
}


def stop(why):
    sys.exit('NOT DONE: ' + why)


def need(*programs):
    for p in programs:
        if not shutil.which(p):
            stop(f'{p} is not installed: apt-get install ffmpeg, or brew install ffmpeg')


def model(name):
    """The place of a model; says how to get it when it is missing."""
    p = os.path.join(MODELS, name)
    if not os.path.exists(p):
        how = 'python3 news/presenter/common.py models' if name in FROM else 'bash news/presenter/lips/setup.sh'
        stop(f'the model {name} is not here yet. Once: {how}')
    return p


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for block in iter(lambda: f.read(1 << 22), b''):
            h.update(block)
    return h.hexdigest()


def models():
    os.makedirs(MODELS, exist_ok=True)
    for name, (url, digest) in FROM.items():
        p = os.path.join(MODELS, name)
        if not os.path.exists(p) or sha256(p) != digest:
            print('downloading', name, 'from', url.split('/')[2], flush=True)
            with urllib.request.urlopen(url, timeout=120) as r, open(p + '.part', 'wb') as f:
                shutil.copyfileobj(r, f)
            if sha256(p + '.part') != digest:
                os.remove(p + '.part')
                stop(f'{name} is not the file that was expected: the address gives another one now ({url})')
            os.replace(p + '.part', p)
        print(name, 'is here')


# How much later a clip is shown when nobody has measured it yet, in pictures of the clip (1/25 s). In the model's clips the
# lips come about 78 ms before the sound. The film shows 25 pictures of a clip in 30 of its own, so a picture is 17 ms old
# on average when it is seen: 60 ms are left, 1.5 pictures. lips/setlate.py measures it for every clip ("late" in job.json).
LATE = -1.5


# ---- files


def read_json(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def write_json(path, data):
    """Whole or not at all."""
    with open(path + '.tmp', 'w', encoding='utf-8') as f:
        json.dump(data, f, indent=1, ensure_ascii=False)
    os.replace(path + '.tmp', path)


# ---- the character: WORK/presenter/<name>/character.json on top of character.example.json


def character():
    c = read_json(HERE + '/character.example.json')
    own = where.PRESENTER + '/character.json'
    for k, v in (read_json(own) if os.path.exists(own) else {}).items():
        c[k] = {**c[k], **v} if isinstance(v, dict) and isinstance(c.get(k), dict) and k != 'instructions' else v
    return c


def outfit_folder(outfit=None):
    """Where the portrait of these clothes lies. Without an outfit: the portrait that the character began with."""
    return where.PRESENTER + (f'/outfits/{outfit}' if outfit else '')


def line_folder(name, outfit=None):
    """A finished sentence: <lang>/<name>. The folder without an outfit holds its voice and words for all of them."""
    return f'{outfit_folder(outfit)}/lines/{name}'


# ---- sound: numbers between -1 and 1, one channel


def read_wav(path, rate=None):
    """-> samples. rate: stop when the file has another one"""
    import numpy as np

    with wave.open(path, 'rb') as w:
        channels, width, r = w.getnchannels(), w.getsampwidth(), w.getframerate()
        data = w.readframes(w.getnframes())
    if width != 2 or (rate and r != rate):
        stop(f'{path} must be 16 bit{f", {rate} samples a second" if rate else ""}; it is {8 * width} bit, {r}')
    return np.frombuffer(data, '<i2').reshape(-1, channels)[:, 0] / 32768.0


def write_wav(path, x, rate):
    import numpy as np

    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes((np.clip(x, -1, 1) * 32767).round().astype('<i2').tobytes())


def any_sound(path, rate=48000):
    """The sound of any file, also of a video."""
    import numpy as np

    need('ffmpeg')
    b = subprocess.check_output(
        ['ffmpeg', '-v', 'error', '-i', path, '-vn', '-f', 'f64le', '-ac', '1', '-ar', str(rate), '-']
    )
    return np.frombuffer(b, np.float64)


def alike(a, b):
    """1: the same sound, 0: nothing in common."""
    import numpy as np

    n = min(len(a), len(b))
    a, b = a[:n], b[:n]
    return float((a * b).sum() / (np.sqrt((a**2).sum() * (b**2).sum()) + 1e-9))


# ---- points on a face

EYES = (468, 473)  # the middle of each pupil: their distance is the measure for everything else
UPPER_LIP = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308]  # the inner edge, from corner to corner
LOWER_LIP = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308]


class Face:
    """The 478 points of MediaPipe. video: the pictures follow each other (steadier), else each one is seen for itself."""

    def __init__(self, video=False, **more):
        os.environ.setdefault('GLOG_minloglevel', '3')
        os.environ.setdefault('TF_CPP_MIN_LOG_LEVEL', '3')
        import mediapipe as mp
        from mediapipe.tasks.python import BaseOptions, vision

        self.mp, self.video = mp, video
        mode = vision.RunningMode.VIDEO if video else vision.RunningMode.IMAGE
        base = BaseOptions(model_asset_path=model('face_landmarker.task'))
        options = vision.FaceLandmarkerOptions(base_options=base, running_mode=mode, **more)
        self.net = vision.FaceLandmarker.create_from_options(options)
        atexit.register(self.net.close)  # else it complains at the end of the program

    def look(self, rgb, ms=0):
        """The raw answer for one picture (H x W x 3, RGB). ms: when it comes, for a video."""
        im = self.mp.Image(image_format=self.mp.ImageFormat.SRGB, data=rgb.copy(order='C'))
        return self.net.detect_for_video(im, ms) if self.video else self.net.detect(im)

    def points(self, rgb, ms=0):
        """-> 478 x 2 in px, or None when there is no face"""
        import numpy as np

        r = self.look(rgb, ms).face_landmarks
        h, w = rgb.shape[:2]
        return np.float32([[p.x * w, p.y * h] for p in r[0]]) if r else None


def over_grey(rgba, rows=900):
    """A cut-out picture (as OpenCV reads it, BGRA) on a plain ground, RGB, without the chest: for the face points."""
    import numpy as np

    a = rgba[..., 3:].astype(np.float32) / 255
    return (rgba[..., 2::-1] * a + np.float32([120, 160, 150]) * (1 - a)).astype(np.uint8)[:rows]


def cut_pictures(folder):
    return sorted(f for f in os.listdir(folder) if f.startswith('f-') and f.endswith('.webp'))


def write_webp(path, rgba):
    import cv2

    with open(path + '.new', 'wb') as f:
        f.write(cv2.imencode('.webp', rgba, [cv2.IMWRITE_WEBP_QUALITY, 93])[1].tobytes())
    os.replace(path + '.new', path)


if __name__ == '__main__':
    models() if sys.argv[1:] == ['models'] else sys.exit(__doc__)
