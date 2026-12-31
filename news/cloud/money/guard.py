"""guard.py: the money book of everything that is rented: graphics cards, computers, downloads, bought pictures.

Every tool of news/cloud writes its order in here BEFORE it orders anything, with the most it can cost, and books the
real cost when the machine is gone. So nothing is forgotten, and your limits (news/config.json, cloud.limit_a_day and
cloud.limit_a_month; null: none) hold for all tools and all computers together. Three rules stand in front of every order:
  the day     never more than limit_a_day on one UTC day;
  the month   never more than limit_a_month, and a sixtieth of it (5 of 300) is never planned, because Azure's records come
              one or two days late;
  the pace    (only with a limit for the month; "pace": false switches it off) the sum since the 1st may not run ahead of the
              same share for every day. So the money cannot be gone before the month is over, and what a cheap day leaves
              over is there for a dearer one, up to the limit of the day (without one: up to one more share).

  guard.py today [YYYY-MM-DD]                what was spent or is reserved on a day, and what Azure may bill at most
  guard.py rest                              only the number of dollars that may still be reserved today
  guard.py bill [YYYY-MM-DD]                 Azure's own bill for that day next to this count (it runs some hours behind)
  guard.py allow <dollars> --day YYYY-MM-DD --why "..."      this one day may cost more than your limit; --month YYYY-MM:
                                             this one month. A day never opens the month
  guard.py ask picture <n> --what "..."      notes n bought pictures; ends with 1 when your limit refuses them
  guard.py ask download <GB> --what "..."    the same for a big download by a rented graphics card

How it counts, always on the safe side, because Azure's own bill has to stay inside the limit:
  - every run counts 5 % dearer than measured here (Azure once billed a few percent more than the minutes said),
    0.80 a day for storage, addresses, disks and data, and 0.50 that is never planned;
  - a run that crosses midnight (UTC) counts on both days, with the part that can lie there. A Databricks job may wait
    90 minutes for its machine; once it has ended, its real hours count;
  - where Azure's bill knows more than this book, the difference is added and stays added;
  - a day that has been over for more than 24 hours counts as Azure billed it. A bill far below this book is not
    believed: its lines may still be missing (our finished days were 74 to 93 % of this count).
Also without a limit nothing may be ordered while a machine is past its time and not booked (it may still cost money),
while an entry makes no sense, or while a stored bill cannot be read.

The tools reserve with order(): one lock for the whole computer, the entry goes into the shared book, then the book is
read again; whoever sees that the day is now too full takes its own entry back before anything is started.
Files: WORK/cloud/money/ledger.json (machines), money.json (pictures, downloads), allow.json, bill-<day>.json.
books.py shares them through your storage account. Needs: the az tool for the bill, nothing else.
"""

import calendar, contextlib, fcntl, hashlib, json, math, os, re, subprocess, sys, tempfile, threading, time, types

H = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(H))
import settings

B = os.environ.get('VM_MONEY') or settings.MONEY
M, L, Y = B + '/money.json', B + '/ledger.json', B + '/allow.json'
DAY = 1e6 if settings.LIMIT is None else float(settings.LIMIT)
MONTH, PACE = math.inf if settings.MONTH is None else float(settings.MONTH), settings.PACE
BEGAN = None  # the first day that counts; None: the day of the first entry
PICTURE, GB = 0.27, 0.045
MORE, FIX, KEEP, LONG = 1.05, 0.80, 0.50, 4 * 3600  # LONG: no run is longer
# seconds a machine may begin after its entry: an own machine (VM-...), a Databricks job (dbx.py lets it wait 90
# minutes)
OWN, LATE = 900, 5400 + 900
# one for all programs of this computer and for every copy of these books
LOCK = os.path.join(tempfile.gettempdir(), 'news-money.lock')


def books():
    import importlib.util

    sp = importlib.util.spec_from_file_location('books', H + '/books.py')
    m = importlib.util.module_from_spec(sp)
    sp.loader.exec_module(m)
    return m


@contextlib.contextmanager
def locked():
    """the one lock; may be taken again inside itself"""
    s = sys.modules.setdefault('_azure_money_lock', types.SimpleNamespace(r=threading.RLock(), n=0, f=None))
    with s.r:
        if not s.n:
            os.makedirs(B, exist_ok=True)
            s.f = open(LOCK, 'a')
            fcntl.flock(s.f, fcntl.LOCK_EX)
        s.n += 1
        try:
            yield
        finally:
            s.n -= 1
            if not s.n:
                s.f.close()


