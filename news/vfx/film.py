"""film.py: what the effects need to know about a film: where it lies, its cuts, its words, its shots. Not called by hand.

A film "robot-washes-dishes" of the workshop w1 has its effects in  WORK/w1/vfx/robot-washes-dishes/
  shots.json      which shots of the film become effects, their labels, sounds and sources (README.md says what stands in it)
  shots/<shot>.py the program of a shot; what several of them share lies beside them
  shots/<shot>_sound.py   its sounds, its shakes, and when its layers rest (events() below says how)
  cuts.json       where every shot of the film begins and ends, frozen by "vfx cuts"
  mattes/<piece>/ a-0000.png ...: the figure of a real piece, cut out (mattes.py)
  pieces/         <shot>-<lang>.mp4, finished, with a sheet to look at and the stamp of what it was made of; beside it
                  <shot>-<lang>-front/ and -behind/: its layers over the whole screen, when it has some
"""

import glob
import hashlib
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'tools'))
import where  # noqa: E402

LANGUAGES = ('en', 'te')  # those of the film kit
FULL = (1080, 1920)
SEAM, SEAM_60 = (
    1000,
    1152,
)  # y at which the presenter's part begins in a split shot; the second one in a film with "upper": 60
LAYERS = ('front', 'behind')  # before the presenter; between them and their room
EFFECT = '.vfx-'  # so the kit knows a piece of ours by its name: <film>.vfx-<shot>-<lang>


def read(path):
    with open(path, encoding='utf-8') as f:
        try:
            return json.load(f)
        except ValueError as e:
            sys.exit(f'{path} is not valid JSON: {e}')


def write(path, data):
    """A new file that takes the place of the old one: whoever reads meanwhile finds a whole one."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + '.new', 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write('\n')
    os.replace(path + '.new', path)


def is_effect(shot):
    return EFFECT in str(shot.get('plate'))


def plain(word):
    """A word of the narration without its markers."""
    return re.sub(r'\{[^}]*\}', '', word)


class Film:
    def __init__(self, name):
        home = (where.films().get(name) or {}).get('home')
        if not home:
            there = sorted(glob.glob(os.path.join(where.WORK, '*', 'data', name, 'film.json')))
            if not there:
                sys.exit(f'There is no film "{name}" in a workshop yet: npm run news -- begin <workshop> <date>/{name}')
            home = os.path.relpath(there[0], where.WORK).split(os.sep)[0]
        self.name, self.home, self.shop = name, home, where.shop(home)
        self.data = os.path.join(self.shop, 'data')
        self.folder = os.path.join(self.data, name)
        self.vfx = os.path.join(self.shop, 'vfx', name)
        self.pieces = os.path.join(self.vfx, 'pieces')
        self.room = os.path.join(where.FAST, 'vfx', name)  # single pictures, only while a shot is drawn

    @property
    def upper(self):
        """60 when the story has the upper 60 percent of the screen while the presenter is there, else None."""
        return 60 if read(os.path.join(self.folder, 'film.json')).get('upper') == 60 else None

    def size(self, place):
        """px of the picture that a shot's program draws."""
        if place == 'full':
            return FULL
        return (1080, 1214) if self.upper else (1080, 1000)

    def environment(self):
        """What the library reads: the workshop and the film."""
        return {'VFX_ROOT': self.shop, 'VFX_FILM': self.name}

    def planned(self):
        """The languages that have a plan."""
        return [x for x in LANGUAGES if os.path.exists(os.path.join(self.folder, x, 'plan.json'))]

    def plan(self, lang):
        return read(os.path.join(self.folder, lang, 'plan.json'))

    def cuts(self):
        path = os.path.join(self.vfx, 'cuts.json')
        if not os.path.exists(path):
            sys.exit(f'The cuts of the film are not frozen yet: npm run news -- vfx cuts {self.name}')
        return read(path)

    def shots(self):
        path = os.path.join(self.vfx, 'shots.json')
        if not os.path.exists(path):
            sys.exit(
                f'{path} is not there. It says which shots become effects: news/vfx/README.md, "The list of the shots"'
            )
        return read(path)

    def program(self, shot):
        path = os.path.join(self.vfx, 'shots', shot + '.py')
        if not os.path.exists(path):
            sys.exit(f'There is no program {path}')
        return path

    def piece(self, shot, lang, layer=None):
        """Where a finished piece lies, without the end of its name; or the folder of one of its layers."""
        return os.path.join(self.pieces, f'{shot}-{lang}' + (f'-{layer}' if layer else ''))


