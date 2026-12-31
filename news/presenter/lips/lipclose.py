"""lipclose.py: closes the lips where the voice says m, b or p and the made clip left the mouth open. Free, no graphics card.

  python3 lipclose.py work <folder> [<film's host folder>]
        every clip of a work. The repaired clip takes the place of clips/<id>.mp4; the untouched one is kept as
        open/<id>.mp4 and is always the source, so the command may run again. BEFORE make.py cut that is all. When the
        pictures of the film are cut already, name its host folder too: the same places are repaired there (the untouched
        pictures are kept in host-open/ beside it), and no new cut is needed.
        --only M2,M5         only these clips
        --not M2:1.32,M6     leave this sound, or this whole clip, as it was made
        --sure M2:1.32       close here although the tools do not ask for it. Only for a sound that you SEE in the loudness
                             of the voice ("strip" shows it): look at the pictures afterwards
  python3 lipclose.py clip <clip.mp4> <voice.wav> <out.mp4>       one clip
  python3 lipclose.py strip <folder> <id> <second> <out.jpg>      17 mouths round one second, before and after, and the loudness of
                             the voice under them. Is there a short dip? Then the lips touch there: --sure <id>:<second>

WHY. It is the most visible fault of made faces. In real videos of a speaker the lips closed at every one of 35 sounds
m, b, p; in the model's clips at 84 percent. No viewer names it, everybody sees that something is wrong. A second take does
not help: the same words fail again (73 percent closed in one take, 77 in the better of two).
HOW. Only the pictures around the sound are bent: lower lip and jaw go up, the upper lip comes down a little, until the
lips that are there meet. The shape of a closing is measured in real videos: closed for 2 or 3 pictures of 1/25 s, one more
on each side a quarter closed. At p and b it lies in the short dip of the loudness; in real videos within 13 ms.
WHO DECIDES. SyncNet, which knows real speech. Every closing is tried at three places and in two lengths; when all of them
make the match with the sound worse, the mouth stays as it was made. "SyncNet +0.40" = so much nearer to its sound.
LOOK at FAST/lips/out/close-<work>.jpg: for every sound a row before and a row after. Then lipjudge.py work <folder>.
Order: setlate.py, lipclose.py, lipjudge.py, make.py cut. Needs lips/setup.sh once.
"""

import hashlib
import math
import os
import shutil
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sync as S  # noqa: E402

import cv2  # noqa: E402
import numpy as np  # noqa: E402

C = S.C
# A mouth this little open counts as closed here (in parts of the distance of the eyes). lipjudge.py forgives 0.045, the most
# open m, b, p of real videos. That is too much to leave alone: two sounds at 0.042 and 0.045 had passed as closed in the clip
# and stood visibly open in the finished film, and a b at 0.019 was 0.053 there. In the film the face is smaller and has other
# pictures (30 a second), so a gap of a few pixels grows. SyncNet still decides about every single closing.
SHUT = 0.015
UPPER = 0.22  # the part of the way that the upper lip does
JAW = 0.6  # how far the chin follows
SMALL = 0.82  # the size of the cut-out pictures against the clip
RAW_LEAD = 78  # ms: the lips of the model's clips come so early, when a clip cannot be measured
smooth = lambda t: (lambda c: c * c * (3 - 2 * c))(np.clip(t, 0, 1))


