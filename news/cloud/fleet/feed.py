"""feed.py <job>: runs ON a rented graphics card (card.sh starts it): makes clips as they are handed out, one after the other.

Why not simply ../../presenter/gpu/start.sh? Loading the model takes minutes of card time. This program loads it once and
then waits for more, so that several cards can share the work of a whole day: whoever is free gets the next clip.

It lies beside the programs of presenter/gpu (render.py, moments.py ...) and uses their Maker and their loop unchanged.
  orders/                       tasks.json (settings, instructions), voices, pictures, trained parts: everything that any
                                clip of this day needs; without a list of clips
  $VOL/in/feed/<job>/NN.json    the clips, in the order they come: {"clips": [...]} or {"stop": true}
  $VOL/out/clips/               the finished clips, windows/ (single pieces: another card goes on from them)
DEADLINE (seconds since 1970): no clip is begun that does not fit before it.
"""

import json
import os
import sys
import time
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)


class Live:
    """A list of clips that is still growing: going through it waits for the next file. The second time it is over."""

    def __init__(self, folder, wait=1.0, now=time.time, end=9e12):
        self.folder, self.wait, self.now, self.end, self.seen, self.over = folder, wait, now, end, [], False
        self.begun = False

    def __iter__(self):
        if self.begun:
            yield from list(self.seen)
            return
        self.begun, n = True, 1
        while not self.over and self.now() < self.end:
            path = f'{self.folder}/{n:02d}.json'
            try:
                with open(path, encoding='utf-8') as f:
                    J = json.load(f)
            except (FileNotFoundError, ValueError):  # not there yet, or not whole yet
                time.sleep(self.wait)
                continue
            n += 1
            if J.get('stop'):
                self.over = True
            for c in J.get('clips', []):
                self.seen.append(c)
                yield c


def main(job):
    import moments
    import render

    log, vol = render.log, os.environ['VOL']
    orders, clips = HERE + '/orders', vol + '/out/clips'
    os.makedirs(clips + '/windows', exist_ok=True)
    J = json.load(open(orders + '/tasks.json', encoding='utf-8'))
    M = render.Maker(orders, clips)
    M.settings, unread = J['settings'], {}
    for name, text in J['instructions'].items():
        try:
            M.read_instruction(name, text)
        except Exception as e:
            unread[name] = repr(e)[:300]
            log(f'FAILED instruction {name}\n{traceback.format_exc()}')
    log('READY FOR CLIPS')
    end = float(os.environ.get('DEADLINE') or 9e12)
    first = float(os.environ.get('PIECE_S') or (240 if M.small else 90))
    live = Live(f'{vol}/in/feed/{job}', end=end)
    done = moments.run(live, M.window, M.join, log, M.torch.cuda.empty_cache, unread, end, first)
    M.saver.shutdown(wait=True)
    bad = {k: v for k, v in done.items() if v != 'made'}
    log(f'ALL DONE: {len(done) - len(bad)} clips are made, {len(bad)} are not')
    return bool(bad)


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    code = 1
    try:
        code = main(sys.argv[1])
    except BaseException:
        traceback.print_exc()
    # leave at once: a thread that still waits for something must not keep a paid machine busy
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(int(bool(code)))
