#!/usr/bin/env python3
"""vm.py: one rented graphics card of your own in Azure (an A100 with 80 GB). It runs the same jobs as ../dbx/dbx.py. Standard library only.

Before the first time (free):
  vm.py prep [region ...]                   what stays: network, one identity, its rights, a storage for the models
                                            (free; the stored models later cost about 0.80 dollars a month). The groups
                                            of drawing computers (../farm, ../cutfarm, ../bench) need this step too
  vm.py rehearse --go                       the whole way with a small machine without a card, about 2 cents: do this first
  vm.py ask                                 would Azure take an order from this sign-in? Free, makes nothing. Some accounts
                                            may read with a simple sign-in, but order only after one with a second factor
The presenter's clips:
  vm.py clips <orders> [<orders> ...] [--go] [--minutes 90] [--hunt 58] [--wait 5]
                                            makes the clips of folders of orders (../fleet/fleet.py explains it)
  vm.py clips --next <orders> [...]         the machine that is at work makes these too, when it is through: no new start
By hand:
  vm.py up <minutes> [--spot] [--idle 6] [--worker a100] --go      <minutes> count from this call; the start takes 4 to 6
  vm.py put <local> <name> | get <name> <local> | ls [dir] | code <job> <file> [file ...]      files, through your storage
  vm.py send <worker> <job> <minutes> <python version> <command ...> -> id | done <job> <id> [seconds]
  vm.py log <job> [characters] | log machine | alive <worker>
  vm.py stop <worker> | kill <worker> <id>  no more jobs, the machine then switches itself off | ends one job
  vm.py state [run]                         a machine that has switched itself off is deleted and its cost booked here
  vm.py down [run]                          deletes machine, disk, card and address, looks that nothing is left, books the cost
  vm.py cost                                what the machines cost
  vm.py worker <worker> <gpu> <minutes> [idle] --go      as dbx.py worker; prints "run <number>"

What SPENDS does nothing without --go. Three things end a machine, each by itself: this program (`down`, also when it is
stopped or fails), watchdog.py on the machine (minutes over, work done, nothing to do, agent dead), and Azure's own daily
shut-down (when Microsoft.DevTestLab is registered). A machine that is only shut down inside is still paid for: it must be
"deallocated", and that is what the watchdog asks for.
Azure often has no free A100: --hunt <minutes> asks region after region and zone after zone; asking costs nothing.
You need a limit ("quota") of 24 cores for the family StandardNCADSA100v4 in the region: Azure portal, Quotas.
Nobody can sign in to the machine: its SSH key has no private half. The sign-in token comes from the az tool for each
call and is never printed or stored.
"""

import base64, contextlib, gzip, importlib.util, json, os, re, signal, struct, subprocess, sys, tempfile, time, urllib.error

H = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(H))
import settings

E = os.environ
AZ = settings.AZ
# Ubuntu 22.04 with the NVIDIA driver (publisher microsoft-dsvm); VM_IMAGE names one version
RG, SIZE, IMAGE = settings.GROUP, 'Standard_NC24ads_A100_v4', E.get('VM_IMAGE') or 'latest'
# a free machine is looked for in all of them; every region has its own network and its own storage for the pack
REGIONS = E['VM_REGIONS'].split(',') if E.get('VM_REGIONS') else settings.GPU_REGIONS
REGION = REGIONS[0]
# the small machine without a GPU is for the rehearsal
PRICE = {'A100': 4.41, 'A100-spot': 1.05, 'small': 0.12}
REST = 0.04
SMALL = ('Standard_D2s_v4', 'standardDSv4Family', 2)
# dollars an hour (the prices we paid in southcentralus in December 2026; look yours up and change them here: the book
# counts with them); disk and address
# minutes that are reserved on top: switching off and deleting
GRACE = 5
STATE = E.get('VM_STATE') or settings.STATE + '/vm/state.json'
MONEY = E.get('VM_MONEY') or settings.MONEY
# the tests bring a book of their own
RESULTS = E.get('VM_RESULTS') or settings.STATE + '/vm/results'
GUARD = MONEY if os.path.exists(MONEY + '/guard.py') else os.path.dirname(H) + '/money'


def load(n, p):
    sp = importlib.util.spec_from_file_location(n, p)
    m = importlib.util.module_from_spec(sp)
    sp.loader.exec_module(m)
    return m


guard = lambda: load('guard', GUARD + '/guard.py')
A = load('agent', H + '/agent.py')


