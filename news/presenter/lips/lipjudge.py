"""lipjudge.py: is the lip sync of a clip as good as in real videos of a real person?

  python3 lipjudge.py work <folder> [<folder> ...]       all clips of a work, as the film will show them ("late" in job.json)
  python3 lipjudge.py film <film.mp4> <plan.json>        the presenter's moments of a finished film, with its voice track
  python3 lipjudge.py clip <clip.mp4> <voice.wav> [--late 0]      one clip; 0 for a video that is right by itself
  python3 lipjudge.py look <clip.mp4> <voice.wav> <out.jpg>       every mouth in rows with the sounds that belong to it
  python3 lipjudge.py real <list.json>                   measures real videos of YOU and writes your own limits
      list.json: {"folder": "/where/your/videos/are", "pieces": [["VID_0001.mp4", 12.5], ...]}: about 20 pieces of 3 s,
      clear speech, face to the camera, no laughing. Only numbers are kept, in WORK/presenter/<you>/lips-real.json.

One line a clip:  LIKE REAL / GOOD / NOT GOOD ENOUGH, the numbers, the reasons. Exit code 1: one is not good enough.
  conf, dist    SyncNet: how surely this mouth belongs to this sound (higher is better), how far apart they are (lower)
  lips +20 ms   the lips come 20 ms before the sound, as the film shows them; - : after it
  closed 3/4    at three of four sounds m, b, p the lips touch
JSON: FAST/lips/out/. Free, on the processor, about 8 s a clip. Needs lips/setup.sh once. The science is in sync.py; what
the numbers mean and how far to trust them: news/presenter/lips/README.md.
"""

import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sync as S  # noqa: E402

import cv2  # noqa: E402
import numpy as np  # noqa: E402

C = S.C
OWN = C.where.PRESENTER + '/lips-real.json'
SHIPPED = os.path.dirname(os.path.abspath(__file__)) + '/real.json'  # numbers of one speaker, no picture and no sound
RAW_LEAD = 78  # ms: so early are the lips of the model's clips


def limits():
    return C.read_json(OWN if os.path.exists(OWN) else SHIPPED)['limits']


def held(late):
    """ms. The film shows the 25 pictures of a clip in 30 of its own, always the last one that is due: so old is a picture
    on average when it is seen (measured: 14 to 25 ms)."""
    return 40 * (5 / 12 + (late % 1) % (1 / 6))


def weak(M, p, t):
    """A b directly before another consonant ("subscribed"): in quick speech the lips hardly meet, and SyncNet prefers
    them open there. An open one is told, but it does not fail the clip."""
    after = 'sʃzʒtdkɡθðfvj'
    return p[0] == 'b' and any(0.005 < float(q) - t <= 0.07 and str(s)[0] in after for s, q in zip(M['say'], M['when']))


def numbers(M, late=None):
    """late: how much later the film shows the clip, in its pictures, as in job.json. None: a finished film or a real
    video, judged as it is."""
    b, conf, dist, w = S.fit(M)
    o = M['m'][:, 0]
    n = len(o) / S.FPS
    show = b if late is None else b + late * 40 - held(late)
    # a closing is looked for where the lips of this clip really are; a wrong time is judged by itself
    own = b if conf > 3 else 3 if late is None else RAW_LEAD
    close, soft = [], []
    for p, t in S.events(M, S.CLOSED):
        v = S.near(M, t, own)[1]
        if 0.04 < t - own / 1000 < n - 0.04 and len(v) >= 3:
            (soft if weak(M, p, t) and v.min() > 0.045 else close).append([p, round(t, 2), round(float(v.min()), 3)])
    return {
        'conf': round(conf, 2),
        'dist': round(dist, 2),
        'lips_first_ms': round(show),
        'raw_ms': round(b),
        'late': late,
        'speech_s': round(w / S.FPS, 2),
        'classic': [round(x, 2) for x in S.classic(M)],
        'close': close,
        'weak': soft,
        'mouth': [round(float(np.nanpercentile(o, k)), 3) for k in (5, 50, 95)],
        'pictures': len(o),
    }


