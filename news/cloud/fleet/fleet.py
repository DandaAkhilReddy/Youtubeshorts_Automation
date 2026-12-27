#!/usr/bin/env python3
"""fleet.py: makes the presenter's clips of a whole day on one or several rented graphics cards at the same time.

  fleet.py <orders> [<orders> ...]                    the plan: clips, pieces, minutes, dollars. Free, starts nothing
  fleet.py <orders> [<orders> ...] --go               SPENDS. Called again it goes on; a finished clip is never made twice
      --on databricks | azure     databricks: cards by the second, several at once (default when databricks.host is filled in)
                                  azure: one A100 of your own (../vm/vm.py); the same as vm.py clips
      --cards 3 --card H100|A10   databricks only
      --minutes 120               the longest a card stays on
      --hunt 58                   azure only: so many minutes it looks for a free A100 (looking is free)
      --to <folder>               where the clips go (default: <orders>-clips, beside each folder of orders)
<orders>: a folder made by `python3 news/presenter/make.py order <work> ... <orders>`. Afterwards:
`python3 news/presenter/make.py take <orders>-clips <work> ...`. The more clips in one call the cheaper: loading the model
takes minutes, a piece takes 40 to 230 s.

What comes back, into the folder of clips: <clip>.mp4 and <clip>-m.mkv; windows/ (single pieces of clips that were not
finished: the next call goes on from them); ctx-<name>.pt (instructions the card has read; make.py take keeps them).

How it works. Every card gets the programs of ../../presenter/gpu, all voices and all pictures. A clip is handed out only
to a card that is really there, two at a time; whoever is free gets the next one, the longest first. A card that never
comes (H100 cards often have a queue) costs nothing and is called off when the others are nearly done. What a dead card
had, others make. A clip that fails is tried once more. At the end every card is switched off and its real cost is booked.
The very first start loads the open models from their makers' pages (95 GB) and keeps them (56 GB) on your volume or in
your storage; that takes 40 to 60 minutes once, so it is done with one card only.
Each clip travels under its name and a mark of everything it is made from, so a changed voice or setting can never bring
back an old clip.
Needs: news/config.json (cloud), the az tool signed in. The money book (../money/guard.py) decides before every order.
"""

import collections
import concurrent.futures as cf
import hashlib
import http.client
import importlib.util
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
CLOUD = os.path.dirname(HERE)
sys.path.insert(0, CLOUD)
import settings  # noqa: E402

GPU = os.environ.get('FLEET_GPU') or os.path.join(settings.where.NEWS, 'presenter', 'gpu')
STEP = float(os.environ.get('FLEET_STEP', 10))  # seconds between two looks
TELL = float(os.environ.get('FLEET_TELL', 45))  # seconds between two questions how a card is
MEMORY = settings.STATE + '/fleet/running.json'
# measured, one piece of 81 pictures at 816 x 624: seconds; seconds to lay a clip together; seconds from the card's arrival
# to its first piece; dollars an hour
PIECE = {'H100': 49, 'A10': 231, 'A100': 78}
JOIN, START, FIRST = 12, 200, 3000
DOLLARS = {'H100': 7.0, 'A10': 4.9, 'A100': 4.45}
PACK = 'models/infinitetalk/pack'
DOWNLOAD_GB = 98  # the first start; Databricks charges for it
ENDED = ('TERMINATED', 'SKIPPED', 'INTERNAL_ERROR')


def say(*a):
    print(time.strftime('%H:%M:%S', time.gmtime()), *a, flush=True)


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def sha(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for block in iter(lambda: f.read(1 << 20), b''):
            h.update(block)
    return h.hexdigest()


def write(path, data):
    """whole or not at all"""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + '.tmp', 'wb') as f:
        f.write(data)
    os.replace(path + '.tmp', path)


# ---- the orders


class Clip:
    """One clip: `task` as the card gets it (with the names used there), and where it belongs here."""

    def __init__(self, name, task, folder, orders):
        self.name, self.task, self.folder, self.orders = name, task, folder, orders
        self.far, self.pieces = task['clip'], task['windows']

    def __str__(self):
        return f'{os.path.basename(self.orders)}/{self.name}'


