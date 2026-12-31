#!/usr/bin/env python3
"""ending.py: sentences that are used in every video, above all the last one ("Thank you for subscribing to ...!").

They are made once in every outfit and language, with more care than any other clip, and then cost nothing: a "finished line".
  WORK/presenter/<you>/lines/<lang>/<name>/     voice.wav, line.json (text, words, frames): the voice for ALL clothes, and the
                                                cut-out pictures in the clothes of the portrait (cut/)
  WORK/presenter/<you>/outfits/<id>/lines/...   the pictures in other clothes

STEP BY STEP (README.md, "The sentence at the end of every video", says why)
  1  ending.py new <lang>/<name> <voice.wav> <from> <to> <words.json> "<text>"      free
         cuts the sentence out of a recording (seconds; whole pictures of the film, a little silence before and after).
         words.json: [{"text", "start", "end"}, ...] of that recording, in seconds, or {"words": [...]}
  2  the model's ear, when a sound stays open in every take (earvoice.py). Each makes another line <name>-<new>:
     ending.py ear <lang>/<name> <new> <a>,<r>,<z> [...]          a clear b laid over a soft one: lips close at a, open at r,
                                                                  the next sound begins at z
     ending.py ear-word <lang>/<name> <new> <borders.json>        a clear word over a mumbled one, sound by sound
                      {"clear": "en/<line>", "here": [3.06, 3.14, ...], "there": [1.04, 1.10, ...]}
     ending.py lead <lang>/<name>                                 0.4 s of silence in front: <name>-lead
     ending.py ear-hum <lang>/<name>-lead <new> <at> <file.wav> <from> <to>       a closed "mm" before the first sound, taken
                      from a word like "mammoth" between two seconds of another recording of the same voice
  3  takes.py line <work> <outfit | -> <lang>/<name of 2> 42 7 43 44 45      four to six seeds; then order, the card, take
  4  ending.py leadoff <work> <new work> <lang>/<name>            takes the silence away again and lays the original voice under
     ending.py original <work> <lang>/<name>                      the same without a "-lead"
  5  works.py lips <work> [--sure N1:1.55]
  6  ending.py sheets <round> <lang>/<name> <A>=<clip.mp4>:<late> ...      blind sheets: letters instead of names
     ending.py mouths <out.jpg> <from> <to> <clip.mp4> ...        the mouths of several clips between two seconds
  7  ending.py finish <work> <moment> <lang>/<name>               the chosen take becomes the finished line. It refuses when a
                                                                  sound m, b, p is not closed; --anyway takes it all the same
  8  ending.py ready [<name>]                                     which outfit has its last sentence finished, and what is missing
     ending.py no <outfit | -> <lang>/<name> "<why>"              somebody saw a fault: it is not used; "yes" takes that back
ALSO
     ending.py short <lang>/<long> <new name> <second> [--early 1]     a short sentence out of a longer finished line, for every
                      outfit that has it: voice, words, clip and cut-out pictures from that second on, without a new recording and
                      without a card. The second lies in the pause before the short sentence and is a multiple of 0.2 (a whole
                      picture of the film, 30 a second, and of the clip, 25). --early 1: the pictures run one picture of the
                      film earlier than in the long line, when lipjudge.py calls the short one too late
All of it is free but the card in step 3. "-" is the clothes of the portrait.
"""

import hashlib
import os
import random
import re
import shutil
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C  # noqa: E402
import earvoice as E  # noqa: E402

import numpy as np  # noqa: E402

RATE, FILM = 48000, 1600
LEAD25 = 10  # pictures of the clip in 0.4 s; 12 of the film


def folder(name):
    if not re.fullmatch(r'[a-z]{2,3}/[a-z0-9]+(-[a-z0-9]+)*', name):
        C.stop(f'a line is named <lang>/<small-letters>, not "{name}"')
    return C.line_folder(name)


def known(name):
    d = folder(name)
    if not os.path.exists(d + '/line.json'):
        C.stop(f'there is no line {name}: ending.py new makes it')
    return C.read_wav(d + '/voice.wav', RATE), C.read_json(d + '/line.json')