def wr(p, x):
    """whole or not at all: on a full disk the old file stays and the error is seen"""
    q = f'{p}.{os.getpid()}.tmp'
    try:
        with open(q, 'w') as f:
            json.dump(x, f, indent=1)
            f.flush()
            os.fsync(f.fileno())
        os.replace(q, p)
    except BaseException:
        if os.path.exists(q):
            os.remove(q)
        raise


def load(p):
    return json.load(open(p)) if os.path.exists(p) else []


def rows():
    for x in load(L):
        if x.get('t'):
            yield x['t'], 'gpu', (x.get('cost') or 0) if x.get('done') else x['limit'], x['job'] + ' ' + x['gpu'] + (
                '' if x.get('done') else ' (reserved)'
            )
    for x in load(M):
        yield x['t'], x['kind'], x['dollars'], x['what']


def day(t):
    return time.strftime('%Y-%m-%d', time.gmtime(t))


def spent(d=None, a=0, b=9e12):
    return sum(r[2] for r in rows() if (d is None or day(r[0]) == d) and a <= r[0] < b)


def own(x):
    return str(x.get('gpu', '')).startswith('VM-')


def late(x):
    return OWN if own(x) else LATE


def overdue(x, now):
    return (
        bool(x.get('t'))
        and not x.get('done')
        and now > x['t'] + late(x) + float(x.get('minutes') or 0) * 60 + (0 if own(x) else 900)
    )


def parts(now):
    """every entry on the safe side: kind, start, seconds it may run, how much later it may begin, dollars, still
    open"""
    for x in load(L):
        if not x.get('t'):
            continue
        k, t, m = 'computer' if own(x) else 'gpu', x['t'], float(x.get('minutes') or 0) * 60
        if x.get('done'):
            s = x.get('seconds') or m or 3600
            a = x.get('began')
            yield k, a or t, s, 300 if a else late(x), (x.get('cost') or 0) * MORE, False
        # nobody has ended or booked it: it may have cost money until now
        elif overdue(x, now):
            s = now - t if own(x) else min(now - t, m + 5400)
            yield k, t, s, late(x), max(1, s / (m or 3600)) * x['limit'] * MORE, True
        else:
            yield k, t, m or 3600, late(x), x['limit'] * MORE, True
    for x in load(M):
        yield x['kind'], x['t'], 0, 0, x['dollars'], False


def share(t, s, d, wait=OWN):
    """how much of a run of s seconds, entered at t, can lie on the UTC day d (it may begin up to `wait` seconds
    later): 0 to 1"""
    if not s:
        return float(day(t) == d)
    a = calendar.timegm(time.strptime(d, '%Y-%m-%d'))
    return min(1.0, max(0.0, min(t + s + wait, a + 86400) - max(t, a)) / s)


def billfile(d):
    return os.path.join(os.path.dirname(M), f'bill-{d}.json')


def real(d):
    """Azure's bill for the day as it was last read (bill): {'at', 'lines', 'extra'}, or None. It only grows, so it
    is the least that the day costs. ValueError when the file is there but makes no sense"""
    if not os.path.exists(billfile(d)):
        return None
    try:
        b = json.load(open(billfile(d)))
        return {
            'at': str(b.get('at', '')),
            'lines': [[float(x[0]), str(x[1]), x[2]] for x in b['lines']],
            'extra': {str(k): float(v) for k, v in (b.get('extra') or {}).items()},
        }
    except (KeyError, TypeError, IndexError, AttributeError) as e:
        raise ValueError(repr(e))


def kind(meter):
    return next(
        (
            k
            for k, r in (
                ('picture', r'^Image '),
                ('gpu', r'DBU'),
                ('download', r'Data Processed|Gateway'),
                ('computer', r'[ _]v\d+\b|^NC\d|Disk|IP Address|Public IP|Data Transfer'),
            )
            if re.search(r, meter)
        ),
        'rest',
    )


def counted(d, now):
    """dollars of the day by kind as the books know them, and how much of it is still open"""
    K, o = {'rest': FIX}, 0
    for k, t, s, w, c, still in parts(now):
        v = c * share(t, s, d, w)
        K[k] = K.get(k, 0) + v
        o += v * still
    return K, o


