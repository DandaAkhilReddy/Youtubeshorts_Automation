"""python3 tests/test_budget.py: budget.py and report.py with a made-up book and a made-up bill. Free, some seconds."""

import calendar
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
MONEY = os.path.dirname(HERE)
# nothing here may reach Azure or your own books
os.environ.update(
    AZ='/bin/false',
    NEWS_CLOUD=json.dumps({'limit_a_month': 600, 'azure': {'group': 'films', 'storage': 'films'}}),
    NEWS_CLOUD_STATE=tempfile.mkdtemp(prefix='cloud-test-'),
)
sys.path.insert(0, MONEY)
import budget as B  # noqa: E402

J = calendar.timegm((2027, 1, 5, 15, 0, 0))


class Budget(unittest.TestCase):
    def setUp(self):
        self.d, g = tempfile.mkdtemp(), B.guard
        g.M, g.L, g.Y = (f'{self.d}/{n}.json' for n in ('money', 'ledger', 'allow'))

    def tearDown(self):
        shutil.rmtree(self.d)

    def spent(self, c, t=J - 3600):
        x = {'t': t, 'job': 'j', 'gpu': 'VM-A100', 'minutes': 60, 'limit': c, 'run': 1}
        with open(B.guard.L, 'w') as f:
            json.dump([{**x, 'done': True, 'seconds': 3600, 'cost': c}], f)

    def go(self, *a):
        self.said = []
        return B.main(list(a), now=J, say=self.said.append)

    def test_a_normal_day_fits(self):
        self.assertEqual(self.go(), 0)
        self.assertEqual(self.said[-1], 'IT FITS')
        self.assertIn('--cards 1 --minutes', self.said[-2])
        self.assertIn('(20 a day)', self.said[0])
        self.assertIn('of 590', self.said[1])

    def test_a_day_that_was_dear_already(self):
        for c, word in ((1.3, 'second tries'), (12, 'films fit today'), (19, ' 0 films fit')):
            self.spent(c)
            self.assertEqual(self.go(), 1)
            self.assertIn(word, self.said[-1])

    def test_the_drawing_is_kept_back(self):
        self.spent(12)
        left = B.guard.rest(J)
        self.assertEqual(self.go('can', f'{left - 0.1:.2f}'), 0)
        self.assertEqual(self.go('can', f'{left - 0.1:.2f}', '4'), 1)
        self.assertIn('for drawing 4 films', self.said[0])
        self.assertEqual(self.go('can', '1.00', '4'), 0)

    def test_a_new_ending(self):
        self.go('4')
        a = self.said[-2]
        self.go('4', '--ending')
        self.assertGreater(int(self.said[-2].split()[-1]), int(a.split()[-1]))

    def test_strange_words(self):
        for a in (('can',), ('can', 'x'), ('-3',), ('1', '2', '3')):
            self.assertEqual(self.go(*a), 2)

    def test_the_command(self):
        r = subprocess.run([sys.executable, MONEY + '/budget.py'], capture_output=True, text=True)
        self.assertIn('dollars', r.stdout, r.stderr)


class Report(unittest.TestCase):
    def test_a_month_as_a_table(self):
        """the bill of the days of this month: old days as one row, and every day goes into the book"""
        T = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, T)
        with open(T + '/az', 'w') as f:
            f.write(AZ)
        os.chmod(T + '/az', 0o755)
        env = {**os.environ, 'AZ': T + '/az', 'NEWS_CLOUD_STATE': T}
        r = subprocess.run([sys.executable, MONEY + '/report.py'], capture_output=True, text=True, env=env)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        now = time.gmtime()
        rows = [l for l in r.stdout.split('\n') if l.startswith('| ')]
        self.assertEqual(len(rows), 1 + 4 + (now.tm_mday > 4) + 1, r.stdout)
        self.assertIn(f'| **{time.strftime("%Y-%m", now)} until now** |', rows[-1])
        self.assertIn(f'**{2.5 * now.tm_mday:.2f}** |', rows[-1])
        with open(time.strftime(T + '/money/bill-%Y-%m-%d.json', now)) as f:
            self.assertEqual(sorted(x[0] for x in json.load(f)['lines']), [0.5, 2.0])


# every day: two dollars for a graphics card, half a dollar for storage
AZ = '''#!/usr/bin/env python3
import json, sys, time
a = sys.argv[1:]
if a[0] != 'rest':
    sys.exit(print('' if a[0] == 'databricks' else 'S'))
p = json.loads(a[a.index('--body') + 1])['timePeriod']
rows, t = [], time.mktime(time.strptime(p['from'][:10], '%Y-%m-%d'))
while (d := time.strftime('%Y-%m-%d', time.localtime(t + 7200))) <= p['to'][:10]:
    n = int(d.replace('-', ''))
    rows += [[2.0, 1, n, 'Virtual Machines', 'NC24ads A100 v4'], [0.5, 1, n, 'Storage', 'LRS Data Stored']]
    t += 86400
cols = [{'name': n} for n in ('c', 'q', 'UsageDate', 'ServiceName', 'Meter')]
print(json.dumps({'properties': {'columns': cols, 'rows': rows}}))
'''

if __name__ == '__main__':
    unittest.main(warnings='ignore')
