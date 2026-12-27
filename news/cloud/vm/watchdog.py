"""watchdog.py: runs ON every rented computer, on its own (it needs nothing from the other programs there).

It gives the machine back to Azure (deallocate: no more cost) through the machine's own identity when its minutes are
over | the work is done | nothing happened for `idle` + 4 minutes | the program there died or never came up. It asks again
every 20 s until the machine is really off. It never shuts the system down itself: a machine that is only shut down
inside is still paid for. A wrong clock cannot make it longer than its minutes.
"""

import json, os, sys, time, urllib.parse, urllib.request

C = json.load(open(sys.argv[1] if len(sys.argv) > 1 else '/opt/gpagent/config.json'))
BEAT = C.get('beat', '/run/gpagent.json')
IMDS = C.get('imds', 'http://169.254.169.254')
ARM = C.get('arm', 'https://management.azure.com')
STEP = C.get('step', 10)
M = C.get('minute', 60)  # seconds in a minute; only the tests change it
# a wrong clock cannot make it longer than its minutes
now = time.monotonic
T0 = now()
LIFE = min(C['end'] - time.time(), C['minutes'] * M)


def why():
    up = now() - T0
    if up >= LIFE:
        return 'its minutes are over'
    try:
        b = json.load(open(BEAT))
    except Exception:
        b = None
    if b is None:
        return 'the agent never came up' if up > 8 * M else None
    if b.get('done'):
        return 'the work is done'
    if time.time() - b['t'] > 4 * M:
        return 'the agent does not answer'
    if time.time() - b['active'] > (C['idle'] + 4) * M:
        return 'nothing happened for %d minutes' % (C['idle'] + 4)


def off():
    u = (
        IMDS
        + '/metadata/identity/oauth2/token?api-version=2018-02-01&resource='
        + urllib.parse.quote('https://management.azure.com/', safe='')
        + '&client_id='
        + C['client']
    )
    t = json.load(urllib.request.urlopen(urllib.request.Request(u, headers={'Metadata': 'true'}), timeout=20))[
        'access_token'
    ]
    r = urllib.request.urlopen(
        urllib.request.Request(
            ARM + C['vmid'] + '/deallocate?api-version=2024-07-01',
            data=b'',
            method='POST',
            headers={'Authorization': 'Bearer ' + t},
        ),
        timeout=60,
    )
    return r.status


if __name__ == '__main__':
    print('watching: %.0f minutes, idle %s' % (LIFE / M, C['idle']), flush=True)
    r = None
    while r is None:
        time.sleep(STEP)
        r = why()
    print('switching the machine off:', r, flush=True)
    try:
        open(C.get('last', '/run/gpagent.off'), 'w').write(r)
    except Exception:
        pass
    time.sleep(min(8, STEP))  # the agent sends the reason along
    while True:
        try:
            print('asked Azure:', off(), flush=True)
        except Exception as e:
            print('Azure did not accept it yet:', repr(e)[:200], flush=True)
        if C.get('once'):
            break
        time.sleep(C.get('again', 20))
