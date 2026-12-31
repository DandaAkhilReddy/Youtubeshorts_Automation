"""report.py [<day> ...]: what Azure really charges for the films, per UTC day, as a table (Markdown), from Azure's own records.

Without a day: the whole month until today, the last four days as rows, the days before them as one (in the first days of a
month also the last days of the old one). Reads Azure once (fetch.py, read-only) and gives the numbers to guard.py, which counts
with them from then on: call it every morning. A day is final about one day after it ended.
"""

import collections, importlib.util, json, os, subprocess, sys, time

H = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(H))
import settings

settings.need_azure()
ONLY = {x['name']: x.get('only', '') for x in settings.BILL_GROUPS if not isinstance(x, str)}
D = lambda n: time.strftime('%F', time.gmtime(time.time() - n * 86400))
ALL = not sys.argv[1:]
days = sorted(sys.argv[1:] or [d for d in map(D, range(34)) if d >= min(D(0)[:8] + '01', D(3))])
r = subprocess.run([sys.executable, '-I', H + '/fetch.py', days[0], days[-1]], capture_output=True, text=True)
o = json.load(open(settings.folder('bill') + '/raw.json'))
if 'FAILED' in r.stdout or r.returncode or o['from'] != days[0] or o['to'] != days[-1]:
    sys.exit("Azure's records do not answer now, ask again in five minutes:\n" + r.stdout[-300:] + r.stderr[-300:])
KIND = lambda x: (
    'Photographs'
    if x['Meter'].startswith('Image ')
    else (
        'Graphics cards'
        if 'DBU' in x['Meter'] or 'NC' in x['Meter'] or 'A100' in x['Meter']
        else (
            'Network'
            if x['ServiceName'] in ('NAT Gateway', 'Bandwidth', 'Virtual Network')
            else 'Rented computers' if x['ServiceName'] == 'Virtual Machines' or 'Disk' in x['Meter'] else 'Storage'
        )
    )
)
C = ('Photographs', 'Graphics cards', 'Rented computers', 'Network', 'Storage')
t = {d: collections.Counter() for d in days}
lines = {d: [] for d in days}
for g, rows in o['groups'].items():
    for x in rows or []:
        d = str(x['UsageDate'])
        d = f'{d[:4]}-{d[4:6]}-{d[6:]}'
        c = x.get('c', x.get('Cost', 0))
        # the rest of that group belongs to other work of yours
        if d not in t or ONLY.get(g, '') not in x['Meter']:
            continue
        t[d][KIND(x)] += c
        if c > 0:
            lines[d].append([c, x['Meter'], x.get('q', x.get('UsageQuantity', 0))])
# the lock keeps the bill, for every computer
sp = importlib.util.spec_from_file_location('guard', H + '/guard.py')
G = importlib.util.module_from_spec(sp)
sp.loader.exec_module(G)
print("| Azure, by day (UTC) | " + ' | '.join(C) + ' | Total |\n|' + '---|' * (len(C) + 2))


def row(name, c, bold='**'):
    print(f'| {name} | ' + ' | '.join(f'{c[k]:.2f}' for k in C) + f' | {bold}{sum(c.values()):.2f}{bold} |')


total = lambda some: sum((t[d] for d in some), collections.Counter())
old = days[:-4] if ALL else []
if old:
    row(f'{old[0]} to {old[-1]}', total(old))
for d in days:
    if d not in old:
        row(d + ('' if d < D(1) else ', so far'), t[d])
    G.keep(d, o['at'], lines[d])
month = days[-1][:7]
if ALL:
    row(f'**{month} until now**', total(d for d in days if d[:7] == month))
    top = G.limits(days[-1])[2]
    print(
        ''
        if top == float('inf')
        else f'\nyour limit for {month}: {top:.0f} dollars and a sixtieth that is never planned'
    )
over = [d for d in days[-4:] if sum(t[d].values()) > max(G.DAY, G.yes('day', d))]
print(
    f"\nread {o['at']} UTC" + ''.join(f'\n!!! {d} is over your limit of {G.DAY:.0f} dollars for one day' for d in over)
)
