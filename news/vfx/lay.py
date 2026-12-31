"""lay.py: shows the finished pieces in the film, and takes them out again. Free.

  lay    <film> [<shot> ...] [en|te] [--without <shot>[-en|-te] ...] [--old-too] [--anyway]
         every shot of the plan that shots.json names ("parts") is shown out of its piece, at exactly the same pictures. Named shots
         or one language: only these. A piece that is not drawn, has another length than its shot, is older than its program or its words, or is
         named with --without, is not laid in: the ordinary cut stays there, and the last line says why. --old-too lays an older one
         in all the same, only for a preview; never one with another length. When the cuts of the plan are not those of cuts.json
         any more, it stops: "vfx cuts" first. A piece brings its layers over the whole screen, its sounds and its shakes along. What lies
         in the film already, unchanged, is not read in again. PROBLEM: the film would jump there, repair it first
  off    <film>       the ordinary cuts are back: film.json is the one from before, to the last byte
  status <film>       what is laid in, and what is ready
After lay and after off: npm run news -- plan <film>, then check.

The film with its ordinary cuts is kept as film.plain.json beside film.json; it is taken anew whenever film.json holds no effect. So
change the film like this: "off", change film.json, plan, "lay" again (when a cut moved: "vfx cuts", and draw what became old).
When somebody changed film.json while effects were in it, lay and off stop and say so: --anyway throws those changes away.
"bring" writes the film's list of pieces anew and forgets the effects in it: "lay" once more brings them back.

WHAT SHOTS.JSON SAYS about a shot, beside "place", "parts" and "credit" (README.md, "The list of the shots"):
  "labels":  {"<part>": {"en": ...}}   the label of a part. Without it: the label of the ordinary cut and ", our effects"
  "sources": {"<part>": {"source": ..., "when": ...}}   another source line than the ordinary cut has. "when": "" takes its date away
                                       (the shot shows something else now)
  "turns":   {"en": {"<part>": -9}}    the part begins so many pictures earlier (-) or later (+) than the plan cuts, so that label and
                                       source always name the picture that is seen while the camera flies from one thing to the next.
                                       No part may become shorter than 16 pictures
A shot that goes "closer" on one that became an effect belongs into the same "parts"; else lay stops and says so.
  "sounds":  {"en": [{"name": "whoosh@-15", "picture": 34}]}   counted in the pictures of the shot; names as in the kit. Better is
                                       sounds(T) in shots/<shot>_sound.py (film.py, events()): it finds the words by itself, and it wins
"""

import hashlib
import json
import os
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import film as films  # noqa: E402
import where  # noqa: E402

OURS = {'en': 'our effects', 'te': 'మా effects'}
LONGEST = 28  # letters of a label that the kit can show in one line
SHORTEST = 16  # pictures: the kit makes a shorter shot longer, so its cut moves and the picture jumps
# a layer has no file where nothing is there; this see-through .webp of 1 x 1 px stands in its list for all of them
NOTHING = bytes.fromhex('524946461a000000574542505650384c0d0000002f00000010071011118888fe0700')


def said(value, lang):
    """A text, or the one of a language out of {"en": ..., "te": ...}."""
    return value.get(lang) if isinstance(value, dict) and set(value) <= set(films.LANGUAGES) else value


def digest(path):
    with open(path, 'rb') as f:
        return hashlib.sha256(f.read()).hexdigest()