def verdict(r, G):
    """-> LIKE REAL / GOOD / NOT GOOD ENOUGH, and the reasons"""
    bad, soft, ms = [], [], r['lips_first_ms']
    half = [x for x in r['close'] if G['shut'] < x[2] <= G['gap']]
    wide = [x for x in r['close'] if x[2] > G['gap']]
    say = lambda L: ', '.join(f'{p} {t:.2f} s' for p, t, _ in L)
    if r['conf'] >= 3 and abs(ms) > G['time_ms']:
        bad.append(f'{abs(ms)} ms too {"early" if ms > 0 else "late"}')
    for k, sign in (('conf', 1), ('dist', -1)):
        if sign * r[k] < sign * G[k + '_good']:
            bad.append(f'{k} {r[k]:.1f}')
        elif sign * r[k] < sign * G[k + '_real']:
            soft.append(f'{k} {r[k]:.1f}')
    if wide:
        bad.append('mouth open at ' + say(wide))
    if r.get('weak'):
        soft.append('weak b not closed at ' + ', '.join(f'{t:.2f} s' for _, t, _ in r['weak']))
    if half:
        (bad if len(half) > 1 and len(half) * 3 > len(r['close']) else soft).append('half open at ' + say(half))
    return ('NOT GOOD ENOUGH' if bad else 'GOOD' if soft else 'LIKE REAL'), bad + soft


def line(n, r, G):
    r['verdict'], r['why'] = verdict(r, G)
    shut = sum(x[2] <= G['shut'] for x in r['close'])
    said = f'{r["verdict"]:15s} {n:22s} conf {r["conf"]:5.2f}  dist {r["dist"]:5.2f}  '
    said += f'lips {r["lips_first_ms"]:+4d} ms  closed {shut}/{len(r["close"])}'
    return said + ('  | ' + '; '.join(r['why']) if r['why'] else '')


# where the presenter's head is in a tall film 1080 px wide (size, left, top), by the style of the moment (kit/core/zones.ts)
HEAD = {None: (520, 280, 960), 'split': (620, 230, 1000), 'alone': (860, 110, 800)}


UPPER = (204, 1100, 672, 812)  # with "upper": 60 (left, top, width, height): from the edge of the story down, nobody else's face