def hidden(d, b, K):
    """what the bill knows and the books do not, by kind; the most that was ever seen for the day (runs booked later
    must not cover it)"""
    B = {}
    for x in b['lines']:
        k = kind(x[1])
        B[k] = B.get(k, 0) + x[0]
    # FIX is for storage and for the disks, addresses and data
    room = max(0, FIX - B.get('rest', 0))
    e = {k: v - K.get(k, 0) - (room if k == 'computer' else 0) for k, v in B.items()}
    return {k: v for k in {*e, *b['extra']} if (v := max(e.get(k, 0), b['extra'].get(k, 0))) > 1e-6}


def most(d, now=None):
    """what Azure may bill for the day with everything that is entered"""
    K, o = counted(d, now or time.time())
    n = sum(K.values())
    try:
        b = real(d)
    except ValueError:
        b = None  # stop() refuses every order then
    return n if b is None else max(n + sum(hidden(d, b, K).values()), sum(x[0] for x in b['lines']) + o)


# the days on which something that begins now can cost money: it has to fit into each of them completely
def days(now):
    return sorted({day(now), day(now + LATE + LONG)})


# what you allowed for a day or a month (allow)
def yes(k, v):
    return max([float(x['dollars']) for x in load(Y) if x.get(k) == v], default=0.0)


def until(d, a):
    t = calendar.timegm(time.strptime(a, '%Y-%m-%d'))
    e = calendar.timegm(time.strptime(d, '%Y-%m-%d'))
    return [day(x) for x in range(t, e + 1, 86400)]


def cost(d, now):
    """what a day cost: Azure's own bill once it was read a day after the end of the day, else this count on the safe
    side. A bill far below the book is not believed"""
    try:
        b = real(d)
    except ValueError:
        b = None
    end = calendar.timegm(time.strptime(d, '%Y-%m-%d')) + 86400
    try:
        late_enough = b and calendar.timegm(time.strptime(b['at'], '%Y-%m-%d %H:%M')) > end + 86400
    except ValueError:
        late_enough = False
    if late_enough:
        since = calendar.timegm(time.strptime(b['at'], '%Y-%m-%d %H:%M')) - end
        booked = sum(counted(d, now)[0].values()) - FIX
        return max(sum(x[0] for x in b['lines']), booked * (0.7 if since < 3 * 86400 else 0.5))
    return most(d, now) if d >= min(began(), day(now)) or b or any(day(p[1]) == d for p in parts(now)) else 0.0


def began():
    return BEGAN or min([day(r[0]) for r in rows()] or ['9999-12-31'])


def limits(d):
    """what may be spent without asking: dollars for the day d, for a day on average (the pace), for its month"""
    if MONTH == math.inf:
        return DAY, math.inf, math.inf
    top = max(MONTH, yes('month', d[:7]))
    top -= top / 60
    days_ = calendar.monthrange(int(d[:4]), int(d[5:7]))[1]
    return DAY, top / days_ if PACE else math.inf, top


def rooms(d, now=None):
    """your limits for a day: (what, dollars so far, dollars allowed): the day itself, its month, and the pace"""
    now = now or time.time()
    one, average, top = limits(d)
    m = d[:7]
    first = max(min(began(), day(now)), m + '-01')
    y = yes('day', d)
    have = {x: cost(x, now) for x in (until(d, m + '-01') if top < math.inf else [d])}
    r = [(f'the day {d} (UTC)', have[d], max(one, y))]
    if top < math.inf:
        r.append((f'the month {m}', sum(have.values()), top))
    if average < math.inf:
        # what the days before have left over; a day that was allowed to cost more does not take it from the others
        left = sum(max(average, min(yes('day', x), have[x])) - have[x] for x in have if first <= x != d)
        r.append(
            (
                f'the day {d} by the pace ({average:.2f} a day on average since {first}, so that the money lasts)',
                have[d],
                max(left + (one if one < 1e6 else average), y),
            )
        )
    return r


def month(d, now=None):
    return sum(cost(x, now or time.time()) for x in until(d, d[:7] + '-01'))


def rest(now=None):
    now = now or time.time()
    return (
        0.0
        if stop(now)
        else max(0.0, min(top - KEEP - have for d in days(now) for _, have, top in rooms(d, now)) / MORE)
    )