class Laid:
    """film.json and film.plain.json of a film, and the note what was laid in."""

    def __init__(self, film):
        self.film = film
        self.path = os.path.join(film.folder, 'film.json')
        self.plain = os.path.join(film.folder, 'film.plain.json')
        self.note = os.path.join(film.vfx, 'laid.json')
        self.said = films.read(self.note) if os.path.exists(self.note) else {}

    def effects(self):
        """The pieces that stand in film.json now."""
        shots = [s for scene in films.read(self.path)['scenes'] for s in scene.get('shots', [])]
        return sorted({str(s['plate']).split(films.EFFECT)[1] for s in shots if films.is_effect(s)})

    def ready(self, anyway):
        """film.plain.json is the film with its ordinary cuts after this."""
        if not self.effects():
            shutil.copyfile(self.path, self.plain + '.new')  # the old one may be a hard link to another workshop's
            os.replace(self.plain + '.new', self.plain)
        elif not os.path.exists(self.plain):
            sys.exit(f'{self.plain} is gone: the ordinary cuts are not known any more')
        elif digest(self.path) != self.said.get('film') and not anyway:
            sys.exit(
                f'{self.path} was changed while effects were in it. Those changes are not in the film with the ordinary cuts '
                f'({self.plain}): write them there too, then this command with --anyway'
            )

    def keep(self, **more):
        self.said.update(more)
        films.write(self.note, self.said)

    def write(self, data):
        films.write(self.path, data)
        self.keep(film=digest(self.path))

    def back(self):
        shutil.copyfile(self.plain, self.path + '.new')
        os.replace(self.path + '.new', self.path)


# ------------------------------------------------------------------ the pieces into the lists of the workshop
def bring(film, laid, pieces, shots):
    """The kit's own import makes the pictures of a piece (kit/real/import.py), in a data folder of its own: there it writes the
    list of a film anew, and here the older pieces of the film have to stay."""
    photos = os.path.join(film.data, 'photos.json')
    real = os.path.join(film.data, 'public', 'real', film.name)
    known = films.read(photos)['plates']
    items, marks = [], dict(laid.said.get('pieces') or {})
    for shot, lang in pieces:
        name = f'{shot}-{lang}'
        file = os.path.join(film.pieces, name + '.mp4')
        entry = shots[shot]
        label = entry.get('label') or {'en': 'Real video, our effects', 'te': 'Real video, మా effects'}
        if 'credit' not in entry:
            sys.exit(f'shots.json: "{shot}" has no "credit": {{"what", "url", "author", "date", "license", "credit"}}')
        item = {
            'id': 'vfx-' + name,
            'kind': 'clip',
            'file': f'pieces/{name}.mp4',
            'label': label,
            'credit': entry['credit'],
        }
        mark = hashlib.sha256((digest(file) + json.dumps(item, sort_keys=True)).encode()).hexdigest()[:12]
        if marks.get(name) == mark and f'{film.name}{films.EFFECT}{name}' in known:
            continue
        marks[name] = mark
        items.append(item)
    if not items:
        return
    own = os.path.join(film.data, 'public', 'real', '.vfx-' + film.name)
    shutil.rmtree(own, ignore_errors=True)
    films.write(os.path.join(own, 'photos.json'), {'plates': {}})
    listing = os.path.join(film.vfx, 'material.json')
    films.write(listing, {'film': film.name, 'items': items})
    env = {**os.environ, 'KIT_CONFIG': os.path.join(film.shop, 'kit.local.json')}
    env['KIT_CLIP_QUALITY'] = '95'  # the usual 80 is seen at the edges of fine letters
    make = [where.python(), '-I', '-B', os.path.join(where.KIT, 'real', 'import.py'), listing, '--film', film.name]
    r = subprocess.run([*make, '--data', own], env=env, capture_output=True, text=True)
    made = films.read(os.path.join(own, 'photos.json'))['plates']
    told = (r.stdout + r.stderr).strip().split('\n')
    # its last line counts the pieces of its own folder; when it broke, that line says why
    print('\n'.join(x[:240] for x in (told[:-1] if len(made) == len(items) else told)))
    if len(made) != len(items):
        shutil.rmtree(own, ignore_errors=True)
        sys.exit('the pieces could not be taken into the film (see above)')
    os.makedirs(real, exist_ok=True)
    for item in items:
        to = os.path.join(real, item['id'])
        shutil.rmtree(to, ignore_errors=True)
        os.rename(os.path.join(own, 'public', 'real', film.name, item['id']), to)
    for path, inside in ((photos, 'plates'), (os.path.join(real, 'index.json'), None)):
        data = films.read(path) if os.path.exists(path) else {}
        (data[inside] if inside else data).update(made)
        films.write(path, data)
    text = {}
    for path in (os.path.join(real, 'credits.txt'), os.path.join(own, 'public', 'real', film.name, 'credits.txt')):
        if os.path.exists(path):
            with open(path, encoding='utf-8') as f:
                text.update(dict.fromkeys(f.read().splitlines()))
    credits = os.path.join(real, 'credits.txt')
    with open(credits + '.new', 'w', encoding='utf-8') as f:
        f.write('\n'.join(text) + '\n')
    os.replace(credits + '.new', credits)
    shutil.rmtree(own)
    laid.keep(pieces=marks)