def moments(film, plan):
    """-> name, start and length in seconds, the part of the picture, the pictures at both ends in which the presenter moves.
    Without the pictures in which their mouth is not to be seen"""
    p = C.read_json(plan)
    W, H = S.probe(film)
    wide = p.get('format') == 'wide' or W > H
    q = W / (1920 if wide else 1080)
    for m in p['moments']:
        a, b, style = m['from'], m['to'], m.get('style')
        if p.get('upper') and not wide:
            # they come up in 12 pictures and go down in 8 (kit/video/Layouts.tsx: Person); in the first and the last three the
            # mouth lies below the edge of the screen, everything else is measured
            up, down = bool(m.get('rise')), bool(m.get('sink'))
            a, b = a + 3 * up, b - 3 * down
            moves = (10 * up, 6 * down) if up or down else None
            yield m['id'], a / 30, (b - a) / 30, [int(v * q) // 2 * 2 for v in UPPER], moves
            continue
        a += 0 if a == 0 or style else 8
        b -= 0 if style or b >= p['frames'] else 7
        s, x, y = (430, 62 if m.get('side') == 'left' else 1508, 345) if wide else HEAD.get(style, HEAD[None])
        g = 0.3 * s
        x0, y0 = max(0, (x - g) * q), max(0, (y - g) * q)
        x1, y1 = min(W, (x + s + g) * q), min(H, (y + s + g) * q)
        yield m['id'], a / 30, (b - a) / 30, [int(v) // 2 * 2 for v in (x0, y0, x1 - x0, y1 - y0)], None


def ear(film, plan):
    """Which sound the lips of a finished film are compared with -> (file, words for the reader). The voice track beside the
    plan, when it lies exactly under the sound of the film: a boom or a riser under a sentence is heard by the network as if
    the mouth were wrong, and the limits come from real videos without effects. Its place is proven every time."""
    v = os.path.join(os.path.dirname(os.path.abspath(plan)), 'voice.wav')
    if not os.path.exists(v):
        return film, 'the sound of the film'
    ms, alike = S.same_clock(film, v)
    if abs(ms) <= 12 and alike > 0.5:
        return v, f'the voice track of the film ({ms:+.0f} ms beside its sound, alike {alike:.2f})'
    return film, f'the sound of the film (voice.wav lies {ms:+.0f} ms beside it, alike {alike:.2f})'


def group(title, L, G):
    """Judges the clips of one work or film. L: [(name, video, voice, late, how to cut)]"""
    J, out = {}, f'{S.STORE}/out/{title}.json'
    os.makedirs(S.STORE + '/out', exist_ok=True)
    for _, v, s, _, k in L:  # first all sounds, then the big network is dropped, then the pictures
        if os.path.exists(s) and not os.path.exists(S.name(v, s, **k) + '.npz'):
            S.hear(S.name(v, s, **k), s, k.get('at', 0.0), S.length(v, k.get('seconds')))
    for n, v, s, late, k in L:
        M = S.measure(v, s, **k) if os.path.exists(s) else None
        if not M:
            J[n] = {'verdict': 'NOT GOOD ENOUGH', 'why': ['no face found' if os.path.exists(s) else 'no voice ' + s]}
            print(f'{J[n]["verdict"]:15s} {n:22s} {J[n]["why"][0]}', flush=True)
            continue
        J[n] = r = numbers(M, late)
        print(line(n, r, G), flush=True)
    C.write_json(out, {'made': time.strftime('%F %TZ', time.gmtime()), 'limits': G, 'clips': J})
    return J, out


def judge_work(folder, late=C.LATE):
    folder = folder.rstrip('/')
    n, j = os.path.basename(os.path.normpath(folder)), folder + '/job.json'
    own = {m['id']: m.get('late') for m in C.read_json(j)['moments']} if os.path.exists(j) else {}
    late_of = lambda i: float(late if own.get(i) is None else own[i])
    return group('work-' + n, [(f'{n}/{i}', v, s, late_of(i), {}) for i, v, s in S.works_clips(folder)], limits())


PLAIN = str.maketrans(
    dict(zip('ɐəʌɑɔɛɪʊʃʒŋθðɹɾʔæɜɡʂɕʈɖɳɭʋɒɲβʉ', 'aaaaoeiuSZNTDrr?EegSStdnlvonbu')) | {'ː': '', 'ʲ': '', 'ɚ': 'er'}
)


def look(video, voice, out, columns=20):
    """Every mouth in a row with the sounds that belong to it (green: loudness; orange: m b p), moved by the clip's own
    lead: to check a verdict by eye."""
    M = S.measure(video, voice)
    own, conf, dist, _ = S.fit(M)
    _, small = S.mouths(S.frames(video), M['box'])
    tiles = []
    for i in range(len(small)):
        t = ((i + 0.5) * 40 + own) / 1000
        h = np.zeros((15, 59, 3), np.uint8)
        s = [str(p) for p, x in zip(M['say'], M['when']) if t - 0.02 <= float(x) < t + 0.02]
        e = M['loud'][int(np.clip((t + S.MORE) * 100, 0, len(M['loud']) - 1))]
        text = ' '.join(s).translate(PLAIN).encode('ascii', 'replace').decode()
        cv2.putText(h, text, (3, 11), 0, 0.42, (0, 200, 255) if any(p in S.CLOSED for p in s) else (255, 255, 255), 1)
        cv2.rectangle(h, (0, 13), (int(59 * np.clip((e - 35) / 45, 0, 1)), 14), (0, 180, 0), -1)
        tiles.append(np.vstack([h, cv2.resize(small[i][..., ::-1], (59, 44))]))
    tiles += [np.zeros((59, 59, 3), np.uint8)] * (-len(tiles) % columns)
    rows = [np.hstack(tiles[k : k + columns]) for k in range(0, len(tiles), columns)]
    cv2.imwrite(out, np.vstack(rows), [1, 90])
    print(f'{out}   conf {conf:.1f}  dist {dist:.1f}')


def proof(P):
    """Does the measure see bad sync? The same pictures with the right voice, with the voice moved, and with another one."""
    T, n = {}, len(P)
    for i, M in enumerate(P):
        own, other = S.fit(M)[0], P[(i + 3) % n]
        for what, A, s in (
            ('right voice', M, 0),
            ('voice moved by 120 ms', M, 120),
            ('voice moved back by 120 ms', M, -120),
            ('voice moved by 240 ms', M, 240),
            ('voice of another piece', other, 0),
        ):
            c = S.curve({'v': M['v'], 'a': A['a']})
            w = S.talking(A, own)[: c.shape[1]]
            w = np.pad(w, (0, c.shape[1] - len(w)))
            c = c[:, w].mean(1) if w.sum() >= 8 else c.mean(1)
            here = float(np.interp((own + s) / 20 + 20, np.arange(41), c))
            T.setdefault(what, []).append((float(np.median(c)) - here, here))
    r = {q: [round(float(v), 2) for v in np.mean(x, 0)] for q, x in T.items()}
    for q, (a, b) in r.items():
        print(f'   {q:32s} conf {a:5.2f}  dist {b:5.2f}')
    return r


def real(ask):
    """Your own limits. LIKE REAL: as good as three quarters of the real pieces; GOOD: not worse than the worst of them;
    shut: the most open m, b, p of the real videos."""
    J, P = {}, []
    for n, at in ask['pieces']:
        v = os.path.join(ask['folder'], n)
        if not os.path.exists(v):
            C.stop(f'{v} is not there')
        M = S.measure(v, v, at=at, seconds=3.0)
        if M is None:
            print(n, at, 'no face: left out')
            continue
        P.append(M)
        J[f'piece {len(P)}'] = r = numbers(M)
        print(n, at, {k: r[k] for k in ('conf', 'dist', 'lips_first_ms', 'close')}, flush=True)
    if len(P) < 8:
        C.stop(f'only {len(P)} pieces could be measured, at least 8 are needed (20 are good)')
    at = lambda k, v: round(float(np.percentile([r[k] for r in J.values()], v)), 1)
    x = [c[2] for r in J.values() for c in r['close']]
    G = {
        'conf_real': at('conf', 25),
        'conf_good': at('conf', 0),
        'dist_real': at('dist', 75),
        'dist_good': at('dist', 100),
    }
    G.update(shut=round(max(0.03, *x, 0) + 0.002, 3), gap=0.08, time_ms=45)
    os.makedirs(os.path.dirname(OWN), exist_ok=True)
    made = time.strftime('%F %TZ', time.gmtime())
    C.write_json(
        OWN, {'made': made, 'pieces': len(J), 'closings': len(x), 'limits': G, 'proof': proof(P), 'numbers': J}
    )
    print(len(J), 'pieces,', len(x), 'sounds m b p:', G, '->', OWN)


def main(a):
    late, R = C.LATE, []
    if '--late' in a[:-1]:
        i = a.index('--late')
        late = float(a[i + 1])
        del a[i : i + 2]
    if a[:1] == ['real'] and len(a) == 2:
        return real(C.read_json(a[1]))
    if a[:1] == ['look'] and len(a) == 4:
        return look(*a[1:])
    if a[:1] == ['clip'] and len(a) == 3:
        n = os.path.basename(a[1])[:-4]
        R.append(group('clip-' + n, [(n, a[1], a[2], late, {})], limits()))
    elif a[:1] == ['film'] and len(a) == 3:
        n = os.path.basename(a[1])[:-4]
        voice, how = ear(a[1], a[2])
        print('compared with ' + how, flush=True)
        L = [(i, a[1], voice, None, dict(at=t, seconds=d, crop=c, moves=v)) for i, t, d, c, v in moments(a[1], a[2])]
        R.append(group('film-' + n, L, limits()))
    elif a[:1] == ['work'] and len(a) > 1:
        R += [judge_work(w, late) for w in a[1:]]
    else:
        sys.exit(__doc__)
    A = [r['verdict'] for J, _ in R for r in J.values()]
    if len(A) != 1:
        said = ', '.join(f'{A.count(v)} {v}' for v in ('LIKE REAL', 'GOOD', 'NOT GOOD ENOUGH'))
        print(said + '   ' + ' '.join(o for _, o in R))
    return int('NOT GOOD ENOUGH' in A or not A)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