class Orders:
    """Several folders of orders as one: the files that the cards need, under names that cannot meet, and all clips."""

    def __init__(self, folders, to=None):
        self.clips, self.files, self.texts, self.near, self.settings = [], {}, {}, {}, None
        for n, folder in enumerate(dict.fromkeys(map(os.path.abspath, folders)), 1):
            self.add(n, folder, to or folder + '-clips')
        far = collections.Counter(c.far for c in self.clips)
        if doubled := [str(c) for c in self.clips if far[c.far] > 1]:
            sys.exit('ordered twice: ' + ', '.join(doubled))

    def add(self, n, folder, clips):
        if not os.path.exists(folder + '/tasks.json'):
            sys.exit(f'{folder} is no folder of orders: tasks.json is missing (news/presenter/make.py writes it)')
        # the program of the card looks at the orders itself, here, before a second is paid
        r = subprocess.run([sys.executable, GPU + '/render.py', 'check', folder], capture_output=True, text=True)
        if r.returncode:
            sys.exit(f'{folder}: ' + (r.stdout + r.stderr).strip()[-1500:])
        with open(folder + '/tasks.json', encoding='utf-8') as f:
            J = json.load(f)
        if self.settings not in (None, J['settings']):
            sys.exit(f'{folder} has other settings than the orders before it: give it a call of its own')
        self.settings = J['settings']
        for c in J['clips']:
            t = dict(c)
            voice, picture = f'{folder}/{c["voice"]}', f'{folder}/{c["picture"]}'
            t['voice'], t['picture'] = f'o{n}-{c["voice"]}', f'{c["picture_sha256"][:12]}-{c["picture"]}'
            self.files.update({t['voice']: voice, t['picture']: picture})
            text = J['instructions'][c['instruction']]
            t['instruction'] = f'{c["instruction"]}-{hashlib.sha1(text.encode()).hexdigest()[:8]}'
            self.texts[t['instruction']] = text
            self.near.setdefault(t['instruction'], set()).add(f'{clips}/ctx-{c["instruction"]}.pt')
            if os.path.exists(read := f'{folder}/ctx-{c["instruction"]}.pt'):
                self.files[f'ctx-{t["instruction"]}.pt'] = read
            for p in c.get('parts') or {}:
                part = f'{folder}/{p}.safetensors'
                if (old := self.files.get(p + '.safetensors')) and old != part and sha(old) != sha(part):
                    sys.exit(f'two different trained parts are called {p}: {old} and {part}')
                self.files[p + '.safetensors'] = part
            made = {k: v for k, v in t.items() if k not in ('clip', 'voice')}
            made.update(
                voice=sha(voice),
                settings=J['settings'],
                parts={p: sha(f'{folder}/{p}.safetensors') for p in c.get('parts') or {}},
            )
            t['clip'] = f'{c["clip"]}-{hashlib.sha1(json.dumps(made, sort_keys=True).encode()).hexdigest()[:8]}'
            self.clips.append(Clip(c['clip'], t, clips, folder))

    def todo(self):
        return [
            c
            for c in self.clips
            if not (os.path.exists(f'{c.folder}/{c.name}.mp4') and os.path.exists(f'{c.folder}/{c.name}-m.mkv'))
        ]

    def tasks(self):
        return json.dumps({'settings': self.settings, 'instructions': self.texts, 'clips': []}, ensure_ascii=False)


# ---- the two clouds, spoken to in the same way: files by name, and cards that stay on


