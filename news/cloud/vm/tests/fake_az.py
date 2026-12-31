#!/usr/bin/env python3
"""a pretend az: answers from the folder $FAKE and notes every call in $FAKE/calls; it reaches nothing"""

import json, os, re, sys, time

F, a = os.environ['FAKE'], sys.argv[1:]
W = F + '/world.json'
w = json.load(open(W))
open(F + '/calls', 'a').write(' '.join(a) + '\n')
s = ' '.join(a)


def out(x):
    json.dump(w, open(f'{W}.{os.getpid()}', 'w'))
    os.replace(f'{W}.{os.getpid()}', W)
    print(json.dumps(x))
    sys.exit()


def no(m):
    json.dump(w, open(f'{W}.{os.getpid()}', 'w'))
    os.replace(f'{W}.{os.getpid()}', W)
    print('ERROR: ' + m, file=sys.stderr)
    sys.exit(3)


if s.startswith('account get-access-token'):
    print('pretend-token')
    sys.exit()
if w.get('broken'):
    no('Please run az login')
if s.startswith('account show'):
    out({'id': 'S'})
if s.startswith('provider show'):
    out({'registrationState': w['provider']})
if s.startswith('provider register'):
    w['provider'] = 'Registered'
    out({})
if s.startswith('vm list-usage'):
    out([{'name': {'value': k}, 'limit': str(v), 'currentValue': '0'} for k, v in w['quota'].items()])
if s.startswith('resource list'):
    out([{'name': r.split('/')[-1]} for r in w['there']])
if s.startswith('deployment group show'):
    n = a[a.index('-n') + 1]
    if n in w['deployments']:
        out({'properties': {'provisioningState': w['deployments'][n]}})
    else:
        no('(DeploymentNotFound)')
if s.startswith('deployment group validate'):
    if w.get('factor'):
        no('AADSTS50076: you must use a second factor')
    json.dump(json.load(open(a[a.index('-p') + 1][1:]))['parameters'], open(F + '/asked.json', 'w'))
    out({'properties': {'provisioningState': 'Succeeded'}})
if s.startswith('deployment group create'):
    n = a[a.index('-n') + 1]
    if n.startswith('presenter-gpu-base'):
        out({'properties': {'outputs': {'packStorage': {'value': 'stpack'}, 'clientId': {'value': 'cid'}}}})
    P = json.load(open(a[a.index('-p') + 1][1:]))['parameters']
    json.dump(P, open(F + '/params.json', 'w'))
    v = P['vmName']['value']
    b = '/subscriptions/S/resourceGroups/films/providers/'
    w['there'] += [
        b + f'Microsoft.Network/publicIPAddresses/{v}-ip',
        b + f'Microsoft.Network/networkInterfaces/{v}-nic',
    ]
    if w.get('noroom'):
        w['noroom'] = w['noroom'] if w['noroom'] is True else w['noroom'] - 1
        w['deployments'][n] = 'Failed'
        no('(DeploymentFailed) see the operations')
    w['there'] += [b + f'Microsoft.Compute/virtualMachines/{v}', b + f'Microsoft.Compute/disks/{v}-os']
    w['there'] += [b + f'Microsoft.DevTestLab/schedules/shutdown-computevm-{v}'] * bool(
        w.get('schedules') and P['autoShutdown']['value']
    )
    w['deployments'][n] = 'Succeeded'
    w['power'] = 'running'
    out({})
if s.startswith('deployment operation group list'):
    out(
        [{'properties': {'statusMessage': {'error': {'code': 'AllocationFailed'}}}}]
        if w.get('says') and w['deployments'].get(a[a.index('-n') + 1]) == 'Failed'
        else []
    )
if s.startswith('vm get-instance-view'):
    n = a[a.index('-n') + 1]
    if any(r.endswith('/' + n) for r in w['there']):
        out({'instanceView': {'statuses': [{'code': 'PowerState/' + w['power']}]}})
    else:
        no('(ResourceNotFound)')
if s.startswith('resource show'):
    i = a[a.index('--ids') + 1]
    if i in w['there']:
        out({})
    else:
        no('(ResourceNotFound)')
if s.startswith('resource delete'):
    i = a[a.index('--ids') + 1]
    if w.get('stuck') and i.endswith(w['stuck']):
        no('(Conflict)')
    w['there'].remove(i)
    out({})
no('the pretend az does not know: ' + s)