def close(im, P, k):
    """im: a picture with 3 or 4 channels, P: its face points, k: 0 .. 1 -> the same picture, the opening smaller by k"""
    e = np.linalg.norm(P[468] - P[473])
    # the face's own directions: x along the eyes, y down, 0 between the lips
    x = P[263] - P[33]
    x = x / np.linalg.norm(x)
    y, c = np.float32([-x[1], x[0]]), (P[13] + P[14]) / 2
    own = lambda r: np.stack([(r - c) @ x, (r - c) @ y], -1)
    U, W, chin, nose = own(P[C.UPPER_LIP]), own(P[C.LOWER_LIP]), own(P[152])[1], own(P[2])[1]
    R = int(1.7 * e)
    Y, X = np.arange(-R, int(3.2 * e)).astype(np.float32), np.arange(-R, R + 1).astype(np.float32)
    yu = np.interp(X, U[:, 0], U[:, 1])
    yl = np.maximum(np.interp(X, W[:, 0], W[:, 1]), yu)
    gap = yl - yu
    top = max(float(gap.max()), 1e-3)
    inside = cv2.GaussianBlur((gap > 0.02 * e).astype(np.float32)[None], (0, 0), e * 0.03)[0]
    more = (
        0.02 * e * inside * smooth((k - 0.5) / 0.5)
    )  # a little more than the opening disappears: no rest of the teeth
    jaw = np.where(abs(X) < 1.15 * e, np.cos(np.clip(X / (1.15 * e), -1, 1) * np.pi / 2) ** 2, 0)
    F, middle = np.zeros((len(Y), len(X)), np.float32), np.zeros(len(X), np.float32)
    for j in range(len(X)):  # one column of the face after the other
        a0, b0 = yu[j] - more[j], yl[j] + more[j]
        d = b0 - a0
        dn, up = UPPER * d * k, (1 - UPPER) * d * k
        far = JAW * jaw[j] * (1 - UPPER) * top * k
        low = up + (far - up) * smooth((Y - b0) / max(chin * 0.8 - b0, 1))
        low = low * (1 - smooth((Y - chin) / (1.3 * e)))
        high = dn * smooth((Y - nose) / max(a0 - nose, 1))
        r = np.clip((Y - a0) / max(d, 1e-3), 0, 1)
        to = np.where(Y <= a0, Y + high, np.where(Y >= b0, Y - low, Y + dn - r * (dn + up)))
        to = np.maximum.accumulate(to + np.arange(len(Y)) * 1e-4)
        s = np.interp(Y, to, Y)
        middle[j] = z = (a0 + dn + b0 - up) / 2
        if k > 0.9:  # closed: above the line only upper lip, below it only lower lip
            s = np.where(Y < z, np.minimum(s, a0), np.maximum(s, b0))
        F[:, j] = s - Y
    F = cv2.GaussianBlur(F, (0, 0), 1.2, sigmaY=0.01 if k > 0.9 else 1.2)
    # back to the picture, only around the mouth
    h, w = im.shape[:2]
    x0, x1 = max(0, int(c[0] - 2.2 * e)), min(w, int(c[0] + 2.2 * e))
    y0, y1 = max(0, int(c[1] - 2.2 * e)), min(h, int(c[1] + 3.6 * e))
    gx, gy = np.meshgrid(np.arange(x0, x1, dtype=np.float32), np.arange(y0, y1, dtype=np.float32))
    r, v = (gx - c[0]) * x[0] + (gy - c[1]) * x[1], (gx - c[0]) * y[0] + (gy - c[1]) * y[1]
    q = cv2.remap(F, (r + R).astype(np.float32), (v + R).astype(np.float32), cv2.INTER_LINEAR, borderValue=0)
    edge = cv2.BORDER_REPLICATE
    at = lambda d: cv2.remap(im, gx + d * y[0], gy + d * y[1], cv2.INTER_CUBIC, borderMode=edge).astype(np.float32)
    n = at(q)
    z = np.interp(r, X, middle)
    # the dark line where lips touch, in the colour of these lips
    line = smooth((k - 0.8) / 0.2) * np.interp(r, X, inside) * np.exp(-(((v - z) / (0.012 * e)) ** 2))
    if line.max() > 0.01:
        up_ = at(np.interp(r, X, yu - more).astype(np.float32) - 0.035 * e - v)
        lo_ = at(np.interp(r, X, yl + more).astype(np.float32) + 0.035 * e - v)
        n[..., :3] = n[..., :3] * (1 - line[..., None]) + 0.6 * np.minimum(up_, lo_)[..., :3] * line[..., None]
    n = np.clip(n + 0.5, 0, 255).astype(np.uint8)
    out, s = im.copy(), (abs(q) >= 0.05) | (line > 0.01)
    out[y0:y1, x0:x1][s] = n[s]
    return out


