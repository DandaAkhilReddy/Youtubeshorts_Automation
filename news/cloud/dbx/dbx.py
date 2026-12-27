"""dbx.py: one graphics card by the second, from your own Azure Databricks workspace (serverless). Standard library only.

Once:       dbx.py me                                 signs in, remembers your home folder
            dbx.py catalogs, then dbx.py mkvolume <catalog>       the volume the files travel through
Files:      dbx.py put <local> <name> | get <name> <local> | ls [dir]
            dbx.py code <job> <file> [file ...]       uploads code/<job>/ (req.txt = packages, setup.sh = one more step)
A card that stays on and keeps packages and models warm (SPENDS with --go, without it says what it costs at most):
            dbx.py worker <worker> <A10|H100> <minutes> [idle minutes] --go
            dbx.py send <worker> <job> <minutes> <python version> <command ...>  -> id
            dbx.py done <job> <id> [seconds] | alive <worker> | kill <worker> <id> | stop <worker> | log <job> [characters]
One job by itself:
            dbx.py launch <job> <A10|H100> <minutes> <python version> <command ...> --download <GB> --go
            dbx.py notebook <local.py> <name>, then dbx.py run <name> <A10|H100> <minutes> [key=value ...] --go
            dbx.py state <run> | wait <run> [seconds] | out <run> | cancel <run>
Money:      dbx.py settle                             books every run that has ended, finds out what became of an order without an answer
            dbx.py money                              what is spent and reserved

A job that loads the models from the internet (MODE=build) needs "--download <GB>" at the end: that traffic costs money
too (0.045 dollars a GB in our workspace) and is noted in the book.
Needs: news/config.json, cloud.databricks.host; the az tool, signed in. The sign-in token comes from az for each call and
is never printed or stored. What it orders is first written into the money book (../money/guard.py), and every run ends
itself; `settle` cancels what does not.
The volume: in/ (inputs), code/<job>/, queue/<worker>/, models/, out/<job>/.
"""

import base64, hashlib, http.client, json, os, re, subprocess, sys, time, urllib.error, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import settings

HOST = settings.DATABRICKS
AZ = settings.AZ
# your home folder in the workspace, the volume, the last run
STATE = os.path.join(settings.STATE, 'dbx', 'state.json')
# public id of the service Azure Databricks, the same for everybody
SERVICE = '2ff814a6-3304-4ab8-85cb-cd0e6f879c1d'


def token():
    r = subprocess.run(
        [AZ, 'account', 'get-access-token', '--resource', SERVICE, '--query', 'accessToken', '-o', 'tsv'],
        capture_output=True,
        text=True,
    )
    if r.returncode or not r.stdout.strip():
        sys.exit('no Azure sign-in token')
    return r.stdout.strip()


def call(method, path, body=None, raw=None, binary=False, quiet=False):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    q = urllib.request.Request(HOST + path, data=data, method=method)
    q.add_header('Authorization', 'Bearer ' + token())
    if raw is not None:
        q.add_header('Content-Type', 'application/octet-stream')
    elif body is not None:
        q.add_header('Content-Type', 'application/json')
    try:
        with urllib.request.urlopen(q, timeout=300) as r:
            b = r.read()
            return b if binary else (json.loads(b) if b.strip() else {})
    except urllib.error.HTTPError as e:
        t = e.read().decode('utf-8', 'replace')[:600]
        if quiet:
            return {'_error': e.code, '_text': t}
        sys.exit(f'{method} {path.split("?")[0]} -> {e.code} {t}')


def state(**kw):
    s = json.load(open(STATE)) if os.path.exists(STATE) else {}
    if kw:
        s.update(kw)
        os.makedirs(os.path.dirname(STATE), exist_ok=True)
        json.dump(s, open(STATE, 'w'), indent=1)
    return s


def volume():
    s = state()
    if 'volume' not in s:
        sys.exit('make the volume first: dbx.py mkvolume')
    return s['volume']


# list price in dollars an hour (databricks.com/product/pricing/ai-runtime)
PRICE = {'A10': 4.9, 'H100': 7.0}
LEDGER = os.path.join(settings.MONEY, 'ledger.json')  # ../money/guard.py alone decides what may be spent