def bring_layers(film, laid, pieces):
    """The layers over the whole screen (layers.py): their calm is done to a copy of them, and each gets an entry of its own in the
    list of the workshop, "<film>.vfx-<shot>-<lang>-front" or "-behind", like its piece."""
    marks = dict(laid.said.get('layers') or {})
    if not marks and not any(os.path.isdir(film.piece(*p, name)) for p in pieces for name in films.LAYERS):
        return
    import layers  # needs OpenCV

    photos = os.path.join(film.data, 'photos.json')
    data = films.read(photos)
    changed = False
    for shot, lang in pieces:
        times = films.Times(film, shot, lang)
        calm = (films.events(film, shot, times) or {}).get('calm') or {}
        for fault in layers.faults(film, shot, lang, times):
            print('LOOK ' + fault)
        for name in films.LAYERS:
            own = f'vfx-{shot}-{lang}-{name}'
            key, at = f'{film.name}.{own}', f'real/{film.name}/{own}'
            to = os.path.join(film.data, 'public', at)
            files = layers.pictures(film.piece(shot, lang, name))
            keep = [p for p in files if layers.strength(calm.get(name), layers.number(p)) >= layers.GONE]
            if not keep:
                shutil.rmtree(to, ignore_errors=True)
                changed = data['plates'].pop(key, None) is not None or changed
                marks.pop(own, None)
                continue
            mark = hashlib.sha256(
                json.dumps([[digest(p) for p in files], calm.get(name), times.n]).encode()
            ).hexdigest()[:12]
            base = data['plates'][f'{film.name}.vfx-{shot}-{lang}']
            if marks.get(own) != mark or not os.path.isdir(to):
                new = to + '.new'
                shutil.rmtree(new, ignore_errors=True)
                shutil.copytree(film.piece(shot, lang, name), new)
                layers.soften(new, calm.get(name))
                with open(os.path.join(new, 'none.webp'), 'wb') as f:
                    f.write(NOTHING)
                shutil.rmtree(to, ignore_errors=True)
                os.rename(new, to)
                marks[own] = mark
            there = {layers.number(p) for p in keep}
            rows = [f'{at}/{f:04d}.webp' if f in there else f'{at}/none.webp' for f in range(times.n)]
            real = {**base['real'], 'id': own, 'made': mark, 'files': rows, 'frames': times.n, 'fps': 30, 'dark': True}
            real = {k: v for k, v in real.items() if k not in ('ground', 'label')}
            first = f'{at}/{min(there):04d}.webp'
            entry = {**base, 'size': list(films.FULL), 'photo': first, 'real': real}
            if data['plates'].get(key) != entry:
                data['plates'][key] = entry
                changed = True
    if changed:
        films.write(photos, data)
    laid.keep(layers=marks)


# ------------------------------------------------------------------ the shots
def label_of(entry, part, lang, ordinary, planned):
    """The label of a part: its own, or that of the ordinary cut with ", our effects"."""
    own = said((entry.get('labels') or {}).get(part), lang)
    text = own or said(ordinary.get('label'), lang) or (planned.get('extra') or {}).get('label') or 'Real video'
    if text.strip() in ('Real photo', 'నిజమైన photo', 'నిజమైన ఫోటో'):
        text = 'Photo'  # the kit takes "Real photo" only for a photograph, and this is a clip now
    ours = OURS[lang]
    claims = any(w in text.lower() for w in ('video', 'photo', 'page', 'post'))
    return text if 'effects' in text or not claims or len(text) + len(ours) + 2 > LONGEST else f'{text}, {ours}'


