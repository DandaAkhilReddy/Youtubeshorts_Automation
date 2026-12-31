#!/usr/bin/env python3
"""budget.py: the money of the day, before anything is ordered. Free: reads the book and what Azure has billed so far.

  budget.py [<films> [<seconds of a film>]] [--ending]       does it fit into what is left of today and of the month?
                                  (without numbers: 6 films of 75 seconds). --ending: a new last clip for one outfit is made
                                  too, two takes in each language. Ends with 0 when it fits, else with 1 and what to leave out
  budget.py can <dollars> [<films>]      may this be ordered now? <films>: how many films have their clips and are not
                                  drawn yet: what their drawing needs is kept back first. 0: yes, 1: no

guard.py asks your limits before every order anyway. This program looks ahead, so that no film stands half finished in
front of a closed lock. What to leave out first, when it does not fit: 1. second tries of clips that are good already;
2. the test computer (stills are drawn on your own, slower); 3. the oldest story of the day. Never the checks.

The numbers below are what we measured in December 2026 for films of the whole screen with 30 to 45 seconds of effects, the
presenter 40 % of the time: a day of six films (three stories, two languages) of 75 seconds costs about 18 dollars with them.
Write your own numbers in as soon as you have them: guard.py today and report.py say them.
"""

import calendar
import math
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import guard  # noqa: E402

SHARE = 0.40  # of a film in which the presenter speaks
LAST = 4.5  # seconds of the last clip: it is made once for each outfit and language, so it is not paid again
BEFORE = 2.6  # seconds of sound before each block that are made with it
CARD = 0.046  # dollars for a second of the presenter, on an H100 or an A100
START = 0.50  # every start of a card
TRIES = 0.10  # of the clips, once more with another seed
BENCH = 2.50  # the computers for stills, checks and effects, for a day of three stories
CUT, DRAW, REDRAW = 0.08, 0.34, 0.18  # a film: cutting the presenter out; drawing in 4K; its repairs after the checks
TRAFFIC = 0.30  # a film: what goes out of the storage's region to your computer, guessed on the safe side
REST = 1.20  # a day: storage, disks, addresses
ENDING = 0.80
KEEP = 0.90  # what the drawing order of one film reserves
HOUR = 7.0  # dollars an hour of the card


def price(films, seconds, ending=False):
    """what this many films cost, part by part"""
    some = films > 0
    clips = films * max(0, seconds * SHARE - LAST + BEFORE) * CARD
    return {
        'the clips': clips + START * some,
        **({'the new last clip': ENDING} if ending else {}),
        'second tries': (clips * TRIES + START) * some,
        'stills, checks, effects': BENCH * some,
        'cutting out': films * CUT,
        'drawing in 4K': films * DRAW,
        'drawing repairs': films * REDRAW,
        'traffic': films * TRAFFIC,
        'storage, disks, addresses': REST,
    }


def minutes(parts):
    """how long one card may run for all clips of the day: what they need, a fifth more, and its start"""
    return math.ceil((parts['the clips'] + parts.get('the new last clip', 0)) / HOUR * 60 * 1.2 + 8)


def main(a, g=guard, now=None, say=print):
    now = now or time.time()
    ending, a = '--ending' in a, [x for x in a if x != '--ending']
    if a[:1] in (['help'], ['--help'], ['-h']):
        say(__doc__)
        return 0
    can = a[:1] == ['can']
    try:
        numbers = [float(x) for x in (a[1:] if can else a)]
    except ValueError:
        numbers = [-1]
    if len(numbers) > 2 or min(numbers, default=0) < 0 or can and not numbers:
        say(__doc__)
        return 2
    left = g.rest(now)
    if can:
        dollars, films = numbers[0], int((numbers + [0])[1])
        yes = dollars <= left - films * KEEP + 1e-9
        say(
            f'{"YES" if yes else "NO"}: {dollars:.2f} dollars; today {left:.2f} may still be ordered'
            + (f', {films * KEEP:.2f} of it is kept for drawing {films} films that have begun' if films else '')
        )
        return 0 if yes else 1

    d = g.day(now)
    one, pace, month = g.limits(d)
    have, until, n = g.cost(d, now), g.month(d, now), int(d[8:])
    films, seconds = int((numbers + [6])[0]) if numbers else 6, numbers[1] if len(numbers) > 1 else 75
    parts = price(films, seconds, ending)
    need = sum(parts.values()) - REST  # that part stands in the book for every day already
    say(
        f'{d} (UTC): {have:.2f} dollars at most so far; '
        + ('no limit for a day' if one >= 1e6 else f'{left:.2f} may still be ordered ({one:.0f} a day)')
    )
    days = calendar.monthrange(int(d[:4]), int(d[5:7]))[1]
    say(
        f'the month: {until:.2f} dollars until now'
        + (f' of {month:.0f}' if month < math.inf else ', no limit')
        + f'; {until / n:.2f} a day on average'
        + (f', on this way {until / n * days:.0f} at its end' if n > 2 else '')
        + (f'; the pace allows {pace:.2f} a day' if pace < math.inf else '')
    )
    say(f'{films} films of {seconds:.0f} seconds: ' + ', '.join(f'{k} {v:.2f}' for k, v in parts.items()))
    say(f'together {sum(parts.values()):.2f} dollars, {sum(parts.values()) / max(1, films):.2f} a film')
    say(f'one card for all of it: --cards 1 --minutes {minutes(parts)}')
    if need <= left:
        say('IT FITS')
        return 0
    more = parts['second tries'] + parts['drawing repairs']
    if need - parts['second tries'] <= left:
        say('IT DOES NOT FIT: leave out second tries of clips that are good')
        return 1
    k = films
    while k > 0:
        p = price(k, seconds, ending)
        if sum(p.values()) - REST - p['second tries'] <= left:
            break
        k -= 1
    say(f'IT DOES NOT FIT: {k} films fit today, the newest stories first (repairs and second tries need {more:.2f})')
    return 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
