#!/usr/bin/env python3
"""verdict.py: adds the judges' grades up. Free.

  python3 verdict.py blind <round folder> <answers.json>              opens the key: grades and votes for every version
  python3 verdict.py grades <sheets folder> <answers.json> <graded.json>      a mean for every clip, for cut_look.py
answers.json is what judges.js gives back: a list with one answer for each judge.
How to read it: grades compare only inside one round, the same sentence, the same judge. A difference under 0.3 of 10 is
noise with 4 judges; look at how many of them put the new version above the old one.
"""

import collections
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import common as C  # noqa: E402

mean = lambda x: sum(x) / len(x)


def blind(folder, answers):
    key, G, votes, F = C.read_json(folder + '/key.json'), collections.defaultdict(list), collections.Counter(), {}
    for r in answers:
        own = collections.defaultdict(list)
        for g in r['grades']:
            w = key[os.path.basename(g['sheet']).replace('.jpg', '')][g['letter'].strip()[:1]]
            G[w].append((g['human'], g['mouth'], g['same']))
            own[w].append(g['human'] + g['mouth'])
            F.setdefault(w, []).append(g['fault'])
        votes[max(own, key=lambda w: mean(own[w]))] += 1
    out = {w: [round(mean([g[i] for g in v]), 2) for i in range(3)] for w, v in G.items()}
    print(f'{"version":12s}  human  mouth   same   first with')
    for w in sorted(out, key=lambda w: -out[w][0] - out[w][1]):
        said = '; '.join(F[w][:4])[:150]
        print(f'{w:12s} ' + ' '.join(f'{x:6.2f}' for x in out[w]) + f'   {votes[w]} of {len(answers)} judges | {said}')
    return out


def grades(folder, answers, out):
    names, R = C.read_json(folder + '/names.json'), collections.defaultdict(list)
    for r in answers:
        for c in r['clips']:
            R[''.join(q for q in str(c['n']) if q.isdigit()).zfill(3)[-3:]].append(c)
    L = []
    for n, where in names.items():
        g = R.get(n, [])
        if len(g) < 2:
            print('fewer than two judges:', n, where['work'], where['id'])
        if g:
            human, same = (round(mean([x[k] for x in g]), 2) for k in ('human', 'same'))
            L.append({**where, 'human': human, 'same': same, 'faults': [x['fault'] for x in g]})
    L.sort(key=lambda q: -q['human'])
    C.write_json(out, L)
    h = [q['human'] for q in L]
    print(
        len(L),
        'clips, mean',
        round(mean(h), 2),
        '| 7 and more:',
        sum(x >= 7 for x in h),
        '| 6 and more:',
        sum(x >= 6 for x in h),
    )
    return L


if __name__ == '__main__':
    a = sys.argv[1:]
    if a[:1] == ['blind'] and len(a) == 3:
        blind(a[1].rstrip('/'), C.read_json(a[2]))
    elif a[:1] == ['grades'] and len(a) == 4:
        grades(a[1].rstrip('/'), C.read_json(a[2]), a[3])
    else:
        sys.exit(__doc__)