# ---- which sounds, and when


def quiet(M, t):
    """The short dip in the loudness that belongs to a p or b heard at second t: its middle and its length in ms. None when
    there is none, or when it belongs to a neighbour (the k in "subscribe")."""
    e = np.convolve(np.pad(M['loud'], 1, 'edge'), [0.25, 0.5, 0.25], 'valid')
    k = lambda s: int(round((s + S.MORE) * 100))
    a, b = max(k(t - 0.08), 3), min(k(t + 0.06), len(e) - 4)
    if b <= a:
        return None
    i = a + int(np.argmin(e[a : b + 1]))
    top = min(e[max(0, i - 12) : i + 1].max(), e[i : i + 13].max())
    limit, x, y = e[i] + 0.5 * (top - e[i]), i, i
    while x > 0 and e[x - 1] <= limit:
        x -= 1
    while y < len(e) - 1 and e[y + 1] <= limit:
        y += 1
    z = ((x + y) / 2 + 0.5) * 10 - S.MORE * 1000
    stops = zip(M['say'], M['when'])
    others = [float(q) * 1000 for p, q in stops if str(p)[0] in 'pbtdkɡʈɖ' and abs(float(q) - t) > 0.005]
    if top - e[i] < 6 or y - x > 15 or any(abs(z - q) < abs(z - t * 1000) for q in others):
        return None
    return z, (y - x + 1) * 10


def missed(M, leave=()):
    """The sounds at which the mouth stays open -> [sound, second in the voice, opening, middle of the closing in ms of the
    voice, ms closed to each side]; and how early the lips of this clip are."""
    own = S.best(S.curve(M).mean(1)) if S.classic(M)[1] > 3 else RAW_LEAD
    found, T = [], (np.arange(len(M['m'])) + 0.5) * 40
    for p, t in S.events(M, S.CLOSED):
        i, v = S.near(M, t, own)
        if len(v) < 3 or v.min() <= SHUT or any(abs(t - q) < 0.015 for q in leave):
            continue
        q = quiet(M, t) if p[0] != 'm' else None
        if q:
            z, w = q[0], np.clip(q[1] / 2 + 15, 30, 52)
        else:
            z, w = t * 1000 - (0 if p[0] == 'm' else 27), 45
        lowest = T[i[int(np.argmin(v))]] + own
        if abs(lowest - z) <= 50 and v.min() < 0.7 * np.median(v):
            z = (z + lowest) / 2  # where the made mouth is already smallest, the closing goes there
        found.append([p, round(t, 2), round(float(v.min()), 3), float(z), float(w)])
    return found, own


def how(t, closings):
    """t: ms of the voice -> how far the mouth is closed then, 0 .. 1"""
    shape = lambda z, w: float(np.interp(abs(t - z), (0, w, w + 28, w + 60), (1, 1, 0.28, 0)))
    return max([shape(x[3], x[4]) for x in closings] or [0.0])


def apart(M, v, i, own):
    """SyncNet: how far the pictures v, from number i on, are from their sound."""
    k = round(S.MORE * 50) + 2 * (i + np.arange(len(v)))
    at = lambda q: np.linalg.norm(v - M['a'][np.clip(k + q, 0, len(M['a']) - 1)] + 1e-6, axis=1)
    d = own / 20
    low = math.floor(d)
    return float((at(low) * (low + 1 - d) + at(low + 1) * (d - low)).mean())


# ---- one clip


def points(img, x, y, s):
    """Face points on the whole picture, and the opening of the mouth."""
    r = S.face_points(img, x, y, s)
    return (r[0], r[1]) if r else (None, 0)