def stop(now):
    """why nothing at all may be ordered now, else None"""
    num = (
        lambda v, a=0, b=1e6: isinstance(v, (int, float))
        and not isinstance(v, bool)
        and math.isfinite(v)
        and a <= v <= b
    )
    when = lambda v: num(v, 1.79e9, now + 86400)
    for x in load(L):
        w = f'the entry "{x.get("job")}" (run {x.get("run")}) in ledger.json'
        if not (
            when(x.get('t'))
            and num(x.get('minutes'))
            and (
                num(x.get('cost')) and num(x.get('seconds') or 0, 0, 1e8)
                if x.get('done')
                else num(x.get('limit')) and x['minutes'] > 0
            )
            and (x.get('began') is None or when(x['began']))
        ):
            return (
                w
                + ' makes no sense (time, minutes, seconds or dollars): nothing may be ordered until somebody has put it right'
            )
        if overdue(x, now):
            return (
                w
                + f' is past its time and not booked: it may still cost money. End and book it first: '
                + (
                    'farm.py state, or farm.py down'
                    if x['gpu'].startswith('VM-farm')
                    else (
                        'cutfarm.py state, or cutfarm.py down'
                        if x['gpu'].startswith('VM-cut')
                        else (
                            'bench.py state, or bench.py down'
                            if x['gpu'].startswith('VM-bench')
                            else (
                                f'vm.py state {x.get("run")}, or vm.py down {x.get("run")}'
                                if own(x)
                                else 'dbx.py settle'
                            )
                        )
                    )
                )
            )
    for x in load(M):
        if not (when(x.get('t')) and num(x.get('dollars'))):
            return f'the entry "{x.get("what")}" in money.json makes no sense: nothing may be ordered until somebody has put it right'
    for x in load(Y):
        if not (
            num(x.get('dollars'), 0, 1000) and str(x.get('words') or '').strip() and (x.get('day') or x.get('month'))
        ):
            return f'the entry "{x.get("words")}" in allow.json makes no sense: nothing may be ordered until somebody has put it right'
    for d in {*days(now), *until(days(now)[-1], day(now)[:7] + '-01')}:
        try:
            real(d)
        except ValueError:
            return f'{billfile(d)} is there but cannot be read: guard.py bill {d} writes it again'


def over(now=None, dollars=0.0):
    """None while the days, and an approved plan, have room for `dollars` more, else the reason"""
    now = now or time.time()
    why = stop(now)
    if why:
        return why
    n, name, have, top, d = max(
        (h + dollars * MORE + KEEP - t, w, h, t, d) for d in days(now) for w, h, t in rooms(d, now)
    )
    if n > 1e-6:
        need = have + dollars * MORE + KEEP
        if name.startswith('the month'):
            need *= 60 / 59  # what is never planned of a month comes on top
        return (
            f'OVER YOUR LIMIT (nothing was ordered): {name} could already cost {have:.2f} dollars, this could cost {dollars * MORE:.2f} more, and {KEEP:.2f} is never planned; the limit is {top:.0f} ({rest(now):.2f} may still be reserved). To allow it for this once: guard.py allow {math.ceil(need)} '
            + (f'--month {d[:7]}' if name.startswith('the month') else f'--day {d}')
            + ' --why "..."'
        )


def check(dollars, now=None):
    """None when allowed, else the reason."""
    if not 0 < dollars < 1e6:
        return f'an order for {dollars} dollars makes no sense'
    return over(now, dollars)


def order(p, entries, dollars, more=None):
    """notes the entries in the book p (L or M) when the day has room for `dollars` -> None, or the reason why not;
    after a reason nothing may be started. more(book): another limit, asked under the same lock"""
    os.makedirs(os.path.dirname(p), exist_ok=True)
    renew()
    b = books()
    same = lambda x, e: (x.get('t'), x.get('job'), x.get('what')) == (e['t'], e.get('job'), e.get('what'))

    def back(why):
        d = load(p)
        for x in d:
            if any(same(x, e) for e in entries):
                x.update(
                    {'done': True, 'seconds': 0, 'cost': 0, 'failed': why[:300]}
                    if p == L
                    else {'dollars': 0, 'fixed': 'taken back, nothing was ordered: ' + why[:300]}
                )
        wr(p, d)

    with locked():
        b.sync(True)
        d = load(p)
        why = more and more(d) or check(dollars)
        if why:
            return why
        try:
            # first written, then everything read again: of two orders at the same moment on two computers at least
            # one sees the other
            wr(p, d + entries)
            b.sync(True)
            b.sync(True)
            have = load(p)
            why = (
                'the entry is not in the book'
                if not all(any(same(x, e) and not x.get('done') for x in have) for e in entries)
                else over()
            )
        except BaseException:
            back('the shared book could not be written, or the program was stopped')
            raise
        if why:
            back(why)
            b.sync()
            return 'somebody else ordered at the same moment: ' + why