class Databricks:
    """Cards by the second in your workspace (../dbx/dbx.py); files on its volume."""

    name = 'databricks'

    def __init__(self):
        import base64

        settings.need_databricks()
        self.D = dbx = load('dbx', CLOUD + '/dbx/dbx.py')
        fresh, T = dbx.token, {'end': 0}

        def token():
            # kept until 5 minutes before its own end; the az tool sometimes hands out tokens that are already old
            if time.time() > T['end'] - 300:
                v = fresh()
                q = v.split('.')[1]
                T.update(v=v, end=json.loads(base64.urlsafe_b64decode(q + '=' * (-len(q) % 4)))['exp'])
                if T['end'] - time.time() < 300:
                    T['end'] = time.time() + 330
            return T['v']

        dbx.token, self.T = token, T

    def path(self, name):
        return '/api/2.0/fs/files' + urllib.parse.quote(f'{self.D.volume()}/{name}')

    def again(self, fn):
        """five tries, also when an answer breaks off in the middle"""
        for n in range(5):
            try:
                return fn()
            except (OSError, SystemExit, http.client.HTTPException) as e:
                why, old = str(e)[:300], '401' in str(e)
                self.T['end'] = 0 if old else self.T['end']
                time.sleep(2 * n + 1 + 8 * old)
        raise OSError(why)

    def put(self, name, data):
        self.again(lambda: self.D.call('PUT', self.path(name) + '?overwrite=true', raw=data))

    def get(self, name):
        return self.again(lambda: self.D.call('GET', self.path(name), binary=True))

    def text(self, name):
        r = self.again(lambda: self.D.call('GET', self.path(name), binary=True, quiet=True))
        return r.decode('utf-8', 'replace') if isinstance(r, bytes) else ''

    def ls(self, folder):
        out, page = {}, ''
        while True:
            u = '/api/2.0/fs/directories' + urllib.parse.quote(f'{self.D.volume()}/{folder}')
            r = self.again(
                lambda: self.D.call('GET', u + (f'?page_token={urllib.parse.quote(page)}' if page else ''), quiet=True)
            )
            out.update({f['name']: f.get('file_size', 0) for f in r.get('contents', [])})
            page = r.get('next_page_token')
            if not page:
                return out

    def start(self, worker, card, minutes):
        return self.D.submit('worker-' + worker, 'worker', card, minutes, {'worker': worker, 'idle': '4'})

    def state(self, run):
        return self.again(lambda: self.D.status(run))

    def cancel(self, run):
        self.D.call('POST', '/api/2.2/jobs/runs/cancel', {'run_id': int(run)}, quiet=True)

    def downloads(self):
        return self.D.guard().note('download', DOWNLOAD_GB * 0.045, f'{DOWNLOAD_GB} x the open models, once')


class Azure:
    """One A100 of your own (../vm/vm.py); files in the container gpuwork, which the machine mirrors."""

    name = 'azure'

    def __init__(self, hunt=58, vm=None):
        settings.need_azure()
        self.V, self.hunt = vm or load('vm', CLOUD + '/vm/vm.py'), hunt

    def again(self, fn):
        for n in range(5):
            try:
                return fn()
            except (OSError, RuntimeError) as e:
                why = repr(e)[:300]
                if getattr(e, 'code', 0) == 404:
                    raise
                time.sleep(2 * n + 1)
        raise OSError(why)

    def put(self, name, data):
        self.again(lambda: self.V.S.put('gpu/' + name, data))

    def get(self, name):
        return self.again(lambda: self.V.S.get('gpu/' + name))

    def text(self, name):
        return (self.V.read(name) or b'').decode('utf-8', 'replace')

    def ls(self, folder):
        p = f'gpu/{folder}/'
        found = self.again(lambda: self.V.S.list(p))
        if (
            folder == PACK
        ):  # the models lie in a storage of their own that only the machines may open: vm.py remembers it
            return {'meta.json': 1} if self.V.REGION in (self.V.state().get('packs') or {}) else {}
        return {n[len(p) :]: i['size'] for n, i in found.items()}

    def start(self, worker, card, minutes):
        return self.V.hunting(False, minutes, self.hunt, worker=worker)

    def state(self, run):
        """a machine that has switched itself off is deleted and booked by this question"""
        s = self.again(lambda: self.V.status(run))
        pack = (self.V.rj(f'out/vm-{run}/agent.json') or {}).get('pack') if s['state'] != 'TERMINATED' else ''
        if pack == 'stored':
            self.V.state(packs={**(self.V.state().get('packs') or {}), self.V.REGION: time.time()})
        return s

    def cancel(self, run):
        self.V.down(run)

    def downloads(self):
        return None  # Azure charges nothing for what comes in