class Times:
    """T of a shot's program: when is what spoken, counted in pictures of THIS SHOT, in one language.

    T.lang, T.n (number of pictures), T.size (width, height), T.place
    T.seam             y of the whole screen at which the presenter's part begins in a split shot
    T.at('marker')     the picture of a marker of the narration ({plates}), also 'scene.marker'
    T.word('robot')    the picture at which a word begins; T.word('robot', 1): when it is spoken the second time
    T.words            [(text, first picture, last picture), ...]
    T.parts            [(id of the ordinary shot, from, to), ...]: where the plan cuts, for example from one video to another
    T.cache(name, make) keeps what is computed once and used on every picture"""

    def __init__(self, film, shot, lang):
        entry = film.shots().get(shot)
        if not entry:
            sys.exit(f'shots.json has no shot "{shot}": {", ".join(film.shots())}')
        cuts = film.cuts().get(lang)
        ids = (entry.get('parts') or {}).get(lang) or []
        if not cuts or not ids:
            sys.exit(f'{shot} has no parts in "{lang}"')
        words = read(os.path.join(film.folder, lang, 'words.json'))
        if words['frames'] != cuts['frames']:
            sys.exit(
                f'{lang}: the voice has {words["frames"]} pictures now, cuts.json {cuts["frames"]}: "vfx cuts" once more'
            )
        unknown = [i for i in ids if i not in cuts['shots']]
        if unknown:
            sys.exit(f'{shot} {lang}: the film has no shot {", ".join(unknown)}. It has {", ".join(cuts["shots"])}')
        parts = sorted(((i, cuts['shots'][i]['from'], cuts['shots'][i]['to']) for i in ids), key=lambda p: p[1])
        if [p[0] for p in parts] != ids or any(a[2] != b[1] for a, b in zip(parts, parts[1:])):
            sys.exit(f'{shot} {lang}: its parts have to follow each other in the film: {parts}')
        a, b = parts[0][1], parts[-1][2]
        self.lang, self.first, self.n, self.place = lang, a, b - a, entry.get('place', 'full')
        self.upper = film.upper
        self.seam = SEAM_60 if self.upper else SEAM
        self.size = film.size(self.place)
        self.parts = [(i, x - a, y - a) for i, x, y in parts]
        near = [w for w in words['words'] if a - 12 <= w['frame'] < b + 6]
        self.words = [(w['text'], w['frame'] - a, round(w['end'] * 30) - a) for w in near]
        self.marks = {}
        for scene in words['scenes']:
            for name, f in (scene.get('cues') or {}).items():
                self._mark(scene['id'], name, f - a)
        self._markers(read(os.path.join(film.folder, 'film.json')), words['words'], a)
        self._kept = {}

    def _mark(self, scene, name, f):
        if -12 <= f <= self.n + 6:
            self.marks.setdefault(f'{scene}.{name}', f)
            self.marks.setdefault(name, f)

    def _markers(self, film, spoken, a):
        """Markers that were added after the recording stand only in the narration of film.json: the picture of a marker is
        that of the word behind it."""
        said = []
        for scene in film['scenes']:
            text = scene['narration']
            text = text.get(self.lang, '') if isinstance(text, dict) else text
            said += [(scene['id'], w) for w in re.sub(r'\[[^\]]*\]', ' ', text).split()]
        if sum(1 for _, w in said if plain(w)) != len(spoken):
            return
        k, waiting = 0, []
        for scene, w in said:
            waiting += [(scene, m) for m in re.findall(r'\{([^}]*)\}', w)]
            if plain(w):
                for s, m in waiting:
                    self._mark(s, m, spoken[k]['frame'] - a)
                k, waiting = k + 1, []

    def at(self, marker):
        assert marker in self.marks, f'there is no marker "{marker}" in this shot: {sorted(self.marks)}'
        return self.marks[marker]

    def word(self, text, nth=0):
        here = [f for t, f, _ in self.words if t.strip('.,!?"').lower() == text.lower()]
        assert len(here) > nth, f'the word "{text}" is not spoken here: {[t for t, _, _ in self.words]}'
        return here[nth]

    def cache(self, name, make):
        if name not in self._kept:
            self._kept[name] = make()
        return self._kept[name]


