"""moments.py: in which order the clips are made, and what happens when one fails or the time runs out.

Used by render.py. It decides only WHAT is made next, never HOW, so it can be tested without a graphics card.
A clip is made of pieces ("windows") of 81 pictures; each one goes on from the last 9 pictures of the one before. A clip
is begun only when all of it still fits before the deadline: half a clip is paid for and worth nothing. After a failure
everything that depends on it is left out, and the next clip goes on.
"""

import time
import traceback


def run(clips, window, join, log, clean=lambda: None, unread=None, end=9e12, first=90, now=time.time):
    """clips: the list of orders/tasks.json. window(clip, n) makes piece n, join(clip) lays the pieces together.
    unread: {instruction: why it could not be read}. end: when the machine must be free (seconds since 1970).
    first: how long a piece takes, guessed before the first one is made. -> {clip: "made" | why it was not made}"""
    unread, result, times, ties, slow = unread or {}, {}, [], [], 0
    for c in clips:
        name, t = c['clip'], now()
        if c['instruction'] in unread:
            result[name] = f'its instruction could not be read: {unread[c["instruction"]]}'
            log(f'CLIP {name} FAILED: {result[name]}')
            continue
        piece = max(times[-3:]) * 1.05 if times else first
        need = c['windows'] * piece + (max(ties[-3:]) if ties else 25)
        if t + need > end:
            result[name] = f'no time: {need:.0f} s needed, {end - t:.0f} s left'
            log(f'CLIP {name} NO TIME: {result[name]}')
            continue
        step = ''
        try:
            for n in range(1, c['windows'] + 1):
                step, t = f'piece {n}', now()
                window(c, n)
                if now() - t > 5:
                    times.append(now() - t)  # a piece that was there already says nothing about the speed
            step, t = 'laying the pieces together', now()
            join(c)
            ties.append(now() - t)
            result[name], slow = 'made', 0
            log(f'CLIP {name} MADE')
        except Exception as e:
            result[name] = f'{step}: {repr(e)[:300]}'.replace('\n', ' ')
            log(f'CLIP {name} FAILED: {result[name]}\n{traceback.format_exc()}')
            slow = slow + 1 if now() - t > 20 else slow
            try:
                clean()
            except Exception:
                pass
            if slow >= 3:
                log('GIVING UP: three clips in a row failed after a long time')
                break
    for c in clips:
        result.setdefault(c['clip'], 'not begun')
    return result
