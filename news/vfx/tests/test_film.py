"""The way of a piece: its times, its stamp, its layers over the edge, into the film and out again. Made-up films in a folder of
their own, no network."""

import contextlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import types
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
VFX = os.path.dirname(HERE)
HOME = tempfile.mkdtemp(prefix='vfx-test-')
os.environ.update(NEWS_WORK=os.path.join(HOME, 'work'), NEWS_FAST=os.path.join(HOME, 'fast'))
sys.path.insert(0, VFX)
import film as films  # noqa: E402
import lay  # noqa: E402
import layers  # noqa: E402
import run  # noqa: E402

np = run.np

PROGRAM = """import numpy as np
def picture(f, T):
    x = np.full((T.size[1], T.size[0], 3), .1, np.float32); x[:, :90 * (f + 1)] = .5 if f >= T.word('plates') else .3; return x
"""
CREDIT = {'what': 'a grey bar', 'url': 'news/vfx/tests', 'author': 'a program', 'date': '2026', 'license': 'own work'}
SPOKEN = [('Four', 0), ('hundred', 6), ('plates!', 12), ('All', 42), ('clean!', 47)]
# a grey stone beside the presenter on the pictures 12 to 25, and red light in their room all the time
EDGE = """
def front(f, T):
    if not T.word('plates') <= f < 26: return None
    z = np.zeros((1920, 1080, 4), np.float32); z[1300:1600, 40:240] = (.2, .2, .2, 1); return z
def behind(f, T):
    z = np.zeros((1920, 1080, 4), np.float32); z[1200:, :, 2] = .1; return z
"""
SOUND = """
def sounds(T): return [('thud@-14', T.word('plates')), ('whoosh_long@-20', T.at('all') - 14)]
def shakes(T): return [(T.word('plates') + 3, .4)]
def calm(T): return {'behind': [(0, 1), (20, 1), (30, 0)]}
"""


def quiet(what, *args):
    """What a command gives back or why it stopped, and what it said."""
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        try:
            code = what(*args)
        except SystemExit as e:
            code = e.code
    return code, out.getvalue()


def tearDownModule():
    shutil.rmtree(HOME, ignore_errors=True)


