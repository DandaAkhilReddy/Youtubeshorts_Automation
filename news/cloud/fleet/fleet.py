#!/usr/bin/env python3
"""fleet.py: makes the presenter's clips of a whole day on one or several rented graphics cards.

  fleet.py <orders> [<orders> ...]                    the plan: clips, pieces, minutes, dollars. Free, starts nothing
  fleet.py <orders> [<orders> ...] --go               SPENDS. Called again it goes on; a finished clip is never made twice
      --on databricks | azure     databricks: cards by the second, several at once (default when databricks.host is filled in)
                                  azure: one A100 of your own (../vm/vm.py); the same as vm.py clips
      --on both                   asks for both kinds at the same time, again and again (--hours 6); whichever comes first
                                  makes all clips, the other order is called off. Waiting costs nothing
      --cards 1 --card H100|A10   databricks only. One card is the usual way: every start costs 0.40 to 0.50 dollars
      --minutes 90                the longest a card stays on (without a number: what the plan needs and a quarter more).
                                  Give the first order of a day enough of them for all its stories
      --hunt 58                   azure only: so many minutes it looks for a free A100 (looking is free)
      --wait 5                    when its work is done, a card waits so many minutes for a further order. A minute costs
                                  0.07 to 0.12 dollars: more than 5 are dearer than a new start
      --to <folder>               where the clips go (default: <orders>-clips, beside each folder of orders)
  fleet.py --next <orders> [...] [--to <folder>]      a further order for the card that is at work: no new start, no new
                                  waiting. Free: its minutes are reserved already. It says how much still fits, or why not
  fleet.py --ready <orders> [...]                     waits until the clips of these orders are here: the films of a first
                                  story go on while the card makes those of the next one. Free
<orders>: a folder made by `python3 news/presenter/make.py order <work> ... <orders>`. Afterwards:
`python3 news/presenter/make.py take <orders>-clips <work> ...`. A piece takes 40 to 230 s.

What comes back, into the folder of clips: <clip>.mp4 and <clip>-m.mkv; windows/ (single pieces of clips that were not
finished: the next call goes on from them); ctx-<name>.pt (instructions the card has read; make.py take keeps them).

How it works. Every card gets the programs of ../../presenter/gpu, all voices and all pictures. A clip is handed out only
to a card that is really there, two at a time; whoever is free gets the next one: on one card order by order as they are
named (the newest story first, so that its film can go on), on several cards the longest first. A card that never
comes (H100 cards often have a queue) costs nothing and is called off when the others are nearly done. What a dead card
had, others make. A clip that fails is tried once more. At the end every card is switched off and its real cost is booked.
A further order brings files that the card does not have yet. So it becomes a new job of the same card, sent over while the
first one still runs; the programs and models are there already, only the model is loaded once more (about a minute).
The very first start loads the open models from their makers' pages (95 GB) and keeps them (56 GB) on your volume or in
your storage; that takes 40 to 60 minutes once, so it is done with one card only.
Each clip travels under its name and a mark of everything it is made from, so a changed voice or setting can never bring
back an old clip.
Needs: news/config.json (cloud), the az tool signed in. The money book (../money/guard.py) decides before every order.
"""

import collections
import concurrent.futures as cf
import contextlib
import fcntl
import hashlib
import http.client
import importlib.util
import json
import math
import os
import re
import signal
import subprocess
import sys
import time
import urllib.parse

HERE = os.path.dirname(os.path.abspath(__file__))
CLOUD = os.path.dirname(HERE)
sys.path.insert(0, CLOUD)
import settings  # noqa: E402

