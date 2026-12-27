"""voiceplace.py: where in a film's voice does the sound of a clip stand NOW?

  python3 news/tools/voiceplace.py <work>/voice/<id>.wav <film>/<lang>/voice.wav      prints the picture (30 a second)

WHY. A clip of the presenter is made for a stretch of the voice. When a finished line is laid into the film later,
everything behind it moves by some pictures, and the numbers of the order are no longer the place. A clip that is laid
even two pictures wrong looks like bad lips, and nobody guesses the reason. So the place is found by the sound itself:
the clip's own voice is laid over the film's voice at every place, and the best one has to match by more than 0.9.

Other tools import: place(clip, film), part(film, first, count), same(a, b). Needs numpy. Free.
"""

import os
import sys
import wave

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # also with "python3 -I"
import story as st  # noqa: E402


def sound(path):
    np = st.need_numpy()
    with wave.open(path) as w:
        if w.getnchannels() != 1 or w.getsampwidth() != 2:
            raise SystemExit(f"STOP: {path} is not a mono sound file with 16 bits")
        return np.frombuffer(w.readframes(w.getnframes()), "<i2").astype(np.float64), w.getframerate()


def place(clip, film):
    """The picture at which the sound `clip` begins in the voice of the film; stops when it is not there."""
    np = st.need_numpy()
    a, rate = sound(clip)
    b, film_rate = sound(film)
    if film_rate % rate:
        raise SystemExit(f"STOP: {film_rate} samples a second are no multiple of {rate}")
    q = film_rate // rate
    if q > 1:
        b = b[: len(b) // q * q].reshape(-1, q).mean(1)
    # one second of silence in front: the first clip of a film begins 12 pictures before the film does (whole.py)
    b = np.concatenate([np.zeros(rate), b])
    if np.any(a):
        a = a[: np.flatnonzero(np.abs(a) > 0)[-1] + 1]  # silence that was added at the end does not count
    a = a - a.mean()
    n = len(a)
    size = 1 << int(np.ceil(np.log2(len(b) + n)))
    match = np.fft.irfft(np.fft.rfft(b, size) * np.conj(np.fft.rfft(a, size)), size)[: max(1, len(b) - n + 1)]
    power = np.concatenate([[0], np.cumsum(b * b)])
    here = power[n : n + len(match)] - power[: len(match)]
    match = match[: len(here)] / np.sqrt(np.maximum(here, 1) * max((a * a).sum(), 1))
    i = int(np.argmax(match)) if len(match) else 0
    at = i / (rate / st.FPS) - st.FPS
    if not len(match) or match[i] < 0.9 or abs(at - round(at)) > 0.2:
        best = match[i] if len(match) else 0
        raise SystemExit(f"STOP: the sound of {clip} is not in {film} (best {best:.3f} at picture {at:.2f})")
    return round(at)


def part(film, first, count):
    """The sound of `count` pictures of the film from picture `first` on (bytes); before its beginning is silence."""
    with wave.open(film) as v:
        if v.getparams()[:3] != (1, 2, st.FPS * st.SPF):
            raise SystemExit(f"STOP: {film} is not mono, 16 bits, 48,000 samples a second")
        silent = min(max(0, -first), count)
        v.setpos(min(max(0, first) * st.SPF, v.getnframes()))
        return b"\0\0" * (silent * st.SPF) + v.readframes((count - silent) * st.SPF)


def same(a, b):
    """Is it the same sound? Two tries of a clip may only be compared, and exchanged, when it is."""
    x, rate = sound(a)
    y, other = sound(b)
    if rate != other:
        return False
    n = min(len(x), len(y))
    x, y = x[:n] - x[:n].mean(), y[:n] - y[:n].mean()
    return (x * y).sum() / ((x * x).sum() * (y * y).sum() + 1) ** 0.5 > 0.98


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    print(place(*sys.argv[1:]))