def rd(p, d=None):
    return json.load(open(p)) if os.path.exists(p) else d


# whole or not at all: on a full disk the old file stays and the error is seen
def wr(p, x):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p + '.tmp', 'w') as f:
        json.dump(x, f, indent=1)
        f.flush()
        os.fsync(f.fileno())
    os.replace(p + '.tmp', p)


def state(**kw):
    s = rd(STATE, {})
    if kw:
        s.update(kw)
        wr(STATE, s)
    return s


IN = ['--subscription', settings.SUBSCRIPTION] if settings.SUBSCRIPTION else []


def az(*a, ok=True):
    """ok=False: None when Azure says that the thing does not exist. Every other error (no network, not signed in)
    stops: it must never look like "deleted"."""
    try:
        r = subprocess.run(
            [AZ, *map(str, a), *IN, '-o', 'json', '--only-show-errors'],
            capture_output=True,
            text=True,
            stdin=subprocess.DEVNULL,
            timeout=1200 if {'create', 'delete'} & set(a[:3]) else 240,
        )
    # a broken network must not hold this program for ever
    except subprocess.TimeoutExpired:
        raise RuntimeError(f'az {" ".join(map(str, a[:3]))}: no answer from Azure')
    if r.returncode:
        if not ok and re.search(r'NotFound|was not found|could not be found', r.stderr):
            return None
        raise RuntimeError(f'az {" ".join(map(str, a[:3]))}: {(r.stderr or r.stdout).strip()[-900:]}')
    return json.loads(r.stdout) if r.stdout.strip() else {}


def quietly(*a):  # an order whose result is looked at afterwards
    try:
        az(*a, ok=False)
    except RuntimeError as e:
        print(str(e)[:300], flush=True)


T = {'t': None, 'at': 0}


def token(new=False):
    if new or time.time() - T['at'] > 1500:
        r = subprocess.run(
            [
                AZ,
                'account',
                'get-access-token',
                '--resource',
                'https://storage.azure.com/',
                '--query',
                'accessToken',
                *IN,
                '-o',
                'tsv',
            ],
            capture_output=True,
            text=True,
            stdin=subprocess.DEVNULL,
            timeout=120,
        )
        if r.returncode or not r.stdout.strip():
            raise RuntimeError('no Azure sign-in token')
        T.update(t=r.stdout.strip(), at=time.time())
    return T['t']


ACC = settings.STORAGE
URL = E.get('VM_URL') or f'https://{ACC}.blob.core.windows.net/gpuwork'
S = A.Blob(URL, token)


def read(name):  # a small file of gpu/ or None
    try:
        return S.call('GET', 'gpu/' + name, tries=3)[0]
    except (urllib.error.HTTPError, OSError) as e:
        if getattr(e, 'code', 0) in (401, 403):
            raise
        return None


rj = lambda name: json.loads(read(name) or b'null')


# ---- money: the shared book of dbx.py (ledger.json, guard.py decides)
def ledger(fn):
    p, g = MONEY + '/ledger.json', guard()
    with g.locked():
        d = rd(p, [])
        r = fn(d)
        g.wr(p, d)
        return r


# spot: False, True, or 'small' (rehearsal)
def price(spot):
    return PRICE[spot if spot == 'small' else 'A100-spot' if spot else 'A100'] + REST


def reserve(run, minutes, spot):
    c = round((minutes + GRACE) / 60 * price(spot), 3)
    why = guard().order(
        MONEY + '/ledger.json',
        [
            {
                't': time.time(),
                'job': 'vm-' + str(run),
                'gpu': 'VM-small' if spot == 'small' else 'VM-A100' + ('-spot' if spot else ''),
                'minutes': minutes,
                'limit': c,
                'run': run,
            }
        ],
        c,
    )
    if why:
        sys.exit('REFUSED: ' + why)
    return c


def book(run, sec, cost, sync=True, note=None):
    def fn(d):
        for x in d:
            if x.get('run') == run and not x.get('done'):
                x.update(done=True, seconds=round(sec), cost=round(cost, 3), **({'failed': note} if note else {}))

    ledger(fn)
    if sync:
        guard().books().sync()


# ---- the machine
# an SSH key in the right form whose private half never existed
def nobody():
    n = bytearray(os.urandom(256))
    n[0] |= 0x80
    n[-1] |= 1
    p = lambda b: struct.pack('>I', len(b)) + b
    return 'ssh-rsa ' + base64.b64encode(p(b'ssh-rsa') + p(b'\x01\x00\x01') + p(b'\0' + bytes(n))).decode()


