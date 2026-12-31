"""The way of a piece: its times, its stamp, into the film and out again. A made-up film in a folder of its own, no network."""

import contextlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
VFX = os.path.dirname(HERE)
HOME = tempfile.mkdtemp(prefix='vfx-test-')
os.environ.update(NEWS_WORK=os.path.join(HOME, 'work'), NEWS_FAST=os.path.join(HOME, 'fast'))
sys.path.insert(0, VFX)
import film as films  # noqa: E402
import lay  # noqa: E402
import run  # noqa: E402

PROGRAM = """import numpy as np
def picture(f, T):
    x = np.full((T.size[1], T.size[0], 3), .1, np.float32); x[:, :90 * (f + 1)] = .5 if f >= T.word('plates') else .3; return x
"""
CREDIT = {'what': 'a grey bar', 'url': 'news/vfx/tests', 'author': 'a program', 'date': '2026', 'license': 'own work'}
SPOKEN = [('Four', 0), ('hundred', 6), ('plates!', 12), ('All', 26), ('clean!', 31)]


def quiet(what, *args):
    """What a command gives back or why it stopped, and what it said."""
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        try:
            code = what(*args)
        except SystemExit as e:
            code = e.code
    return code, out.getvalue()


class Way(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = os.path.join(HOME, 'work', 'w1', 'data')
        cls.folder = os.path.join(cls.data, 'toy')
        real = os.path.join(cls.data, 'public', 'real', 'toy', 'robot')
        os.makedirs(real)
        with open(os.path.join(real, 'f-0000.webp'), 'wb') as f:
            f.write(b'a real piece')
        film = {
            'film': 'toy',
            'scenes': [
                {
                    'id': 'one',
                    'narration': {'en': '[calm] Four hundred {plates}plates! {all}All clean!'},
                    'shots': [
                        {'id': 'hit', 'at': '@start', 'use': 'clip', 'plate': 'toy.robot', 'label': 'Real video'},
                        {'at': 'all', 'use': 'picture', 'plate': 'toy.robot', 'source': 'example.com'},
                        {'id': 'rest', 'at': 'all', 'after': 9, 'use': 'clip', 'plate': 'toy.robot'},
                    ],
                }
            ],
        }
        os.makedirs(os.path.join(cls.folder, 'en'))
        with open(os.path.join(cls.folder, 'film.json'), 'w', encoding='utf-8') as f:
            json.dump(film, f, indent=3)  # not the way lay.py writes: "off" has to give back these very bytes
        words = [{'text': t, 'frame': a, 'start': a / 30, 'end': (a + 4) / 30} for t, a in SPOKEN]
        films.write(f'{cls.folder}/en/words.json', {'frames': 60, 'words': words, 'scenes': [{'id': 'one'}]})
        cuts = (('hit', 0, 10), ('one.2', 10, 24), ('rest', 24, 60))
        shots = [{'id': i, 'from': a, 'to': b, 'scene': 'one', 'plate': 'toy.robot', 'extra': {}} for i, a, b in cuts]
        films.write(f'{cls.folder}/en/plan.json', {'frames': 60, 'shots': shots, 'moments': []})
        films.write(f'{cls.data}/photos.json', {'plates': {'toy.robot': {'real': {'film': 'toy'}}}, 'tall': {}})
        films.write(f'{cls.data}/public/real/toy/index.json', {'toy.robot': {'real': {'film': 'toy'}}})
        cls.film = films.Film('toy')
        quiet(run.cuts, cls.film)
        entry = {
            'place': 'split',
            'parts': {'en': ['hit', 'one.2']},
            'turns': {'en': {'one.2': -3}},
            'sounds': {'en': [{'name': 'whoosh@-15', 'picture': 2}, {'name': 'bigline@-12', 'picture': 12}]},
            'credit': {**CREDIT, 'credit': 'our drawing'},
        }
        films.write(f'{cls.film.vfx}/shots.json', {'bar': entry})
        cls.program(PROGRAM)
        cls.draw()
        with open(os.path.join(cls.folder, 'film.json'), 'rb') as f:
            cls.before = f.read()

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(HOME, ignore_errors=True)

    @classmethod
    def program(cls, text):
        with open(os.path.join(cls.film.vfx, 'shots', 'bar.py'), 'w', encoding='utf-8') as f:
            f.write(text)

    @classmethod
    def draw(cls):
        r = subprocess.run(
            [sys.executable, '-B', os.path.join(VFX, 'run.py'), 'draw', 'toy', 'bar', 'en'],
            capture_output=True,
            text=True,
        )
        assert r.returncode == 0, r.stdout + r.stderr

    def setUp(self):
        """Every test begins with the ordinary film and a good piece."""
        with open(os.path.join(self.folder, 'film.json'), 'wb') as f:
            f.write(self.before)
        self.program(PROGRAM)

    def bytes(self):
        with open(os.path.join(self.folder, 'film.json'), 'rb') as f:
            return f.read()

    def shots(self):
        return films.read(os.path.join(self.folder, 'film.json'))['scenes'][0]['shots']

    def test_times_come_from_the_words(self):
        t = films.Times(self.film, 'bar', 'en')
        self.assertEqual(
            (t.n, t.size, t.word('plates'), t.at('plates'), t.at('one.all')), (24, (1080, 1000), 12, 12, 26)
        )
        self.assertEqual(t.parts, [('hit', 0, 10), ('one.2', 10, 24)])
        with self.assertRaisesRegex(AssertionError, 'not spoken here'):
            t.word('cups')

    def test_the_piece_has_every_picture_of_its_shot(self):
        self.assertEqual(films.length(os.path.join(self.film.pieces, 'bar-en.mp4')), 24)

    def test_lay_and_off_give_the_old_film_back(self):
        code, said = quiet(lay.main, ['lay', 'toy'])
        self.assertEqual(code, 0, said)
        a, b, rest = self.shots()
        self.assertEqual((a['plate'], a['label']), ('toy.vfx-bar-en', 'Real video, our effects'))
        self.assertAlmostEqual(a['from'], 0, 4)
        # the turn: the second part begins 3 pictures earlier, its "from" goes on without a gap
        self.assertEqual((b['id'], b['after'], round(b['from'] * 30)), ('one.2-en', -5, 7))
        self.assertEqual((b['source'], rest['plate']), ('example.com', 'toy.robot'))
        self.assertEqual(a['do'][0], {'at': '@start', 'act': 'sound', 'name': 'whoosh@-15', 'after': 2})
        self.assertEqual(b['do'][0]['after'], 5)
        # the older piece is still in the list, the new one has its pictures
        plates = films.read(os.path.join(self.data, 'photos.json'))['plates']
        self.assertEqual(set(plates), {'toy.robot', 'toy.vfx-bar-en'})
        self.assertEqual(len(plates['toy.vfx-bar-en']['real']['files']), 24)
        for p in ('robot/f-0000.webp', 'vfx-bar-en/f-0023.webp'):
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
        self.assertIn('it has 20 pictures, the shot has 24', said)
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

    def change(self, **shots):
        """Other fields for the shots of film.json, by their id; without a word about a shot it stays as it is."""
        film = films.read(os.path.join(self.folder, 'film.json'))
        for k, shot in enumerate(film['scenes'][0]['shots']):
            shot.update(shots.get(shot.get('id') or f'one_{k + 1}', {}))
        films.write(os.path.join(self.folder, 'film.json'), film)
        return film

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
        films.write(path, {**plan, 'shots': [{**a, 'to': 12}, {**b, 'from': 12}, rest]})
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
            (['draw', 'toy', 'bar', 'en'], os.path.join(self.film.room, 'bar-en'), 24),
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


if __name__ == '__main__':
    unittest.main()