def span(entry, part, lang, cuts):
    """Which pictures of the piece a part shows, first and behind the last, after its turns; and the parts that these turns belong to."""
    ids = entry['parts'][lang]
    turns = {p: int(v) for p, v in ((entry.get('turns') or {}).get(lang) or {}).items() if p in ids[1:] and int(v)}
    later = ids[ids.index(part) + 1] if part != ids[-1] else None
    first = cuts[ids[0]]['from']
    a = cuts[part]['from'] + turns.get(part, 0) - first
    b = cuts[part]['to'] + turns.get(later, 0) - first
    return a, b, {p: turns[p] for p in (part, later) if p in turns}


def jumps(entry, lang, cuts):
    """The parts of a piece that its turns make too short."""
    for part in entry['parts'][lang]:
        a, b, turns = span(entry, part, lang, cuts)
        if turns and b - a < SHORTEST:
            yield (
                f'PROBLEM {part} {lang}: only {b - a} pictures long after its turns. The kit makes it {SHORTEST}, so its cut '
                f'moves and the picture jumps. Move the turns of {" and ".join(turns)} in shots.json'
            )


def as_effect(film, shot, entry, part, lang, ordinary, at, cuts, planned, over):
    """The ordinary shot `part`, shown out of the piece of `shot`. over: its layers and what its <shot>_sound.py says."""
    a, b, turns = span(entry, part, lang, cuts)
    new = {
        'id': f'{part}-{lang}',
        'at': {lang: said(at, lang)},
        'use': 'clip',
        'plate': f'{film.name}{films.EFFECT}{shot}-{lang}',
        'about': ordinary.get('about') or f'our effect "{shot}"',  # a closer shot may have none
        # held still and as large as the place: the camera of the piece is the only one
        **{'stay': True, 'fill': True, 'move': 'hold', 'keep': 'none', 'fade': 0},
        'from': round(a / 30 + 2e-6, 6),
        'label': label_of(entry, part, lang, ordinary, planned),
    }
    other = (entry.get('sources') or {}).get(part) or {}
    for field in ('source', 'when'):
        text = said(other.get(field), lang)  # "" = no date
        if text is None:
            text = said(ordinary.get(field), lang) or (planned.get('extra') or {}).get(field)
        if text:
            new[field] = text
    if said(ordinary.get('after'), lang):
        new['after'] = said(ordinary['after'], lang)
    if turns.get(part):
        # without "after" the kit cuts 2 pictures before the word; the first shot of a scene counts from the scene's own cut
        usual = 0 if new['at'][lang] == '@start' else -2
        new['after'] = new.get('after', usual) + turns[part]
    new.update(over['layers'])
    if over['events'] and any(a - 9 < hit['picture'] < b for hit in over['events']['shakes']):
        # a hit goes on for 9 pictures, so one right before the cut belongs to both parts
        new['shake'] = [hit for hit in over['events']['shakes'] if a - 9 < hit['picture'] < b]
    sounds = (over['events'] or {}).get('sounds') or (entry.get('sounds') or {}).get(lang, [])
    sounds = [s for s in sounds if a <= s['picture'] < b]
    if sounds:
        new['do'] = [
            {
                'at': '@start',
                'act': 'sound',
                'name': s['name'],
                **({'after': s['picture'] - a} if s['picture'] > a else {}),
            }
            for s in sounds
        ]
    return new


