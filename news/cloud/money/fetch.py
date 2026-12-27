"""fetch.py <from> <to>: Azure's own cost records per day, service and meter for your resource group (and cloud.azure.bill_groups).

Days as YYYY-MM-DD. Read-only, free. Writes WORK/cloud/bill/raw.json; report.py makes a table of it. Azure answers only
a few of these questions in some minutes, so it is asked again with longer and longer waits. Needs: az, signed in.
"""

import json, os, subprocess, sys, time

H = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(H))
import settings

settings.need_azure()
A, B = sys.argv[1:3]
RAW = settings.folder('bill') + '/raw.json'
run = lambda *x: subprocess.run([settings.AZ, *x], capture_output=True, text=True, stdin=subprocess.DEVNULL)
sub = settings.SUBSCRIPTION or run('account', 'show', '--query', 'id', '-o', 'tsv').stdout.strip()
groups = [settings.GROUP] + [x if isinstance(x, str) else x['name'] for x in settings.BILL_GROUPS]
m = run(
    'databricks', 'workspace', 'list', '-g', settings.GROUP, '--query', '[].managedResourceGroupId', '-o', 'tsv'
).stdout.split()
groups += [x.split('/')[-1] for x in m]


def ask(rg):
    body = json.dumps(
        {
            'type': 'ActualCost',
            'timeframe': 'Custom',
            'timePeriod': {'from': A + 'T00:00:00Z', 'to': B + 'T23:59:59Z'},
            'dataset': {
                'granularity': 'Daily',
                'aggregation': {
                    'c': {'name': 'Cost', 'function': 'Sum'},
                    'q': {'name': 'UsageQuantity', 'function': 'Sum'},
                },
                'grouping': [{'type': 'Dimension', 'name': 'ServiceName'}, {'type': 'Dimension', 'name': 'Meter'}],
            },
        }
    )
    url = f'https://management.azure.com/subscriptions/{sub}/resourceGroups/{rg}/providers/Microsoft.CostManagement/query?api-version=2023-11-01'
    rows = []
    cols = None
    while url:
        for wait in (0, 20, 40, 60, 60):
            time.sleep(wait)
            r = run('rest', '--method', 'post', '--url', url, '--body', body)
            try:
                p = json.loads(r.stdout)['properties']
                break
            except (ValueError, KeyError):
                err = r.stderr[-300:]
                p = None
        if p is None:
            return None, err
        cols = [c['name'] for c in p['columns']]
        rows += p['rows']
        url = p.get('nextLink')
    return [dict(zip(cols, x)) for x in rows], None


out = {}
for g in groups:
    r, e = ask(g)
    print(
        g if not g.startswith('databricks') else 'databricks-managed group',
        'rows' if r is not None else 'FAILED',
        len(r) if r is not None else e,
    )
    out[g] = r
json.dump({'at': time.strftime('%F %H:%M', time.gmtime()), 'from': A, 'to': B, 'groups': out}, open(RAW, 'w'), indent=1)