def cloudinit(conf):
    unit = (
        lambda what, cmd, more='': f'[Unit]\nDescription={what}\n[Service]\nEnvironment=HOME=/root\nEnvironment=PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\nExecStart=/usr/bin/python3 /opt/gpagent/{cmd}\n{more}'
    )
    F = {'/opt/gpagent/' + n: open(f'{H}/{n}', 'rb').read() for n in ('agent.py', 'watchdog.py', '../dbx/worker.py')}
    F['/opt/gpagent/worker.py'] = F.pop('/opt/gpagent/../dbx/worker.py')
    F['/opt/gpagent/config.json'] = json.dumps(conf, indent=1).encode()
    F['/etc/systemd/system/gpwatch.service'] = unit(
        'switches the GPU machine off', 'watchdog.py', 'Restart=always\nRestartSec=5\n'
    ).encode()
    F['/etc/systemd/system/gpagent.service'] = unit('presenter jobs', 'agent.py run', 'Restart=no\n').encode()
    y = '#cloud-config\npackage_update: false\npackage_upgrade: false\nwrite_files:\n' + ''.join(
        f'- path: {p}\n  encoding: gz+b64\n  permissions: "0644"\n  content: {base64.b64encode(gzip.compress(b, 9, mtime=0)).decode()}\n'
        for p, b in F.items()
    )
    y += 'runcmd:\n- [systemctl, daemon-reload]\n- [systemctl, start, gpwatch.service]\n- [systemctl, stop, unattended-upgrades.service, apt-daily.timer, apt-daily-upgrade.timer]\n- [systemctl, start, --no-block, gpagent.service]\n'
    b = base64.b64encode(y.encode()).decode()
    assert len(b) < 87380, 'cloud-init is too large for Azure'
    return b


def name(run):
    return f'vm-presenter-{run}'


def ids(run):
    n, b = name(run), f'/subscriptions/{sub()}/resourceGroups/{RG}/providers/'
    return [
        b + 'Microsoft.Compute/virtualMachines/' + n,
        b + f'Microsoft.Network/networkInterfaces/{n}-nic',
        b + f'Microsoft.Network/publicIPAddresses/{n}-ip',
        b + f'Microsoft.Compute/disks/{n}-os',
    ]


VER = ('2024-07-01', '2024-01-01', '2024-01-01', '2023-10-02')


def sub():
    s = state()
    if settings.SUBSCRIPTION:
        return settings.SUBSCRIPTION
    return s.get('sub') or state(sub=az('account', 'show')['id'])['sub']


def exists(i, v):
    return az('resource', 'show', '--ids', i, '--api-version', v, ok=False) is not None


def power(run):
    r = az('vm', 'get-instance-view', '-g', RG, '-n', name(run), ok=False)
    if r is None:
        return 'gone'
    return next(
        (
            x['code'].split('/')[1]
            for x in (r.get('instanceView') or {}).get('statuses', [])
            if x['code'].startswith('PowerState/')
        ),
        'starting',
    )


def machines():
    return sorted(
        {m[1] for r in az('resource', 'list', '-g', RG) for m in [re.search(r'vm-presenter-(\d+)', r['name'])] if m}
    )


def outside():
    """may Azure itself switch a machine off at a fixed time (a second switch, not on the machine)? Only when the
    service is switched on for your subscription, once: az provider register -n Microsoft.DevTestLab (free)"""
    try:
        return az('provider', 'show', '-n', 'Microsoft.DevTestLab')['registrationState'] == 'Registered'
    except (RuntimeError, KeyError):
        return False


# that fixed time of a deleted machine; it costs nothing, but its name stays
def unschedule(n):
    try:
        if any(x['name'] == 'shutdown-computevm-' + n for x in az('resource', 'list', '-g', RG)):
            az(
                'resource',
                'delete',
                '--ids',
                f'/subscriptions/{sub()}/resourceGroups/{RG}/providers/Microsoft.DevTestLab/schedules/shutdown-computevm-{n}',
                '--api-version',
                '2018-09-15',
            )
    except RuntimeError as e:
        print(str(e)[:300], flush=True)


def base(region=None):
    return state().get('bases', {}).get(region or REGION)