class Toy(unittest.TestCase):
    """A film with three shots; the first two are the effect "bar"."""

    NAME, TEXT = 'toy', PROGRAM

    @classmethod
    def setUpClass(cls):
        if cls is Toy:
            raise unittest.SkipTest('only what the others share')
        cls.data = os.path.join(HOME, 'work', 'w1', 'data')
        cls.folder = os.path.join(cls.data, cls.NAME)
        real = os.path.join(cls.data, 'public', 'real', cls.NAME, 'robot')
        os.makedirs(real)
        with open(os.path.join(real, 'f-0000.webp'), 'wb') as f:
            f.write(b'a real piece')
        film = {
            'film': cls.NAME,
            'scenes': [
                {
                    'id': 'one',
                    'narration': {'en': '[calm] Four hundred {plates}plates! {all}All clean!'},
                    'shots': [
                        {
                            'id': 'hit',
                            'at': '@start',
                            'use': 'clip',
                            'plate': f'{cls.NAME}.robot',
                            'label': 'Real video',
                        },
                        {'at': 'all', 'use': 'picture', 'plate': f'{cls.NAME}.robot', 'source': 'example.com'},
                        {'id': 'rest', 'at': 'all', 'after': 9, 'use': 'clip', 'plate': f'{cls.NAME}.robot'},
                    ],
                }
            ],
        }
        os.makedirs(os.path.join(cls.folder, 'en'))
        with open(os.path.join(cls.folder, 'film.json'), 'w', encoding='utf-8') as f:
            json.dump(film, f, indent=3)  # not the way lay.py writes: "off" has to give back these very bytes
        words = [{'text': t, 'frame': a, 'start': a / 30, 'end': (a + 4) / 30} for t, a in SPOKEN]
        films.write(f'{cls.folder}/en/words.json', {'frames': 70, 'words': words, 'scenes': [{'id': 'one'}]})
        cuts = (('hit', 0, 20), ('one.2', 20, 40), ('rest', 40, 70))
        shots = [
            {'id': i, 'from': a, 'to': b, 'scene': 'one', 'plate': f'{cls.NAME}.robot', 'extra': {}} for i, a, b in cuts
        ]
        films.write(f'{cls.folder}/en/plan.json', {'frames': 70, 'shots': shots, 'moments': []})
        films.write(
            f'{cls.data}/photos.json', {'plates': {f'{cls.NAME}.robot': {'real': {'film': cls.NAME}}}, 'tall': {}}
        )
        films.write(
            f'{cls.data}/public/real/{cls.NAME}/index.json', {f'{cls.NAME}.robot': {'real': {'film': cls.NAME}}}
        )
        cls.film = films.Film(cls.NAME)
        quiet(run.cuts, cls.film)
        entry = {
            'place': 'split',
            'parts': {'en': ['hit', 'one.2']},
            'turns': {'en': {'one.2': -3}},
            'sounds': {'en': [{'name': 'whoosh@-15', 'picture': 2}, {'name': 'bigline@-12', 'picture': 22}]},
            'credit': {**CREDIT, 'credit': 'our drawing'},
        }
        films.write(f'{cls.film.vfx}/shots.json', {'bar': entry})
        cls.program(cls.TEXT)
        cls.draw()
        with open(os.path.join(cls.folder, 'film.json'), 'rb') as f:
            cls.before = f.read()

    @classmethod
    def program(cls, text, name='bar.py'):
        with open(os.path.join(cls.film.vfx, 'shots', name), 'w', encoding='utf-8') as f:
            f.write(text)

    @classmethod
    def draw(cls):
        r = subprocess.run(
            [sys.executable, '-B', os.path.join(VFX, 'run.py'), 'draw', cls.NAME, 'bar', 'en'],
            capture_output=True,
            text=True,
        )
        assert r.returncode == 0, r.stdout + r.stderr
        return r.stdout

    def setUp(self):
        """Every test begins with the ordinary film and a good piece."""
        with open(os.path.join(self.folder, 'film.json'), 'wb') as f:
            f.write(self.before)
        self.program(self.TEXT)

    def bytes(self):
        with open(os.path.join(self.folder, 'film.json'), 'rb') as f:
            return f.read()

    def shots(self):
        return films.read(os.path.join(self.folder, 'film.json'))['scenes'][0]['shots']

    def change(self, **shots):
        """Other fields for the shots of film.json, by their id; without a word about a shot it stays as it is."""
        film = films.read(os.path.join(self.folder, 'film.json'))
        for k, shot in enumerate(film['scenes'][0]['shots']):
            shot.update(shots.get(shot.get('id') or f'one_{k + 1}', {}))
        films.write(os.path.join(self.folder, 'film.json'), film)
        return film

    @contextlib.contextmanager
    def other(self, **fields):
        """Other fields for the effect in shots.json, for a while."""
        path = os.path.join(self.film.vfx, 'shots.json')
        was = films.read(path)
        films.write(path, {'bar': {**was['bar'], **fields}})
        try:
            yield
        finally:
            films.write(path, was)