def guard():
    import importlib.util

    sp = importlib.util.spec_from_file_location('guard', os.path.join(os.path.dirname(HERE), 'money', 'guard.py'))
    m = importlib.util.module_from_spec(sp)
    sp.loader.exec_module(m)
    return m


def ledger(fn):
    g = guard()
    with g.locked():
        d = json.load(open(LEDGER)) if os.path.exists(LEDGER) else []
        r = fn(d)
        g.wr(LEDGER, d)
        return r


def committed(d):
    return sum(x['cost'] if x.get('done') else x['limit'] for x in d)


# minutes that are reserved on top: Azure's start of the program (19 s when it was measured) and the hard end in
# worker.py and launch.py, 1 minute after the time
SPARE = 3


def reserve(name, gpu, minutes):
    """-> the time of the entry (its name in the book) and the token that lets Databricks take the same order only
    once"""
    c = round((minutes + SPARE) / 60 * PRICE[gpu], 3)
    t = time.time()
    key = hashlib.sha1(f'{name}|{t!r}'.encode()).hexdigest()
    why = guard().order(
        LEDGER, [{'t': t, 'job': name, 'gpu': gpu, 'minutes': minutes, 'limit': c, 'run': None, 'token': key}], c
    )
    if why:
        sys.exit('REFUSED: ' + why)
    return t, key


def book(run, r):
    # waiting for a machine is not booked (to be checked against the bill)
    t = r['tasks'][0]
    sec = (min(t.get('setup_duration', 0), 60000) + t.get('execution_duration', 0)) / 1000
    # the hours it really ran in decide on which day it counts
    end = (t.get('end_time') or 0) / 1000
    real = {'began': round(end - sec, 1)} if end > 1.79e9 and sec else {}

    def fn(d):
        for x in d:
            if str(x.get('run')) == str(run) and not x.get('done'):
                x.update(done=True, seconds=sec, cost=round(sec / 3600 * PRICE[x['gpu']], 3), **real)

    ledger(fn)
    guard().books().sync()
    return sec


ENDED = ('TERMINATED', 'SKIPPED', 'INTERNAL_ERROR')


def late(run, s):
    """a run that is still there 5 minutes after its paid time (its own hard end did not work) is cancelled by
    whoever asks for it. The program itself says when it began: before that it only waited for a machine and costs
    nothing"""
    x = next(
        (
            x
            for x in (json.load(open(LEDGER)) if os.path.exists(LEDGER) else [])
            if str(x.get('run')) == str(run) and not x.get('done')
        ),
        None,
    )
    if not x or time.time() < x['t'] + x['minutes'] * 60 + 300:
        return
    a = call(
        'GET',
        '/api/2.0/fs/files' + urllib.parse.quote(f'{volume()}/queue/{x["job"].removeprefix("worker-")}/alive.txt'),
        quiet=True,
    )
    b = a.get('began') or 0
    if x['t'] - 60 < b < time.time() - x['minutes'] * 60 - 300:
        call('POST', '/api/2.2/jobs/runs/cancel', {'run_id': int(run)}, quiet=True)
        s['termination_details'] = {'message': 'it is past its time: cancel asked'}


def status(run):
    r = call('GET', '/api/2.2/jobs/runs/get?run_id=' + str(run))
    s = r.get('status', {})
    t = r['tasks'][0]
    if s.get('state') in ENDED:
        book(run, r)
    else:
        late(run, s)
    if s.get('state') == 'RUNNING' and (t.get('status') or {}).get('state') in ('PENDING', 'QUEUED', 'WAITING'):
        s['state'] = 'WAITING FOR A MACHINE'
    return {
        'state': s.get('state'),
        'why': (s.get('termination_details') or {}).get('message', '')[:300],
        'setup_s': t.get('setup_duration', 0) / 1000,
        'run_s': t.get('execution_duration', 0) / 1000,
    }


