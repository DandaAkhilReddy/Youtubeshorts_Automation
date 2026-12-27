"""setlate.py <work> [<id> ...]: measures how early the lips of each clip are, and writes the correction into job.json.

WHY. In the clips of the model the lips come about 78 ms before the sound, 2 pictures of 1/25 s, whatever the clothes or
the language (real phone videos measured the same way: 3 ms). You do not see what is wrong, you only feel that it is
dubbed. SyncNet's distance falls from 12.3 to 7.9 when the clip is shown that much later. So the clip moves; the voice
stays where it is.
"late" in job.json: -1.5 means "show the clip 1.5 of its pictures later"; make.py cut and make.py line do it. The film
shows the 25 pictures of a clip in 30 of its own, so a picture is 18 ms old on average when it is seen: taken off here.
A measure that is not sure (confidence under 4) or far away (under 30 ms, over 150) is not used: such a clip gets the
common -1.5. Also writes <work>/lips.json. LOOK behind a line: judge this clip with lipjudge.py.
Free, on the processor. Needs lips/setup.sh once.
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sync as S  # noqa: E402

import numpy as np  # noqa: E402

OLD = 18  # ms


def correction(best_ms, sure):
    """-> pictures, in quarters"""
    return round((-best_ms + OLD) / 40 * 4) / 4 if sure >= 4 and 30 <= best_ms <= 150 else S.C.LATE


def main(work, only=()):
    work = work.rstrip('/')
    out = work + '/lips.json'
    R = S.C.read_json(out) if os.path.exists(out) else {}
    for n, clip, voice in S.works_clips(work):
        if only and n not in only:
            continue
        M = S.measure(clip, voice)
        if M is None:
            print(n, 'no face')
            continue
        m = S.curve(M).mean(1)
        best, sure = S.best(m), float(np.median(m) - m.min())
        late = correction(best, sure)
        shown = float(np.interp(-late * 40 + OLD, np.arange(-20, 21) * 20, m))
        R[n] = {
            'best_ms': round(best),
            'distance_best': round(float(m.min()), 2),
            'distance_as_shown': round(shown, 2),
            'confidence': round(sure, 2),
            'late': late,
        }
        look = '  LOOK' if shown > 9.6 or sure < 4.5 else ''
        print(
            f'{os.path.basename(work)} {n}: lips {best:+.0f} ms early, shown {-late * 40:.0f} ms later | '
            f'distance {shown:.2f}, confidence {sure:.2f}{look}',
            flush=True,
        )
    S.C.write_json(out, R)
    J = S.C.read_json(work + '/job.json')
    for m in J['moments']:
        if m['id'] in R:
            m['late'] = R[m['id']]['late']
    S.C.write_json(work + '/job.json', J)


if __name__ == '__main__':
    if len(sys.argv) < 2 or not os.path.exists(sys.argv[1] + '/job.json'):
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2:])