class Way(Toy):
    def test_times_come_from_the_words(self):
        t = films.Times(self.film, 'bar', 'en')
        self.assertEqual(
            (t.n, t.size, t.word('plates'), t.at('plates'), t.at('one.all')), (40, (1080, 1000), 12, 12, 42)
        )
        self.assertEqual(t.parts, [('hit', 0, 20), ('one.2', 20, 40)])
        with self.assertRaisesRegex(AssertionError, 'not spoken here'):
            t.word('cups')

    def test_the_piece_has_every_picture_of_its_shot(self):
        self.assertEqual(films.length(os.path.join(self.film.pieces, 'bar-en.mp4')), 40)

    def test_lay_and_off_give_the_old_film_back(self):
        code, said = quiet(lay.main, ['lay', 'toy'])
        self.assertEqual(code, 0, said)
        a, b, rest = self.shots()
        self.assertEqual((a['plate'], a['label']), ('toy.vfx-bar-en', 'Real video, our effects'))
        self.assertAlmostEqual(a['from'], 0, 4)
        # the turn: the second part begins 3 pictures earlier, its "from" goes on without a gap
        self.assertEqual((b['id'], b['after'], round(b['from'] * 30)), ('one.2-en', -5, 17))
        self.assertEqual((b['source'], rest['plate']), ('example.com', 'toy.robot'))
        self.assertEqual(a['do'][0], {'at': '@start', 'act': 'sound', 'name': 'whoosh@-15', 'after': 2})
        self.assertEqual(b['do'][0]['after'], 5)
        # the older piece is still in the list, the new one has its pictures
        plates = films.read(os.path.join(self.data, 'photos.json'))['plates']
        self.assertEqual(set(plates), {'toy.robot', 'toy.vfx-bar-en'})
        self.assertEqual(len(plates['toy.vfx-bar-en']['real']['files']), 40)
        for p in ('robot/f-0000.webp', 'vfx-bar-en/f-0039.webp'):
            self.assertTrue(os.path.exists(os.path.join(self.data, 'public/real/toy', p)), p)
        self.assertIn('bar-en', quiet(lay.main, ['status', 'toy'])[1])
        once = self.bytes()
        self.assertEqual(quiet(lay.main, ['lay', 'toy'])[0], 0)
        self.assertEqual(self.bytes(), once)
        self.assertEqual(quiet(lay.main, ['off', 'toy'])[0], 0)
        self.assertEqual(self.bytes(), self.before)

    def test_an_old_piece_is_not_laid_in(self):
        self.program(PROGRAM + '# another idea\n')
        code, said = quiet(lay.main, ['lay', 'toy'])
        self.assertEqual(code, 1)
        self.assertIn('bar-en: older than its program or its words', said)
        self.assertEqual(self.bytes(), self.before)

    def test_a_helper_beside_the_program_counts_too(self):
        self.program('import paint\n' + PROGRAM)
        helper = os.path.join(self.film.vfx, 'shots', 'paint.py')
        t = films.Times(self.film, 'bar', 'en')
        stamps = []
        for text in ('RED = 1\n', 'RED = 2\n'):
            with open(helper, 'w', encoding='utf-8') as f:
                f.write(text)
            stamps.append(films.stamp(self.film, 'bar', t))
        os.remove(helper)
        self.assertNotEqual(*stamps)

    def test_a_piece_of_another_length_is_refused_even_as_a_preview(self):
        piece = os.path.join(self.film.pieces, 'bar-en.mp4')
        shutil.copy(piece, piece + '.good')
        try:
            cut = ['ffmpeg', '-v', 'error', '-y', '-i', piece + '.good', '-frames:v', '20', piece]
            subprocess.run(cut, check=True)
            code, said = quiet(lay.main, ['lay', 'toy', '--old-too'])
        finally:
            os.replace(piece + '.good', piece)
        self.assertEqual(code, 1)
        self.assertIn('it has 20 pictures, the shot has 40', said)
        self.assertEqual(self.bytes(), self.before)

    def test_changes_beside_the_effects_are_not_lost_in_silence(self):
        quiet(lay.main, ['lay', 'toy'])
        film = films.read(os.path.join(self.folder, 'film.json'))
        film['title'] = 'changed by hand'
        films.write(os.path.join(self.folder, 'film.json'), film)
        code, _ = quiet(lay.main, ['off', 'toy'])
        self.assertIn('was changed while effects were in it', str(code))
        self.assertEqual(quiet(lay.main, ['off', 'toy', '--anyway'])[0], 0)
        self.assertEqual(self.bytes(), self.before)

    def test_a_language_without_a_plan_keeps_its_ordinary_cuts(self):
        film = self.change(rest={'at': {'en': 'all'}})
        film['scenes'][0]['narration']['te'] = '{plates}plates {all}all'
        films.write(os.path.join(self.folder, 'film.json'), film)
        code, said = quiet(lay.main, ['lay', 'toy'])
        self.assertEqual(code, 0, said)
        there = {s['id']: (s['at'], s['plate']) for s in self.shots()}
        self.assertEqual(set(there), {'hit-en', 'hit-te', 'one.2-en', 'one.2-te', 'rest'})
        self.assertEqual(there['hit-te'], ({'te': '@start'}, 'toy.robot'))
        self.assertEqual(there['one.2-te'], ({'te': 'all'}, 'toy.robot'))

    def test_no_shot_goes_closer_on_an_effect(self):
        self.change(rest={'closer': True})
        before = self.bytes()
        code, _ = quiet(lay.main, ['lay', 'toy'])
        self.assertIn('rest goes closer on one.2, and that is an effect now (en)', str(code))
        self.assertEqual(self.bytes(), before)
        # also when the shot before it was a closer one itself
        self.change(one_2={'closer': True})
        self.assertIn('rest goes closer on one.2', str(quiet(lay.main, ['lay', 'toy'])[0]))
        # a closer shot that becomes an effect stands alone: the kit asks for its "about"
        self.change(rest={'closer': False})
        code, said = quiet(lay.main, ['lay', 'toy'])
        self.assertEqual(code, 0, said)
        _, b, _ = self.shots()
        self.assertNotIn('closer', b)
        self.assertEqual(b['about'], 'our effect "bar"')

    def test_nothing_is_written_through_a_hard_link(self):
        quiet(lay.main, ['lay', 'toy'])
        quiet(lay.main, ['off', 'toy'])
        os.remove(os.path.join(self.film.vfx, 'laid.json'))  # so the piece is brought once more
        files = [os.path.join(self.data, 'public/real/toy/credits.txt'), os.path.join(self.folder, 'film.plain.json')]
        for k, p in enumerate(files):
            with open(p, 'w', encoding='utf-8') as f:
                f.write('of another workshop')
            os.link(p, os.path.join(HOME, f'linked-{k}'))
        self.assertEqual(quiet(lay.main, ['lay', 'toy'])[0], 0)
        for k, p in enumerate(files):
            with open(p, encoding='utf-8') as new, open(os.path.join(HOME, f'linked-{k}'), encoding='utf-8') as old:
                self.assertNotEqual(new.read(), 'of another workshop')
                self.assertEqual(old.read(), 'of another workshop')

    def test_moved_cuts_stop(self):
        path = os.path.join(self.folder, 'en', 'plan.json')
        plan = films.read(path)
        a, b, rest = plan['shots']
        films.write(path, {**plan, 'shots': [{**a, 'to': 22}, {**b, 'from': 22}, rest]})
        try:
            code, _ = quiet(lay.main, ['lay', 'toy'])
        finally:
            films.write(path, plan)
        self.assertIn('en: the cuts of the film have moved', str(code))
        self.assertEqual(self.bytes(), self.before)

    def test_a_plan_with_the_pieces_of_the_other_language_is_no_other_film(self):
        path = os.path.join(self.folder, 'en', 'plan.json')
        plan = films.read(path)
        a, b, rest = plan['shots']
        a = {**a, 'id': 'hit-en', 'extra': {'when': 'January'}}
        films.write(path, {**plan, 'shots': [a, {**b, 'id': 'one.2-en'}, rest]})
        try:
            code, said = quiet(lay.main, ['lay', 'toy'])
        finally:
            films.write(path, plan)
        self.assertEqual(code, 0, said or code)
        self.assertEqual(self.shots()[0]['when'], 'January')

    def test_a_wrong_name_is_said(self):
        for args in (['foo'], ['--without', 'bar_en'], ['--without', 'bar-te']):
            code, _ = quiet(lay.main, ['lay', 'toy', *args])
            self.assertIn('shots.json has no shot ' + args[-1], str(code))
        code, said = quiet(lay.main, ['lay', 'toy', '--without', 'bar-en'])
        self.assertIn('bar-en: left out', said)

    def test_a_label_without_our_effects_is_said(self):
        self.assertNotIn('LOOK', quiet(lay.main, ['lay', 'toy'])[1])
        quiet(lay.main, ['off', 'toy'])
        self.change(hit={'label': 'Real video, October 2026'}, one_2={'label': 'Our drawing'})
        said = quiet(lay.main, ['lay', 'toy'])[1]
        self.assertIn('LOOK hit en: its label "Real video, October 2026"', said)
        self.assertNotIn('LOOK one.2', said)

    def test_when_the_import_breaks_its_last_line_is_said(self):
        os.makedirs(self.film.vfx, exist_ok=True)
        laid = lay.Laid(self.film)
        laid.said = {}
        broken = subprocess.CompletedProcess([], 1, '', 'Traceback\n  a line\nFileNotFoundError: no ffprobe\n')
        with mock.patch.object(lay.subprocess, 'run', return_value=broken):
            code, said = quiet(lay.bring, self.film, laid, [('bar', 'en')], self.film.shots())
        self.assertIn('could not be taken', str(code))
        self.assertIn('FileNotFoundError: no ffprobe', said)

    def test_again_does_not_keep_old_pictures(self):
        t = films.Times(self.film, 'bar', 'en')
        stamp = films.stamp(self.film, 'bar', t)
        for what, out, n in (
            (['test', 'toy', 'bar', 'en', '3'], os.path.join(self.film.room, 'bar-en-test', stamp), 1),
            (['draw', 'toy', 'bar', 'en'], os.path.join(self.film.room, 'bar-en'), 40),
        ):
            os.makedirs(out, exist_ok=True)
            run.cv2.imwrite(out + '/0003.png', run.np.zeros((1000, 1080, 3), run.np.uint8))  # from the old mattes
            with open(out + '/stamp', 'w', encoding='ascii') as f:
                f.write(stamp)
            if what[0] == 'test':
                self.assertIn('0 drawn', quiet(run.main, what)[1])
            code, said = quiet(run.main, [*what, '--again'])
            self.assertIn(f'{n} drawn', said, code)

    def test_cuts_are_only_frozen_from_the_ordinary_film(self):
        path = os.path.join(self.folder, 'en', 'plan.json')
        plan = films.read(path)
        films.write(path, {**plan, 'shots': [{**s, 'plate': 'toy.vfx-bar-en'} for s in plan['shots']]})
        try:
            code, _ = quiet(run.cuts, self.film)
        finally:
            films.write(path, plan)
        self.assertIn('vfx off toy', str(code))

    def test_a_picture_of_the_wrong_size_stops(self):
        self.program('import numpy as np\ndef picture(f, T): return np.zeros((10, 10, 3), np.float32)\n')
        r = subprocess.run(
            [sys.executable, '-B', os.path.join(VFX, 'run.py'), 'test', 'toy', 'bar', 'en', '3'],
            capture_output=True,
            text=True,
        )
        self.assertNotEqual(r.returncode, 0)
        self.assertIn('picture 3 is 10 x 10, the shot is 1080 x 1000', r.stderr)

    def test_sixty_percent_for_the_story(self):
        film = films.read(os.path.join(self.folder, 'film.json'))
        films.write(os.path.join(self.folder, 'film.json'), {**film, 'form': 'reel', 'upper': 60})
        t = films.Times(self.film, 'bar', 'en')
        self.assertEqual((t.size, t.seam, t.upper), ((1080, 1214), 1152, 60))
        # a piece for the older place is old then: it would be shown too small
        self.assertIn('older than', films.why_not(self.film, 'bar', 'en', t))

    def test_a_part_that_its_turns_make_too_short_is_a_problem(self):
        with self.other(turns={'en': {'one.2': -5}}):
            code, said = quiet(lay.main, ['lay', 'toy'])
        self.assertEqual(code, 1)
        self.assertIn('PROBLEM hit en: only 15 pictures long after its turns', said)
        self.assertNotIn('PROBLEM', quiet(lay.main, ['lay', 'toy'])[1])

    def test_an_empty_date_takes_the_old_one_away(self):
        self.change(one_2={'when': 'January 2026'})
        quiet(lay.main, ['lay', 'toy'])
        self.assertEqual(self.shots()[1]['when'], 'January 2026')
        with self.other(sources={'one.2': {'when': ''}}):
            quiet(lay.main, ['lay', 'toy'])
        self.assertNotIn('when', self.shots()[1])
        self.assertEqual(self.shots()[1]['source'], 'example.com')

    def test_one_language_alone(self):
        code, said = quiet(lay.main, ['lay', 'toy', 'te'])
        self.assertIn('bar-en: left out', said)
        self.assertEqual(self.bytes(), self.before)
        self.assertEqual(quiet(lay.main, ['lay', 'toy', 'en'])[0], 0)
        self.assertEqual(self.shots()[0]['plate'], 'toy.vfx-bar-en')

    def test_an_unchanged_piece_is_not_read_in_again(self):
        quiet(lay.main, ['lay', 'toy'])
        with mock.patch.object(lay.subprocess, 'run', side_effect=lay.subprocess.run) as calls:
            self.assertEqual(quiet(lay.main, ['lay', 'toy'])[0], 0)
        self.assertFalse([c for c in calls.call_args_list if 'import.py' in str(c)])


