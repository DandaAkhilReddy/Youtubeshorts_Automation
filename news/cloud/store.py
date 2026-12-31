"""store.py: files to your own Azure storage and back, every one compared by its checksum. Standard library only.

  store.py put <list.tsv> [threads]   each line: local file <TAB> name in the storage. Every piece is sent with its
                                      checksum, which Azure checks before it accepts it; what is there already with the
                                      same size and checksum is skipped. Many small files: 24 threads (6 without a number)
  store.py check <list.tsv> [quick]   compares size and checksum of every file with the storage; ends with 1 when one
                                      differs. Every file is read again: this is the check before anything is deleted here.
                                      "quick" believes the remembered checksum of a file that was not touched since
  store.py get <prefix> <folder>      a folder of the storage (or one file) to this computer, only what is missing or changed
  store.py ls [prefix]                what is there: files and size per folder
Never delete a local file because "put" or "check quick" said yes: "check" first (away.sh and offload.py do it in this order).
The checksums are remembered in WORK/cloud/md5.tsv: a file with the same path, inode, size and time of change is not read
again by "put". Reading 39 GB anew every evening took more than an hour.
Needs: news/config.json, cloud.azure.storage and container; az, signed in, with the role "Storage Blob Data Contributor".
The sign-in token comes from az at run time and is never printed or stored. Keeping 100 GB costs about 2 dollars a month.
"""

import base64, concurrent.futures as cf, hashlib, json, mimetypes, os, subprocess, sys, threading, time, urllib.error, urllib.parse, urllib.request, xml.etree.ElementTree as ET

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import settings

URL = os.environ.get('STORE_URL') or f'https://{settings.STORAGE}.blob.core.windows.net/{settings.CONTAINER}'
PIECE = 8 << 20
L = threading.Lock()
TOK = [None, 0]
MEM = settings.STATE + '/md5.tsv'
KNOWN, FRESH = {}, []