def note(kind, dollars, what):
    if not 0 < dollars < 1e6:
        return f'an order for {dollars} dollars makes no sense'
    c = math.ceil(dollars * 1000 - 1e-6) / 1000
    return order(
        M,
        [
            {
                't': time.time(),
                'at': time.strftime('%F %H:%M:%SZ', time.gmtime()),
                'kind': kind,
                'dollars': c,
                'what': what,
            }
        ],
        c,
    )


def allow(dollars, words, d=None, m=None):
    """you allow this number for one day or one month -> None, or what is wrong"""
    if not (re.fullmatch(r'\d{4}-\d\d-\d\d', d or '') and not m or re.fullmatch(r'\d{4}-\d\d', m or '') and not d):
        return 'for which day (--day YYYY-MM-DD) or month (--month YYYY-MM)?'
    if not 0 < dollars <= 1000:
        return f'{dollars} dollars for a {"month" if m else "day"} makes no sense'
    if len(words.strip()) < 2:
        return 'the reason is missing (--why)'
    b = books()
    with locked():
        b.sync(True, names=('allow.json',))
        wr(
            Y,
            load(Y)
            + [
                {
                    't': time.time(),
                    'at': time.strftime('%F %H:%M:%SZ', time.gmtime()),
                    'what': d or m,
                    ('day' if d else 'month'): d or m,
                    'dollars': dollars,
                    'words': words.strip(),
                }
            ],
        )
        b.sync(True, names=('allow.json',))


def keep(d, at, lines):
    """a new answer of Azure's bill: stored for the lock, here and in the shared book, with what the books did not
    know"""
    with locked():
        try:
            o = real(d) or {'extra': {}}
        except ValueError:
            o = {'extra': {}}
        b = {'at': at, 'lines': lines, 'extra': o['extra']}
        b['extra'] = {k: round(v, 4) for k, v in hidden(d, b, counted(d, time.time())[0]).items()}
        wr(billfile(d), b)
    books().sync(names=(os.path.basename(billfile(d)),))
    return b


def renew():
    """before an order: when the last answer of the bill for today is older than 2 hours, asks once (at most every 20
    minutes). No answer: the books alone decide, as before"""
    if not groups():
        return
    d, f = day(time.time()), os.path.join(os.path.dirname(M), 'bill-asked')
    try:
        b = real(d)
        old = b is None or time.time() - calendar.timegm(time.strptime(b['at'], '%Y-%m-%d %H:%M')) > 7200
        if not old or os.path.exists(f) and 0 <= time.time() - os.path.getmtime(f) < 1200:
            return
        open(f, 'w').close()
        lines = ask(d, (0,))
        if lines is not None:
            keep(d, time.strftime('%F %H:%M', time.gmtime(time.time())), lines)
    except Exception as e:
        print(f"(Azure's bill was not read before this order: {type(e).__name__})", file=sys.stderr)


def groups():
    """the resource groups whose bill is the films': the one of the config, and what stands in bill_groups (a name,
    or {"name": ..., "only": "a word of the meter"} when other work of yours lies in the same group)"""
    more = [(x, '') if isinstance(x, str) else (x['name'], x.get('only', '')) for x in settings.BILL_GROUPS]
    return ([(settings.GROUP, '')] if settings.GROUP else []) + more


def ask(d, waits=(0, 15, 30, 45)):
    """Azure's own bill of a day -> [[dollars, meter, amount], ...], or None when it does not answer. Azure answers
    only a few such questions in some minutes"""
    az = settings.AZ
    body = json.dumps(
        {
            'type': 'ActualCost',
            'timeframe': 'Custom',
            'timePeriod': {'from': d + 'T00:00:00Z', 'to': d + 'T23:59:59Z'},
            'dataset': {
                'granularity': 'Daily',
                'aggregation': {
                    'c': {'name': 'Cost', 'function': 'Sum'},
                    'q': {'name': 'UsageQuantity', 'function': 'Sum'},
                },
                'grouping': [{'type': 'Dimension', 'name': 'Meter'}],
            },
        }
    )
    run = lambda *x: subprocess.run(
        [az, *x], capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=120
    ).stdout
    sub = settings.SUBSCRIPTION or run('account', 'show', '--query', 'id', '-o', 'tsv').strip()

    def q(rg):
        for wait in waits:
            time.sleep(wait)
            try:
                return json.loads(
                    run(
                        'rest',
                        '--method',
                        'post',
                        '--url',
                        f'https://management.azure.com/subscriptions/{sub}/resourceGroups/{rg}/providers/Microsoft.CostManagement/query?api-version=2023-11-01',
                        '--body',
                        body,
                    )
                )['properties']['rows']
            except (ValueError, KeyError, TypeError):
                pass

    got = []
    for rg, only in groups():
        x = q(rg)
        if x is None:
            return None
        got += [[r[0], r[3], r[1]] for r in x if only in r[3] and r[0] > 0]
    return got


