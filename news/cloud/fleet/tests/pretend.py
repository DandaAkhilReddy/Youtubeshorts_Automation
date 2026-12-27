"""pretend.py: folders of orders and a stand-in for the programs of the graphics card, for the tests of the fleet. No model."""

import hashlib
import json
import os
import shutil
import sys
import wave

HERE = os.path.dirname(os.path.abspath(__file__))
REAL = os.path.normpath(HERE + '/../../../presenter/gpu')

# Everything around the model is real (the orders, the loop of moments.py); a "piece" is a small text file.
RENDER = '''
import json, os, sys, time, types
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
log = lambda m: print(m, flush=True)
if sys.argv[1:2] == ['check']:
    json.load(open(sys.argv[2] + '/tasks.json')); sys.exit(0)
class Maker:
    small = False
    def __init__(self, orders, out):
        self.orders, self.out, self.saver = orders, out, ThreadPoolExecutor(1)
        self.torch = types.SimpleNamespace(cuda=types.SimpleNamespace(empty_cache=lambda: None))
        assert os.path.exists(os.environ['MODELS'] + '/pack/meta.json'), 'no models'
    def read_instruction(self, name, text): open(f'{self.out}/ctx-{name}.pt', 'w').write(text)
    def window(self, c, n):
        f = f'{self.out}/windows/{c["clip"]}-w{n}'
        if os.path.exists(f + '.mp4'): return log('already there: ' + f)
        voice = open(f'{self.orders}/{c["voice"]}', 'rb').read()
        assert b'BREAK' not in voice, 'the model broke'
        assert n == 1 or os.path.exists(f'{self.out}/windows/{c["clip"]}-w{n - 1}.npy')
        time.sleep(float(os.environ.get('PRETEND_S', 0)))
        for e in ('.npy', '.mp4'): open(f + e, 'w').write(f'{n}:{len(voice)}')
        log(f'PIECE {c["clip"]}-w{n}')
    def join(self, c):
        x = '|'.join(open(f'{self.out}/windows/{c["clip"]}-w{n}.mp4').read() for n in range(1, c['windows'] + 1))
        for e in ('-m.mkv', '.mp4'): open(f'{self.out}/{c["clip"]}{e}', 'w').write(x)
'''
SETUP = f'''
mkdir -p "$MODELS/programs/venv/bin"; ln -sfn {sys.executable} "$MODELS/programs/venv/bin/python"
[ -f "$MODELS/pack/meta.json" ] || {{ echo model > "$MODELS/pack/dit"; echo '{{"files": {{"dit": {{"bytes": 6}}}}}}' > "$MODELS/pack/meta.json"; echo LOADED; }}
'''


def programs(folder):
    """a folder like presenter/gpu, whose model is pretended"""
    os.makedirs(folder)
    shutil.copy(REAL + '/moments.py', folder)
    for name, text in (('render.py', RENDER), ('setup.sh', SETUP)):
        with open(f'{folder}/{name}', 'w') as f:
            f.write(text)
    return folder


def orders(folder, clips, text='reads the news', voice=b'', **more):
    """a folder of orders as make.py writes it. clips: {name: pieces}"""
    os.makedirs(folder)
    with wave.open(folder + '/v1.wav', 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(voice + bytes(2 * 16000 * (4 + 3 * sum(clips.values()))))
    with open(folder + '/drive-me.png', 'wb') as f:
        f.write(b'a picture')
    J = {'settings': {'steps': 4, 'text_scale': 1.0, 'audio_scale': 1.0}, 'instructions': {'calm': text}, 'clips': []}
    for name, n in clips.items():
        c = {'clip': name, 'voice': 'v1.wav', 'start': 0, 'windows': n, 'frames25': 72 * n, 'picture': 'drive-me.png'}
        c.update(picture_sha256=hashlib.sha256(b'a picture').hexdigest(), instruction='calm', seed=42, size='layer-816')
        J['clips'].append({**c, 'shift': 1.5, 'k': 0.8, 'parts': {}, **more})
    with open(folder + '/tasks.json', 'w') as f:
        json.dump(J, f)
    return folder