def quiet_behind_pages(film, data, languages):
    """Behind a page lies, soft, the real picture that was shown last. When that is an effect, its blurred letters look like
    dirt: then the ordinary picture of the same moment lies there."""
    ordinary = {}
    for scene in films.read(os.path.join(film.folder, 'film.plain.json'))['scenes']:
        for k, shot in enumerate(scene.get('shots', [])):
            ordinary[shot.get('id') or f"{scene['id']}.{k + 1}"] = shot
    known = films.read(os.path.join(film.data, 'photos.json'))['plates']
    pages = []
    for lang in languages:
        shots = [s for scene in data['scenes'] for s in scene.get('shots', [])]
        row = [s for s in shots if not isinstance(s.get('at', '@start'), dict) or lang in s['at']]
        for before, page in zip(row, row[1:]):
            if page.get('use') != 'post' or not films.is_effect(before) or isinstance(page.get('under'), str):
                continue
            for shot in reversed(row[: row.index(page)]):
                was = ordinary.get(shot['id'][:-3]) if films.is_effect(shot) else None
                if was and was.get('use') in ('clip', 'picture') and str(was.get('plate')) in known:
                    page['under'] = {**(page.get('under') or {}), lang: was['plate']}
                    pages.append(page)
                    break
    for page in pages:
        under = page['under']
        if (
            isinstance(under, dict)
            and len(set(under.values())) == 1
            and (len(under) == len(languages) or isinstance(page.get('at'), dict) and len(page['at']) == 1)
        ):
            page['under'] = next(iter(under.values()))


def lay(film, only, langs, without, old_too, anyway):
    shots, cuts = film.shots(), film.cuts()
    names = {*shots, *(f'{s}-{x}' for s, entry in shots.items() for x in entry.get('parts') or {})}
    unknown = [s for s in only if s not in shots] + sorted(without - names)
    if unknown:
        sys.exit(f'shots.json has no shot {", ".join(unknown)}: {", ".join(shots)}')
    for lang, was in cuts.items():
        now = film.plan(lang)['shots']
        if any(films.is_effect(s) for s in now):
            continue  # its cuts are moved by the "turns"
        # not the names: after a "lay" that only had pieces of the other language they are "<part>-<lang>" here
        if [(s['from'], s['to']) for s in now] != [(s['from'], s['to']) for s in was['shots'].values()]:
            sys.exit(
                f'{lang}: the cuts of the film have moved. npm run news -- vfx cuts {film.name}, then draw what became old'
            )
    laid = Laid(film)
    laid.ready(anyway)
    ready, missing = [], []
    for shot, entry in shots.items():
        for lang in cuts:
            if not (entry.get('parts') or {}).get(lang):
                continue
            name = f'{shot}-{lang}'
            why = films.why_not(film, shot, lang, films.Times(film, shot, lang))
            if shot in without or name in without or (only and shot not in only) or (langs and lang not in langs):
                why = 'left out'
            elif old_too and why.startswith('older'):
                why = ''
            if why:
                missing.append(f'{name}: {why}')
            else:
                ready.append((shot, lang))
    if not ready:
        laid.back()
        print(
            'no effect is laid in; the ordinary cuts stay:\n  ' + '\n  '.join(missing or ['shots.json names no shot'])
        )
        return 1
    bring(film, laid, ready, shots)
    bring_layers(film, laid, ready)
    plates = films.read(os.path.join(film.data, 'photos.json'))['plates']
    over = {
        (shot, lang): {
            'events': films.events(film, shot, films.Times(film, shot, lang)),
            'layers': {x: k for x in films.LAYERS if (k := f'{film.name}{films.EFFECT}{shot}-{lang}-{x}') in plates},
        }
        for shot, lang in ready
    }
    data = films.read(laid.plain)
    piece = {(part, lang): shot for shot, lang in ready for part in shots[shot]['parts'][lang]}
    planned = {}
    for lang in cuts:
        for s in film.plan(lang)['shots']:
            # also a plan that was made with effects laid in, where a part is "<part>-<lang>": "lay" a second time keeps label
            # and source
            planned[s['id'] if s['id'] in cuts[lang]['shots'] else s['id'][:-3], lang] = s
    # also a language that has no plan yet keeps its ordinary cuts
    told = [scene.get('narration') or {} for scene in data['scenes']]
    languages = [x for x in films.LANGUAGES if x in cuts or any(t.get(x) for t in told)]
    n = 0
    for scene in data['scenes']:
        new, base = [], {}  # base: the shot on whose picture a closer one goes on, in each language
        for k, shot in enumerate(scene.get('shots', [])):
            part = shot.get('id') or f"{scene['id']}.{k + 1}"
            at = shot.get('at', '@start')
            spoken = [x for x in languages if not isinstance(at, dict) or x in at]
            for lang in spoken:
                if not shot.get('closer') or (part, lang) in piece:
                    base[lang] = part
                elif (base.get(lang), lang) in piece:
                    sys.exit(
                        f'{part} goes closer on {base[lang]}, and that is an effect now ({lang}). Put {part} into its "parts" '
                        f'too, or "vfx off {film.name}" and give {part} its own "plate" and "from" in place of "closer"'
                    )
            if not any((part, x) in piece for x in spoken):
                new.append({**shot, 'id': part})
                continue
            for lang in spoken:
                s = piece.get((part, lang))
                if s is None:
                    new.append({**shot, 'id': f'{part}-{lang}', 'at': {lang: said(at, lang)}})
                    continue
                rest = (cuts[lang]['shots'], planned.get((part, lang)) or {}, over[s, lang])
                new.append(as_effect(film, s, shots[s], part, lang, shot, at, *rest))
                label = new[-1]['label']
                if 'effects' not in label and 'drawing' not in label.lower():
                    print(
                        f'LOOK {part} {lang}: its label "{label}" does not say that we changed the picture. Write one into '
                        f'"labels" in shots.json, {LONGEST} letters at most'
                    )
                n += 1
        scene['shots'] = new
    if data.get('form') == 'reel':  # only there a page has a real picture behind it
        quiet_behind_pages(film, data, list(cuts))
    laid.write(data)
    print(
        f'{n} shots come out of {len(ready)} pieces'
        + ('; the ordinary cuts stay for:' if missing else '; nothing is missing')
    )
    for m in missing:
        print('  ' + m)
    problems = [p for shot, lang in ready for p in jumps(shots[shot], lang, cuts[lang]['shots'])]
    print('\n'.join(problems), end='\n' if problems else '')
    print(f'now: npm run news -- plan {film.name}, then check')
    return 1 if problems or any('left out' not in m for m in missing) else 0


