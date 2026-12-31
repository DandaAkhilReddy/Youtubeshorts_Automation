"""run.py: from the cuts of a film to the finished pieces of its effects. Free: only this computer.

  cuts  <film>                                          freezes where every shot of the plan begins and ends (vfx/<film>/cuts.json).
                                                        First, from the film with its ordinary cuts: after "plan"
  times <film> <shot> [en|te]                           what the maker of a shot needs: its size, its length, every spoken word and
                                                        every marker with its picture IN THIS SHOT
  test  <film> <shot> <en|te> [0,12,40 | every:8] [--full] [--again]   draws only these pictures and lays them on two sheets; their
                                                        paths are printed. "the whole screen" is the one that counts: story,
                                                        presenter, layers, caption. --full: the path of every single picture too.
                                                        --again: also those that are there (other mattes, another library)
  draw  <film> <shot> <en|te> [--workers 2] [--again]   every picture, then the piece as mp4 and a sheet with 5 pictures a second.
                                                        Broken off? The same command goes on with what is missing. --again:
                                                        also a piece that is good, from its first picture on (the library,
                                                        the mattes or a real piece were changed)
  keep  <film> <shot> <en|te> <a>-<b>[,<c>-<d> ...]     after a SMALL change of a shot that is drawn: these pictures will be
                                                        painted again, all others are taken out of the finished piece. Then
                                                        "draw" as always. Every change of a program makes all its pictures old, so
                                                        without this all of them are painted. Not after a change of the words
                                                        or the length; take 2 pictures more on both sides; at most three times
                                                        for one shot, because a kept picture went through the encoder once more
  calm  <film> [<shot>] [en|te]                         after the drawing: where does calm() in <shot>_sound.py make a solid thing
                                                        half transparent? "vfx lay" says it too
  read  <film> [en|te]                                  after the drawing: how many pictures does every small line (fx.small) stand in
                                                        FULL light? Under 45 nobody can read it in the running film, and no still
                                                        shows it. "draw" says it for its own shot
  turns <film> [en|te]                                  after the drawing: for every cut inside a piece the pictures from 14 before to
                                                        22 after it, side by side. Where the new real thing fills the screen 4
                                                        pictures or more away from the cut (red 0), shots.json needs a "turn", so
                                                        that label and source change exactly there
Then "vfx lay <film>" (lay.py) shows the pieces in the film, "vfx off <film>" takes them out again.

THE SHOTS stand in WORK/<workshop>/vfx/<film>/shots.json, README.md explains every field:
  {"hook": {"place": "split" | "full", "parts": {"en": ["<id of the first shot in the plan>", ..., "<last>"], "te": [...]},
            "credit": {"what", "url", "author", "date", "license", "credit"}, "sounds": {...}, "turns": {...}}}
  split = the picture above the presenter, 1080 x 1214 in a film with "upper": 60, else 1080 x 1000; full = 1080 x 1920. One piece
  may run over several shots of the plan that follow each other: one flight, no cut.

THE PROGRAM of a shot is shots/<shot>.py beside it, with one function, and two more when something goes over the edge:
  def picture(f, T): return x
      f    picture 0 .. T.n - 1
      x    linear light, float, BGR (or 8 bit), of T.size; the fine grain comes by itself (GRAIN = .65 in the program: how much)
      T    the times of this shot in this language (film.py, "Times"): T.word('robot'), T.at('marker'), T.parts, T.n, T.cache
  def front(f, T), def behind(f, T)                     layers over the WHOLE screen, before the presenter and behind them (layers.py)
Its sounds, its shakes and its calm stand in shots/<shot>_sound.py (film.py, events()): a change there asks for no new drawing.
  "import fx" gives the library, "import post_out" and so on the moves. The same program makes every language: a time comes from
  T, never a number. No clock, no chance, no memory of the picture before.

The single pictures lie in FAST/vfx while a shot is drawn: about 4 MB each in full size. At most 3 painters of all shots work
at the same time, and one waits when less than 2,500 MB of memory are free.
"""

import importlib.util
import os
import shutil
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import film as films  # noqa: E402
import layers  # noqa: E402
import where  # noqa: E402