GPU = os.environ.get('FLEET_GPU') or os.path.join(settings.where.NEWS, 'presenter', 'gpu')
STEP = float(os.environ.get('FLEET_STEP', 10))  # seconds between two looks
TELL = float(os.environ.get('FLEET_TELL', 45))  # seconds between two questions how a card is
CLOUDS = ('databricks', 'azure')
# measured, one piece of 81 pictures at 816 x 624: seconds (an H100 needs 40 to 64, the longer it works the more); seconds to
# lay a clip together; seconds from the card's order (Azure) or its arrival (Databricks) to its first piece; the same for a
# further order; what a card keeps at its end for storing; dollars an hour
PIECE = {'H100': 50, 'A10': 231, 'A100': 79}
JOIN, START, AGAIN, TAIL = 12, {'databricks': 200, 'azure': 510}, 120, 240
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


def mark(settings_):
    return 'settings-' + hashlib.sha1(json.dumps(settings_, sort_keys=True).encode()).hexdigest()[:8]


def write(path, data):
    """whole or not at all"""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + '.tmp', 'wb') as f:
        f.write(data)
    os.replace(path + '.tmp', path)


# ---- what the running program remembers, for a further order and for a program that was cut off


def memory(on, what='running'):
    return f'{settings.STATE}/fleet/{what}-{on}.json'


def recall(on, what='running'):
    try:
        with open(memory(on, what), encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def hold(on, name='lock', patience=0.0):
    """one program for each cloud: a file that is locked as long as it lives, with its number for cloud.py down
    -> the open file, or None"""
    os.makedirs(settings.STATE + '/fleet', exist_ok=True)
    f, end = open(f'{settings.STATE}/fleet/{on}.{name}', 'a+'), time.time() + patience
    while True:
        try:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
            f.truncate(0)
            f.write(str(os.getpid()))
            f.flush()
            return f
        except BlockingIOError:
            if time.time() >= end:
                f.close()
                return None
            time.sleep(0.1)


@contextlib.contextmanager
def door(on):
    """one at a time looks at the further orders. Whoever hangs in here is passed by: nobody may keep a card alive"""
    f = hold(on, 'door', 20)
    try:
        yield
    finally:
        if f:
            f.close()


# ---- the orders


class Clip:
    """One clip: `task` as the card gets it (with the names used there), where it belongs here, and what it needs there."""

    def __init__(self, name, task, folder, orders, needs):
        self.name, self.task, self.folder, self.orders, self.needs = name, task, folder, orders, needs
        self.far, self.pieces = task['clip'], task['windows']

    def seconds(self, card):
        return self.pieces * PIECE[card] + JOIN

    def __str__(self):
        return f'{os.path.basename(self.orders)}/{self.name}'


class Orders:
    """Several folders of orders as one: the files that the cards need, under names that cannot meet, and all clips."""

    def __init__(self, folders, to=None):
        self.clips, self.files, self.texts, self.near, self.settings = [], {}, {}, {}, None
        self.parts, self.sums = set(), {}
        self.given = [[folder, to or folder + '-clips'] for folder in dict.fromkeys(map(os.path.abspath, folders))]
        for folder, clips in self.given:
            self.add(folder, clips)
        far = collections.Counter(c.far for c in self.clips)
        if doubled := [str(c) for c in self.clips if far[c.far] > 1]:
            sys.exit('ordered twice: ' + ', '.join(doubled))

    def add(self, folder, clips):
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
            t['voice'], t['picture'] = (
                f'{self.sum(voice)[:12]}-{c["voice"]}',
                f'{c["picture_sha256"][:12]}-{c["picture"]}',
            )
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
                voice=self.sum(voice),
                settings=J['settings'],
                parts={p: self.sum(f'{folder}/{p}.safetensors') for p in c.get('parts') or {}},
            )
            t['clip'] = f'{c["clip"]}-{hashlib.sha1(json.dumps(made, sort_keys=True).encode()).hexdigest()[:8]}'
            needs = {t['voice'], t['picture'], *made['parts'].values(), t['instruction'], mark(J['settings'])}
            self.parts |= set(made['parts'].values())
            self.clips.append(Clip(c['clip'], t, clips, folder, needs))

    def knows(self):
        """everything that a card has when it was sent these orders"""
        return {*self.files, *self.texts, *self.parts, mark(self.settings)}

    def sum(self, path):
        """a trained part is big and every clip names it: read once"""
        if path not in self.sums:
            self.sums[path] = sha(path)
        return self.sums[path]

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
        self.knows, self.ready, self.end, self.idle = set(), {}, None, 0
        self.jobs = int(re.findall(r'j(\d+)$', job)[0])


