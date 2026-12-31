"""own.py [<day> [<HH:MM>]]: our own money book of one UTC day as a table: what each kind of work cost, before and after the given time.

Free, asks nobody. Azure's own records (report.py) lag by some hours and are the final word.
"""

import json, os, sys, time, collections, calendar

H = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(H))
import settings

C = settings.MONEY
rd = lambda n: json.load(open(f'{C}/{n}')) if os.path.exists(f'{C}/{n}') else []
if sys.argv[1:2] in (['help'], ['--help'], ['-h']):
    sys.exit(print(__doc__))
day = sys.argv[1] if len(sys.argv) > 1 else time.strftime('%F', time.gmtime())
cut = sys.argv[2] if len(sys.argv) > 2 else '00:00'
T = calendar.timegm(time.strptime(f'{day} {cut}', '%Y-%m-%d %H:%M'))
at = lambda t: time.strftime('%F', time.gmtime(t))
g = collections.defaultdict(lambda: [0.0, 0.0])
n = collections.Counter()


def kind(x):
    k = str(x)
    return (
        'Clips of the presenter (graphics cards)'
        if k in ('A10', 'H100') or k.startswith('VM-A100')
        else (
            'Drawing in 4K: data traffic (guessed on the safe side)'
            if k == 'VM-farm-data'
            else (
                'Drawing in 4K (rented computers)'
                if k.startswith('VM-farm')
                else (
                    'Stills and checks (rented computers)'
                    if k.startswith('VM-bench')
                    else 'Cutting out the presenter' if k.startswith('VM-cut') else k
                )
            )
        )
    )


for x in rd('ledger.json'):
    t = x.get('t') or 0
    if at(t) == day:
        k = kind(x.get('gpu'))
        g[k][t >= T] += (x.get('cost') or 0) if x.get('done') else x.get('limit', 0)
        n[k] += 1
for x in rd('money.json'):
    t = x.get('t') or 0
    if at(t) == day:
        k = 'Photographs' if x.get('kind') == 'picture' else x.get('kind')
        g[k][t >= T] += x.get('dollars', 0)
        n[k] += 1
a = sum(v[0] for v in g.values())
b = sum(v[1] for v in g.values())
print(f'| {day} (UTC) | before {cut} | from {cut} on | together |\n|---|---|---|---|')
for k, v in sorted(g.items(), key=lambda kv: -sum(kv[1])):
    print(f'| {k} ({n[k]}) | {v[0]:.2f} | {v[1]:.2f} | {sum(v):.2f} |')
print(f'| **Together** | **{a:.2f}** | **{b:.2f}** | **{a + b:.2f}** |')
