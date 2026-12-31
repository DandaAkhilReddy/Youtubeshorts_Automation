"""example.py: a short clip made only of our effects, free, without an account and without anybody's material.

  npm run news -- vfx example [en|te]          WORK/vfx-example/plates-en.mp4, about 8 seconds, the whole screen, without sound

What it shows: giant letters behind a figure with thin wires; two plates that fall out of the story, slowly, past the presenter
(a grey figure stands in for them), and then rest; a flight through the robot's glass into the next place; rows that light up on
their word and shine into the presenter's room; a loop: the last picture is the one before the first.
It goes the same way as a film of yours, only its pictures are drawn by made_up.py: real pieces with their mattes, cuts, words,
shots.json, one program for each shot, "draw". So this is the folder to copy from: news/vfx/example/shots/hook.py, hook_sound.py
and loop.py. In a film the kit puts the piece, its layers, its sounds and the captions together; here layers.Screen does it, for
the eye only, and prints which sound would be heard when.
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
        [('Four', 6, 15), ('hundred', 16, 31), ('plates!', 32, 52), ('One', 70, 79), ('robot.', 80, 100)],
        [('In', 114, 119), ('a', 120, 124), ('single', 128, 142), ('day!', 143, 162)],
    ],
    'te': [
        [('నాలుగు', 6, 19), ('వందల', 20, 32), ('plates!', 33, 53), ('ఒకే', 72, 82), ('robot.', 83, 102)],
        [('ఒక్క', 118, 130), ('రోజులో!', 131, 154)],
    ],
}
# one place for a sentence, about four seconds each; then the way back
FRAMES = 256
CUTS = [('robot', 'hook', 0, 110), ('shelf', 'day', 110, 216), ('again', 'day', 216, FRAMES)]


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
    # the presenter is there all the time; a caption holds two words, as long as they are spoken
    pairs = [q[k : k + 2] for q in WORDS[lang] for k in range(0, len(q), 2)]
    cards = [{'from': q[0][1], 'to': q[-1][2] + 4, 'tokens': [{'text': t} for t, _, _ in q]} for q in pairs]
    moments = [{'id': 'S1', 'from': 0, 'to': FRAMES, 'style': 'split'}]
    films.write(
        os.path.join(data, lang, 'plan.json'), {'frames': FRAMES, 'shots': shots, 'moments': moments, 'cards': cards}
    )
    vfx = os.path.join(shop, 'vfx', NAME)
    films.write(os.path.join(vfx, 'shots.json'), films.read(os.path.join(own, 'shots.json')))
    os.makedirs(os.path.join(vfx, 'shots'), exist_ok=True)
    for p in ('hook.py', 'hook_sound.py', 'loop.py'):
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


def join(film, lang, out):
    """Both pieces after each other with their layers, the presenter's place and the captions, as one film."""
    import cv2

    import layers

    look = 'scale=out_color_matrix=bt709:out_range=limited,format=yuv420p'
    make = [
        'ffmpeg',
        '-v',
        'error',
        '-y',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'bgr24',
        '-s',
        '1080x1920',
        '-r',
        '30',
        '-i',
        '-',
    ]
    make += [
        '-vf',
        look,
        '-colorspace',
        'bt709',
        '-color_primaries',
        'bt709',
        '-color_trc',
        'bt709',
        '-color_range',
        'tv',
    ]
    coder = subprocess.Popen(
        [*make, '-c:v', 'libx264', '-crf', '17', '-movflags', '+faststart', out], stdin=subprocess.PIPE
    )
    for shot in ('hook', 'loop'):
        times = films.Times(film, shot, lang)
        screen = layers.Screen(film, shot, times)
        story = cv2.VideoCapture(film.piece(shot, lang) + '.mp4')
        for f in range(times.n):
            x = screen.picture(f, story.read()[1], lambda name, shot=shot: film.piece(shot, lang, name))
            coder.stdin.write(x.tobytes())
        for sound in screen.events.get('sounds') or []:
            print(f'  {(times.first + sound["picture"]) / 30:.1f} s: {sound["name"]}')
    coder.stdin.close()
    if coder.wait():
        sys.exit('the film could not be written (see above)')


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
    workers = str(min(3, max(1, (os.cpu_count() or 2) - 1)))
    call(*run, 'cuts', NAME)
    for shot in ('hook', 'loop'):
        call(*run, 'draw', NAME, shot, lang, '--workers', workers)
    out = os.path.join(where.shop(SHOP), f'{NAME}-{lang}.mp4')
    print('the sounds that a film would have:')
    join(films.Film(NAME), lang, out)
    print(f'finished: {out}\nIts programs: news/vfx/example/shots. How it works: news/vfx/README.md')


if __name__ == '__main__':
    main(sys.argv[1:])