def prep(region=None):
    global REGION
    REGION = region or REGION
    print('network, identity, roles, storage in', REGION, '...', flush=True)
    o = az(
        'deployment',
        'group',
        'create',
        '-g',
        RG,
        '-n',
        'presenter-gpu-base-' + REGION,
        '-f',
        H + '/infra.json',
        '-p',
        'base=true',
        'machine=false',
        'mainStorage=' + ACC,
        'location=' + REGION,
        'identityLocation=' + settings.REGION,
    )['properties']['outputs']
    state(
        bases={
            **state().get('bases', {}),
            REGION: {'pack': o['packStorage']['value'], 'client': o['clientId']['value'], 'at': time.time()},
        }
    )
    print('ready: storage for the pack', o['packStorage']['value'])


def ready(spot):
    """free questions before any money is reserved"""
    s = state()
    if not base():
        sys.exit('vm.py prep comes first')
    if s.get('vm'):
        sys.exit(f'the machine of run {s["vm"]["run"]} is still in the book: vm.py state, or vm.py down')
    if left := machines():
        sys.exit(f'there is a machine or a rest of one already ({", ".join(left)}): vm.py down <run>')
    q = {x['name']['value']: float(x['limit']) - float(x['currentValue']) for x in az('vm', 'list-usage', '-l', REGION)}
    for k, need in (
        [(SMALL[1], SMALL[2]), ('cores', SMALL[2])]
        if spot == 'small'
        else [('lowPriorityCores', 24)] if spot else [('StandardNCADSA100v4Family', 24), ('cores', 24)]
    ):
        if q.get(k, 0) < need:
            sys.exit(
                f'not possible: {need} processor cores are needed, Azure allows {q.get(k, 0):.0f} more of "{k}" in {REGION}. Nothing was started, nothing is reserved'
            )
    wait = base()['at'] + float(E.get('VM_SETTLE', 600)) - time.time()
    if wait > 0:
        print(f'waiting {wait:.0f} s until the new rights are known everywhere in Azure (free)', flush=True)
        time.sleep(wait)


def parameters(**P):
    """what infra.json is given, as a file for az"""
    f, p = tempfile.mkstemp(suffix='.json')
    with os.fdopen(f, 'w') as g:
        json.dump(
            {
                '$schema': 'https://schema.management.azure.com/schemas/2019-04-01/deploymentParameters.json#',
                'contentVersion': '1.0.0.0',
                'parameters': {k: {'value': v} for k, v in P.items()},
            },
            g,
        )
    return p


def may():
    """asks Azure whether it would take an order for a machine; nothing is made -> None, or why not"""
    if not base():
        return 'vm.py prep comes first'
    conf = {'run': 0, 'worker': 'a100', 'minutes': 55, 'idle': 6, 'end': 0, 'client': 'x', 'vmid': 'x', 'main': 'x'}
    p = parameters(
        base=False,
        machine=True,
        # asking with it could register a service that you have not switched on
        autoShutdown=False,
        location=REGION,
        mainStorage=ACC,
        packStorage=base()['pack'],
        sshPublicKey=nobody(),
        customData=cloudinit({**conf, 'pack': 'x'}),
    )
    try:
        r = az(
            'deployment',
            'group',
            'validate',
            '-g',
            RG,
            '-n',
            'presenter-gpu-check',
            '-f',
            H + '/infra.json',
            '-p',
            '@' + p,
        )
        if (r or {}).get('error'):
            return json.dumps(r['error'])[:600]
    except RuntimeError as e:
        more = ': sign in again with az login (a second factor is asked for)' if 'AADSTS' in str(e) else ''
        return str(e)[-600:] + more
    finally:
        os.remove(p)


# Azure has no free machine of this kind just now; nothing was paid
class NoRoom(Exception):
    pass


def noroom(run):
    o = az('deployment', 'operation', 'group', 'list', '-g', RG, '-n', f'presenter-gpu-{run}', ok=False) or []
    m = re.search(
        r'"code": "(AllocationFailed|ZonalAllocationFailed|SkuNotAvailable|OverconstrainedAllocationRequest|OverconstrainedZonalAllocationRequest)"',
        json.dumps(o),
    )
    return m and m[1]


def room(spot):  # does Azure's limit allow a machine here?
    q = {x['name']['value']: float(x['limit']) - float(x['currentValue']) for x in az('vm', 'list-usage', '-l', REGION)}
    return all(q.get(k, 0) >= 24 for k in (['lowPriorityCores'] if spot else ['StandardNCADSA100v4Family', 'cores']))