try:
    import cv2
    import numpy as np
except ImportError as gone:
    where.again(gone.name)
import reading  # noqa: E402

SLOTS = os.path.join(where.FAST, 'vfx', 'slots')
NICE = ['nice', '-n', '10'] if shutil.which('nice') else []


# ------------------------------------------------------------------ painters
def alive(pid):
    try:
        os.kill(int(pid), 0)
    except (OSError, ValueError):
        return False
    return True


def free():
    """MB of memory that a new program can have; a computer that does not say it has enough."""
    try:
        with open('/proc/meminfo', encoding='ascii') as f:
            return next(int(x.split()[1]) // 1024 for x in f if x.startswith('MemAvailable'))
    except (OSError, StopIteration):
        return 1 << 20


def slot():
    """Waits for one of the 3 places for painters on this computer, whoever they belong to. -> its file, to be deleted."""
    os.makedirs(SLOTS, exist_ok=True)
    while True:
        others = 0
        for i in range(3):
            path = os.path.join(SLOTS, str(i))
            try:
                with open(path, 'x', encoding='ascii') as f:
                    f.write(str(os.getpid()))
            except FileExistsError:
                try:
                    with open(path, encoding='ascii') as f:
                        pid = f.read().strip()
                    if pid and not alive(pid):
                        os.remove(path)
                    else:
                        others += 1
                except OSError:
                    pass
                continue
            # alone on a small computer nobody would ever make room: then it goes on
            if free() > 2500 or not (
                others or any(os.path.exists(os.path.join(SLOTS, str(j))) for j in range(i + 1, 3))
            ):
                return path
            os.remove(path)
            break
        time.sleep(2)


def program(film, shot):
    """The program of a shot, with the library and the moves in reach."""
    os.environ.update(film.environment())  # before fx is read: it takes its folders from them
    path = film.program(shot)
    sys.path[:0] = [HERE, os.path.join(HERE, 'moves'), os.path.dirname(path)]
    spec = importlib.util.spec_from_file_location('shot_' + shot.replace('-', '_'), path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def one(module, f, times):
    """Picture f as the film shows it, 8 bit."""
    import fx

    fx.SEEN.clear()  # what the layers over the edge have put down
    x = module.picture(f, times)
    if x.shape[:2] != (times.size[1], times.size[0]):
        sys.exit(f'picture {f} is {x.shape[1]} x {x.shape[0]}, the shot is {times.size[0]} x {times.size[1]}')
    return fx.finish(x, f, getattr(module, 'GRAIN', 0.65))


def paint(film, shot, lang, out, todo):
    """One painter: draws the pictures `todo` into the folder `out`."""
    times = films.Times(film, shot, lang)
    place = slot()
    try:
        module = program(film, shot)
        for f in todo:
            layers.paint(module, f, times, out)  # first: a picture that is there says that its layers are there too
            path = os.path.join(out, f'{f:04d}.png')
            x = one(module, f, times)
            reading.note(out, f, x)
            cv2.imwrite(path + '.part.png', x, [cv2.IMWRITE_PNG_COMPRESSION, 1])
            os.replace(path + '.part.png', path)
    finally:
        os.remove(place)


def painted(film, shot, lang, out, wanted, workers):
    """Draws what is missing of the pictures `wanted`. -> how many that were"""
    todo = [f for f in wanted if not os.path.exists(os.path.join(out, f'{f:04d}.png'))]
    if not todo:
        return 0
    if not os.path.exists(os.path.join(where.ROOT, 'node_modules', '@fontsource')):
        sys.exit('the fonts are not here: npm install')
    base = [*NICE, sys.executable, '-B', os.path.abspath(__file__), '_paint', film.name, shot, lang, out]
    env = {**os.environ, 'OMP_NUM_THREADS': '1'}
    n = min(workers, len(todo))
    bad = [p.wait() for p in [subprocess.Popen(base + [str(f) for f in todo[i::n]], env=env) for i in range(n)]]
    lost = [f for f in wanted if not os.path.exists(os.path.join(out, f'{f:04d}.png'))]
    if lost:
        killed = -9 in bad or 137 in bad
        why = 'a painter was stopped (memory?): the same command once more' if killed else 'look at the message above'
        sys.exit(f'{len(lost)} pictures are missing ({", ".join(map(str, lost[:6]))} ...): {why}')
    return len(todo)


# ------------------------------------------------------------------ sheets
def borders(small, size):
    """Only on test sheets: yellow = here the captions stand; with "upper": 60 the second line is where the presenter's part
    begins. Red = never seen in the film (it shows the older split piece 1.056 times larger)."""
    w, k = small.shape[1], small.shape[1] / size[0]
    if size[1] == 1214:
        for y in (1082, films.SEAM_60):
            cv2.line(small, (0, round(y * k)), (w, round(y * k)), (0, 220, 255), 1)
        return
    split = size[1] < 1200
    if split:
        for a, b in ((0, 29), (1051, 1080)):
            part = small[:, round(a * k) : round(b * k)]
            part[:] = np.clip(part * 0.35 + np.array([0, 0, 150]), 0, 255)
    for y in (875,) if split else (1215, 1385):
        cv2.line(small, (0, round(y * k)), (w, round(y * k)), (0, 220, 255), 1)


def sheet(files, names, out, wide, columns, test=False):
    """The pictures side by side with their numbers."""
    pictures = [cv2.imread(p) for p in files]
    h = round(pictures[0].shape[0] * wide / pictures[0].shape[1])
    rows = (len(pictures) + columns - 1) // columns
    page = np.zeros((rows * (h + 4), columns * (wide + 4), 3), np.uint8)
    for k, p in enumerate(pictures):
        small = cv2.resize(p, (wide, h), interpolation=cv2.INTER_AREA)
        if test:
            borders(small, (p.shape[1], p.shape[0]))
        cv2.putText(small, str(names[k]), (6, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 255, 255), 1, cv2.LINE_AA)
        y, x = k // columns * (h + 4), k % columns * (wide + 4)
        page[y : y + h, x : x + wide] = small
    os.makedirs(os.path.dirname(out), exist_ok=True)
    cv2.imwrite(out, page, [cv2.IMWRITE_JPEG_QUALITY, 88])
    return out


def whole(film, shot, times, which, folder, out, wide, columns):
    """The sheet with the film's whole screen."""
    screen, files = layers.Screen(film, shot, times), []
    for f in which:
        x = screen.picture(f, cv2.imread(os.path.join(folder, f'{f:04d}.png')), lambda name: os.path.join(folder, name))
        files.append(os.path.join(folder, f'whole-{f:04d}.jpg'))
        cv2.imwrite(files[-1], x, [cv2.IMWRITE_JPEG_QUALITY, 90])
    return sheet(files, which, out, wide, columns), files


def over_the_edge(folder):
    """Has this folder of pictures layers over the whole screen?"""
    return any(layers.pictures(os.path.join(folder, name)) for name in films.LAYERS)


# ------------------------------------------------------------------ the commands
def cuts(film):
    o = {}
    for lang in film.planned():
        plan = film.plan(lang)
        if any(films.is_effect(s) for s in plan['shots']):
            sys.exit(
                f'{lang}: this plan has effects in it. First the ordinary cuts: npm run news -- vfx off {film.name}, '
                f'npm run news -- plan {film.name}, then this command again'
            )
        o[lang] = {
            'frames': plan['frames'],
            'shots': {s['id']: {'from': s['from'], 'to': s['to'], 'scene': s['scene']} for s in plan['shots']},
            'presenter': [[m['id'], m['from'], m['to']] for m in plan['moments']],
        }
    if not o:
        sys.exit(f'The film has no plan yet: npm run news -- plan {film.name}')
    path = os.path.join(film.vfx, 'cuts.json')
    films.write(path, o)
    os.makedirs(os.path.join(film.vfx, 'shots'), exist_ok=True)
    print(', '.join(f'{lang}: {len(c["shots"])} shots, {c["frames"]} pictures' for lang, c in o.items()), '->', path)


def times(film, shot, langs):
    parts = (film.shots().get(shot) or {}).get('parts') or {}
    for lang in langs or [x for x in film.cuts() if parts.get(x)]:
        t = films.Times(film, shot, lang)
        print(
            f'{shot} {lang}: {t.n} pictures ({t.n / 30:.2f} s), {t.size[0]} x {t.size[1]} ({t.place}), from {t.first} of the film'
        )
        print('  parts   ', '  '.join(f'{i} {a}-{b}' for i, a, b in t.parts))
        print('  words   ', ' '.join(f'{w}@{a}-{b}' for w, a, b in t.words))
        print('  markers ', '  '.join(f'{m}@{f}' for m, f in t.marks.items() if '.' in m))


def empty(out):
    """--again: what is in the folder was perhaps made from other mattes or another library, and no stamp says so. A rented
    computer (cloud/bench) begins with an empty one, and has every picture painted before this program comes."""
    if not os.environ.get('BENCH_POOL'):
        shutil.rmtree(out, ignore_errors=True)


def test(film, shot, lang, wanted, full, again, workers):
    t = films.Times(film, shot, lang)
    if wanted.startswith('every:'):
        which = list(range(0, t.n, max(1, int(wanted[6:]))))
    else:
        which = sorted({min(max(int(x), 0), t.n - 1) for x in wanted.split(',')})
    out = os.path.join(film.room, f'{shot}-{lang}-test', films.stamp(film, shot, t))
    if again:
        empty(out)
    os.makedirs(out, exist_ok=True)
    start = time.time()
    n = painted(film, shot, lang, out, which, workers)
    files = [os.path.join(out, f'{f:04d}.png') for f in which]
    few = len(files) <= 24
    how = (260 if few else 180, min(len(files), 8 if few else 13))
    page = os.path.join(film.room, f'{shot}-{lang}')
    print(sheet(files, which, page + '-test.jpg', *how, True))
    if t.upper or over_the_edge(out):
        print(
            (seen := whole(film, shot, t, which, out, page + '-whole.jpg', *how))[0],
            ' the whole screen: look here first',
        )
        files += seen[1]
    print(f'{n} drawn in {time.time() - start:.0f} s')
    if full:
        print('\n'.join(files))


def draw(film, shot, lang, workers, again):
    t = films.Times(film, shot, lang)
    made_of, out = films.stamp(film, shot, t), os.path.join(film.room, f'{shot}-{lang}')
    note = os.path.join(out, 'stamp')
    if again:
        empty(out)
    if os.path.isdir(out):  # pictures of another program or other words are of no use
        with open(note, encoding='ascii') if os.path.exists(note) else open(os.devnull, encoding='ascii') as f:
            same = f.read() == made_of
        if not same:
            shutil.rmtree(out)
    # a folder that is still there: "keep" left it, or the last drawing was broken off
    if not again and not os.path.isdir(out) and not films.why_not(film, shot, lang, t):
        return print(f'{shot} {lang}: is drawn already ({film.pieces}/{shot}-{lang}.mp4); --again draws it once more')
    os.makedirs(out, exist_ok=True)
    with open(note, 'w', encoding='ascii') as f:
        f.write(made_of)
    start = time.time()
    n = painted(film, shot, lang, out, range(t.n), workers)
    os.makedirs(film.pieces, exist_ok=True)
    piece = film.piece(shot, lang)
    part = piece + '.part.mp4'
    look = 'scale=out_color_matrix=bt709:out_range=limited:flags=accurate_rnd+full_chroma_int,format=yuv420p'
    colours = ['-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709']
    subprocess.run(
        [*NICE, 'ffmpeg', '-v', 'error', '-y', '-framerate', '30', '-i', os.path.join(out, '%04d.png'), '-vf', look]
        + ['-c:v', 'libx264', '-preset', 'medium', '-crf', '10', *colours, '-threads', '3', part],
        check=True,
    )
    os.replace(part, piece + '.mp4')
    for name in films.LAYERS:
        to = film.piece(shot, lang, name)
        shutil.rmtree(to, ignore_errors=True)
        if layers.pictures(os.path.join(out, name)):
            shutil.copytree(os.path.join(out, name), to, ignore=shutil.ignore_patterns('*.part'))
    with open(piece + '.stamp', 'w', encoding='ascii') as f:
        f.write(made_of)
    lines = reading.gather(out, piece + '.read.json', t.n)
    some = range(0, t.n, 6)
    if t.upper or over_the_edge(out):
        print(
            'the whole screen, look here first:',
            whole(film, shot, t, list(some), out, piece + '-whole.jpg', 180, 13)[0],
        )
    elif os.path.exists(piece + '-whole.jpg'):
        os.remove(piece + '-whole.jpg')
    page = sheet([os.path.join(out, f'{f:04d}.png') for f in some], list(some), piece + '.jpg', 180, 13)
    size = os.path.getsize(piece + '.mp4') / 1e6
    print(f'{shot} {lang}: {t.n} pictures, {n} drawn in {time.time() - start:.0f} s -> {piece}.mp4 ({size:.1f} MB)')
    print('look at every sheet:', page)
    print('\n'.join(reading.said(lines, t.n, f'{shot} {lang}')[0]) or 'no small line in it')
    shutil.rmtree(out)


def keep(film, shot, lang, ranges):
    """The finished piece is taken apart again, under the stamp of the program as it is now; the pictures in `ranges` are left
    out, so "draw" paints only them."""
    t, piece = films.Times(film, shot, lang), film.piece(shot, lang)
    new = set()
    for r in ranges.split(','):
        a, _, b = r.partition('-')
        if not a.isdigit() or not (b or a).isdigit():
            sys.exit(f'"{r}" are no pictures: 40-62 or 40-62,90-95')
        new |= set(range(int(a), int(b or a) + 1)) & set(range(t.n))
    if not new:
        sys.exit(f'the shot has the pictures 0 to {t.n - 1}: nothing would be painted again')
    n = films.length(piece + '.mp4') if os.path.exists(piece + '.mp4') else 0
    if n != t.n:
        sys.exit(f'the finished piece has {n} pictures, the shot {t.n}: draw all of it')
    out = os.path.join(film.room, f'{shot}-{lang}')
    part = out + '.keep'
    shutil.rmtree(part, ignore_errors=True)
    os.makedirs(part)
    look = 'scale=in_color_matrix=bt709:in_range=limited:out_range=full:flags=accurate_rnd+full_chroma_int,format=rgb24'
    subprocess.run(
        [*NICE, 'ffmpeg', '-v', 'error', '-y', '-i', piece + '.mp4', '-vf', look, '-start_number', '0']
        + ['-compression_level', '1', os.path.join(part, '%04d.png')],
        check=True,
    )
    for f in new:
        os.remove(os.path.join(part, f'{f:04d}.png'))
    for name in films.LAYERS:
        for path in layers.pictures(film.piece(shot, lang, name)):
            if layers.number(path) not in new:
                os.makedirs(os.path.join(part, name), exist_ok=True)
                shutil.copy(path, os.path.join(part, name))
    with open(os.path.join(part, 'stamp'), 'w', encoding='ascii') as f:
        f.write(films.stamp(film, shot, t))
    shutil.rmtree(out, ignore_errors=True)
    os.rename(part, out)
    print(
        f'{shot} {lang}: {t.n - len(new)} pictures kept, {len(new)} to paint: npm run news -- vfx draw {film.name} {shot} {lang}'
    )


def calm(film, args):
    found = 0
    for shot, entry in film.shots().items():
        for lang in entry.get('parts') or {}:
            if any(a not in (shot, lang) for a in args) or not os.path.exists(film.piece(shot, lang) + '.mp4'):
                continue
            bad = layers.faults(film, shot, lang, films.Times(film, shot, lang))
            print('\n'.join(bad) if bad else f'{shot} {lang}: right')
            found += len(bad)
    return 1 if found else 0


def read(film, langs):
    """Every small line of the finished pieces and how long it stands. -> 1 when one is too short"""
    short = 0
    for shot, entry in film.shots().items():
        for lang in entry.get('parts') or {}:
            path = film.piece(shot, lang) + '.read.json'
            if (langs and lang not in langs) or not os.path.exists(film.piece(shot, lang) + '.mp4'):
                continue
            if not os.path.exists(path):
                print(f'  {shot} {lang}: drawn before this was measured (--again draws it once more)')
                continue
            rows, n = reading.said(reading.read(path), films.Times(film, shot, lang).n, f'{shot} {lang}')
            print('\n'.join(rows) or f'  {shot} {lang}: no small line')
            short += n
    return 1 if short else 0


def small_film(path, h):
    video, o = cv2.VideoCapture(path), []
    while True:
        ok, x = video.read()
        if not ok:
            return o
        o.append(cv2.resize(x, (round(x.shape[1] * h / x.shape[0]), h), interpolation=cv2.INTER_AREA))


def turns(film, langs):
    h, all_cuts = 130, film.cuts()
    for lang in langs or list(all_cuts):
        rows = []
        for shot, entry in film.shots().items():
            ids = (entry.get('parts') or {}).get(lang) or []
            piece = film.piece(shot, lang) + '.mp4'
            if len(ids) < 2 or not os.path.exists(piece):
                continue
            pictures, where_ = small_film(piece, h), all_cuts[lang]['shots']
            for part in ids[1:]:
                cut = where_[part]['from'] - where_[ids[0]]['from']
                have = ((entry.get('turns') or {}).get(lang) or {}).get(part, 0)
                row = [np.zeros((h, 170, 3), np.uint8)]
                said = (
                    (part, 0.6),
                    (f'{shot} {lang} picture {cut}', 0.4),
                    (f'turn {have:+d}' if have else 'no turn', 0.4),
                )
                for k, (text, size) in enumerate(said):
                    cv2.putText(row[0], text, (4, 34 + 34 * k), 0, size, (255, 255, 255), 1, cv2.LINE_AA)
                for i in range(cut - 14, cut + 23, 2):
                    if 0 <= i < len(pictures):
                        p = pictures[i].copy()
                        colour = (0, 0, 255) if i == cut else (0, 255, 255)
                        cv2.putText(p, f'{i - cut:+d}', (3, 14), 0, 0.45, colour, 2 if i == cut else 1)
                        row.append(p)
                rows.append(np.hstack(row))
        if not rows:
            print(f'{lang}: no drawn piece has a cut inside')
            continue
        wide = max(r.shape[1] for r in rows)
        os.makedirs(film.room, exist_ok=True)
        for k in range(0, len(rows), 14):
            page = np.vstack([np.pad(r, ((0, 4), (0, wide - r.shape[1]), (0, 0))) for r in rows[k : k + 14]])
            path = os.path.join(film.room, f'turns-{lang}-{k // 14 + 1}.jpg')
            cv2.imwrite(path, page, [cv2.IMWRITE_JPEG_QUALITY, 86])
            print(path)


def main(args):
    need = {'cuts': 2, 'turns': 2, 'calm': 2, 'read': 2, 'times': 3, 'test': 4, 'draw': 4, 'keep': 5, '_paint': 5}
    if not args or args[0] not in need or len(args) < need[args[0]]:
        sys.exit(__doc__)
    what, film, rest = args[0], films.Film(args[1]), args[2:]
    if what == '_paint':
        return paint(film, *rest[:3], [int(f) for f in rest[3:]])
    workers = 2
    if '--workers' in rest[:-1]:
        i = rest.index('--workers')
        workers = min(3, max(1, int(rest[i + 1])))
        del rest[i : i + 2]
    full, again = '--full' in rest, '--again' in rest
    rest = [x for x in rest if x not in ('--full', '--again')]
    if what == 'cuts':
        cuts(film)
    elif what == 'turns':
        turns(film, rest)
    elif what == 'keep':
        keep(film, *rest[:3])
    elif what == 'calm':
        return calm(film, rest)
    elif what == 'read':
        return read(film, rest)
    elif what == 'times':
        times(film, rest[0], rest[1:])
    elif what == 'test':
        test(film, rest[0], rest[1], rest[2] if len(rest) > 2 else 'every:12', full, again, workers)
    else:
        draw(film, rest[0], rest[1], workers, again)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
