"""example.py: a short clip made only of our effects, free, without an account and without anybody's material.

  npm run news -- vfx example [en|te]          WORK/vfx-example/plates-en.mp4, about 5 seconds, full screen, without sound

What it shows: giant letters behind a figure with thin wires, a flight through its glass into the next place, things that light
up on their word, and a loop: the last picture is the one before the first.
It goes the same way as a film of yours, only its pictures are drawn by made_up.py: real pieces with their mattes, cuts, words,
shots.json, one program for each shot, "draw". So this is the folder to copy from: news/vfx/example/shots/hook.py and loop.py.
The captions are missing: in a film the kit writes them.
"""

import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import film as films  # noqa: E402
import where  # noqa: E402

try:
    import numpy  # noqa: F401
except ImportError as gone:
    where.again(gone.name)

NAME, SHOP = 'plates', 'vfx-example'
# (word, the picture at which it begins, at which it ends): in a film the recorded voice says so
WORDS = {
    'en': [
        [('Four', 3, 11), ('hundred', 12, 23), ('plates!', 24, 40), ('One', 46, 54), ('robot.', 55, 72)],
        [('In', 80, 85), ('a', 86, 88), ('single', 89, 99), ('day!', 100, 116)],
    ],
    'te': [
        [('నాలుగు', 3, 15), ('వందల', 16, 26), ('plates!', 27, 43), ('ఒకే', 49, 58), ('robot.', 59, 75)],
        [('ఒక్క', 82, 92), ('రోజులో!', 93, 114)],
    ],
}
FRAMES = 162
CUTS = [('robot', 'hook', 0, 74), ('shelf', 'day', 74, 126), ('again', 'day', 126, FRAMES)]


def prepare(lang):
    """The workshop, the film, its words, its plan and its pictures, as "begin", "bring", "plan" and "vfx mattes" would leave
    them."""
    shop = where.shop(SHOP)
    data = os.path.join(shop, 'data', NAME)
    own = os.path.join(HERE, 'example')
    films.write(os.path.join(data, 'film.json'), films.read(os.path.join(own, 'film.json')))
    scenes, words = films.read(os.path.join(own, 'film.json'))['scenes'], []
    for scene, said in zip(scenes, WORDS[lang]):
        words += [{'scene': scene['id'], 'text': t, 'start': a / 30, 'end': b / 30, 'frame': a} for t, a, b in said]
    films.write(
        os.path.join(data, lang, 'words.json'),
        {'fps': 30, 'frames': FRAMES, 'scenes': [{'id': s['id']} for s in scenes], 'words': words},
    )
    shots = [{'id': i, 'scene': s, 'from': a, 'to': b, 'plate': f'{NAME}.{i}'} for i, s, a, b in CUTS]
    films.write(os.path.join(data, lang, 'plan.json'), {'frames': FRAMES, 'shots': shots, 'moments': []})
    vfx = os.path.join(shop, 'vfx', NAME)
    films.write(os.path.join(vfx, 'shots.json'), films.read(os.path.join(own, 'shots.json')))
    os.makedirs(os.path.join(vfx, 'shots'), exist_ok=True)
    for p in ('hook.py', 'loop.py'):
        with open(os.path.join(own, 'shots', p), encoding='utf-8') as a, open(
            os.path.join(vfx, 'shots', p), 'w', encoding='utf-8'
        ) as b:
            b.write(a.read())
    os.environ.update(VFX_ROOT=shop, VFX_FILM=NAME)
    import fx
    import hook
    import made_up

    # the shelf is drawn last: when it is there, everything is
    if not (os.path.isdir(fx.REAL + '/shelf') and os.path.exists(fx.MATTES + '/robot/clean.webp')):
        print('drawing the material: a robot with its mattes, a shelf of plates', flush=True)
        ground = fx.out8(made_up.wall(hook.S))
        with ThreadPoolExecutor(2) as pool:
            for n, (x, m) in enumerate(made_up.robot_film(hook.S, made_up.PERIOD, *hook.EYES, hook.SIZE)):
                pool.submit(fx.save, f'{fx.REAL}/robot/f-{n:04d}.webp', x)
                pool.submit(fx.save, f'{fx.MATTES}/robot/a-{n:04d}.png', m)
        fx.save(fx.MATTES + '/robot/clean.webp', ground, 96)
        fx.save(fx.REAL + '/shelf/f-0000.webp', made_up.shelf())


def call(*command):
    if code := subprocess.run(command).returncode:
        sys.exit(code)  # it has said itself what is wrong


def main(args):
    lang = args[0] if args else 'en'
    if lang not in WORDS or len(args) > 1:
        sys.exit(__doc__)
    sys.path[:0] = [os.path.join(HERE, 'example', 'shots')]
    prepare(lang)
    run = [sys.executable, '-B', os.path.join(HERE, 'run.py')]
    pieces = os.path.join(where.shop(SHOP), 'vfx', NAME, 'pieces')
    workers = str(min(3, max(1, (os.cpu_count() or 2) - 1)))
    call(*run, 'cuts', NAME)
    for shot in ('hook', 'loop'):
        call(*run, 'draw', NAME, shot, lang, '--workers', workers)
    out = os.path.join(where.shop(SHOP), f'{NAME}-{lang}.mp4')
    listing = os.path.join(pieces, 'join.txt')
    with open(listing, 'w', encoding='utf-8') as f:
        f.write(''.join(f"file '{shot}-{lang}.mp4'\n" for shot in ('hook', 'loop')))
    join = ['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', listing, '-c:v', 'libx264', '-crf', '17']
    call(*join, '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out)
    os.remove(listing)
    print(f'finished: {out}\nIts programs: news/vfx/example/shots. How it works: news/vfx/README.md')


if __name__ == '__main__':
    main(sys.argv[1:])