def submit(name, notebook, gpu, minutes, kv):
    if not 3 <= minutes <= 180:
        sys.exit('REFUSED: between 3 and 180 minutes (0 would mean no limit at all)')
    # worker.py and launch.py end themselves after `minutes`; 90 more only for waiting for a machine
    own = notebook in ('launch', 'worker')
    sec = (minutes + (90 if own else 0)) * 60
    if own:
        kv = dict(kv, minutes=str(minutes))
    body = {
        'run_name': name,
        'timeout_seconds': sec,
        'tasks': [
            {
                'task_key': 'main',
                'max_retries': 0,
                'disable_auto_optimization': True,
                'timeout_seconds': sec,
                'notebook_task': {
                    'notebook_path': state()['home'] + '/' + notebook,
                    'source': 'WORKSPACE',
                    'base_parameters': {'volume': volume(), **kv},
                },
                'environment_key': 'env',
                'compute': {'hardware_accelerator': {'A10': 'GPU_1xA10', 'H100': 'GPU_1xH100'}[gpu]},
            }
        ],
        'environments': [{'environment_key': 'env', 'spec': {'environment_version': '5'}}],
    }
    # the machine always runs the program that lies here, with its hard end
    if own and os.path.exists(f'{HERE}/{notebook}.py'):
        notebook_put(f'{HERE}/{notebook}.py', notebook)
    i, key = reserve(name, gpu, minutes)
    body['idempotency_token'] = key
    never = True
    # the same token: Databricks makes one run of it, however often it is asked
    for wait in (0, 5, 20, 60):
        time.sleep(wait)
        try:
            r = call('POST', '/api/2.2/jobs/runs/submit', body, quiet=True)
        except (OSError, ValueError, http.client.HTTPException) as e:
            r = {'_error': 0, '_text': repr(e)[:300]}
        except SystemExit as e:
            r = {'_error': 401, '_text': str(e)}
        if r.get('run_id') or r.get('_error') in (400, 401, 403, 404, 429):
            break
        never = False  # no clear answer: it may have been taken

    def fn(d):
        x = next(x for x in d if x.get('t') == i)
        if r.get('run_id'):
            x['run'] = r['run_id']
        elif never:
            x.update(done=True, cost=0, failed='not submitted')

    ledger(fn)
    guard().books().sync()
    if not r.get('run_id'):
        sys.exit(
            str(r)
            + (
                ''
                if never
                else f'\nNO CLEAR ANSWER: {name} may be running. Its money stays reserved; "dbx.py settle" finds out'
            )
        )
    state(last_run=r['run_id'])
    return r['run_id']


def notebook_put(p, name):
    call(
        'POST',
        '/api/2.0/workspace/import',
        {
            'path': state()['home'] + '/' + name,
            'format': 'SOURCE',
            'language': 'PYTHON',
            'overwrite': True,
            'content': base64.b64encode(open(p, 'rb').read()).decode(),
        },
    )


def settle():
    guard().books().sync()
    for x in [
        x
        for x in (json.load(open(LEDGER)) if os.path.exists(LEDGER) else [])
        if x.get('gpu') in PRICE and x.get('t') and not x.get('done')
    ]:
        if not x.get('run'):
            q = call(
                'GET',
                f'/api/2.2/jobs/runs/list?run_type=SUBMIT_RUN&limit=25&start_time_from={int(x["t"] * 1000) - 120000}&start_time_to={int(x["t"] * 1000) + 3600000}',
            )
            l = [y['run_id'] for y in q.get('runs', []) if y.get('run_name') == x['job']]
            if len(l) != 1 and (l or q.get('has_more') or time.time() < x['t'] + 900):
                print(
                    x['job'],
                    'is not clear yet (runs with this name: %d); look in the workspace, or ask again later' % len(l),
                )
                continue

            def fn(d):
                y = next(y for y in d if y.get('t') == x['t'] and y['job'] == x['job'] and not y.get('done'))
                if l:
                    y['run'] = l[0]
                else:
                    y.update(done=True, seconds=0, cost=0, failed='Databricks knows no run of this order')

            ledger(fn)
            guard().books().sync()
            print(x['job'], 'is run %s' % l[0] if l else 'was never taken: 0 dollars')
            if not l:
                continue
            x['run'] = l[0]
        print(x['job'], x['run'], json.dumps(status(x['run'])))