class Fleet:
    def __init__(self, cloud, orders, card, minutes, wait=0):
        self.C, self.card, self.minutes, self.wait = cloud, card, minutes, wait
        self.sets, self.given, self.late, self.one = [orders], [list(x) for x in orders.given], {}, True
        self.queue, self.cards, self.there, self.bad, self.tries = orders.todo(), [], {}, {}, {}
        self.all = list(self.queue)
        self.t0, self.made, self.over = time.time(), 0, False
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

    def fetch_ready(self):
        self.look()
        for q in [q for q in self.queue if self.fetch(q)]:
            self.queue.remove(q)
            say(f'made before, only fetched: {q}')

    def sort(self):
        """one card: order by order, as they were named, so that the first film can go on; several: the longest first"""
        self.one = len([c for c in self.cards if not c.over]) < 2
        at = {folder: n for n, (folder, _) in enumerate(self.given)}
        self.queue.sort(key=lambda c: (at.get(c.orders, 0) if self.one else 0, -c.pieces, c.far))

    def remember(self):
        """for a program that goes on after this one, and for a further order"""
        cards = [
            {'worker': c.worker, 'job': c.job, 'run': c.run, 'here': c.here, 'end': c.end}
            for c in self.cards
            if c.run and not c.over
        ]
        J = {'on': self.C.name, 'card': self.card, 'minutes': self.minutes, 'cards': cards, 'orders': self.given}
        J['open'] = sum(q.seconds(self.card) for q in self.left())
        J['over'] = self.over
        write(memory(self.C.name), json.dumps(J).encode())

    def send(self, job, orders):
        """programs and files for one card: code/<job>/ is copied to the card's own disk when its job begins"""
        files = {f: f'{GPU}/{f}' for f in sorted(os.listdir(GPU)) if f.endswith(('.py', '.sh', '.txt'))}
        files.update({f: f'{HERE}/{f}' for f in ('feed.py', 'card.sh')})
        files.update({'orders/' + n: p for n, p in orders.files.items()})

        def one(x):
            with open(x[1], 'rb') as f:
                self.C.put(f'code/{job}/{x[0]}', f.read())

        with cf.ThreadPoolExecutor(8) as e:
            list(e.map(one, files.items()))
        self.C.put(f'code/{job}/knows.json', json.dumps(sorted(orders.knows())).encode())
        self.C.put(f'code/{job}/orders/tasks.json', orders.tasks().encode())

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
        for name, places in [x for orders in self.sets for x in orders.near.items()]:
            for p in places:
                if f'ctx-{name}.pt' in self.there and not os.path.exists(p):
                    write(p, self.C.get(f'out/clips/ctx-{name}.pt'))

    def job(self, c):
        """the next job of a card. card.sh asks the card itself how much of its time is left"""
        i = '%06d%03d' % (time.time() % 10**6, c.n)
        cmd = f'bash code/card.sh {c.job} {c.worker} {TAIL // 60}'
        job = {'id': i, 'job': c.job, 'minutes': str(self.minutes - 1), 'python': '3.12', 'cmd': cmd}
        self.C.put(f'queue/{c.worker}/job-{i}.json', json.dumps(job).encode())
        self.remember()

    def order(self, c):
        c.run = self.C.start(c.worker, self.card, self.minutes)
        self.job(c)

    def hand(self, c, clips):
        c.files += 1
        self.C.put(f'in/feed/{c.job}/{c.files:02d}.json', json.dumps(clips).encode())

    def feed(self, c, n=2):
        """the next clips for this card, of those whose files it has"""
        while len(c.has) < n and (q := next((q for q in self.queue if q.needs <= c.knows), None)):
            self.queue.remove(q)
            c.has.append(q)
            c.idle = 0
            self.hand(c, {'clips': [q.task]})

    def move(self, c):
        """nothing is left that this card has the files for, but there is a further order: the program on the card ends,
        and the card begins its next job at once -> False when no clip of it fits into the card's time any more"""
        room = (c.end or 9e12) - time.time() - AGAIN - TAIL
        q = next((q for q in self.queue if q.seconds(self.card) <= room), None)
        if not q:
            return False
        orders = next(o for o in self.sets if q in o.clips)
        job = c.ready.pop(id(orders), None) or self.prepare(c, orders)
        self.hand(c, {'stop': True})
        c.job, c.files, c.seen, c.knows = job, 0, {}, orders.knows()
        self.job(c)
        say(f'card {c.worker} goes on with a further order')
        self.feed(c)
        return True

    def prepare(self, c, orders):
        """the files of a further order go over while the card is still at work"""
        c.jobs += 1
        job = re.sub(r'j\d*$', f'j{c.jobs}', c.job)
        self.send(job, orders)
        return job

    # ---- a further order (fleet.py --next has written it down)

    def asked(self):
        have = {folder for folder, _ in self.given}
        return [x for x in recall(self.C.name, 'next').get('orders', []) if x[0] not in have and x[0] not in self.late]

    def further(self):
        for folder, to in self.asked():
            try:
                orders = Orders([folder], to)
            except (SystemExit, Exception) as e:  # it was right when it was ordered: somebody has changed it since
                self.late[folder] = str(e)[:300]
                say(f'a further order cannot be taken: {folder}: {self.late[folder]}')
                continue
            known = {c.far for c in self.all}
            new = [c for c in orders.todo() if c.far not in known]
            for c in [c for c in self.cards if c.here and not c.over] if new else []:
                if not any(q.needs <= c.knows for q in new):
                    c.ready[id(orders)] = self.prepare(c, orders)
            # only now: when the line breaks before, the next look does it again
            self.given.append([folder, to])
            self.sets.append(orders)
            # the same clip as in an earlier order is made once and fetched for both at the end
            self.all += orders.todo()
            self.queue += new
            say(f'A FURTHER ORDER: {folder}, {len(new)} clips, {sum(c.pieces for c in new)} pieces')
            self.fetch_ready()
            self.pieces_from_here()
            self.sort()
            self.remember()

    def close(self):
        """from now on no further order. Looked and closed in one step: none can slip in between and be lost"""
        with door(self.C.name):
            if self.asked():
                return False
            self.over = True
            self.remember()
        return True

    def waits(self, c):
        """nothing to do, but a further order may still come (--wait), and a clip of it would fit into the card's time"""
        now = time.time()
        room = not c.end or now + AGAIN + PIECE[self.card] + JOIN + TAIL < c.end
        return c.here and not c.over and not self.over and room and now - (c.idle or now) < self.wait * 60

    # ---- the cards at work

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
            self.off(c, 'its time is over')

    def arrived(self, c):
        """the card has begun its job; it says itself how many minutes it has"""
        said = self.C.text(f'queue/{c.worker}/alive.txt')
        if c.job not in said:
            return
        left = re.search(r'"minutes_left": ([\d.]+)', said)
        c.here, c.end = True, time.time() + (float(left[1]) if left else self.minutes - 1) * 60
        say(f'card {c.worker} is here after {(time.time() - c.asked) / 60:.1f} min')
        self.remember()

    def round(self):
        """one look at everything"""
        self.further()
        self.look()
        for c in self.cards:
            for q in list(c.has):
                if self.fetch(q):
                    c.has.remove(q)
                    self.done(q, c)
            if c.over:
                continue
            if not c.here:
                self.arrived(c)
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
                self.remember()
            if c.here and not c.over and not c.has and not self.queue:
                # before it leaves: does a card that is dead already still hold work?
                for x in [x for x in self.cards if x is not c and x.has and not x.over]:
                    s = self.C.state(x.run)
                    if s.get('state') in ENDED:
                        self.gone(x, f'it ended by itself: {s.get("why") or s.get("state")}')
            if not c.here or c.over or c.has:
                c.idle = 0
                continue
            self.feed(c)
            if c.has or self.queue and self.move(c):
                continue
            if self.queue:
                self.off(c, 'no further clip fits into its time')
                continue
            c.idle = c.idle or time.time()
            others = [x for x in self.cards if x is not c and x.here and not x.over]
            if self.waits(c) or not others and not self.close():
                continue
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
            c.knows = set(json.loads(self.C.text(f'code/{c.job}/knows.json') or '[]'))
            given = sorted(self.C.ls(f'in/feed/{c.job}'))
            c.files = len(given)
            for f in given:
                for t in json.loads(self.C.get(f'in/feed/{c.job}/{f}')).get('clips', []):
                    if (q := by.get(t['clip'])) in self.queue and q:
                        self.queue.remove(q)
                        c.has.append(q)
            self.cards.append(c)
            say(f'card {c.worker} (run {c.run}) is still on: going on with it')

    def begin(self, cards):
        """new cards, each with everything it needs"""
        stamp = f'fl{int(time.time()) % 10**7}{os.urandom(2).hex()}'  # never the name of an earlier card
        self.cards = [Card(n, f'{stamp}{chr(97 + n)}', f'{stamp}{chr(97 + n)}j1') for n in range(cards)]
        self.sort()
        with cf.ThreadPoolExecutor(3) as e:
            list(e.map(lambda c: self.send(c.job, self.sets[0]), self.cards))
        for c in self.cards:
            c.knows = self.sets[0].knows()
            try:
                self.order(c)
            except (SystemExit, Exception) as e:
                c.over = True
                say(f'card {c.worker} was not ordered: {str(e)[:500]}')

    def run(self, cards, old=None):
        self.fetch_ready()
        if not self.queue and not old:
            return self.finish()
        self.pieces_from_here()
        lost = 0
        try:
            if old:
                self.adopt(old)
                self.sort()
            else:
                self.begin(cards)
            say('cards: ' + (', '.join(f'{c.worker} (run {c.run})' for c in self.cards if c.run) or 'none'))
            while (self.left() or not self.over) and time.time() < self.end and any(not c.over for c in self.cards):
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
            self.over = True
            for c in self.cards:
                if c.run:
                    self.off(c, 'end')
            self.finish()
        return 1 if self.left() or self.bad or self.late else 0

    def finish(self):
        """waits until every card is really off, keeps what is worth keeping, says what it was"""
        self.over = True
        with door(self.C.name):
            self.remember()
            for folder, _ in self.asked():
                self.late[folder] = 'its turn never came'
            with contextlib.suppress(OSError):
                os.remove(memory(self.C.name, 'next'))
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
        if on:  # the next call finds these cards and ends them
            for c in on:
                c.over = False
            self.remember()
        elif os.path.exists(memory(self.C.name)):
            os.remove(memory(self.C.name))
        minutes = (time.time() - self.t0) / 60
        print(f'{self.made} pieces in {minutes:.0f} minutes, about {cost:.2f} dollars (exact: money/guard.py today)')
        gone = [
            f'{c}: {self.bad[c.far]}' if c.far in self.bad else str(c)
            for c in self.all
            if not os.path.exists(f'{c.folder}/{c.name}.mp4')
        ]
        for folder, why in self.late.items():
            print(f'NOT TAKEN: {folder}: {why}')
        print('all clips are here' if not gone else f'NOT MADE ({len(gone)}): ' + '; '.join(gone))
        return 1 if gone or self.late else 0