def save(pictures, out):
    h, w = pictures[0].shape[:2]
    raw = ['-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{w}x{h}', '-r', '25', '-i', '-']
    colour = ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv']
    # setparams: since ffmpeg 8 the options alone lose two of the four colour marks when the pictures come raw
    marks = 'setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709'
    vf = f'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setsar=1,{marks}'
    code = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '10', *colour, '-an', '-f', 'mp4', out + '.tmp']
    a = ['ffmpeg', '-y', '-v', 'error', '-threads', '2', *raw, '-vf', vf, *code]
    subprocess.run(a, input=np.stack(pictures).tobytes(), check=True)
    os.replace(out + '.tmp', out)


def clip(video, voice, out, leave=(), name='', force=()):
    """-> what was closed, rows of pictures before and after, the measure of the clip"""
    M = S.measure(video, voice)
    if M is None:
        C.stop(f'no face in {video}')
    todo, own = missed(M, leave)
    for q in force:  # asked for by hand: its middle is the given second
        if not any(abs(x[1] - q) < 0.05 for x in todo):
            _, o = S.near(M, q, own)
            if len(o) and o.min() > SHUT:
                todo.append(['b', round(q, 2), round(float(o.min()), 3), q * 1000.0, 45.0])
    if not todo:
        return [], [], M
    f, B = S.frames(video, long=10**6), M['box']
    n = min(len(f), len(B))
    T, F, after_open, done = (np.arange(n) + 0.5) * 40 + own, list(f), {}, []
    sure = S.classic(M)[1] > 3
    for x in todo:
        around = [i for i in range(n) if abs(T[i] - x[3]) < 160]
        if not around:
            continue
        a, b = max(0, around[0] - 4), min(n, around[-1] + 5)
        old = M['v'][a : b - 4]
        before = apart(M, old, a, own) if len(old) else 0
        P, tries = {i: points(f[i], *B[i]) for i in around}, []
        for d, w in [(d, w) for w in (x[4], 20.0) for d in (0, -30, 30)] if sure else [(0, x[4])]:
            y, new = [*x[:3], x[3] + d, w], {}
            for i in around:
                k = how(T[i], [y])
                if k > 0.02 and P[i][0] is not None and P[i][1] * k > 0.012:
                    new[i] = (close(f[i], P[i][0], k), k)
            score = 0
            if sure and b - a > 4:
                q = np.stack([new[i][0] if i in new else F[i] for i in range(a, b)])
                score = apart(M, S.see(S.crops(q, B[a:b])), a, own) + abs(d) * 0.002
            tries.append((score, y, new))
        after, y, new = min(tries, key=lambda q: q[0])
        x.append(round(before - after, 2))
        if sure and after > before + 0.3 and not any(abs(x[1] - q) < 0.05 for q in force):
            x.append('left as it was')
            continue
        x[3:5] = y[3:5]
        done.append(x)
        for i, (g, k) in new.items():
            F[i] = g
            after_open[i] = points(g, *B[i])[1] if k > 0.9 else P[i][1] * (1 - k)
    save(F, out) if done else shutil.copy2(video, out)
    rows = [row(x, x in done, name, f, F, B, T, after_open) for x in todo if len(x) > 5]
    return done, rows, M


def row(x, done, name, f, F, B, T, after):
    """Eleven mouths around one sound, before and after."""
    p, t, o, z = x[:4]
    middle, n = int(np.argmin(abs(T - z))), len(T)
    at = range(middle - 5, middle + 6)

    def cell(pictures, i):
        if not 0 <= i < n:
            return np.zeros((86, 106, 3), np.uint8)
        (cx, cy, s), size = B[i], (106, 86)
        c = S.cut(pictures[i], cx, cy + s * 0.55, s * 0.42, s * 0.42, s * 0.52, size)
        return cv2.putText(c, f'{i - middle:+d}', (2, 11), 0, 0.35, (0, 255, 255), 1)

    h = np.zeros((14, 106 * 11, 3), np.uint8)
    said = f'{name}  {p} at {t:.2f} s, open {o:.2f}; after: ' + ' '.join(f'{after[i]:.2f}' for i in at if i in after)
    said += f';  SyncNet {x[5]:+.2f}' + ('' if done else ' LEFT AS IT WAS')
    cv2.putText(h, said, (2, 11), 0, 0.4, (255, 255, 255), 1)
    return np.vstack([h, np.hstack([cell(f, i) for i in at]), np.hstack([cell(F, i) for i in at])])