class Edge(Toy):
    """The same film, its effect goes over the edge of its own picture."""

    NAME, TEXT = 'edge', PROGRAM + EDGE

    def setUp(self):
        super().setUp()
        self.program(SOUND, 'bar_sound.py')

    def plate(self, name):
        return films.read(os.path.join(self.data, 'photos.json'))['plates'].get('edge.vfx-bar-en-' + name)

    def picture(self, name, f):
        file = self.plate(name)['real']['files'][f]
        return run.cv2.imread(os.path.join(self.data, 'public', file), run.cv2.IMREAD_UNCHANGED)

    def test_layers_sounds_and_shakes_go_into_the_film_and_out_again(self):
        code, said = quiet(lay.main, ['lay', 'edge'])
        self.assertEqual(code, 0, said)
        self.assertNotIn('LOOK', said)
        a, b, rest = self.shots()
        for shot in (a, b):
            self.assertEqual((shot['front'], shot['behind']), ('edge.vfx-bar-en-front', 'edge.vfx-bar-en-behind'))
        self.assertNotIn('front', rest)
        # the sounds of the small file win over those of shots.json; each lies on its picture, also behind the turn (17)
        self.assertEqual(a['do'], [{'at': '@start', 'act': 'sound', 'name': 'thud@-14', 'after': 12}])
        self.assertEqual(b['do'], [{'at': '@start', 'act': 'sound', 'name': 'whoosh_long@-20', 'after': 28 - 17}])
        # the hit is on picture 15 and goes on for 9: both parts have it, with its picture in the piece
        self.assertEqual((a['shake'], b['shake']), ([{'picture': 15, 'k': 0.4}],) * 2)
        front = self.plate('front')
        self.assertEqual((front['size'], len(front['real']['files']), front['real']['frames']), ([1080, 1920], 40, 40))
        there = [f for f, p in enumerate(front['real']['files']) if not p.endswith('/none.webp')]
        self.assertEqual(there, list(range(12, 26)))
        self.assertEqual(self.picture('front', 0).shape, (1, 1, 4))  # nothing: one see-through px
        stone = self.picture('front', 12)
        self.assertEqual(stone.shape, (1920, 1080, 4))
        self.assertEqual((stone[1400, 100, 3], stone[1400, 600, 3]), (255, 0))
        self.assertAlmostEqual(int(stone[1400, 100, 0]), round(255 * 0.2 ** (1 / 2.2)), delta=2)
        # calm(): whole, half, gone
        light = [int(self.picture('behind', f)[1500, 500, 3]) for f in (20, 25)]
        self.assertAlmostEqual(light[1], light[0] / 2, delta=2)
        self.assertTrue(self.plate('behind')['real']['files'][30].endswith('/none.webp'))
        self.assertEqual(quiet(lay.main, ['off', 'edge'])[0], 0)
        self.assertEqual(self.bytes(), self.before)

    def test_another_calm_asks_for_no_new_drawing(self):
        quiet(lay.main, ['lay', 'edge'])
        folder = os.path.join(self.data, 'public', 'real', 'edge', 'vfx-bar-en-front')
        before = os.stat(folder).st_ino
        self.program(SOUND.replace('(20, 1), (30, 0)', '(39, 1)'), 'bar_sound.py')
        code, said = quiet(lay.main, ['lay', 'edge'])
        self.assertEqual(code, 0, said)
        self.assertEqual(self.picture('behind', 30).shape, (1920, 1080, 4))
        self.assertEqual(os.stat(folder).st_ino, before)  # the other layer was not touched

    def test_calm_never_makes_a_stone_half_transparent_in_silence(self):
        self.program(SOUND.replace("'behind':", "'front':"), 'bar_sound.py')
        code, said = quiet(run.main, ['calm', 'edge'])
        self.assertEqual(code, 1)
        self.assertIn('bar en: calm() fades "front" on the pictures 21 to 25', said)
        self.assertIn('LOOK bar en: calm() fades "front"', quiet(lay.main, ['lay', 'edge'])[1])
        # it may go when the stone has gone, and light may always
        self.program(SOUND.replace("'behind': [(0, 1), (20, 1)", "'front': [(0, 1), (26, 1)"), 'bar_sound.py')
        self.assertEqual(quiet(run.main, ['calm', 'edge']), (0, 'bar en: right\n'))

    def test_a_wrong_sound_file_is_said(self):
        for text, why in (
            ("def calm(T): return {'middle': [(0, 1)]}", 'not middle'),
            ("def sounds(T): return [('thud', 400)]", 'picture 400 in "en", and the shot has 40'),
        ):
            self.program(text, 'bar_sound.py')
            self.assertIn(why, str(quiet(lay.main, ['lay', 'edge'])[0]))
            self.assertEqual(self.bytes(), self.before)
        # a little outside in one of the languages: the edge
        self.program("def sounds(T): return [('thud', -4), ('tick', T.n + 3)]", 'bar_sound.py')
        t = films.Times(self.film, 'bar', 'en')
        self.assertEqual([x['picture'] for x in films.events(self.film, 'bar', t)['sounds']], [0, 39])

    def test_a_small_change_paints_only_its_pictures(self):
        piece = self.film.piece('bar', 'en')
        kept = os.path.join(self.film.piece('bar', 'en', 'front'), '0020.webp')
        with open(kept, 'rb') as f:
            before = f.read()
        try:
            self.program(self.TEXT.replace('.5 if f >=', '.9 if 30 <= f < 33 else .5 if f >='))
            code, said = quiet(run.main, ['keep', 'edge', 'bar', 'en', '30-32'])
            self.assertIn('37 pictures kept, 3 to paint', said, code)
            self.assertIn('40 pictures, 3 drawn', self.draw())
            t = films.Times(self.film, 'bar', 'en')
            self.assertEqual(films.why_not(self.film, 'bar', 'en', t), '')
            video, light = run.cv2.VideoCapture(piece + '.mp4'), []
            for _ in range(40):
                light.append(int(video.read()[1][500, 500].mean()))
            self.assertAlmostEqual(light[31], 255 * 0.9 ** (1 / 2.2), delta=3)
            for f in (20, 29, 33, 39):
                self.assertAlmostEqual(light[f], 255 * 0.5 ** (1 / 2.2), delta=3)
            with open(kept, 'rb') as f:
                self.assertEqual(f.read(), before)
            self.assertIn('no pictures', str(quiet(run.main, ['keep', 'edge', 'bar', 'en', 'all'])[0]))
            self.assertIn('nothing would be painted', str(quiet(run.main, ['keep', 'edge', 'bar', 'en', '80-90'])[0]))
        finally:
            self.program(self.TEXT)
            self.draw()

    def test_the_whole_screen(self):
        t = films.Times(self.film, 'bar', 'en')
        plan = films.read(os.path.join(self.folder, 'en', 'plan.json'))
        plan.update(moments=[{'id': 'S1', 'from': 0, 'to': 70, 'style': 'split'}])
        with mock.patch.object(films.Film, 'plan', return_value=plan):
            screen = layers.Screen(self.film, 'bar', t)
        story = np.full((1000, 1080, 3), 128, np.uint8)
        with_, without = (
            screen.picture(f, story, lambda name: self.film.piece('bar', 'en', name)).astype(int) for f in (13, 35)
        )
        self.assertEqual(tuple(with_[400, 500]), (128, 128, 128))
        self.assertAlmostEqual(with_[1400, 100, 0], 123, delta=2)  # the stone, before everything
        self.assertGreater(with_[1500, 900, 2], without[1500, 900, 2] + 40)  # the light, in the room ...
        self.assertEqual(tuple(with_[1300, 540]), tuple(without[1300, 540]))  # ... and behind the presenter's head