# ---- the other calls


def behind(folders, to):
    """--next: writes the orders down for the program that looks after the card. Free: nothing is rented or reserved"""
    O = Orders(folders, to)
    todo = O.todo()
    if not todo:
        print('nothing to make: all these clips are here')
        return 0
    on, why = [], 'no card is at work here. A first order rents one: fleet.py <orders> --go'
    for cloud in CLOUDS:
        if f := hold(cloud):
            f.close()  # nobody looks after it
            if recall(cloud).get('cards'):
                why = f'a card on {cloud} has nobody who looks after it: fleet.py <its orders> --go goes on with it, then this again'
            continue
        J = recall(cloud)
        if J.get('over'):
            why = 'the card is being switched off. When it is gone, a first order rents the next one: fleet.py <orders> --go'
        elif not J.get('cards'):
            why = 'the first order is only beginning: again in a minute'
        else:
            on.append(cloud)
    # while both kinds are asked for, the order waits with both: only the one whose card comes takes it
    here, taken = [c for c in on if any(x['here'] for x in recall(c)['cards'])], False
    for cloud in here or on:
        J = recall(cloud)
        ends = [x['end'] for x in J['cards'] if x['end']]
        left = (min(ends) - time.time() if ends else J['minutes'] * 60 - START[cloud]) - J['open'] / len(J['cards'])
        room, fit = left - AGAIN - TAIL, []
        for c in todo:
            if c.seconds(J['card']) <= room:
                room -= c.seconds(J['card'])
                fit.append(c)
        said = (
            f'{sum(c.pieces for c in fit)} of {sum(c.pieces for c in todo)} pieces fit into the {max(0, left) / 60:.0f} '
            f'minutes that the {J["card"]} has left after its own work'
        )
        if not fit:
            why = said + '. They need a card of their own: fleet.py <orders> --go, when this one has ended'
            continue
        with door(cloud):
            if recall(cloud).get('over', True):
                why = 'the card was switched off at this very moment: fleet.py <orders> --go'
                continue
            old = [x for x in recall(cloud, 'next').get('orders', []) if x[0] not in {g[0] for g in O.given}]
            write(memory(cloud, 'next'), json.dumps({'orders': old + O.given}).encode())
        print(said)
        taken = True
    print('ORDERED. What has no time then is named at the end by the first program' if taken else 'NOT ORDERED: ' + why)
    return 0 if taken else 1