# ---- the same in the cut-out pictures of a film

sha = lambda p: hashlib.sha1(open(p, 'rb').read()).hexdigest()


def host(H, i, M, closings, own):
    """The film's pictures (30 a second; the voice begins with the first one). Only those that change are written; the
    untouched ones are kept in host-open/<id>."""
    D, kept = f'{H}/{i}', f'{os.path.dirname(H)}/{os.path.basename(H)}-open/{i}'
    j = kept + '/state.json'
    state = C.read_json(j) if os.path.exists(j) else {}
    before = dict(state)
    for n in list(
        state
    ):  # back to how they were cut; a picture that is not the one written here is from a new cut: it stays
        if os.path.exists(f'{D}/{n}') and sha(f'{D}/{n}') == state[n]:
            shutil.copyfile(f'{kept}/{n}', f'{D}/{n}')
        del state[n]
    for number, n in enumerate(C.cut_pictures(D)):
        t = (number + 0.5) * 1000 / 30
        k = how(t, closings)
        if k <= 0.02:
            continue
        c = int(np.clip(round((t - own) / 40 - 0.5), 0, len(M['box']) - 1))
        f = f'{D}/{n}'
        im = cv2.imread(f, cv2.IMREAD_UNCHANGED)
        a = im[..., 3:] / 255.0
        P, o = points(
            (im[..., :3] * a + np.float32([150, 160, 120]) * (1 - a)).astype(np.uint8), *(M['box'][c] * SMALL)
        )
        if P is None or o * k < 0.012:
            continue
        os.makedirs(kept, exist_ok=True)
        shutil.copyfile(f, f'{kept}/{n}')
        C.write_webp(f, close(im, P, k))
        state[n] = sha(f)
    if state or before:
        os.makedirs(kept, exist_ok=True)
        C.write_json(j, state)
        h = H + '/host.json'
        if state != before and os.path.exists(h):  # a new version, so that the film is drawn anew at this moment
            J = C.read_json(h)
            if i in J:
                J[i]['version'] = J[i].get('version', 0) + 1
            C.write_json(h, J)
    return len(state)


def work(W, H=None, only=None, leave=None, force=None):
    leave, force = leave or {}, force or {}
    w, O, rows, n = os.path.basename(W), W + '/open', [], 0
    if H and not os.path.exists(H + '/host.json'):
        C.stop(H + ' has no host.json: it is not the host folder of a film')
    os.makedirs(O, exist_ok=True)
    j = O + '/state.json'
    state = C.read_json(j) if os.path.exists(j) else {}
    for i, v, s in S.works_clips(W):
        if only and i not in only:
            continue
        k = f'{O}/{i}.mp4'
        if not (os.path.exists(k) and state.get(i) == sha(v)):
            shutil.copy2(v, k)  # not the clip that was written here: a new take, so it is the new source
        q = leave.get(i, [])
        closed, R, M = ([], [], None) if None in q else clip(k, s, v, q, f'{w}/{i}', force.get(i, ()))
        if not closed and sha(k) != sha(v):
            shutil.copy2(k, v)
        state[i] = sha(v)
        C.write_json(j, state)
        more = ''
        if H and os.path.exists(f'{H}/{i}/f-0000.webp'):
            M = M or S.measure(k, s)
            more = f'; {host(H, i, M, closed, missed(M)[1])} pictures of the cut-out'
        said = ', '.join(f'{x[0]} {x[1]:.2f} s (was open {x[2]:.2f}, SyncNet {x[5]:+.2f})' for x in closed)
        print(f'{w}/{i}: {said or "nothing to close"}{more}', flush=True)
        rows += R
        n += len(closed)
    if rows:
        os.makedirs(S.STORE + '/out', exist_ok=True)
        for a in range(0, len(rows), 6):
            f = f'{S.STORE}/out/close-{w}' + (f'-{a // 6 + 1}' if len(rows) > 6 else '') + '.jpg'
            cv2.imwrite(f, np.vstack(rows[a : a + 6]), [1, 92])
        print(f'{n} sounds closed; look at {S.STORE}/out/close-{w}*.jpg')