# ---- the work


class Card:
    def __init__(self, n, worker, job, run=None):
        self.n, self.worker, self.job, self.run = n, worker, job, run
        self.here = self.over = self.dead = False
        self.files, self.has, self.asked, self.told, self.seen = 0, [], time.time(), 0, {}


class Fleet:
    def __init__(self, cloud, orders, card, minutes):
        self.C, self.O, self.card, self.minutes = cloud, orders, card, minutes
        self.queue = sorted(orders.todo(), key=lambda c: (-c.pieces, c.far))
        self.all, self.cards, self.there, self.bad, self.tries = list(self.queue), [], {}, {}, {}
        self.t0, self.made = time.time(), 0
        self.end = self.t0 + (minutes + 75) * 60  # a card of Databricks may wait more than an hour for its turn

    def left(self):
        return [c for c in self.all if not os.path.exists(f'{c.folder}/{c.name}.mp4') and c.far not in self.bad]

    def fetch(self, c):
        """a finished clip comes here; the .mp4 last: when it is there, the clip is whole"""
        names = [c.far + e for e in ('-m.mkv', '.mp4')]
        if not all(self.there.get(n) for n in names):
            return False
        for n, e in zip(names, ('-m.mkv', '.mp4')):
            write(f'{c.folder}/{c.name}{e}', self.C.get('out/clips/' + n))
        return True

    def look(self):
        self.there = self.C.ls('out/clips')

    def remember(self):
        cards = [{'worker': c.worker, 'job': c.job, 'run': c.run} for c in self.cards if c.run and not c.over]
        write(MEMORY, json.dumps({'on': self.C.name, 'card': self.card, 'cards': cards}).encode())

    def send(self, job):
        """programs and files for one card: code/<job>/ is copied to the card's own disk when its job begins"""
        files = {f: f'{GPU}/{f}' for f in sorted(os.listdir(GPU)) if f.endswith(('.py', '.sh', '.txt'))}
        files.update({f: f'{HERE}/{f}' for f in ('feed.py', 'card.sh')})
        files.update({'orders/' + n: p for n, p in self.O.files.items()})

        def one(x):
            with open(x[1], 'rb') as f:
                self.C.put(f'code/{job}/{x[0]}', f.read())

        with cf.ThreadPoolExecutor(8) as e:
            list(e.map(one, files.items()))
        self.C.put(f'code/{job}/orders/tasks.json', self.O.tasks().encode())

    def pieces_from_here(self):
        """single pieces of an earlier run, also of the other cloud: nobody pays for them again"""
        have = self.C.ls('out/clips/windows')
        for c in self.queue:
            for n in range(1, c.pieces + 1):
                for e in ('.npy', '.mp4'):
                    p = f'{c.folder}/windows/{c.far}-w{n}{e}'
                    if os.path.exists(p) and f'{c.far}-w{n}{e}' not in have:
                        with open(p, 'rb') as f:
                            self.C.put(f'out/clips/windows/{c.far}-w{n}{e}', f.read())

    def pieces_to_here(self):
        """the single pieces of clips that were not finished, and the instructions that were read, are kept here"""
        have = self.C.ls('out/clips/windows')
        for c in self.left():
            for n in [n for n in have if re.fullmatch(re.escape(c.far) + r'-w\d+\.(npy|mp4)', n)]:
                if not os.path.exists(f'{c.folder}/windows/{n}'):
                    write(f'{c.folder}/windows/{n}', self.C.get('out/clips/windows/' + n))
        for name, places in self.O.near.items():
            for p in places:
                if f'ctx-{name}.pt' in self.there and not os.path.exists(p):
                    write(p, self.C.get(f'out/clips/ctx-{name}.pt'))

    def order(self, c):
        c.run = self.C.start(c.worker, self.card, self.minutes)
        i = '%06d%03d' % (time.time() % 10**6, c.n)
        # a card's time counts from its arrival, however long the queue was
        cmd = f'export DEADLINE=$(( $(date +%s) + {int((self.minutes - 5) * 60)} )); bash code/card.sh {c.job}'
        job = {'id': i, 'job': c.job, 'minutes': str(self.minutes - 1), 'python': '3.12', 'cmd': cmd}
        self.C.put(f'queue/{c.worker}/job-{i}.json', json.dumps(job).encode())
        self.remember()

    def hand(self, c, clips):
        c.files += 1
        self.C.put(f'in/feed/{c.job}/{c.files:02d}.json', json.dumps(clips).encode())

    def feed(self, c, n=2):
        while self.queue and len(c.has) < n:
            q = self.queue.pop(0)
            c.has.append(q)
            self.hand(c, {'clips': [q.task]})

    def off(self, c, why):
        """switches a card off; what it had goes back to the others"""
        if c.over:
            return
        c.over, self.queue[:0], c.has = True, c.has, []
        say(f'card {c.worker}: {why}')
        if c.dead:
            return
        try:
            self.hand(c, {'stop': True})
            self.C.put(f'queue/{c.worker}/stop', b'1')
            if not c.here:
                self.C.cancel(c.run)
        except (Exception, SystemExit) as e:
            say('the card was not reached:', repr(e)[:160])

    def gone(self, c, why):
        """a card that ended by itself: what it had finished is fetched first, the rest goes to the others"""
        self.look()
        c.dead = True
        for q in list(c.has):
            if self.fetch(q):
                c.has.remove(q)
                self.done(q, c)
        self.off(c, why)

    def done(self, q, c):
        self.made += q.pieces
        here = len(self.all) - len(self.left()) - len(self.bad)
        say(f'{here} of {len(self.all)}: {q} ({c.worker}); {self.made} pieces, {(time.time() - self.t0) / 60:.0f} min')

    def failures(self, c, log):
        for name, k in collections.Counter(re.findall(r'CLIP (\S+) FAILED', log)).items():
            if k <= c.seen.get(name, 0):
                continue  # an old line of the log
            c.seen[name] = k
            for q in [q for q in c.has if q.far == name]:
                c.has.remove(q)
                self.tries[name] = self.tries.get(name, 0) + 1
                why = (re.findall(rf'CLIP {re.escape(name)} FAILED: (.*)', log) or [''])[-1][:200]
                if self.tries[name] < 2:
                    self.queue.append(q)
                else:
                    self.bad[name] = why
                say(f'{q} failed on {c.worker}: {why}; ' + ('another try' if self.tries[name] < 2 else 'left out'))
        late = [q for q in c.has if re.search(rf'CLIP {re.escape(q.far)} NO TIME', log)]
        if late:
            self.off(c, 'its time is over, the others go on')

    def round(self):
        """one look at everything"""
        self.look()
        for c in self.cards:
            for q in list(c.has):
                if self.fetch(q):
                    c.has.remove(q)
                    self.done(q, c)
            if c.over:
                continue
            if not c.here and c.job in self.C.text(f'queue/{c.worker}/alive.txt'):
                c.here = True
                say(f'card {c.worker} is here after {(time.time() - c.asked) / 60:.1f} min')
            if c.here:
                self.feed(c)
            if time.time() - c.told > TELL:
                c.told = time.time()
                s, log = self.C.state(c.run), self.C.text(f'out/{c.job}/job.log') if c.here else ''
                self.failures(c, log)
                if not c.over and s.get('state') in ENDED:
                    self.gone(c, f'it ended by itself: {s.get("why") or s.get("state")}; {log[-300:]}')
                elif not c.over and self.C.text(f'out/{c.job}/exit.json') and c.has:
                    self.off(c, 'its program has ended: ' + log[-600:])
            if c.here and not c.over and not c.has and not self.queue:
                # before it leaves: does a card that is dead already still hold work?
                for x in [x for x in self.cards if x is not c and x.has and not x.over]:
                    s = self.C.state(x.run)
                    if s.get('state') in ENDED:
                        self.gone(x, f'it ended by itself: {s.get("why") or s.get("state")}')
                if self.queue:
                    self.feed(c)
                else:
                    self.off(c, 'nothing left for it, switched off')
        alive = [c for c in self.cards if c.here and not c.over]
        if alive and sum(q.pieces for q in self.queue) < 6 * len(alive):
            for c in self.cards:
                if not c.here and not c.over:
                    self.off(c, 'did not come in time and is not needed any more (free)')

    def adopt(self, old):
        """the program was cut off: its cards are still on. What they hold is read from the files they were given"""
        by = {c.far: c for c in self.queue}
        for n, x in enumerate(old['cards']):
            c = Card(n, x['worker'], x['job'], x['run'])
            given = sorted(self.C.ls(f'in/feed/{c.job}'))
            c.files = len(given)
            for f in given:
                for t in json.loads(self.C.get(f'in/feed/{c.job}/{f}')).get('clips', []):
                    if (q := by.get(t['clip'])) in self.queue and q:
                        self.queue.remove(q)
                        c.has.append(q)
            self.cards.append(c)
            say(f'card {c.worker} (run {c.run}) is still on: going on with it')

    def run(self, cards, old=None):
        self.look()
        for q in [q for q in self.queue if self.fetch(q)]:
            self.queue.remove(q)
            say(f'made before, only fetched: {q}')
        if not self.queue:
            return self.finish()
        self.pieces_from_here()
        lost = 0
        try:
            if old:
                self.adopt(old)
            else:
                stamp = f'fl{int(time.time()) % 10**7}{os.urandom(2).hex()}'  # never the name of an earlier card
                self.cards = [Card(n, f'{stamp}{chr(97 + n)}', f'{stamp}{chr(97 + n)}j') for n in range(cards)]
                with cf.ThreadPoolExecutor(3) as e:
                    list(e.map(lambda c: self.send(c.job), self.cards))
                for c in self.cards:
                    try:
                        self.order(c)
                    except (SystemExit, Exception) as e:
                        c.over = True
                        say(f'card {c.worker} was not ordered: {str(e)[:300]}')
            say('cards: ' + (', '.join(f'{c.worker} (run {c.run})' for c in self.cards if c.run) or 'none'))
            while self.left() and time.time() < self.end and any(not c.over for c in self.cards):
                time.sleep(STEP)
                try:
                    self.round()
                    lost = 0
                except OSError as e:  # the line is broken: the cards work on by themselves, we ask again
                    lost += 1
                    say(f'no answer from the cloud ({lost}): {str(e)[:160]}')
                    if lost > 9:
                        raise
        finally:
            for s in (signal.SIGTERM, signal.SIGINT):  # from here on nothing may cut it off
                try:
                    signal.signal(s, signal.SIG_IGN)
                except ValueError:  # not in the main thread (tests)
                    pass
            for c in self.cards:
                if c.run:
                    self.off(c, 'end')
            self.finish()
        return 1 if self.left() or self.bad else 0

    def finish(self):
        """waits until every card is really off, keeps what is worth keeping, says what it was"""
        cost, on = 0, []
        for c in [c for c in self.cards if c.run]:
            s, until = {}, time.time() + 60 * STEP
            while time.time() < until:
                try:
                    s = self.C.state(c.run)
                except (Exception, SystemExit):
                    s = {}
                if s.get('state') in ENDED:
                    cost += s['dollars'] if 'dollars' in s else (s.get('run_s') or 0) / 3600 * DOLLARS[self.card]
                    break
                time.sleep(STEP)
            else:  # it had ten minutes to store what it has
                try:
                    self.C.cancel(c.run)
                except (Exception, SystemExit) as e:
                    on.append(c)
                    say(f'!!! CARD {c.worker} (run {c.run}) MAY STILL BE ON AND COST MONEY: {repr(e)[:200]}')
        try:
            self.look()
            for q in self.left():
                self.fetch(q)
            self.pieces_to_here()
        except Exception as e:
            say('not everything was fetched, call again:', repr(e)[:200])
        if not on and os.path.exists(MEMORY):
            os.remove(MEMORY)
        minutes = (time.time() - self.t0) / 60
        print(f'{self.made} pieces in {minutes:.0f} minutes, about {cost:.2f} dollars (exact: money/guard.py today)')
        gone = [
            f'{c}: {self.bad[c.far]}' if c.far in self.bad else str(c)
            for c in self.all
            if not os.path.exists(f'{c.folder}/{c.name}.mp4')
        ]
        print('all clips are here' if not gone else f'NOT MADE ({len(gone)}): ' + '; '.join(gone))
        return 1 if gone else 0


