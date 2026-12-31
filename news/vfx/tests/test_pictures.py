"""The library and the moves: the same picture twice is the same to the last bit, whatever was drawn between. Small pictures that
the program draws itself, no network."""

import os
import shutil
import sys
import tempfile
import unittest

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
VFX = os.path.dirname(HERE)
HOME = tempfile.mkdtemp(prefix='vfx-test-')
os.environ.update(NEWS_WORK=os.path.join(HOME, 'work'), NEWS_FAST=os.path.join(HOME, 'fast'))
sys.path[:0] = [VFX, os.path.join(VFX, 'moves')]
import fx  # noqa: E402
import ground  # noqa: E402
import made_up  # noqa: E402
import mattes  # noqa: E402
import number_stands as ns  # noqa: E402
import page  # noqa: E402
import page_turn as pt  # noqa: E402
import post_out as po  # noqa: E402
import same_spot as ss  # noqa: E402
import word_lies as wl  # noqa: E402
import words_out as wo  # noqa: E402

S = (270, 480)
SPLIT = (1080, 1214)


def tearDownModule():
    shutil.rmtree(HOME, ignore_errors=True)


class Case(unittest.TestCase):
    def same_again(self, draw, *pictures):
        """Draws the first picture, then the others, then the first once more: to the last bit the same."""
        first = draw(pictures[0]).copy()
        others = [draw(f) for f in pictures[1:]]
        self.assertTrue(np.array_equal(first, draw(pictures[0])), 'the second time it is another picture')
        for x in [first, *others]:
            self.assertTrue(np.isfinite(x).all())
        for x in others:
            self.assertFalse(np.array_equal(first, x), 'nothing moves')
        return first


class Library(Case):
    @classmethod
    def setUpClass(cls):
        cls.picture, cls.matte = next(made_up.robot_film(S, 1, 135, 250, 0.14))
        cls.other = made_up.shelf((270, 480))
        cls.clean = fx.out8(made_up.wall(S))

    def test_a_calm_movement_begins_and_ends_softly(self):
        way = [fx.go(f, 10, 20) for f in range(41)]
        self.assertEqual((way[0], way[10], way[20], way[30], way[40]), (0, 0, 0.5, 1, 1))
        steps = np.diff(way)
        self.assertTrue((steps >= 0).all() and steps[10] < 0.002 and steps[29] < 0.002)

    def test_a_pool_of_light_has_no_cover_and_begins_under_its_line(self):
        z = fx.pool(540, 1300, 400, 300, (0.1, 0.5, 1.0), 0.2, top=(1130, 1230))
        self.assertEqual((z.shape, z.dtype, float(z[..., 3].max())), ((1920, 1080, 4), np.float32, 0.0))
        self.assertEqual(float(z[:1120].max()), 0.0)
        self.assertAlmostEqual(float(z[1300, 540, 2]), 0.2, 2)

    def test_light_goes_there_and_back(self):
        x = np.arange(256, dtype=np.uint8).reshape(16, 16)
        self.assertTrue(np.array_equal(fx.out8(fx.lin(x)), x))

    def test_curves_begin_at_0_and_end_at_1(self):
        for kind in ('soft', 'in', 'out', 'line', 'fall', 'bell', 'back'):
            self.assertAlmostEqual(fx.ease(0, kind), 0, 6, kind)
            self.assertAlmostEqual(fx.ease(1, kind), 1, 6, kind)
        self.assertEqual(fx.path(5, [(0, (0, 0)), (10, (4, 8), 'line')]), (2, 4))

    def test_grain_comes_from_the_number_of_the_picture(self):
        self.same_again(lambda f: fx.finish(self.picture, f), 7, 8)

    def test_camera_whip_and_flight(self):
        a, b = fx.cover(self.picture, S), fx.cover(self.other, S)
        hole = fx.round_hole(self.picture.shape, 135, 250, 40, 28)
        self.same_again(lambda f: fx.camera(self.picture, lambda t: (135 + 3 * t, 240, 1.3, 0), f, S), 4, 9)
        self.same_again(lambda f: fx.whip(self.picture, self.other, f, 14, a, b, size=S), 6, 2)
        flight = lambda f: fx.zoom_through(self.picture, self.other, hole, f, 30, S, a, b)
        self.same_again(flight, 14, 3)
        # it lands on the other picture, a little softer than its first pixels
        self.assertLess(np.abs(flight(29) - fx.lin(self.other)).mean(), 0.02)

    def test_a_title_stands_behind_the_figure(self):
        a = self.matte.astype(np.float32) / 255
        letters = fx.letters('ROBOT', 60)
        layer = fx.place(fx.rise(letters, 99), S, 30, 180)
        I = fx.lin(self.picture)
        x = fx.title_behind(I, layer, a, fx.lin(self.clean), wrap=None)
        inside = cv2.erode(self.matte, np.ones((5, 5), np.uint8)) > 250
        self.assertTrue(np.allclose(x[inside], I[inside], atol=1e-5))
        self.assertGreater(np.abs(x - I)[(layer[..., 3] > 0.9) & (a < 0.01)].mean(), 0.05)
        self.assertTrue(np.array_equal(fx.title_behind(I, layer * 0, a, fx.lin(self.clean)), I))

    def test_telugu_words_stay_whole(self):
        self.assertEqual([x['c'] for x in fx.letters('ఒకే ROBOT', 60)], ['ఒకే', 'ROBOT'])
        self.assertEqual(len(fx.letters('ROBOT', 60)), 5)

    def test_never_through_a_hard_link(self):
        a, b = os.path.join(HOME, 'one/f-0000.png'), os.path.join(HOME, 'two.png')
        fx.save(a, self.picture)
        os.link(a, b)
        fx.save(a, self.other[:50])
        self.assertTrue(np.array_equal(cv2.imread(b), self.picture))

    def test_a_photograph_is_not_its_soft_ground(self):
        folder = fx.REAL + '/plates-photo'  # as kit/real/import.py leaves a photograph
        fx.save(folder + '/ground.webp', self.other)
        fx.save(folder + '/photo.webp', self.picture)
        fx.save(fx.MATTES + '/plates-photo/a-0000.png', self.matte)
        photo = cv2.imread(folder + '/photo.webp')
        self.assertTrue(np.array_equal(fx.Row(folder)[0], photo))
        self.assertTrue(np.array_equal(fx.Piece('plates-photo').pic(3), photo))

    def test_mattes_without_specks_and_holes(self):
        a = np.zeros((480, 270), np.float32)
        a[100:400, 60:200] = 1
        a[200:204, 100:104] = 0
        a[20:28, 20:28] = 1
        b = mattes.clean(a)
        self.assertLess(b[:60].max(), 0.1)
        self.assertGreater(b[195:210, 95:110].min(), 0.6)
        self.assertEqual(len(list(mattes.calm([a, b, a, b]))), 4)