def strip(W, i, second, out):
    """Is there really a b? The mouth as it was made, as it is now, and the loudness: at m, b and p it dips."""
    f, k = [], round(second * 25)
    M = S.measure(f'{W}/clips/{i}.mp4', f'{W}/voice/{i}.wav')
    if M is None:
        C.stop('no face in this clip')
    for d in ('open', 'clips'):
        p = f'{W}/{d}/{i}.mp4'
        f.append(S.frames(p, long=10**6) if os.path.exists(p) else None)
    w, h, at = 150, 122, range(k - 8, k + 9)
    im = np.full((2 * h + 150, w * len(at), 3), 255, np.uint8)
    for r, pictures in enumerate(f):
        for n, j in enumerate(at):
            if pictures is not None and 0 <= j < min(len(pictures), len(M['box'])):
                cx, cy, s = M['box'][j]
                cell = S.cut(pictures[j], cx, cy + s * 0.55, s * 0.42, s * 0.42, s * 0.52, (w, h))
                im[r * h : (r + 1) * h, n * w : (n + 1) * w] = cell
    for n, j in enumerate(at):
        colour = (0, 0, 220) if j == k else (0, 0, 0)
        cv2.putText(im, f'{j / 25:.2f}', (n * w + 4, 2 * h + 16), 0, 0.5, colour, 1, cv2.LINE_AA)
    x = C.read_wav(f'{W}/voice/{i}.wav', 16000)
    line = []
    for p in range(0, w * len(at), 3):
        c = int(((k - 8) / 25 - 0.02 + p / w / 25) * 16000)
        part = x[max(0, c - 64) : c + 64] if c > 0 else x[:0]
        db = 20 * np.log10(np.sqrt((part**2).mean()) + 1e-5) if len(part) else -60
        line.append((p, int(2 * h + 146 - (max(-60, db) + 60) * 2)))
    cv2.polylines(im, [np.int32(line)], False, (200, 80, 0), 2, cv2.LINE_AA)
    cv2.imwrite(out, im, [1, 90])
    print(f'{out}: {i} from {(k - 8) / 25:.2f} to {(k + 8) / 25:.2f} s; above as it was made, below as it is now')


def main(a):
    opt = {}
    for o in ('--sure', '--only', '--not'):
        if o in a[:-1]:
            i = a.index(o)
            for x in a[i + 1].split(','):
                n, _, t = x.partition(':')
                opt.setdefault(o, {}).setdefault(n, []).append(float(t) if t else None)
            del a[i : i + 2]
    if a[:1] == ['clip'] and len(a) == 4:
        return print(clip(*a[1:])[0])
    if a[:1] == ['strip'] and len(a) == 5:
        return strip(a[1].rstrip('/'), a[2], float(a[3]), a[4])
    if a[:1] != ['work'] or len(a) not in (2, 3):
        sys.exit(__doc__)
    H = os.path.abspath(a[2]) if len(a) == 3 else None
    work(a[1].rstrip('/'), H, opt.get('--only'), opt.get('--not'), opt.get('--sure'))


if __name__ == '__main__':
    main(sys.argv[1:])