def token(new=False):
    with L:
        if new or time.time() - TOK[1] > 1800:
            TOK[0] = (
                subprocess.run(
                    [
                        settings.AZ,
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
                    check=True,
                )
                .stdout.strip()
                .splitlines()[-1]
            )
            TOK[1] = time.time()
        return TOK[0]


def call(method, path, data=None, head=None, tries=6):
    for n in range(tries):
        h = {
            'Authorization': 'Bearer ' + token(),
            'x-ms-version': '2023-11-03',
            'x-ms-date': time.strftime('%a, %d %b %Y %H:%M:%S GMT', time.gmtime()),
            **(head or {}),
        }
        if data is not None:
            h['Content-Length'] = str(len(data))
        try:
            with urllib.request.urlopen(
                urllib.request.Request(URL + path, data=data, headers=h, method=method), timeout=300
            ) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            t = e.read().decode(errors='replace')[:200]
            if e.code == 401:
                token(True)
            elif e.code not in (408, 429, 500, 502, 503, 504):
                raise SystemExit(f'{method} {e.code} {t}')
        except (urllib.error.URLError, OSError) as e:
            t = str(e)
        time.sleep(2**n)
    raise RuntimeError(f'{method} failed: {t}')


def md5(b):
    return base64.b64encode(hashlib.md5(b).digest()).decode()


def filemd5(p):
    m = hashlib.md5()
    with open(p, 'rb') as f:
        while b := f.read(4 << 20):
            m.update(b)
    return base64.b64encode(m.digest()).decode()


def mem_read():
    if os.path.exists(MEM):
        with open(MEM, encoding='utf-8') as f:
            for l in f:
                x = l.rstrip('\n').split('\t')
                if len(x) == 5:
                    KNOWN[x[0]] = tuple(x[1:])


def mem_write():
    if not FRESH:
        return
    for p, *x in FRESH:
        KNOWN[p] = tuple(x)
    os.makedirs(os.path.dirname(MEM), exist_ok=True)
    q = f'{MEM}.{os.getpid()}'
    with open(q, 'w', encoding='utf-8') as f:
        f.writelines('\t'.join((p, *x)) + '\n' for p, x in KNOWN.items() if os.path.exists(p))
    os.replace(q, MEM)
    FRESH.clear()


def quickmd5(p):
    key = lambda s: (str(s.st_ino), str(s.st_size), str(s.st_mtime_ns))
    k = key(os.stat(p))
    x = KNOWN.get(p)
    if x and x[:3] == k:
        return x[3]
    m = filemd5(p)
    # a file that was written while it was read is not remembered
    if key(os.stat(p)) == k and '\t' not in p and '\n' not in p:
        with L:
            FRESH.append((p, *k, m))
    return m


def there(prefix=''):
    o, mark = {}, ''
    while True:
        r = ET.fromstring(
            call(
                'GET',
                '?restype=container&comp=list&maxresults=5000&prefix='
                + urllib.parse.quote(prefix)
                + ('&marker=' + urllib.parse.quote(mark) if mark else ''),
            ).decode('utf-8-sig')
        )
        for b in r.iter('Blob'):
            o[b.findtext('Name')] = (int(b.findtext('Properties/Content-Length')), b.findtext('Properties/Content-MD5'))
        mark = r.findtext('NextMarker') or ''
        if not mark:
            return o


def put(p, name):
    q = '/' + urllib.parse.quote(name)
    kind = mimetypes.guess_type(p)[0] or 'application/octet-stream'
    size = os.path.getsize(p)
    whole = quickmd5(p)
    if size <= PIECE:
        b = open(p, 'rb').read()
        call(
            'PUT',
            q,
            b,
            {
                'x-ms-blob-type': 'BlockBlob',
                'Content-MD5': md5(b),
                'x-ms-blob-content-md5': whole,
                'x-ms-blob-content-type': kind,
                'Content-Type': 'application/octet-stream',
            },
        )
        return size
    ids = []
    with open(p, 'rb') as f:
        while b := f.read(PIECE):
            i = base64.b64encode(b'%08d' % len(ids)).decode()
            ids.append(i)
            call(
                'PUT',
                f'{q}?comp=block&blockid={urllib.parse.quote(i, safe="")}',
                b,
                {'Content-MD5': md5(b), 'Content-Type': 'application/octet-stream'},
            )
    x = (
        '<?xml version="1.0" encoding="utf-8"?><BlockList>'
        + ''.join(f'<Latest>{i}</Latest>' for i in ids)
        + '</BlockList>'
    ).encode()
    call(
        'PUT',
        q + '?comp=blocklist',
        x,
        {'x-ms-blob-content-md5': whole, 'x-ms-blob-content-type': kind, 'Content-Type': 'application/xml'},
    )
    return size


def lines(f):
    o = [l.rstrip('\n').split('\t') for l in open(f, encoding='utf-8') if l.strip()]
    assert len({n for _, n in o}) == len(o), 'two files with one name'
    return o


a = sys.argv[1:]
if not a or a[0] not in ('put', 'check', 'get', 'ls') or len(a) < {'ls': 1, 'get': 3}.get(a[0], 2):
    sys.exit(__doc__)
if not (os.environ.get('STORE_URL')):
    settings.need_azure()
if a[0] == 'put':
    todo = lines(a[1])
    mem_read()
    have = there()
    t = time.time()
    done = [0, 0, 0]

    def one(x):
        p, n = x
        if not os.path.exists(p):
            print('gone meanwhile:', p, flush=True)
            return
        if n in have and have[n][0] == os.path.getsize(p) and have[n][1] == quickmd5(p):
            with L:
                done[2] += 1
            return
        s = put(p, n)
        with L:
            done[0] += 1
            done[1] += s
            if done[0] % 50 == 0:
                print(f'{done[0]} files, {done[1] / 1e6:.0f} MB, {time.time() - t:.0f} s', flush=True)

    try:
        with cf.ThreadPoolExecutor(int(a[2]) if len(a) > 2 else 6) as ex:
            for i, f in enumerate(cf.as_completed([ex.submit(one, x) for x in todo]), 1):
                f.result()
                if i % 20000 == 0:
                    with L:
                        mem_write()
    finally:  # also when it is stopped: what was read is not read again
        mem_write()
    print(f'SENT {done[0]} files, {done[1] / 1e6:.0f} MB in {time.time() - t:.0f} s; already there: {done[2]}')
elif a[0] == 'check':
    todo = lines(a[1])
    quick = 'quick' in a[2:]
    if quick:
        mem_read()
    have = there()
    look = quickmd5 if quick else filemd5
    bad = [n for p, n in todo if n not in have or have[n] != (os.path.getsize(p), look(p))]
    mem_write()
    print(f'CHECKED {len(todo)} files, {sum(os.path.getsize(p) for p, _ in todo) / 1e6:.0f} MB: {len(bad)} not equal')
    [print('  ', b) for b in bad[:20]]
    sys.exit(bool(bad))
elif a[0] == 'get':
    pre, D = a[1].rstrip('/') + '/', a[2]
    have = there(pre)
    t = time.time()
    # one single file
    if not have:
        have = {n: v for n, v in there(pre[:-1]).items() if n == pre[:-1]}
        pre = pre[:-1].rsplit('/', 1)[0] + '/'
    assert have, 'nothing there under ' + a[1]

    def one(n):
        p = D + '/' + n[len(pre) :]
        s, m = have[n]
        assert '..' not in n.split('/')
        if os.path.exists(p) and os.path.getsize(p) == s and filemd5(p) == m:
            return 0
        os.makedirs(os.path.dirname(p), exist_ok=True)
        b = call('GET', '/' + urllib.parse.quote(n))
        assert len(b) == s and md5(b) == m, 'damaged: ' + n
        open(p + '.part', 'wb').write(b)
        os.replace(p + '.part', p)
        return s

    with cf.ThreadPoolExecutor(8) as ex:
        z = list(ex.map(one, sorted(have)))
    print(f'GOT {len(have)} files, {sum(z) / 1e6:.0f} MB new in {time.time() - t:.0f} s, checksums right: {D}')
elif a[0] == 'ls':
    d = {}
    for n, (s, _) in there(a[1] if len(a) > 1 else '').items():
        k = '/'.join(n.split('/')[:2])
        c = d.setdefault(k, [0, 0])
        c[0] += 1
        c[1] += s
    for k in sorted(d):
        print(f'{d[k][0]:6d} files {d[k][1] / 1e6:9.1f} MB  {k}')