def number():
    """a number that no machine in the book has: of two orders within one second the second was taken for the
    finished first one and not deleted"""
    g = guard()
    had = {str(x.get('run')) for x in g.load(g.L)}
    n = int(time.time())
    while str(n) in had:
        n += 1
    return n


@contextlib.contextmanager
def unbroken():
    """a stop that comes now waits until this part is over, else half of it is left -> a list; not empty: one came"""
    late, old = [], {}
    for s in (signal.SIGTERM, signal.SIGINT):
        with contextlib.suppress(ValueError):  # not in the main thread
            old[s] = signal.signal(s, lambda *_: late.append(1))
    try:
        yield late
    finally:
        for s, f in old.items():
            signal.signal(s, f)


def up(minutes, spot=False, idle=6, worker='a100', zone=''):
    # a training of the model takes hours, a clip some minutes
    if not 15 <= minutes <= 600:
        sys.exit('between 15 and 600 minutes')
    small = spot == 'small'
    ready(spot)
    run = number()
    second = outside()
    p = None
    with unbroken() as late:
        c = reserve(run, minutes, spot)
    # from here on whatever ends this program also clears the machine and its entry away
    try:
        if late:
            raise SystemExit('asked to stop')
        t = time.time()
        end = t + minutes * 60
        off = max(end + 600, t + 45 * 60)
        print(f'run {run}: {c:.2f} dollars reserved, at most {minutes} minutes', flush=True)
        print(
            (
                'Azure switches it off too, at ' + time.strftime('%H:%M', time.gmtime(off)) + ' UTC'
                if second
                else 'only the machine can switch itself off (Microsoft.DevTestLab is not allowed yet): do not leave it alone'
            ),
            flush=True,
        )
        vm = {'run': run, 'worker': worker, 'minutes': minutes, 'spot': spot, 't': t, 'end': end, 'off': off}
        state(vm=vm)
        for n in S.list(f'gpu/queue/{worker}/'):
            S.delete(n)  # nothing old may run on the new machine
        b = base()
        conf = {
            'run': run,
            'worker': worker,
            'minutes': minutes,
            'idle': idle,
            'end': end,
            'client': b['client'],
            'vmid': ids(run)[0],
            'main': URL,
            'pack': f'https://{b["pack"]}.blob.core.windows.net/pack',
            **({'small': True} if small else {'least': 40e9}),
        }
        P = {
            'location': REGION,
            'base': False,
            'machine': True,
            'mainStorage': ACC,
            'packStorage': b['pack'],
            'vmName': name(run),
            'vmSize': SMALL[0] if small else SIZE,
            'spot': spot is True,
            'autoShutdown': second,
            'zone': zone,
            'imageVersion': IMAGE,
            'sshPublicKey': nobody(),
            'customData': cloudinit(conf),
            'shutdownTime': time.strftime('%H%M', time.gmtime(off)),
        }
        p = parameters(**P)
        az(
            'deployment',
            'group',
            'create',
            '-g',
            RG,
            '-n',
            f'presenter-gpu-{run}',
            '-f',
            H + '/infra.json',
            '-p',
            '@' + p,
        )
        print(
            f'run {run}: the machine is there after {time.time() - t:.0f} s; it switches itself off at {time.strftime("%H:%M", time.gmtime(end))} UTC at the latest',
            flush=True,
        )
    except BaseException as e:
        full = None
        with unbroken() as late:
            try:
                full = noroom(run)
            except Exception:
                pass
            print('no free machine:' if full else 'the machine did not start:', full or str(e)[-900:], flush=True)
            down(run, bool(full))
        # a stop from outside ends the search too, also when it comes while Azure says that nothing is free
        if late or isinstance(e, (SystemExit, KeyboardInterrupt)):
            raise SystemExit('ASKED TO STOP; whatever there was of it is deleted')
        if full:
            raise NoRoom(full)
        raise SystemExit('NOT STARTED; whatever there was of it is deleted')
    finally:
        if p:
            os.remove(p)
    return run


def current(run=None):
    v = state().get('vm')
    if v and (not run or int(run) == v['run']):
        return v
    if not run:
        sys.exit('no machine in the book here; machines in Azure: ' + (', '.join(machines()) or 'none'))
    x = next((x for x in rd(MONEY + '/ledger.json', []) if x.get('run') == int(run)), {})
    t = x.get('t') or float(run)
    return {
        'run': int(run),
        'worker': 'a100',
        'minutes': x.get('minutes', 60),
        'spot': 'small' if 'small' in x.get('gpu', '') else 'spot' in x.get('gpu', ''),
        't': t,
        'end': t + x.get('minutes', 60) * 60,
        'off': t + max(x.get('minutes', 60) * 60 + 600, 2700),
    }