def store(name, x, line):
    d = folder(name)
    if os.path.exists(d + '/line.json'):
        C.stop(f'{name} is there already: take another name (or delete {d} yourself)')
    os.makedirs(d, exist_ok=True)
    n = line['frames'] * FILM
    x = np.concatenate([x, np.zeros(max(0, n - len(x)))])[:n]
    C.write_wav(d + '/voice.wav', x, RATE)
    C.write_json(d + '/line.json', line)
    print(f'{name}: {line["frames"]} pictures, {len(x) / RATE:.2f} s, {d}')


# ---- 1


def new(name, wav, a, b, words, text, before=0.06, after=0.35):
    """before: silence in front of the first sound; after: at the end, so that the lips can close."""
    x, W = C.any_sound(wav, RATE), C.read_json(words)
    W = W if isinstance(W, list) else W.get('words') or [w for s in W['scenes'] for w in s['words']]
    inside = [w for w in W if w['end'] > a and w['start'] < b]
    if not inside or not 0 <= a < b <= len(x) / RATE:
        C.stop('there are no words between these seconds')
    cut = x[round(a * RATE) : round(b * RATE)].copy()
    cut[:480] *= np.linspace(0, 1, 480)
    cut[-960:] *= np.linspace(1, 0, 960)
    frames = int(np.ceil((before + b - a + after) * 30))
    at = lambda t: round(float(np.clip(t, a, b)) - a + before, 3)
    said = [{'text': w['text'], 'start': at(w['start']), 'end': at(w['end'])} for w in inside]
    line = {'text': text, 'frames': frames, 'words': said, 'canvas': [1200, 1290]}
    store(name, np.concatenate([np.zeros(round(before * RATE)), cut]), line)
    print(' '.join(f'{w["text"]}@{w["start"]:.2f}' for w in said))


# ---- 2


def only_for_the_ear(j, of):
    return dict({k: v for k, v in j.items() if k not in ('made', 'outfit')}, ear_of=of)


def ear(name, new_name, places):
    x, j = known(name)
    b = E.clear(name.split('/')[0])
    for p in places:
        x = E.strong(x, *map(float, p.split(',')), b)
    store(f'{name}-{new_name}', x, only_for_the_ear(j, name))


def ear_word(name, new_name, borders):
    (x, j), B = known(name), C.read_json(borders)
    x = E.over(x, known(B['clear'])[0], B['here'], B['there'])
    store(f'{name}-{new_name}', x, only_for_the_ear(j, name))


def lead(name):
    x, j = known(name)
    words = [dict(w, start=round(w['start'] + E.LEAD, 3), end=round(w['end'] + E.LEAD, 3)) for w in j['words']]
    j = dict(only_for_the_ear(j, j.get('ear_of', name)), frames=j['frames'] + 12, words=words, lead=E.LEAD)
    store(name + '-lead', E.silence(x), j)


def ear_hum(name, new_name, at, wav, a, b):
    x, j = known(name)
    if not j.get('lead'):
        C.stop('the hum needs room: ending.py lead first')
    x = E.begin_closed(x, E.hum(C.any_sound(wav, RATE), a, b), at)
    store(f'{name}-{new_name}', x, j)


# ---- 4


def pictures(path):
    a = ['ffprobe', '-v', 'error', '-count_packets', '-select_streams', 'v', '-show_entries', 'stream=nb_read_packets']
    return int(subprocess.check_output([*a, '-of', 'csv=p=0', path], text=True).strip().strip(',').split('\n')[0])


def original(work, name):
    """The clips were made with a sound for the model's ear. Lips are timed, closed and judged with what the viewer hears."""
    from make import down3

    y = down3(known(name)[0])
    for m in C.read_json(work + '/job.json')['moments']:
        f = f'{work}/voice/{m["id"]}.wav'
        n = len(C.read_wav(f, 16000))
        if not os.path.exists(f + '.ear'):
            os.rename(f, f + '.ear')
        C.write_wav(f, np.concatenate([y, np.zeros(max(0, n - len(y)))])[:n], 16000)
    print(os.path.basename(work), 'has the original voice of', name)