class Layers(unittest.TestCase):
    """What a program may give back, and how it is stored."""

    def paint(self, front):
        out = tempfile.mkdtemp(dir=HOME)
        layers.paint(types.SimpleNamespace(front=front), 3, None, out)
        return os.path.join(out, 'front', '0003.webp')

    def test_none_is_no_file(self):
        self.assertFalse(os.path.exists(self.paint(lambda f, T: None)))
        self.assertFalse(os.path.exists(self.paint(lambda f, T: np.zeros((1920, 1080, 4), np.float32))))
        self.assertTrue(os.path.exists(self.paint(lambda f, T: np.ones((1920, 1080, 4), np.float32))))

    def test_a_wrong_layer_stops(self):
        for z, why in (
            (np.zeros((1214, 1080, 4), np.float32), 'front of picture 3 is 1080 x 1214, float32'),
            (np.zeros((1920, 1080, 3), np.float32), 'float32 BGRA of 1080 x 1920, or None'),
            (np.zeros((1920, 1080, 4), np.uint8), 'uint8'),
            (0, 'front of picture 3 is int'),
        ):
            code, _ = quiet(self.paint, lambda f, T, z=z: z)
            self.assertIn(why, str(code))

    def test_a_thing_keeps_its_colour_and_light_is_a_veil(self):
        z = np.zeros((1920, 1080, 4), np.float32)
        z[0] = (0.5, 0.25, 0, 1)  # solid
        z[1] = (0.25, 0.125, 0, 0.5)  # its soft edge: the same colour, half there
        z[2] = (0, 0, 0.1, 0)  # light alone
        x = layers.layer8(z)
        colour = [round(255 * v ** (1 / 2.2)) for v in (0.5, 0.25, 0)]
        for row, cover in ((0, 255), (1, 128)):
            self.assertTrue(np.allclose(x[row, 0], [*colour, cover], atol=1), x[row, 0])
        self.assertTrue(np.allclose(x[2, 0], [0, 0, 255, round(255 * 0.1 ** (1 / 2.2))], atol=1), x[2, 0])


if __name__ == '__main__':
    unittest.main()