def status(run=None):
    v = current(run)
    d = next((x for x in rd(MONEY + '/ledger.json', []) if x.get('run') == v['run'] and x.get('done')), None)
    if d:
        return {'state': 'TERMINATED', 'run': v['run'], 'dollars': d['cost'], 'run_s': d['seconds']}
    n = f'presenter-gpu-{v["run"]}'
    d = az('deployment', 'group', 'show', '-g', RG, '-n', n, ok=False)
    making = bool(d) and d['properties']['provisioningState'] in ('Running', 'Accepted')
    p = power(v['run'])
    a = rj(f'out/vm-{v["run"]}/agent.json') or {}
    if p in ('deallocated', 'gone') and not making and time.time() - v['t'] > 180 or time.time() > v['end'] + 900:
        down(v['run'])
        return status(v['run'])
    return {
        'state': 'RUNNING' if a else 'STARTING',
        'run': v['run'],
        'machine': p,
        'phase': a.get('phase'),
        'minutes': round((time.time() - v['t']) / 60, 1),
        'minutes_left': round((v['end'] - time.time()) / 60, 1),
        'dollars': round((time.time() - v['t']) / 3600 * price(v['spot']), 2),
    }


def down(run=None, unpaid=False):  # unpaid: Azure had no free machine, nothing ever ran
    v = current(run)
    run = v['run']
    a = None
    try:
        a = rj(f'out/vm-{run}/agent.json')
    except Exception:
        pass
    p = power(run)
    d = az('deployment', 'group', 'show', '-g', RG, '-n', f'presenter-gpu-{run}', ok=False)
    if d and d['properties']['provisioningState'] in ('Running', 'Accepted'):
        quietly('deployment', 'group', 'cancel', '-g', RG, '-n', f'presenter-gpu-{run}')
    left = []
    for n in range(16):  # Azure keeps a card for some minutes after a failed start
        for i, k in zip(ids(run), VER):
            if exists(i, k):
                quietly('resource', 'delete', '--ids', i, '--api-version', k)
        left = [i.split('/')[-1] for i, k in zip(ids(run), VER) if exists(i, k)]
        if not left:
            break
        print('not gone yet:', ', '.join(left), flush=True)
        time.sleep(float(E.get('VM_WAIT', 15)))
    if left:
        sys.exit(
            f'!!! NOT DELETED: {", ".join(left)} in {RG}. IT COSTS MONEY UNTIL IT IS GONE. Call "vm.py down {run}" again, or delete it in the Azure portal. Nothing is booked yet.'
        )
    unschedule(name(run))
    t = time.time()
    # it had switched itself off before
    if p in ('deallocated', 'gone'):
        t = min(t, v['off'] + 300, *([a['ended'] + 120] if a and a.get('ended') else []))
    failed = bool(d) and d['properties']['provisioningState'] == 'Failed' and p == 'gone' and not a
    # Azure never took the order, or had no free machine: nothing ran
    if unpaid or (d is None or failed) and p == 'gone' and not a:
        sec = 0
    else:
        sec = max(0, t - v['t'])
    c = sec / 3600 * price(v['spot'])
    book(run, sec, c)
    if (state().get('vm') or {}).get('run') == run:
        state(vm=None, last=v)
    print(
        f'run {run}: machine, disk, card and address are deleted; {sec / 60:.1f} minutes, {c:.2f} dollars booked',
        flush=True,
    )
    return sec, c


# ---- jobs
def put(local, n):
    print('put', n, S.putfile(local, 'gpu/' + n))


def get(n, local):
    i = S.list('gpu/' + n).get('gpu/' + n)
    if not i:
        sys.exit('not there: ' + n)
    print('got', n, S.getfile('gpu/' + n, os.path.abspath(local), i))


def send(worker, job, minutes, python, *cmd):
    i = time.strftime('%H%M%S', time.gmtime()) + '%03d' % (time.time() * 1000 % 1000)
    S.put(
        f'gpu/queue/{worker}/job-{i}.json',
        json.dumps({'id': i, 'job': job, 'minutes': str(minutes), 'python': python, 'cmd': ' '.join(cmd)}).encode(),
    )
    return i