def leadoff(a, b, name):
    """Every clip from picture 10 on, almost without loss, its mask exactly: as if it had been made without the silence."""
    line, J = known(name)[1], C.read_json(a + '/job.json')
    if os.path.exists(b + '/job.json'):
        C.stop(b + ' is there already')
    for d in ('clips', 'voice'):
        os.makedirs(f'{b}/{d}', exist_ok=True)
    for m in J['moments']:
        i = m['id']
        if m.get('state') != 'made' or m['frames'] != line['frames'] + 12:
            C.stop(f'{i} is not made, or not from a "-lead" line of {name}')
        m.update(frames=line['frames'], to=m['from'] + line['frames'], frames25=m['frames25'] - LEAD25)
        m.pop('late', None)
        cut = ['-an', '-vf', f'trim=start_frame={LEAD25},setpts=PTS-STARTPTS', '-r', '25']
        colour = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv']
        clip = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '5', '-pix_fmt', 'yuv420p', *colour]
        for end, code in (('.mp4', clip), ('-m.mkv', ['-c:v', 'ffv1'])):
            f = f'{b}/clips/{i}{end}'
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', f'{a}/clips/{i}{end}', *cut, *code, f], check=True)
            if pictures(f) != m['frames25']:
                C.stop(f'{f} has {pictures(f)} pictures, expected {m["frames25"]}')
        C.write_wav(f'{b}/voice/{i}.wav', C.read_wav(f'{a}/voice/{i}.wav', 16000)[round(E.LEAD * 16000) :], 16000)
    C.write_json(b + '/job.json', J)
    original(b, name)


# ---- 6