def off(film, anyway):
    laid = Laid(film)
    if not laid.effects():
        print('no effect is laid in: nothing was changed')
        return 0
    laid.ready(anyway)
    laid.back()
    print(f'the ordinary cuts are back. Now: npm run news -- plan {film.name}')
    return 0


def status(film):
    print('laid in: ' + (', '.join(Laid(film).effects()) or 'nothing, ordinary cuts'))
    for shot, entry in film.shots().items():
        for lang in film.cuts():
            if (entry.get('parts') or {}).get(lang):
                t = films.Times(film, shot, lang)
                print(f'  {shot}-{lang}: {t.n / 30:.1f} s, {films.why_not(film, shot, lang, t) or "ready"}')
    return 0


def main(args):
    if len(args) < 2 or args[0] not in ('lay', 'off', 'status'):
        sys.exit(__doc__)
    flags = {a for a in args if a in ('--old-too', '--anyway')}
    rest = [a for a in args[2:] if a not in flags]
    without = rest[rest.index('--without') + 1 :] if '--without' in rest else []
    only = rest[: rest.index('--without')] if '--without' in rest else rest
    langs = [x for x in only if x in films.LANGUAGES]
    only = [x for x in only if x not in langs]
    film = films.Film(args[1])
    if args[0] == 'lay':
        return lay(film, only, langs, set(without), '--old-too' in flags, '--anyway' in flags)
    return off(film, '--anyway' in flags) if args[0] == 'off' else status(film)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