def sources(film, shot):
    """The program of a shot and every program beside it that it imports, also over two corners."""
    found, look = [], [film.program(shot)]
    while look:
        path = look.pop(0)
        if path in found:
            continue
        found.append(path)
        with open(path, encoding='utf-8') as f:
            for names in re.findall(r'^\s*(?:import|from)\s+([\w, ]+)', f.read(), re.M):
                beside = [os.path.join(os.path.dirname(path), n + '.py') for n in re.findall(r'\w+', names)]
                look += [p for p in beside if os.path.exists(p)]
    return found


def stamp(film, shot, times):
    """What a piece was made of: its program and those it imports from the same folder, its length, its words and the markers
    it asks for. Another stamp = the piece is old. (Not the library: after a change there you say yourself what is drawn again.)
    """
    text = []
    for path in sources(film, shot):
        with open(path, encoding='utf-8') as f:
            text.append(f.read())
    marks = {m: f for m, f in sorted(times.marks.items()) if any(f"'{m}'" in t or f'"{m}"' in t for t in text)}
    made_of = [text, times.n, times.size, times.words, times.parts, marks]
    return hashlib.sha256(json.dumps(made_of).encode()).hexdigest()[:12]


def events(film, shot, times):
    """What the small file <shot>_sound.py beside the program says, for the words of this language:

      def sounds(T): return [('whoosh_long@-20', 12), ('thud@-14', T.word('plates')), ...]     the name in the kit with its level
                                                          (two at once: 'thud@-14+tick@-20') and the picture in the shot
      def shakes(T): return [(T.word('plates'), 0.4)]      a hit that shakes the whole screen, the presenter too: the picture, how hard
      def calm(T): return {'front': [(0, 1), (60, 1), (75, 0)]}      how strong a layer is over the time, straight lines between

    It is no part of the stamp: after a change there nothing is drawn again, only "vfx lay". -> None without that file
    """
    path = film.program(shot)[:-3] + '_sound.py'
    if not os.path.exists(path):
        return None
    before, own = sys.path[:], {'__name__': f'{shot}_sound', '__file__': path}
    os.environ.update(film.environment())  # it may import the program, and that one the library
    sys.path[:0] = [HERE, os.path.join(HERE, 'moves'), os.path.dirname(path)]
    try:
        with open(path, encoding='utf-8') as f:
            exec(compile(f.read(), path, 'exec'), own)
        said = {name: own[name](times) for name in ('sounds', 'shakes', 'calm') if name in own}
    finally:
        sys.path[:] = before

    def inside(f):
        """The picture; one that lies a little outside of the shot in one of the languages goes to its edge."""
        if not -15 <= f < times.n + 15:
            sys.exit(f'{path}: picture {f} in "{times.lang}", and the shot has {times.n}')
        return min(max(int(round(f)), 0), times.n - 1)

    calm = said.get('calm') or {}
    if unknown := [n for n in calm if n not in LAYERS]:
        sys.exit(f'{path}: calm() knows the layers {" and ".join(LAYERS)}, not {", ".join(unknown)}')
    return {
        'sounds': [{'name': name, 'picture': inside(f)} for name, f in said.get('sounds') or []],
        'shakes': [{'picture': inside(f), 'k': float(k)} for f, k in said.get('shakes') or []],
        'calm': {n: sorted([float(f), float(k)] for f, k in keys) for n, keys in calm.items() if keys},
    }


def length(path):
    """How many pictures a video really has."""
    r = subprocess.run(
        [
            'ffprobe',
            '-v',
            'error',
            '-select_streams',
            'v:0',
            '-count_packets',
            '-show_entries',
            'stream=nb_read_packets',
        ]
        + ['-of', 'csv=p=0', path],
        capture_output=True,
        text=True,
    )
    digits = re.match(r'\d+', r.stdout)
    return int(digits[0]) if digits else 0


def why_not(film, shot, lang, times):
    """'' when a drawn piece is good for the film, else in plain words what is wrong with it."""
    piece = film.piece(shot, lang)
    if not os.path.exists(piece + '.mp4') or not os.path.exists(piece + '.stamp'):
        return 'not drawn yet'
    n = length(piece + '.mp4')
    if n != times.n:
        return f'it has {n} pictures, the shot has {times.n}: draw it again'
    with open(piece + '.stamp', encoding='utf-8') as f:
        if f.read().strip() != stamp(film, shot, times):
            return 'older than its program or its words: draw it again'
    return ''