def download(a, always=False):
    """takes "--download <GB>" from the end of a job's words and asks the money lock for it: the internet costs the
    GPU machines 0.045 dollars a GB"""
    gb = float(a[-1]) if a[-2:-1] == ['--download'] else 0
    a = a[:-2] if gb else a
    build = re.search(r'MODE=["\']?build', ' '.join(a))
    if build and gb < 98:
        sys.exit(
            'REFUSED: MODE=build loads all models from the internet, about 98 GB = 4.41 dollars. Use MODE=pack, or say so: --download 98'
        )
    if always and not gb > 0:
        sys.exit(
            'REFUSED: launch loads its programs, and often models, from the internet: say how many GB at most: --download <GB>'
        )
    if gb and (why := guard().note('download', gb * 0.045, f'{gb:g} x {" ".join(a[1:3])}')):
        sys.exit('REFUSED: ' + why)
    return a


GO = 'NOTHING WAS STARTED. '


def go(a, gpu, minutes):
    """what a run costs at most; it is only ordered with --go"""
    if '--go' in a:
        return [x for x in a if x != '--go']
    if gpu not in PRICE:
        sys.exit(f'which card: {" or ".join(PRICE)}?')
    sys.exit(
        f'{GO}It would rent one {gpu} for at most {minutes} minutes: at most {(int(minutes) + SPARE) / 60 * PRICE[gpu]:.2f} dollars. The same call with --go does it'
    )