def bill(d):
    """Azure's own bill of a day next to this count; the last answer is kept in bill-<day>.json."""
    lines = ask(d)
    if lines is None:
        try:
            o = real(d)
        except ValueError:
            o = None
        if o is None:
            print(
                "Azure's bill does not answer now (it takes only a few questions in some minutes): ask again in five minutes"
            )
            return
        print(f"Azure's bill does not answer now; its last answer, from {o['at']} UTC:")
        lines = o['lines']
    else:
        keep(d, time.strftime('%F %H:%M', time.gmtime(time.time())), lines)
    for c, name, n in sorted(lines, key=lambda x: -x[0]):
        if c > 0.004:
            print(f'  {c:8.2f}  {name} ({n:.1f})')
    t = sum(x[0] for x in lines)
    print(
        f"Azure's bill for {d} so far: {t:.2f} dollars; this count: {spent(d):.2f}, on the safe side {most(d):.2f}"
        + (
            ''
            if t <= max(DAY, yes('day', d))
            else f'   !!! OVER the {max(DAY, yes("day", d)):.0f} dollars for one day: spend nothing more today'
        )
    )


def main(a):
    if a[:1] in (['help'], ['--help'], ['-h']):
        print(__doc__)
        return 0
    if a[:1] == ['allow'] and len(a) >= 2:
        o = lambda k: a[a.index(k) + 1] if k in a else None
        why = allow(float(a[1]), o('--why') or '', o('--day'), o('--month'))
        if why:
            print('NOT NOTED:', why)
            return 1
        print(f'noted: {o("--day") or o("--month")} may cost up to {float(a[1]):.2f} dollars')
        return 0
    if a[:1] == ['ask'] and len(a) >= 3:
        what = a[a.index('--what') + 1] if '--what' in a else ''
        n = float(a[2])
        why = note(a[1], n * {'picture': PICTURE, 'download': GB}[a[1]], f'{a[2]} x {what}')
        if why:
            print('REFUSED:', why)
            return 1
        print(f'allowed; Azure may bill at most {most(day(time.time())):.2f} dollars today')
        return 0
    if not books().sync():
        print('(the shared book in Azure storage cannot be read now: these are the numbers of this machine only)')
    if a[:1] == ['bill']:
        bill(a[1] if len(a) > 1 else day(time.time()))
        return 0
    # an own machine (vm.py) whose time is over but which nobody has deleted and booked
    for x in load(L):
        if own(x) and overdue(x, time.time()):
            print(
                f'!!! LOOK: the machine {x["job"]} should be gone since {time.strftime("%F %H:%M", time.gmtime(x["t"] + x["minutes"] * 60))} UTC: vm.py state {x["run"]}'
            )
    if why := stop(time.time()):
        print('!!! NOTHING MAY BE ORDERED:', why, file=sys.stderr if a[:1] == ['rest'] else sys.stdout)
    if a[:1] == ['rest']:
        print(f'{rest():.2f}')
        return 0
    d = a[1] if len(a) > 1 else day(time.time())
    for r in sorted(r for r in rows() if day(r[0]) == d):
        print(time.strftime('%H:%M', time.gmtime(r[0])), f'{r[2]:7.2f}', r[1], r[3])
    print(
        f'{d}: {spent(d):.2f} dollars spent or reserved; Azure may bill at most {most(d):.2f}; the month until then {month(d):.2f}; '
        + (
            'no limit'
            if DAY >= 1e6 and MONTH == math.inf
            else 'your limit: '
            + ', '.join(f'{w} {h:.2f} of {t:.0f}' for w, h, t in rooms(d))
            + (f'; {rest():.2f} may still be reserved today' if d == day(time.time()) else '')
        )
    )


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]) or 0)
