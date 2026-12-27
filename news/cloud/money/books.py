"""books.py: the money book is shared by every computer you work on.

It lies in your storage account (news/config.json: cloud.azure.storage, container, folder guard/); the files in
WORK/cloud/money/ are a copy. Without a storage account the copy is the only book.
sync() joins both sides entry by entry: nothing is ever lost, "done" wins over "reserved". When the storage cannot be
read, nothing may be spent: sync(True) stops the program. The same when the shared book is suddenly shorter than it must
be (LEAST), or when the clock of this computer is more than 2 minutes wrong: a clock that runs ahead would open the next
day too early. The lock and the safe writing are those of guard.py.
  books.py          joins the books now and says whether it worked
"""

import email.utils, importlib.util, json, os, subprocess, sys, time, urllib.error, urllib.request

H = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(H))
import settings

_s = importlib.util.spec_from_file_location('guard_of_books', H + '/guard.py')
G = importlib.util.module_from_spec(_s)
_s.loader.exec_module(G)
wr, locked = G.wr, G.locked
# book -> the least entries it must have, e.g. {'ledger.json': 100} once you have so many: entries are never removed,
# so a shorter book is a damaged one
LEAST = {}
AZ = settings.AZ
NAME = settings.STORAGE
BOOK = G.B
_T = [None, 0]


def _token():
    if time.time() - _T[1] > 1500:
        _T[:] = [
            subprocess.run(
                [
                    AZ,
                    'account',
                    'get-access-token',
                    '--resource',
                    'https://storage.azure.com/',
                    '--query',
                    'accessToken',
                    '-o',
                    'tsv',
                ],
                capture_output=True,
                text=True,
                stdin=subprocess.DEVNULL,
                timeout=120,
            ).stdout.strip(),
            time.time(),
        ]
    return _T[0]


def _call(method, name, data=None, etag=None):
    h = {
        'Authorization': 'Bearer ' + _token(),
        'x-ms-version': '2023-11-03',
        'x-ms-date': time.strftime('%a, %d %b %Y %H:%M:%S GMT', time.gmtime()),
    }
    if data is not None:
        h.update(
            {
                'x-ms-blob-type': 'BlockBlob',
                'Content-Type': 'application/json',
                **({'If-Match': etag} if etag else {'If-None-Match': '*'}),
            }
        )
    with urllib.request.urlopen(
        urllib.request.Request(
            f'https://{NAME}.blob.core.windows.net/{settings.CONTAINER}/guard/{name}',
            data=data,
            headers=h,
            method=method,
        ),
        timeout=30,
    ) as r:
        _clock(r.headers.get('Date'))
        return r.read(), r.headers.get('ETag')


# seconds between the tries when the line breaks (three starts stopped in one day because of single broken
# connections)
WAITS = (2, 5, 12)


def _again(*a):
    for w in (*WAITS, None):
        try:
            return _call(*a)
        except urllib.error.HTTPError:
            raise  # the storage has answered: that is an answer
        except (urllib.error.URLError, ConnectionError, TimeoutError):
            if w is None:
                raise  # still nothing: sync(True) refuses, as always
            time.sleep(w)


# a clock that runs ahead would open the next day too early
def _clock(date):
    if date and abs(email.utils.parsedate_to_datetime(date).timestamp() - time.time()) > 120:
        raise RuntimeError('the clock of this computer is wrong by more than 2 minutes')


key = lambda x: f"{x.get('t') or ''}|{x.get('job') or x.get('what')}|{x.get('run') or '' if not x.get('t') else ''}"


def join(a, b):
    """two lists of entries -> one, in time order; a corrected entry ("fixed": why) wins, a finished one wins over a
    reserved one, a known run over an unknown one, the dearer of two finished ones over the cheaper"""
    d, order = {}, []
    rank = lambda x: (
        bool(x.get('fixed')),
        bool(x.get('done')),
        x.get('run') is not None,
        float(x.get('cost') or 0) if x.get('done') else 0,
    )
    for x in a + b:
        k = key(x)
        if k not in d:
            d[k] = x
            order.append(k)
        elif rank(x) > rank(d[k]):
            d[k] = x
    r = [d[k] for k in order]
    return [x for x in r if not x.get('t')] + sorted((x for x in r if x.get('t')), key=lambda x: x['t'])


def newer(a, b):
    """two answers of Azure's bill for one day -> the higher one (a bill only grows), with everything that was ever
    hidden from the books"""
    if not (a and b):
        return a or b
    s = lambda x: (round(sum(l[0] for l in x['lines']), 6), x.get('at', ''))
    e, f = a.get('extra') or {}, b.get('extra') or {}
    return {**max(a, b, key=s), 'extra': {k: max(e.get(k, 0), f.get(k, 0)) for k in {**e, **f}}}


def _one(name, tries=4):
    p = f'{BOOK}/{name}'
    for n in range(tries):
        try:
            b, etag = _again('GET', name)
            there = json.loads(b)
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise
            there, etag = None, None
        # nobody on this computer may note anything between reading and writing the copy
        with locked():
            here = json.load(open(p)) if os.path.exists(p) else None
            if name.startswith('bill-'):
                new = newer(there, here)
                if new is None:
                    return
            elif name == 'state.json':
                new = {**(there or {}), **(here or {})}
            else:
                if there is None and here is None:
                    return  # nothing was allowed yet
                new = join(there or [], here or [])
                if len(new) < LEAST.get(name, 0):
                    raise RuntimeError(
                        f'{name} has only {len(new)} entries, there were {LEAST[name]} already: the shared book is damaged or was deleted'
                    )
            if new != here:
                wr(p, new)
        if new == there:
            return
        try:
            _call('PUT', name, json.dumps(new, indent=1).encode(), etag)
            return
        except urllib.error.HTTPError as e:
            if e.code not in (409, 412):
                raise  # somebody else wrote in between: read again
        except (urllib.error.URLError, ConnectionError, TimeoutError):
            if n == tries - 1:
                raise
            # the line broke while writing: nobody knows whether it arrived, so read again and join
            time.sleep(WAITS[min(n, len(WAITS) - 1)])
    raise RuntimeError('the shared book changes too fast')


def sync(must=False, names=None):
    # no storage account in news/config.json: the book of this computer is the only one
    if not NAME:
        return True
    try:
        for n in names or (
            'ledger.json',
            'money.json',
            'allow.json',
            time.strftime('bill-%Y-%m-%d.json', time.gmtime(time.time())),
        ):
            _one(n)
        return True
    except Exception as e:
        if must:
            sys.exit(
                f'REFUSED: the shared money book in Azure storage cannot be read ({type(e).__name__} {str(e)[:120]}); nothing may be spent until it can'
            )
        return False


if __name__ == '__main__':
    print('money books shared:', sync(names=('ledger.json', 'money.json', 'allow.json', 'state.json')))