def stopped(*_):
    raise KeyboardInterrupt  # stopped from outside: the cards are switched off first (Fleet.run, finally)


def main(a, cloud=None):
    opt = lambda n, d: a[a.index(n) + 1] if n in a else d
    named = ('--on', '--cards', '--card', '--minutes', '--hunt', '--to')
    skip = {i + 1 for i, x in enumerate(a) if x in named}
    folders = [x for i, x in enumerate(a) if not x.startswith('--') and i not in skip]
    unknown = [x for x in a if x.startswith('--') and x not in (*named, '--go')]
    if not folders or unknown:
        print(f'not known: {", ".join(unknown)}\n' if unknown else '', __doc__, sep='')
        return 2
    on = opt('--on', 'databricks' if settings.DATABRICKS else 'azure')
    if on not in ('databricks', 'azure'):
        sys.exit('--on databricks, or --on azure')
    card = 'A100' if on == 'azure' else opt('--card', 'H100')
    cards, minutes = 1 if on == 'azure' else int(opt('--cards', 3)), int(opt('--minutes', 120))
    if card not in PIECE or on == 'databricks' and card == 'A100':
        sys.exit('--card H100, or --card A10')
    if not 1 <= cards <= 20 or not 15 <= minutes <= 180:
        sys.exit('between 1 and 20 cards, between 15 and 180 minutes')
    O = Orders(folders, opt('--to', None) and os.path.abspath(opt('--to', None)))
    todo = O.todo()
    pieces = sum(c.pieces for c in todo)
    sec = pieces * PIECE[card] + len(todo) * JOIN
    cards = max(1, min(cards, len(todo)))
    print(f'{len(todo)} of {len(O.clips)} clips are to be made, {pieces} pieces, from {len(folders)} folders of orders')
    if not todo:
        return 0
    print(
        f'on {cards} x {card}: about {(START + sec / cards) / 60:.0f} minutes and '
        f'{(START * cards + sec) / 3600 * DOLLARS[card]:.2f} dollars; at most {minutes} minutes a card, '
        f'{cards * minutes / 60 * DOLLARS[card]:.2f} dollars'
    )
    if '--go' not in a:
        print(
            'The first time of all, the card also loads the open models: about 50 minutes more'
            + (', and 4.40 dollars for the download' if on == 'databricks' else '')
            + '.\nNothing was started. The same call with --go does it.'
        )
        return 0
    C = cloud or (Databricks() if on == 'databricks' else Azure(int(opt('--hunt', 58))))
    old = None
    if os.path.exists(MEMORY):
        with open(MEMORY, encoding='utf-8') as f:
            old = json.load(f)
        if old['on'] != C.name:
            sys.exit(
                f'a fleet on {old["on"]} is not finished yet: call it again with its own orders and --on {old["on"]}'
            )
        old['cards'] = [x for x in old['cards'] if C.state(x['run']).get('state') not in ENDED]
        card, old = old['card'], old if old['cards'] else None
    if not old and 'meta.json' not in C.ls(PACK):
        if minutes < 90:
            sys.exit(f'the models are not in your {C.name} yet: the first start loads them, give it --minutes 120')
        say('the models are not there yet: this start loads and keeps them, with one card')
        cards, why = 1, C.downloads()
        if why:
            sys.exit('REFUSED: ' + why)
    return Fleet(C, O, card, minutes).run(cards, old)


if __name__ == '__main__':
    signal.signal(signal.SIGTERM, stopped)
    sys.exit(main(sys.argv[1:]))