def ready(folders, to):
    """--ready: until all clips of these orders are here -> 0; 1 when nobody makes them any more"""
    O, last = Orders(folders, to), time.time()
    while todo := O.todo():
        works = False
        for cloud in CLOUDS:
            if f := hold(cloud):
                f.close()
            else:
                works = True
        last = time.time() if works else last
        if time.time() - last > 60 * STEP / 10:  # between two orders of "--on both" nobody holds anything
            print(f'NOT HERE, and no card is at work: {", ".join(map(str, todo))}')
            return 1
        time.sleep(STEP)
    print(f'all {len(O.clips)} clips are here')
    return 0


def both(a, hours):
    """asks for both kinds of cards at the same time, each with a program of its own (this one again, with --on). Whoever
    has a card first makes everything; the other one is stopped and calls its order off. An order that ends without a card
    (Databricks gives up after an hour, a hunt after its minutes) is given again until the hours are over"""
    SIGN = {'databricks': re.compile(r'card \S+ is here after'), 'azure': re.compile(r'the machine is there after')}
    end, P, log, began, quick = time.time() + hours * 3600, {}, {}, {}, {}
    lock = hold('both')  # between two orders nobody holds the lock of a cloud: cloud.py has to see that more will come
    if not lock:
        sys.exit('another fleet.py asks for both kinds already. A further order for its card: fleet.py --next <orders>')

    def start(on):
        began[on], log[on] = time.time(), f'{settings.STATE}/fleet/both-{on}.log'
        with open(log[on], 'w') as f:
            P[on] = subprocess.Popen(
                [sys.executable, os.path.abspath(__file__), *a, '--on', on],
                stdin=subprocess.DEVNULL,
                stdout=f,
                stderr=subprocess.STDOUT,
                env={**os.environ, 'PYTHONUNBUFFERED': '1'},
            )
        say('asked for', 'an H100 on Databricks' if on == 'databricks' else 'an A100 of your own')

    def text(on):
        with open(log[on], encoding='utf-8', errors='replace') as f:
            return f.read()

    def stop(on):
        if P[on].poll() is None:
            P[on].terminate()
            try:
                P[on].wait(600)
            except subprocess.TimeoutExpired:
                say(f'LOOK: the order on {on} has not ended yet, see {log[on]} and cloud.py running')

    won = None
    try:
        # cards of an earlier call that are still on: only they go on
        for on in [c for c in CLOUDS if recall(c).get('cards')] or CLOUDS:
            start(on)
        while not won:
            time.sleep(min(STEP, 5))
            won = next((on for on in P if SIGN[on].search(text(on)) or 'is still on: going on' in text(on)), None)
            for on in [] if won else list(P):
                if P[on].poll() is None:
                    continue
                t = text(on)
                if P[on].returncode == 0:
                    won = on  # everything was made before and only had to be fetched
                    break
                say(f'the order on {on} has ended: ' + ' '.join(t.strip().split('\n')[-3:])[-300:])
                # your limit says no, or something that another try does not change
                quick[on] = quick.get(on, 0) + 1 if time.time() - began[on] < 12 * STEP else 0
                if 'REFUSED' in t or quick[on] == 3:
                    del P[on]
                elif time.time() < end:
                    time.sleep(2 * STEP)
                    start(on)
            if not P:
                say('NO CARD, and nothing more is asked for')
                return 1
            if not won and time.time() > end:
                say(f'NOBODY CAME in {hours:g} hours. Nothing was paid')
                return 3
        say(f'THE CARD ON {won.upper()} IS THERE: the other order is called off')
        for on in P:
            if on != won:
                stop(on)
        shown = 0
        while True:
            over = P[won].poll() is not None
            t = text(won)
            print(t[shown:], end='', flush=True)
            shown = len(t)
            if over:
                return P[won].returncode
            time.sleep(min(STEP, 5))
    finally:
        for s in (signal.SIGTERM, signal.SIGINT):
            signal.signal(s, signal.SIG_IGN)
        for on in P:
            stop(on)
        lock.close()


