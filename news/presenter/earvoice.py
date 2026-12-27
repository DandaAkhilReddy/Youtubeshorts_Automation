"""earvoice.py: a clearer sound, ONLY for the model's ear. The film always plays the original voice.

WHY. In a sentence that ends every video, one open mouth at the b of "subscribe" is seen a thousand times. The model opens
the lips there because the recorded b is soft and has no release, and no other seed helps. When the model hears the b of
another word of the same voice, spoken clearly, at exactly the same moment, it closes the lips. The clip is then laid under
the original sound: same length, same moments, so the lips fit it. Found and proved on 27 December 2026.

Library for ending.py and takes.py --ear. All sounds are 48 kHz, numbers between -1 and 1.
  strong()   the release of a clear b laid over a soft m, b or p
  over()     a whole word, spoken clearly, laid over a mumbled one SOUND BY SOUND, each stretched to the time that it has in
             the recording that is heard. Stretching the word as a whole does not work: the b then lies at another moment
  silence()  0.4 s of silence in front: the lips have time to close before the first sound (the P of "Please")
  hum(), longer()   a closed "mm" of the same voice, for lips that must be together when the sentence begins
A clear b is written down once for each language, in character.json:
  "clear_b": {"en": ["/full/path/voice.wav", 62.400]}     the file and the second of its release: the click after the
silence, seen in any sound editor. Take your own voice, a word like "bubble" or "baby".
"""

import common as C

import numpy as np  # noqa: E402

RATE = 48000
LEAD = 0.4  # seconds: 12 pictures of the film, 10 of the clip
S = lambda t: round(t * RATE)
db = lambda y: 20 * np.log10(np.sqrt((y**2).mean()) + 1e-6)
rise = lambda n: np.linspace(0, 1, n)


def clear(lang):
    """-> the sound from 3 ms before the release of the clear b on"""
    b = (C.character().get('clear_b') or {}).get(lang)
    if not b:
        C.stop(f'character.json has no "clear_b" for {lang}: see earvoice.py')
    return C.read_wav(b[0], RATE)[S(b[1] - 0.003) :]


def strong(x, a, r, z, b):
    """x: the sentence. a: here the lips close, r: here they open again (the release), z: the next sound begins; in seconds.
    b: a clear release, from clear()."""
    if not 0 <= a < r < z <= len(x) / RATE:
        C.stop(f'the three times must follow each other inside the sound: {a}, {r}, {z}')
    x, n, f, at = x.copy(), S(z - r), 144, S(r)
    p = b[:n].copy()
    p *= 10 ** ((-24 - db(p[: S(0.03)])) / 20)
    p[:f] *= rise(f)
    p[-f * 4 :] *= rise(f * 4)[::-1]
    x[S(a) : at] *= np.linspace(1, 0.5, at - S(a))  # the closure a little quieter, so that the release stands out
    x[at : at + n] = x[at : at + n] * 0.35 + p
    return np.clip(x, -1, 1)


def over(x, clear_word, here, there):
    """x: the sentence that is heard. clear_word: another recording with the same word, spoken clearly.
    here: the borders of the sounds in x, there: the same borders in clear_word (seconds, equally many)."""
    from scipy.signal import resample

    if len(here) != len(there) or sorted(here) != list(here) or sorted(there) != list(there):
        C.stop('the borders must be equally many and in order')
    f, lay, w = S(0.003), np.zeros(len(x)), np.zeros(len(x))
    loud = np.sqrt((x[S(here[0]) : S(here[-1])] ** 2).mean() / (clear_word[S(there[0]) : S(there[-1])] ** 2).mean())
    for i in range(len(here) - 1):  # each sound by itself, 3 ms over its borders, faded into the next one
        a, b = S(here[i]) - f, S(here[i + 1]) + f
        z, r = resample(clear_word[S(there[i]) - f : S(there[i + 1]) + f], b - a), np.ones(b - a)
        r[: 2 * f], r[-2 * f :] = rise(2 * f), rise(2 * f)[::-1]
        lay[a:b] += z * r
        w[a:b] += r
    some = w > 1e-3
    lay[some] /= np.maximum(w[some], 1)
    w = np.minimum(w, 1)
    return np.clip(x * (1 - w) + lay * loud * some, -1, 1)


def silence(x):
    return np.concatenate([np.zeros(S(LEAD)), x])


def hum(x, a, b):
    """The longest closed m between the seconds a and b of a recording (a word like "mammoth"): a loud voice under 500 Hz and
    hardly anything over 1200 Hz."""
    from scipy.signal import butter, sosfilt

    high = sosfilt(butter(4, 1200, 'high', fs=RATE, output='sos'), x)
    low = sosfilt(butter(4, 500, 'low', fs=RATE, output='sos'), x)
    n, run, best = 240, 0, (0, 0)
    for i in [*range(S(a), S(b) - n, n), None]:
        if i is not None and db(low[i : i + n]) > -34 and db(low[i : i + n]) - db(high[i : i + n]) > 17:
            run += 1
            best = max(best, (run, i + n))
        else:
            run = 0
    if best[0] < 4:
        C.stop('there is no closed m of 20 ms: take another word')
    return x[best[1] - best[0] * n : best[1]]


def longer(q, n):
    """The same hum again and again until it has n samples, joined where its waves fit best."""
    out, c = q.copy(), S(0.006)
    while len(out) < n:
        tail = out[-c:]
        fits = lambda i: float((tail * q[i : i + c]).sum() / (np.sqrt((q[i : i + c] ** 2).sum()) + 1e-9))
        k = max(range(0, max(1, min(S(0.012), len(q) - 2 * c))), key=fits)
        r = rise(c)
        out = np.concatenate([out[:-c], tail * (1 - r) + q[k : k + c] * r, q[k + c :]])
    return out[:n]


def begin_closed(x, m, at, length=0.11):
    """A hum m of "length" seconds right before second "at" of x, where the first sound begins."""
    x, m, g = x.copy(), longer(m, S(length)), S(0.012)
    m[:g] *= rise(g)
    m[-g // 2 :] *= rise(g // 2)[::-1]
    m *= 10 ** ((-21 - db(m)) / 20)
    e = S(at - 0.022)
    if e < len(m):
        C.stop('there is no room for the hum: put silence in front first')
    x[e - len(m) : e] = m
    return x