# ---- looking for a free machine
def windows(t):  # what the program on the card says about each piece
    return [__import__('ast').literal_eval(m) for m in re.findall(r'WINDOW (\{.*\})', t)]


def hunting(spot, minutes, hunt, worker='a100'):
    """looks for a free machine: every region, zone 1, zone 2, anywhere in it; asking costs nothing"""
    global REGION
    until, k = time.time() + hunt * 60, 0
    PL = [(r, z) for r in REGIONS for z in ('1', '2', '')]
    while True:
        REGION, z = PL[k % len(PL)]
        if not room(spot):
            print(REGION, 'has no limit for this machine yet', flush=True)
            k += 1
            if time.time() > until:
                sys.exit(
                    f'NO FREE MACHINE in {hunt:.0f} minutes: Azure\'s limit for this subscription is used up or missing. Nothing was paid'
                )
            time.sleep(float(E.get('VM_HUNT', 20)) / 10)
            continue
        if not base():
            prep()
        print(
            time.strftime('%H:%M:%S'), 'asking for a machine in', REGION, f'zone {z}' if z else '(anywhere)', flush=True
        )
        try:
            return up(minutes, spot, worker=worker, zone=z)
        except NoRoom:
            k += 1
            if time.time() > until:
                sys.exit(f'NO FREE MACHINE in {hunt:.0f} minutes ({k} tries). Nothing was paid')
            if k % len(PL) == 0:
                time.sleep(float(E.get('VM_HUNT', 150)))


def rehearse():
    """the same way with a small machine without a GPU (about 2 cents): boot script, rights, both storages, mirror, a
    job, its log, a stored pack that comes back, the machine switches itself off, everything is deleted"""
    if not base():
        prep()
    k = str(int(time.time()))[-7:]
    j = 'rehearse' + k
    S.put(
        f'gpu/code/{j}/hello.sh',
        b'set -e\necho "hello from $(hostname), volume $VOL, output $OUT"\nmkdir -p $VOL/models/infinitetalk/pack $VOL/models/tools $VOL/out/clips/windows\nhead -c 40000000 /dev/urandom > $VOL/models/infinitetalk/pack/a.bin\nB=$(stat -c %s $VOL/models/infinitetalk/pack/a.bin); echo "{\\"files\\": {\\"a.bin\\": {\\"bytes\\": $B}}}" > $VOL/models/infinitetalk/pack/meta.json\necho x > $VOL/models/tools/SHA256\nA=$(sha256sum < $VOL/models/infinitetalk/pack/a.bin)\npython3 /opt/gpagent/agent.py fetch\n[ "$A" = "$(sha256sum < $VOL/models/infinitetalk/pack/a.bin)" ] && echo "PACK CAME BACK THE SAME"\necho result > $VOL/out/clips/windows/hello.txt\ncat $VOL/in/itk/$MINE.json; echo; echo ALL DONE\n',
    )
    S.put(f'gpu/in/itk/{j}.json', b'{"ok": 1}')
    env = E.get('VM_SETTLE')
    E['VM_SETTLE'] = env or '60'
    run = up(20, 'small', 2)
    v = state()['vm']
    i = send('a100', j, 12, '3.12', f'MINE={j} bash code/hello.sh')
    seen, t0, off = set(), time.time(), None
    try:
        while time.time() < v['end'] + 120:
            time.sleep(8)
            a = rj(f'out/vm-{run}/agent.json') or {}
            g = (
                (read(f'out/vm-{run}/agent.log') or b'').decode()
                + '\n'
                + (read(f'out/{j}/job.log') or b'').decode('utf-8', 'replace')
            )
            for l in g.split('\n'):
                if l.strip() and l not in seen:
                    seen.add(l)
                    print(f'{time.time() - v["t"]:5.0f} s', l[:200], flush=True)
            x = rj(f'out/{j}/exit.json')
            if x and not off:
                off = time.time()
                print(
                    'job ended with',
                    x.get('code'),
                    '-> asking for the stop; now the machine has to switch itself off',
                    flush=True,
                )
                S.put('gpu/queue/a100/stop', b'1')
            if off and power(run) in ('deallocated', 'gone'):
                print(f'THE MACHINE SWITCHED ITSELF OFF {time.time() - off:.0f} s after the stop', flush=True)
                break
            if off and time.time() - off > 420:
                print('!!! it did not switch itself off within 7 minutes', flush=True)
                break
            if not a and time.time() - v['t'] > 480:
                print('!!! no sign of the machine after 8 minutes', flush=True)
                break
    finally:
        down(run)
    print('hello.txt came back:', read('out/clips/windows/hello.txt'))
    for p in ('gpu/out/clips/windows/hello', f'gpu/in/itk/{j}', f'gpu/code/{j}/'):
        for n in S.list(p):
            S.delete(n)


