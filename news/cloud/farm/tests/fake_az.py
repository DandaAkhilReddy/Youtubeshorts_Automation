#!/usr/bin/env python3
"""a pretend az for the farm: machines are real processes here (farm.py machine and watchdog.py out of the order's
own customData); it reaches nothing. $FAKE/world.json is the world, $FAKE/calls every call"""

import base64, fcntl, gzip, json, os, re, signal, subprocess, sys, time

F, a = os.environ['FAKE'], sys.argv[1:]
if os.environ.get('FAKE_HANGS') and a[:2] == ['vm', 'list-usage']:
    time.sleep(99)
if os.environ.get('FAKE_SLOW') and a[:3] == ['deployment', 'group', 'create']:
    open(F + '/begun', 'a').write('x')
    time.sleep(4)
s = ' '.join(a)
lock = open(F + '/lock', 'w')
fcntl.flock(lock, fcntl.LOCK_EX)
W = F + '/world.json'
w = json.load(open(W))
open(F + '/calls', 'a').write(s + '\n')


def keep():
    json.dump(w, open(W + '.new', 'w'))
    os.replace(W + '.new', W)  # the tests read it at the same time


for x in list(w.get('late', [])):  # what Azure makes some seconds after it was asked
    if time.time() > x[0]:
        w['there'].append(x[1])
        w['late'].remove(x)
        if x[2]:
            w['deployments'][x[2]] = 'Failed'


def out(x):
    keep()
    print(json.dumps(x))
    sys.exit()


def no(m):
    keep()
    print('ERROR: ' + m, file=sys.stderr)
    sys.exit(3)


arg = lambda n: a[a.index(n) + 1]


def kill(v):
    for p in w['pids'].pop(v, []):
        try:
            os.killpg(p, signal.SIGKILL)
        except OSError:
            pass


if s.startswith('account get-access-token'):
    print('pretend-token')
    sys.exit()
if s.startswith('account show'):
    out({'id': 'S'})
if s.startswith('vm list-usage'):
    used = {}
    for v in w['vms'].values():
        used[v['family']] = used.get(v['family'], 0) + 8
        used['cores'] = used.get('cores', 0) + 8
    out([{'name': {'value': k}, 'limit': str(v), 'currentValue': str(used.get(k, 0))} for k, v in w['quota'].items()])
if s.startswith('provider show'):
    out({'registrationState': w.get('provider', 'NotRegistered')})
if s.startswith('resource list'):
    out([{'name': r.split('/')[-1]} for r in w['there']])
if s.startswith('deployment group show'):
    if arg('-n') in w['deployments']:
        out({'properties': {'provisioningState': w['deployments'][arg('-n')]}})
    else:
        no('(DeploymentNotFound)')
if s.startswith('deployment group list'):
    out([{'name': n, 'properties': {'provisioningState': x}} for n, x in w['deployments'].items()])
if s.startswith('deployment operation group list'):
    out(
        [{'properties': {'statusMessage': {'error': {'code': 'AllocationFailed'}}}}]
        if w['deployments'].get(arg('-n')) == 'Failed'
        else []
    )
if s.startswith('deployment group cancel'):
    if w.get('nocancel'):
        no('(Conflict) it cannot be cancelled')
    else:
        w['deployments'].update({arg('-n'): 'Canceled'})
    out({})
if s.startswith('deployment group create'):
    n = arg('-n')
    assert '--no-wait' in a
    T = json.load(open(arg('-f')))
    P = {k: v['value'] for k, v in json.load(open(arg('-p')[1:]))['parameters'].items()}
    json.dump([T, P], open(F + f'/order-{n}.json', 'w'))
    b = '/subscriptions/S/resourceGroups/films/providers/'
    if n in w['deployments']:
        no('the same order twice: ' + n)
    if w.get('slow'):
        w['deployments'][n] = 'Running'
        w.setdefault('late', []).append(
            [time.time() + w['slow'], b + f'Microsoft.Network/publicIPAddresses/{n}-ip', n if w.get('nocancel') else '']
        )
        out({})
    w['there'] += [
        b + f'Microsoft.Network/publicIPAddresses/{n}-ip',
        b + f'Microsoft.Network/networkInterfaces/{n}-nic',
    ]
    if P['vmSize'] in w['notfree']:
        w['deployments'][n] = 'Failed'
        out({})
    w['there'] += [b + f'Microsoft.Compute/virtualMachines/{n}', b + f'Microsoft.Compute/disks/{n}-os']
    w['deployments'][n] = 'Succeeded'
    D = f'{F}/{n}'
    os.makedirs(D)
    c = base64.b64decode(P['customData']).decode()
    for p, x in re.findall(r'- path: (\S+)\n.*?content: (\S+)', c, re.S):
        open(f'{D}/{os.path.basename(p)}', 'wb').write(gzip.decompress(base64.b64decode(x)))
    C = json.load(open(D + '/config.json'))
    C.update(disk=D + '/disk', shm=D + '/shm', beat=D + '/beat', last=D + '/off')
    json.dump(C, open(D + '/config.json', 'w'))
    os.makedirs(D + '/disk')
    e = dict(os.environ, GPAGENT=D + '/config.json')
    w['pids'][n] = [
        subprocess.Popen(
            [sys.executable, *x],
            env=e,
            stdout=open(f'{D}/{i}.out', 'w'),
            stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL,
            start_new_session=True,
        ).pid
        for i, x in enumerate(([D + '/farm.py', 'machine'], [D + '/watchdog.py', D + '/config.json']))
    ]
    w['vms'][n] = {
        'family': {
            'Standard_F8as_v6': 'StandardFasv6Family',
            'Standard_F8als_v6': 'StandardFalsv6Family',
            'Standard_D8s_v6': 'StandardDsv6Family',
            'Standard_F8s_v2': 'standardFSv2Family',
        }[P['vmSize']]
    }
    out({})
if s.startswith('vm get-instance-view'):
    n = arg('-n')
    if not any(r.endswith('virtualMachines/' + n) for r in w['there']):
        no('(ResourceNotFound)')
    off = os.path.exists(f'{F}/deallocated-{n}')
    if off:
        kill(n)
    out({'instanceView': {'statuses': [{'code': 'PowerState/' + ('deallocated' if off else 'running')}]}})
if s.startswith('resource show'):
    if arg('--ids') in w['there']:
        out({})
    else:
        no('(ResourceNotFound)')
if s.startswith('resource delete'):
    i = arg('--ids')
    n = i.split('/')[-1]
    w['there'].remove(i)
    if '/virtualMachines/' in i:
        kill(n)
        w['vms'].pop(n, None)
    out({})
no('the pretend az does not know: ' + s)