def main(a):
    c = a[0] if a else 'help'
    if c not in ('help', '-h', '--help', 'money'):
        settings.need_databricks()
    if c in ('run', 'launch', 'worker'):
        a = go(a, *(a[2:4] if len(a) > 3 else ('', 0)))
    if c == 'mkvolume' and len(a) < 2:
        sys.exit('mkvolume <catalog>: dbx.py catalogs shows which there are')
    if c == 'me':
        r = call('GET', '/api/2.0/preview/scim/v2/Me')
        state(home='/Users/' + r['userName'])
        print('signed in: yes; active:', r.get('active'), '; groups:', [g.get('display') for g in r.get('groups', [])])
    elif c == 'catalogs':
        for k in call('GET', '/api/2.1/unity-catalog/catalogs').get('catalogs', []):
            print(k['name'], k.get('catalog_type'), k.get('state', ''))
    elif c == 'mkvolume':
        cat = a[1]
        r = call(
            'POST',
            '/api/2.1/unity-catalog/volumes',
            {'catalog_name': cat, 'schema_name': 'default', 'name': 'presenter', 'volume_type': 'MANAGED'},
            quiet=True,
        )
        if '_error' in r and 'ALREADY' not in r['_text'].upper():
            sys.exit(str(r))
        state(volume=f'/Volumes/{cat}/default/presenter')
        print(volume())
    elif c == 'put':
        b = open(a[1], 'rb').read()
        call('PUT', '/api/2.0/fs/files' + urllib.parse.quote(f'{volume()}/{a[2]}') + '?overwrite=true', raw=b)
        print('put', a[2], len(b))
    elif c == 'get':
        b = call('GET', '/api/2.0/fs/files' + urllib.parse.quote(f'{volume()}/{a[1]}'), binary=True)
        open(a[2], 'wb').write(b)
        print('got', a[1], len(b))
    elif c == 'ls':
        d = volume() + ('/' + a[1] if len(a) > 1 else '')
        for f in call('GET', '/api/2.0/fs/directories' + urllib.parse.quote(d)).get('contents', []):
            print(f.get('file_size', 'dir'), f['name'])
    elif c == 'notebook':
        notebook_put(a[1], a[2])
        print('notebook', a[2])
    elif c == 'run':
        print('run', submit(a[1], a[1], a[2], int(a[3]), dict(x.split('=', 1) for x in a[4:])))
    elif c == 'code':
        for f in a[2:]:
            b = open(f, 'rb').read()
            call(
                'PUT',
                '/api/2.0/fs/files'
                + urllib.parse.quote(f'{volume()}/code/{a[1]}/{os.path.basename(f)}')
                + '?overwrite=true',
                raw=b,
            )
            print('code', a[1], os.path.basename(f), len(b))
    elif c == 'launch':
        a = download(a, True)
        print('run', submit(a[1], 'launch', a[2], int(a[3]), {'job': a[1], 'python': a[4], 'cmd': ' '.join(a[5:])}))
    elif c == 'worker':
        print(
            'run',
            submit('worker-' + a[1], 'worker', a[2], int(a[3]), {'worker': a[1], 'idle': a[4] if len(a) > 4 else '8'}),
        )
    elif c == 'send':  # send <worker> <job> <minutes> <python version> <command ...>
        a = download(a)
        i = time.strftime('%H%M%S', time.gmtime()) + '%03d' % (time.time() * 1000 % 1000)
        q = {'id': i, 'job': a[2], 'minutes': a[3], 'python': a[4], 'cmd': ' '.join(a[5:])}
        call(
            'PUT',
            '/api/2.0/fs/files' + urllib.parse.quote(f'{volume()}/queue/{a[1]}/job-{i}.json') + '?overwrite=true',
            raw=json.dumps(q).encode(),
        )
        print('id', i)
    elif c == 'kill':
        call(
            'PUT',
            '/api/2.0/fs/files' + urllib.parse.quote(f'{volume()}/queue/{a[1]}/kill-{a[2]}') + '?overwrite=true',
            raw=b'1',
        )
        print('kill asked')
    elif c == 'stop':
        call(
            'PUT',
            '/api/2.0/fs/files' + urllib.parse.quote(f'{volume()}/queue/{a[1]}/stop') + '?overwrite=true',
            raw=b'1',
        )
        print('stop asked')
    elif c == 'alive':
        r = call('GET', '/api/2.0/fs/files' + urllib.parse.quote(f'{volume()}/queue/{a[1]}/alive.txt'), quiet=True)
        print(json.dumps(r) if '_error' not in r else 'no sign of it yet')
    # done <job> <id> [seconds]: waits for that job to end, at most 540 s a call
    elif c == 'done':
        end = time.time() + min(int(a[3]) if len(a) > 3 else 540, 540)
        while True:
            r = call('GET', '/api/2.0/fs/files' + urllib.parse.quote(f'{volume()}/out/{a[1]}/exit.json'), quiet=True)
            if r.get('id') == a[2] or time.time() > end:
                break
            time.sleep(8)
        print(json.dumps(r) if r.get('id') == a[2] else 'still running or waiting')
    elif c == 'log':
        b = call('GET', '/api/2.0/fs/files' + urllib.parse.quote(f'{volume()}/out/{a[1]}/job.log'), binary=True)
        print(b.decode('utf-8', 'replace')[-int(a[2]) if len(a) > 2 else -3000 :])
    elif c == 'wait':
        end = time.time() + min(int(a[2]) if len(a) > 2 else 540, 540)
        while True:
            s = status(a[1])
            if s['state'] in ENDED or time.time() > end:
                break
            time.sleep(12)
        print(json.dumps(s))
    elif c == 'money':
        d = json.load(open(LEDGER)) if os.path.exists(LEDGER) else []
        for x in d:
            print(x['job'], x['gpu'], 'limit', x['limit'], 'real', x.get('cost', 'running'), 'run', x['run'])
        print(f'spent or reserved {committed(d):.2f} dollars of GPU time in all')
    elif c == 'settle':
        settle()
    elif c == 'state':
        print(json.dumps(status(a[1])))
    elif c == 'out':
        t = call('GET', '/api/2.2/jobs/runs/get?run_id=' + a[1])['tasks'][0]['run_id']
        r = call('GET', f'/api/2.2/jobs/runs/get-output?run_id={t}')
        print((r.get('notebook_output') or {}).get('result', '')[:6000])
        print((r.get('error') or '')[:1500])
        print((r.get('error_trace') or '')[-1500:])
    elif c == 'cancel':
        call('POST', '/api/2.2/jobs/runs/cancel', {'run_id': int(a[1])})
        print('cancel asked')
    else:
        print(__doc__)


if __name__ == '__main__':
    main(sys.argv[1:])