def main(a):
    signal.signal(signal.SIGTERM, lambda *a: sys.exit('asked to stop'))
    c = a[0] if a else ''
    opt = lambda n, d: a[a.index(n) + 1] if n in a else d
    spot = '--spot' in a
    if c in ('', 'help', '-h', '--help'):
        print(__doc__)
        return
    settings.need_azure()
    if c in ('up', 'rehearse', 'worker') and '--go' not in a:
        m, s_ = (20, 'small') if c == 'rehearse' else (int(a[1]), spot) if c == 'up' else (int(a[3]) + 9, spot)
        print(
            f'NOTHING WAS STARTED. It would rent one machine for at most {m} minutes: at most {(m + GRACE) / 60 * price(s_):.2f} dollars. The same call with --go does it'
        )
        return
    if '--go' in a and c != 'clips':
        a.remove('--go')
    if c == 'clips':
        return load('fleet', os.path.dirname(H) + '/fleet/fleet.py').main([*a[1:], '--on', 'azure'])
    elif c == 'prep':
        for r in a[1:] or settings.REGIONS + [r for r in REGIONS if r not in settings.REGIONS]:
            prep(r)
    elif c == 'ask':
        why = may()
        print('Azure would take an order' if not why else 'NO ORDER IS POSSIBLE NOW: ' + why)
        return 1 if why else 0
    elif c == 'rehearse':
        rehearse()
    elif c == 'up':
        up(int(a[1]), spot, int(opt('--idle', 6)), opt('--worker', 'a100'))
    elif c == 'worker':
        print('run', up(int(a[3]) + 9, spot, int(a[4]) if len(a) > 4 else 6, a[1]))
    elif c == 'put':
        put(a[1], a[2])
    elif c == 'get':
        get(a[1], a[2])
    elif c == 'ls':
        p = 'gpu/' + (a[1].strip('/') + '/' if len(a) > 1 else '')
        for n, i in sorted(S.list(p).items()):
            print(i['size'], n[4:])
    elif c == 'code':
        for f in a[2:]:
            put(f, f'code/{a[1]}/{os.path.basename(f)}')
    elif c == 'send':
        print('id', send(*a[1:]))
    elif c in ('stop', 'kill'):
        S.put(f'gpu/queue/{a[1]}/' + ('stop' if c == 'stop' else 'kill-' + a[2]), b'1')
        print(c, 'asked')
    elif c == 'alive':
        print((read(f'queue/{a[1]}/alive.txt') or b'no sign of it yet').decode())
    elif c == 'done':
        end = time.time() + min(int(a[3]) if len(a) > 3 else 540, 540)
        while (r := rj(f'out/{a[1]}/exit.json') or {}).get('id') != a[2] and time.time() < end:
            time.sleep(8)
        print(json.dumps(r) if r.get('id') == a[2] else 'still running or waiting')
    elif c == 'log':
        b = read(f'out/vm-{current()["run"]}/agent.log' if a[1] == 'machine' else f'out/{a[1]}/job.log')
        if b is None:
            sys.exit('no log yet')
        print(b.decode('utf-8', 'replace')[-(int(a[2]) if len(a) > 2 else 3000) :])
    elif c == 'state':
        print(json.dumps(status(a[1] if len(a) > 1 else None)))
    elif c == 'down':
        down(a[1] if len(a) > 1 else None)
    elif c == 'cost':
        for x in rd(MONEY + '/ledger.json', []):
            if str(x.get('gpu', '')).startswith('VM-'):
                print(
                    x['job'],
                    x['gpu'],
                    f'{x["minutes"]} minutes asked, reserved {x["limit"]:.2f},',
                    (
                        f'real {x["seconds"] / 60:.1f} minutes, {x["cost"]:.2f} dollars'
                        if x.get('done')
                        else 'NOT BOOKED YET (vm.py state)'
                    ),
                )
        v = state().get('vm')
        print('running:', json.dumps(status()) if v else 'nothing')
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