def stopped(*_):
    raise KeyboardInterrupt  # stopped from outside: the cards are switched off first (Fleet.run, finally)


def plan(clips, on, card, cards, minutes):
    """says what it takes -> the minutes for each card"""
    sec = sum(c.seconds(card) for c in clips)
    first = START[on]
    need = (first + sec / cards) / 60
    minutes = minutes or min(180, max(20, math.ceil(need * 1.25 + 8)))
    print(
        f'on {cards} x {card}: about {need:.0f} minutes and {(first * cards + sec) / 3600 * DOLLARS[card]:.2f} dollars; '
        f'at most {minutes} minutes a card, {cards * minutes / 60 * DOLLARS[card]:.2f} dollars'
        + ('. THAT IS TOO SHORT for all of it' if need + TAIL / 60 > minutes else '')
    )
    return minutes


def main(a, cloud=None):
    opt = lambda n, d: a[a.index(n) + 1] if n in a[:-1] else d
    named = ('--on', '--cards', '--card', '--minutes', '--hunt', '--wait', '--hours', '--to')
    skip = {i + 1 for i, x in enumerate(a) if x in named}
    folders = [x for i, x in enumerate(a) if not x.startswith('--') and i not in skip]
    unknown = [x for x in a if x.startswith('--') and x not in (*named, '--go', '--next', '--ready')]
    if not folders or unknown or a[0] == 'help':
        print(f'not known: {", ".join(unknown)}\n' if unknown else '', __doc__, sep='')
        return 0 if a[:1] == ['help'] or '--help' in a else 2
    to = opt('--to', None) and os.path.abspath(opt('--to', None))
    if '--next' in a:
        return behind(folders, to)
    if '--ready' in a:
        return ready(folders, to)
    on = opt('--on', 'databricks' if settings.DATABRICKS else 'azure')
    if on not in (*CLOUDS, 'both'):
        sys.exit('--on databricks, --on azure or --on both')
    if on != 'databricks' and int(opt('--cards', 1)) > 1:
        sys.exit('--cards is only for --on databricks: the other ways take one card')
    card = 'A100' if on == 'azure' else opt('--card', 'H100')
    cards, minutes = 1 if on != 'databricks' else int(opt('--cards', 1)), int(opt('--minutes', 0))
    wait, hours = float(opt('--wait', 0)), float(opt('--hours', 6))
    if card not in PIECE or on != 'azure' and card == 'A100':
        sys.exit('--card H100, or --card A10')
    if not 1 <= cards <= 20 or minutes and not 15 <= minutes <= 180 or not 0 <= wait <= 60 or not 0 < hours <= 24:
        sys.exit('between 1 and 20 cards, 15 and 180 minutes, at most 60 minutes of waiting for a further order')
    O = Orders(folders, to)
    todo = O.todo()
    print(
        f'{len(todo)} of {len(O.clips)} clips are to be made, {sum(c.pieces for c in todo)} pieces, '
        f'from {len(folders)} folders of orders'
    )
    # a program that was cut off has left a card behind: it is ended, or goes on with what else it was given
    behind_us = [c for c in CLOUDS if on in (c, 'both') and recall(c).get('cards')]
    if behind_us:
        print(
            f'a card on {" and ".join(behind_us)} is still in the book of an earlier call: with --go it is gone on with'
        )
    elif not todo:
        return 0
    cards = max(1, min(cards, len(todo)))
    if on == 'both':
        plan(todo, 'databricks', card, 1, minutes)
        plan(todo, 'azure', 'A100', 1, minutes)
    else:
        given, minutes = minutes, plan(todo, on, card, cards, minutes)
    if '--go' not in a:
        print(
            'The first time of all, the card also loads the open models: about 50 minutes more'
            + (', and 4.40 dollars for the download' if on != 'azure' else '')
            + '.\nNothing was started. The same call with --go does it.'
        )
        return 0
    if on == 'both':
        settings.need_databricks()
        settings.need_azure()
        i = a.index('--on')
        return both([*a[:i], *a[i + 2 :]], hours)
    lock = hold(on)
    if not lock:
        sys.exit(f'another fleet.py is at work on {on}. A further order for its card: fleet.py --next <orders>')
    try:
        C = cloud or (Databricks() if on == 'databricks' else Azure(int(opt('--hunt', 58))))
        old = recall(on)
        if old:
            old['cards'] = [x for x in old['cards'] if C.state(x['run']).get('state') not in ENDED]
        if old.get('cards'):
            # a further order may have come to the card meanwhile: it belongs to this run too
            card, minutes = old['card'], old['minutes']
            mine = {folder for folder, _ in O.given}
            more = [Orders([f], t) for f, t in old['orders'] if f not in mine and os.path.exists(f + '/tasks.json')]
        else:
            old, more = None, []
            with contextlib.suppress(OSError):
                os.remove(memory(on, 'next'))
        if not old and 'meta.json' not in C.ls(PACK):
            if given and given < 90:
                sys.exit(f'the models are not in your {C.name} yet: the first start loads them, give it --minutes 120')
            say('the models are not there yet: this start loads and keeps them, with one card')
            cards, minutes, why = 1, given or 120, C.downloads()
            if why:
                sys.exit('REFUSED: ' + why)
        F = Fleet(C, O, card, minutes, wait)
        for orders in more:
            F.sets.append(orders)
            F.given += orders.given
            known = {c.far for c in F.all}
            F.queue += [c for c in orders.todo() if c.far not in known]
            F.all += orders.todo()
        return F.run(cards, old)
    finally:
        lock.close()


if __name__ == '__main__':
    signal.signal(signal.SIGTERM, stopped)
    sys.exit(main(sys.argv[1:]))
