#!/usr/bin/env python3
"""cloud.py: one look at everything that is rented, and one command that ends it all.

  cloud.py check        is news/config.json filled in, is az signed in, how many processor cores Azure allows in each region,
                        and would it take an order from this sign-in
  cloud.py running      what exists at this moment in your resource group (asked from Azure itself, not from our files),
                        and which Databricks runs are not booked yet. Do this at the end of every day
  cloud.py down         ends every machine of every tool, deletes it, brings what was finished, books the cost; then looks.
                        First it stops a fleet.py that is at work or still asks for a card: it would order again
  cloud.py cost         today in the money book, and Azure's own bill of this month
  cloud.py fits [<films> [<seconds>]] | fits can <dollars> [<films>]      does the work of a day fit into what is left of
                        your limits, and what to leave out first (money/budget.py)
All of it is free. Needs az, signed in.
"""

import contextlib
import fcntl
import json
import os
import re
import signal
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import settings  # noqa: E402

# names of what costs money while it exists; network, identity and storages without a number stay and are (nearly) free
RENTED = re.compile(r'^(vm-|shutdown-computevm-)')


def az(*a):
    more = ['--subscription', settings.SUBSCRIPTION] if settings.SUBSCRIPTION else []
    r = subprocess.run([settings.AZ, *a, *more, '-o', 'json', '--only-show-errors'], capture_output=True, text=True)
    if r.returncode:
        sys.exit('Azure could not be asked: ' + (r.stderr or r.stdout).strip()[-600:])
    return json.loads(r.stdout or 'null')


def tool(*a):
    """one of our tools, with its output -> its exit code"""
    return subprocess.run([sys.executable, os.path.join(HERE, a[0]), *a[1:]]).returncode


def check():
    subprocess.run([sys.executable, HERE + '/settings.py'])
    if settings.missing():
        return 1
    print('signed in to: ' + az('account', 'show')['name'])
    for r in settings.REGIONS:
        q = {x['name']['value']: (x['currentValue'], x['limit']) for x in az('vm', 'list-usage', '-l', r)}
        cores, card = q.get('cores', (0, 0)), q.get('StandardNCADSA100v4Family', (0, 0))
        print(
            f'{r}: {cores[0]} of {cores[1]} processor cores in use (each drawing computer needs 8); A100: {card[1]} (24 needed)'
        )
    print('more cores: Azure portal, "Quotas"; free, usually answered within a day')
    return tool('vm/vm.py', 'ask')


def rented():
    return sorted(x['name'] for x in az('resource', 'list', '-g', settings.GROUP) if RENTED.match(x['name']))


def open_runs():
    p = settings.MONEY + '/ledger.json'
    if not os.path.exists(p):
        return []
    with open(p, encoding='utf-8') as f:
        return [f'{x["job"]} ({x["gpu"]})' for x in json.load(f) if not x.get('done')]


def fleets():
    """every fleet.py that is at work or asks for a card: (what for, its number). It holds a lock as long as it lives"""
    out = []
    for on in ('both', 'databricks', 'azure'):  # "both" first: it starts the other two
        with contextlib.suppress(FileNotFoundError), open(f'{settings.STATE}/fleet/{on}.lock') as f:
            try:
                fcntl.flock(f, fcntl.LOCK_SH | fcntl.LOCK_NB)
            except BlockingIOError:
                out.append((on, int(f.read() or 0)))
    return out


def end_fleets(patience=1500):
    """tells them to stop, one after the other; each switches its cards off and fetches what is finished"""
    told, end = set(), time.time() + patience
    while f := fleets():
        on, pid = f[0]
        if pid and pid not in told:
            print(f'--- fleet.py for {on} (pid {pid}) is told to stop; it ends its cards itself: some minutes', flush=True)
            told.add(pid)
            with contextlib.suppress(ProcessLookupError):
                os.kill(pid, signal.SIGTERM)
        if time.time() > end:
            print(f'!!! fleet.py (pid {pid}) DOES NOT END: end it by hand, then cloud.py down once more', flush=True)
            break
        time.sleep(0.5)


def running():
    if settings.missing() and settings.DATABRICKS:
        left = []
    else:
        settings.need_azure()
        left = rented()
    print('rented in Azure: ' + (', '.join(left) or 'nothing'))
    todo = open_runs()
    print('in the money book, not booked yet: ' + (', '.join(todo) or 'nothing'))
    asks = [on for on, _ in fleets()]
    if asks:
        print('a fleet.py is at work or asks for a card: ' + ', '.join(asks))
    if left or todo or asks:
        print('It costs money while it is there. cloud.py down ends everything')
    return 1 if left or todo or asks else 0


def down():
    azure = not settings.missing()
    if not azure and not settings.DATABRICKS:
        settings.need_azure()
    end_fleets()
    if azure:
        for g in settings.FARMS:
            print(f'--- drawing group {g}', flush=True)
            tool('farm/farm.py', 'down', '--group', g)
        for t in ('cutfarm', 'bench'):
            print(f'--- {t}', flush=True)
            tool(f'{t}/{t}.py', 'down')
        for run in sorted({m[1] for n in rented() if (m := re.match(r'vm-presenter-(\d+)', n))}):
            print(f'--- graphics card, run {run}', flush=True)
            tool('vm/vm.py', 'down', run)
    if settings.DATABRICKS:
        print('--- Databricks: runs that are not booked', flush=True)
        tool('dbx/dbx.py', 'settle')
    return running()


def cost():
    tool('money/guard.py', 'today')
    return tool('money/report.py') if settings.GROUP else 0


if __name__ == '__main__':
    if sys.argv[1:2] == ['fits']:
        sys.exit(tool('money/budget.py', *sys.argv[2:]))
    do = {'check': check, 'running': running, 'down': down, 'cost': cost}
    sys.exit(do[sys.argv[1]]() if len(sys.argv) == 2 and sys.argv[1] in do else __doc__)