def rgb(clip):
    a = ['ffmpeg', '-v', 'error', '-i', clip, '-vf', 'scale=1080:800', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']
    return np.frombuffer(subprocess.check_output(a), np.uint8).reshape(-1, 800, 1080, 3)


def sheets(round_, name, versions):
    """Three versions a sheet, letters in a mixed order. For every letter: faces over the whole sentence, then every second
    mouth with the word that is heard at that moment (placed as in the film). key-<lang>.json is never shown to a judge.
    """
    from PIL import Image, ImageDraw, ImageFont

    words, lang = known(name)[1]['words'], name.split('/')[0]
    out = f'{C.where.FAST}/ends/{round_}/'
    os.makedirs(out, exist_ok=True)
    big, small = ImageFont.load_default(24), ImageFont.load_default(13)
    random.Random(hashlib.sha1((round_ + lang).encode()).hexdigest()).shuffle(versions)
    rows, key, end, per = [], {}, words[-1]['end'] + 0.15, 17
    for i, v in enumerate(versions):
        n, _, f = v.partition('=')
        f, _, late = f.rpartition(':')
        X = rgb(f)
        letter = key.setdefault(chr(65 + i), n) and chr(65 + i)
        T = (np.arange(len(X)) + 0.5) / 25 - float(late) / 25
        at = [k for k in range(0, len(X), 2) if T[k] < end]
        im = Image.new('RGB', (1870, 230 + 112 * -(-len(at) // per)), 'white')
        d = ImageDraw.Draw(im)
        d.text((6, 4), letter, fill='black', font=big)
        for k, j in enumerate(np.linspace(1, len(X) - 2, 11).astype(int)):
            im.paste(Image.fromarray(X[j][20:560, 290:790]).resize((168, 181), Image.LANCZOS), (2 + 170 * k, 34))
        for k, j in enumerate(at):
            x, y = 2 + 110 * (k % per), 224 + 112 * (k // per)
            im.paste(Image.fromarray(X[j][380:572, 425:655]).resize((108, 90), Image.LANCZOS), (x, y + 16))
            word = next((w['text'] for w in words if w['start'] <= T[j] < w['end']), '')
            d.text((x + 2, y), f'{T[j]:.2f} ' + word.encode('ascii', 'ignore').decode()[:10], fill='black', font=small)
        rows.append(im)
    for s in range(0, len(rows), 3):
        R = rows[s : s + 3]
        im, y = Image.new('RGB', (1870, sum(r.height + 10 for r in R)), (90, 90, 90)), 0
        for r in R:
            im.paste(r, (0, y))
            y += r.height + 10
        im.save(f'{out}{lang}-{s // 3 + 1}.jpg', quality=90)
        print(f'{out}{lang}-{s // 3 + 1}.jpg')
    C.write_json(f'{out}key-{lang}.json', key)


def mouths(out, a, b, clips):
    from PIL import Image, ImageDraw

    n, w, h = round((b - a) * 25), 150, 118
    s = Image.new('RGB', (w * n, (h + 16) * len(clips)), (24, 24, 28))
    d = ImageDraw.Draw(s)
    for r, c in enumerate(clips):
        for k, x in enumerate(rgb(c)[round(a * 25) : round(a * 25) + n]):
            m = Image.fromarray(x[376:576, 421:659]).resize((w, h), Image.LANCZOS)
            s.paste(m, (k * w, r * (h + 16) + 16))
            said = f'{a + k / 25 - C.LATE / 25:.2f}' + (f'  {os.path.basename(c)[:18]}' if not k else '')
            d.text((k * w + 3, r * (h + 16) + 3), said, fill=(255, 230, 90))
    s.save(out, quality=90)
    print(out, s.size)


# ---- 7


def finish(work, moment, name, anyway=False):
    import make

    f = work + '/judge.txt'
    judged = open(f, encoding='utf-8').read() if os.path.exists(f) else ''
    m = re.search(rf'^.* {re.escape(os.path.basename(work))}/{re.escape(moment)} .*closed (\d+)/(\d+).*$', judged, re.M)
    if not m:
        C.stop(f'{work}/judge.txt does not know {moment}: works.py lips {work} comes first')
    print(m[0])
    if m[1] != m[2] and not anyway:
        C.stop(
            'not every m, b, p is closed: another take, another ear, or works.py lips --sure. --anyway takes it all the same'
        )
    make.line(work, moment, name)
    f = C.line_folder(name, make.job(work).get('outfit')) + '/line.json'
    C.write_json(f, dict(C.read_json(f), judged=' '.join(m[0].split())))


# ---- 8


def outfits():
    d = C.where.PRESENTER + '/outfits'
    return [None, *sorted(o for o in (os.listdir(d) if os.path.isdir(d) else []) if os.path.isdir(f'{d}/{o}'))]


def fault(name, outfit):
    """Why this line cannot be used in these clothes, or None"""
    import story  # news/tools

    lang, own = name.split('/')
    if not os.path.exists(C.line_folder(name) + '/line.json'):
        return 'not recorded yet'
    why = story.line_fault(C.outfit_folder(outfit) + '/lines', lang, own)
    if why == 'not recorded yet':
        return 'no finished clip yet'
    voices = [C.line_folder(name, o) + '/voice.wav' for o in (None, outfit)]
    if not why and (not os.path.exists(voices[1]) or C.sha256(voices[0]) != C.sha256(voices[1])):
        return 'another voice than the one of all outfits: at the seam it would be heard'
    return why


def ready(name='thanks'):
    lost = 0
    for o in outfits():
        for lang in C.where.LANGUAGES:
            why = fault(f'{lang}/{name}', o)
            judged = '' if why else C.read_json(C.line_folder(f'{lang}/{name}', o) + '/line.json').get('judged', '')
            print(f'{o or "the portrait":18} {lang}  {"READY  " + judged[:90] if not why else why}')
            lost += bool(why)
    return lost


def verdict(outfit, name, why=None):
    """why: this line is not used in these clothes; None: it is used (again)"""
    folder(name)
    f = C.line_folder(name, None if outfit == '-' else outfit) + '/line.json'
    if not os.path.exists(f):
        C.stop(f'there is no finished line {name} of {outfit}')
    j = C.read_json(f)
    j.pop('refused', None)
    C.write_json(f, {**j, 'refused': why} if why else j)
    print(f'{outfit} {name}: ' + (f'refused: {why}' if why else 'may be used'))


def short(name, new_name, second, early=0):
    """A short sentence out of a longer finished line, for every outfit. Everything stays together picture for picture."""
    long, target = known(name)[1], f'{name.split("/")[0]}/{new_name}'
    folder(target)
    first, first25 = round(second * 30), round(second * 25)
    if abs(second * 30 - first) > 1e-6 or abs(second * 25 - first25) > 1e-6:
        C.stop(f'{second} is no multiple of 0.2 seconds: the film and the clip have no picture there together')
    words = [w for w in long['words'] if w['start'] >= second]
    if not words or any(w['start'] < second < w['end'] for w in long['words']):
        C.stop(f'at {second} s a word is spoken: take a second in the pause before the short sentence')
    frames = long['frames'] - first
    said = [dict(w, start=round(w['start'] - second, 3), end=round(w['end'] - second, 3)) for w in words]
    for o in outfits():
        a, b = C.line_folder(name, o), C.line_folder(target, o)
        finished = os.path.exists(a + '/clip.mp4') and os.path.isdir(a + '/cut')
        if not finished and o:
            continue
        if os.path.exists(b + '/line.json'):
            print(f'{o or "the portrait"}: {target} is there already')
            continue
        part = b + '.new'
        shutil.rmtree(part, ignore_errors=True)
        os.makedirs(part)
        x = C.read_wav(C.line_folder(name) + '/voice.wav', RATE)[first * FILM :].copy()
        x[:240] *= np.linspace(0, 1, 240)
        C.write_wav(part + '/voice.wav', x, RATE)
        if finished:
            files = C.cut_pictures(a + '/cut')
            os.makedirs(part + '/cut')
            for i in range(frames):
                n = min(first + early + i, len(files) - 1)
                shutil.copyfile(f'{a}/cut/{files[n]}', f'{part}/cut/f-{i:04d}.webp')
            cut = ['-an', '-vf', f'trim=start_frame={first25 + early},setpts=PTS-STARTPTS', '-r', '25']
            code = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '8', '-pix_fmt', 'yuv420p']
            subprocess.run(
                ['ffmpeg', '-v', 'error', '-y', '-i', a + '/clip.mp4', *cut, *code, part + '/clip.mp4'], check=True
            )
        j = {k: v for k, v in C.read_json(a + '/line.json').items() if k not in ('judged', 'refused', 'ear_of')}
        made = f'{j.get("made", "")}; from {second} s of {name}'.strip('; ')
        C.write_json(
            part + '/line.json', dict(j, text=' '.join(w['text'] for w in said), frames=frames, words=said, made=made)
        )
        os.replace(part, b)
        print(
            f'{o or "the portrait"}: {target}, {frames} pictures, {frames / 30:.1f} s'
            + ('' if finished else ', only the voice')
        )
    print(' '.join(f'{w["text"]}@{w["start"]:.2f}' for w in said))


def main(a):
    anyway = '--anyway' in a
    a = [x for x in a if x != '--anyway']
    early = 0
    if '--early' in a[:-1]:
        i = a.index('--early')
        early = int(a[i + 1])
        del a[i : i + 2]
    c, a = (a[0], a[1:]) if a else ('', [])
    if c in ('new', 'leadoff', 'sheets', 'mouths', 'short'):
        C.need('ffmpeg', 'ffprobe')
    if c == 'new' and len(a) == 6:
        new(a[0], a[1], float(a[2]), float(a[3]), a[4], a[5])
    elif c == 'ear' and len(a) > 2:
        ear(a[0], a[1], a[2:])
    elif c == 'ear-word' and len(a) == 3:
        ear_word(*a)
    elif c == 'lead' and len(a) == 1:
        lead(a[0])
    elif c == 'ear-hum' and len(a) == 6:
        ear_hum(a[0], a[1], float(a[2]), a[3], float(a[4]), float(a[5]))
    elif c == 'original' and len(a) == 2:
        original(a[0].rstrip('/'), a[1])
    elif c == 'leadoff' and len(a) == 3:
        leadoff(a[0].rstrip('/'), a[1].rstrip('/'), a[2])
    elif c == 'sheets' and len(a) > 2:
        sheets(a[0], a[1], a[2:])
    elif c == 'mouths' and len(a) > 3:
        mouths(a[0], float(a[1]), float(a[2]), a[3:])
    elif c == 'finish' and len(a) == 3:
        finish(a[0].rstrip('/'), a[1], a[2], anyway)
    elif c == 'ready' and len(a) < 2:
        ready(*a)
    elif c == 'no' and len(a) == 3:
        verdict(*a)
    elif c == 'yes' and len(a) == 2:
        verdict(*a)
    elif c == 'short' and len(a) == 3:
        short(a[0], a[1], float(a[2]), early)
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