class Moves(Case):
    def test_post_out_and_page_turn(self):
        folder = os.path.join(HOME, 'video')
        size = (640, 360)
        fx.write_row(folder, (p for p, _ in made_up.robot_film(size, 16, 350, 165, 0.2)))
        pic, field, rows, word = made_up.post(cv2.imread(folder + '/f-0000.webp'))
        self.assertLess(max(abs(a - b) for a, b in zip(page.field_of(pic, 410, 1400), (60, 420, 1480, 832))), 4)
        video, post = page.Slow(folder), page.Post(page.cut_post(pic, rows), field, size)
        self.same_again(lambda f: po.post_out(f, post, video.at(0.2 * f), marks=[(word, 65, 78)]), 41, 70)
        self.same_again(lambda f: pt.page_turn(f, post, video.at(0.2 * f)), 51, 70)

    def test_words_out(self):
        _, cut, boxes = made_up.article()
        sheet = wo.Page(cut)
        places = (((330, 420), 1.05, -3.0), ((790, 470), 1.15, 2.4), ((540, 733), 1.45, -1.4))
        words = [wo.Word(b, on, *q) for b, on, q in zip(boxes, (36, 53, 77), places)]
        where = dict(S=SPLIT, centre=(540, 640), wide=940)
        self.same_again(lambda f: wo.words_out(f, sheet, words, **where), 55, 90)
        hidden, _ = wo.covered(sheet, words, 102, step=8, **where)
        self.assertEqual([h[0] for h in hidden], [0, 0, 0])
        self.assertGreaterEqual(min(h[2] for h in hidden), 8)

    def test_number_stands_on_a_floor_that_is_followed(self):
        film = list(made_up.hall_film(20))
        land = [(420, 380), (1300, 380), (1300, 735), (420, 735)]
        floor = ground.Ground(film, 8, land, 240, 900, 1.0, mattes=ground.dark_figure, need=12)
        self.assertEqual(floor.good, (0, 19))
        places = []
        draw = lambda f: ns.number_stands(
            f, floor, 40, 'KG', 33, (520, 585), lambda t: 0.4 * t, (680, 400), tall=0.4, info=places, **ns.RED
        )
        self.same_again(draw, 40, 25)
        self.assertEqual(ns.margins(places), '')
        with self.assertRaises(AssertionError):
            floor.at(30)

    def test_word_lies_on_the_water(self):
        land = [(0, 160), (300, 160), (380, 420), (200, 715), (0, 715)]
        coast = ground.Ground(list(made_up.coast_film(15)), 7, land, -160, 900, 100, ransac=1.5)
        ends = ((530, 525), (1040, 490))
        draw = lambda f: wl.word_lies(f, coast, 'ISLAND', 5, *ends, lambda t: 0.7 * t, (620, 380), above=wl.not_water)
        self.same_again(draw, 9, 2)

    def test_same_spot(self):
        size = (1900, 1700)
        chain = []
        for k, tint in enumerate(((200, 170, 120), (60, 190, 235))):
            figure = made_up.robot_at(size, 920, 760, 0.6 + 0.1 * k, 4 * k)
            face = fx.out8(fx.over(made_up.wall(size, tint), figure))
            chain.append((face, *made_up.eyes_at(920, 760, 0.6 + 0.1 * k, 4 * k)))
        done = ss.chain(chain)
        last, a, b = chain[0]
        self.same_again(lambda f: ss.same_spot(f, done, last, (a, b), 28), 40, 26)
        small = cv2.resize(last, None, fx=0.2, fy=0.2)
        with self.assertRaisesRegex(AssertionError, 'too small|does not fill'):
            ss.chain([(small, [v / 5 for v in a], [v / 5 for v in b])])


if __name__ == '__main__':
    unittest.main()
