"""From a voice to the film with a pretend graphics card: make.py, takes.py, ending.py, render.py check, moments.py, cutout.py."""

import os
import shutil
import subprocess
import unittest

import made_up
import numpy as np

import common as C
import ending
import make
import moments
import official
import render
import takes

W = made_up.WORK


def card(orders, clips):
    """Stands in for start.sh: reads the orders as render.py does, gives moving pictures of the right length."""
    import cv2
    import proof

    os.makedirs(clips, exist_ok=True)
    J = render.read_orders(orders)
    for c in J['clips']:
        d = cv2.imread(f'{orders}/{c["picture"]}')[..., ::-1]
        f = proof.moving(d)
        m = (
            proof.moving(np.repeat(cv2.imread(W + '/mask.png')[..., :1], 3, 2))
            if os.path.exists(W + '/mask.png')
            else f
        )
        at = np.arange(c['frames25']) % len(f)
        x, y = render.on_canvas(f[at]), render.on_canvas(m[at])[..., 0]
        official.encode(x, f'{clips}/{c["clip"]}.mp4')
        raw = ['-f', 'rawvideo', '-pix_fmt', 'gray', '-s', '1080x800', '-r', '25', '-i', '-']
        a = ['ffmpeg', '-y', '-v', 'error', *raw, '-c:v', 'ffv1', f'{clips}/{c["clip"]}-m.mkv']
        subprocess.run(a, input=y.tobytes(), check=True)
    return J


class Orders(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import cv2
        import frame

        made_up.presenter()
        _, m = made_up.figure()
        # the outline seen as the start picture sees the portrait
        cv2.imwrite(W + '/mask.png', frame.start_picture(np.repeat(m[..., None] * 255, 3, 2)))
        cls.x = made_up.voice(6)
        C.write_wav(W + '/film.wav', cls.x, 48000)

    def test_lengths(self):
        # one piece holds 73 pictures of speech, 2.92 s; every further one 72
        for n25, pieces in ((73, 1), (74, 2), (145, 2), (146, 3)):
            n, w, all_ = make.pieces_of(np.zeros(n25 * 640))
            self.assertEqual((n, w), (n25, pieces))
            self.assertGreaterEqual(all_, make.LEAD + n)
        # the lengths at which the model loses a picture are avoided
        self.assertEqual(int(506 * 640 / 16000 * 25), 505)
        for at in range(50, 1500):
            n = at + make.silent_end(at)
            self.assertEqual(int(n * 640 / 16000 * 25), n)

    def test_before_the_film_is_silence(self):
        s = make.under(self.x, -12, 30)
        self.assertEqual(len(s), 42 * 1600)
        self.assertFalse(s[: 12 * 1600].any())
        self.assertTrue(np.array_equal(s[12 * 1600 :], self.x[: 30 * 1600]))
        self.assertEqual(len(make.under(self.x, 170, 190)), 20 * 1600)

    def test_the_whole_way(self):
        w, o, k = W + '/clips/set/one', W + '/orders1', W + '/card1'
        M = [{'id': 'S1', 'from': -12, 'to': 40, 'frames': 52}, {'id': 'S2', 'from': 50, 'to': 160}]
        C.write_json(W + '/m.json', {'moments': M})
        make.new('one', W + '/film.wav', W + '/m.json', w)
        with self.assertRaises(SystemExit):
            make.new('one', W + '/film.wav', W + '/m.json', w)  # in use
        make.order([w], o)
        J = card(o, k)
        self.assertEqual([c['windows'] for c in J['clips']], [1, 2])
        # each clip starts where its voice starts in the file, after 8 silent pictures
        v, own = C.read_wav(o + '/v1.wav', 16000), C.read_wav(w + '/voice/S2.wav', 16000)
        at = (J['clips'][1]['start'] + 8) * 640
        self.assertGreater(C.alike(v[at : at + len(own)], own), 0.999)
        self.assertEqual(make.take(k, [w]), 0)
        self.assertEqual({m['state'] for m in make.job(w)['moments']}, {'made'})
        # another seed is another clip: the old one is not taken for it
        make.again(w, ['S1'])
        self.assertEqual(make.take(k, [w]), 1)
        job = make.job(w)
        job['moments'][0].update(state='made', late=-1.75)
        C.write_json(w + '/job.json', job)
        # cut out: the right number of pictures, the person is there, the wall is gone
        host, soft = W + '/shop/host', make.cut_out
        make.cut_out = no_face_points
        try:
            make.cut(w, host, ['S1'])
            make.cut(w, host, ['S1'])
        finally:
            make.cut_out = soft
        self.assertEqual(C.read_json(host + '/host.json')['S1'], {'frames': 52, 'version': 2, 'canvas': [1200, 1290]})
        import cv2

        im = cv2.imread(host + '/S1/f-0020.webp', cv2.IMREAD_UNCHANGED)
        self.assertEqual((im.shape, len(C.cut_pictures(host + '/S1'))), ((1058, 984, 4), 52))
        self.assertLess(im[40:200, 20:80, 3].max(), 20)  # wall
        self.assertGreater(im[700:1050, 300:600, 3].min(), 250)  # chest, continued from the portrait to the lower edge

    def test_a_drawn_figure_makes_room_for_the_real_clip(self):
        host = W + '/shop/drawn-host'
        os.makedirs(host)
        C.write_json(host + '/drawn', ['S1', 'S2'])
        make.real_now(host, 'S1')
        self.assertEqual(C.read_json(host + '/drawn'), ['S2'])
        make.real_now(host, 'S2')
        self.assertFalse(os.path.exists(host + '/drawn'))
        make.real_now(host, 'S2')  # a film that never had a drawn figure

    def test_an_order_without_a_work_leaves_nothing_behind(self):
        with self.assertRaises(SystemExit) as why:
            make.order([W + '/no-such-work'], W + '/orders-nothing')
        self.assertIn('there are no orders for this film yet', str(why.exception))
        self.assertFalse(os.path.exists(W + '/orders-nothing'))

    def test_wrong_orders_are_refused(self):
        w, o = W + '/clips/set/two', W + '/orders2'
        C.write_json(W + '/m2.json', {'moments': [{'id': 'S1', 'from': 0, 'to': 60}]})
        make.new('two', W + '/film.wav', W + '/m2.json', w)
        make.order([w], o)
        with open(o + '/drive.png', 'ab') as f:
            f.write(b'x')
        with self.assertRaises(SystemExit) as e:
            render.read_orders(o)
        self.assertIn('not the one that was ordered', str(e.exception))

    def test_finished_line(self):
        words = [{'text': 'Please', 'start': 1.0, 'end': 1.4}, {'text': 'follow', 'start': 1.5, 'end': 2.0}]
        C.write_json(W + '/words.json', words)
        ending.new('en/outro', W + '/film.wav', 0.95, 2.1, W + '/words.json', 'Please follow')
        x, j = ending.known('en/outro')
        self.assertEqual(len(x), j['frames'] * 1600)
        self.assertAlmostEqual(j['words'][0]['start'], 0.11, places=2)
        ending.lead('en/outro')
        works = [W + '/clips/ends/raw', W + '/clips/ends/off']
        takes.takes_of_line(works[0], '-', 'en/outro-lead', [42, 7])
        make.order([works[0]], W + '/orders3')
        J = card(W + '/orders3', W + '/card3')
        self.assertEqual([c['seed'] for c in J['clips']], [42, 7])
        make.take(W + '/card3', [works[0]])
        ending.leadoff(works[0], works[1], 'en/outro')
        m = make.job(works[1])['moments'][0]
        self.assertEqual((m['frames'], ending.pictures(works[1] + '/clips/R1.mp4')), (j['frames'], m['frames25']))
        own = C.read_wav(works[1] + '/voice/R1.wav', 16000)
        self.assertGreater(C.alike(own, make.down3(x)), 0.999)
        # the chosen take becomes the line only when every closing sound is closed
        judge = 'GOOD            off/R1                 conf  6.00  dist  8.00  lips   +2 ms  closed {}/2'
        soft, make.cut_out = make.cut_out, no_face_points
        try:
            with open(works[1] + '/judge.txt', 'w') as f:
                f.write(judge.format(1))
            with self.assertRaises(SystemExit):
                ending.finish(works[1], 'R1', 'en/outro')
            with open(works[1] + '/judge.txt', 'w') as f:
                f.write(judge.format(2))
            ending.finish(works[1], 'R1', 'en/outro')
        finally:
            make.cut_out = soft
        self.assertEqual(len(C.cut_pictures(C.line_folder('en/outro') + '/cut')), j['frames'])
        self.assertIn('closed 2/2', C.read_json(C.line_folder('en/outro') + '/line.json')['judged'])
        # somebody who looks at it may refuse it, and take that back
        self.assertIsNone(ending.fault('en/outro', None))
        ending.verdict('-', 'en/outro', 'a crooked mouth')
        self.assertIn('crooked', ending.fault('en/outro', None))
        ending.verdict('-', 'en/outro')
        self.assertIsNone(ending.fault('en/outro', None))
        self.assertEqual(ending.fault('te/outro', None), 'not recorded yet')
        # a short sentence out of the long one: pictures, clip, voice and words stay together
        with self.assertRaises(SystemExit):
            ending.short('en/outro', 'thanks', 0.8)  # a word is spoken there
        with self.assertRaises(SystemExit):
            ending.short('en/outro', 'thanks', 0.55)  # no picture of film and clip together
        ending.short('en/outro', 'thanks', 0.6)
        y, k = ending.known('en/thanks')
        self.assertEqual((k['text'], k['frames'], len(y)), ('follow', j['frames'] - 18, (j['frames'] - 18) * 1600))
        self.assertAlmostEqual(k['words'][0]['start'], 0.01, places=2)
        self.assertGreater(C.alike(y, x[18 * 1600 :]), 0.99)
        folder = C.line_folder('en/thanks')
        self.assertEqual(len(C.cut_pictures(folder + '/cut')), k['frames'])
        pictures = ending.pictures(C.line_folder('en/outro') + '/clip.mp4')
        self.assertEqual(ending.pictures(folder + '/clip.mp4'), pictures - 15)
        self.assertNotIn('judged', k)
        # a film may use it now, but only with this voice
        n = j['frames']
        C.write_wav(W + '/film2.wav', np.concatenate([np.zeros(1600 * 10), x, np.zeros(1600)]), 48000)
        C.write_json(W + '/m3.json', {'moments': [{'id': 'S9', 'from': 10, 'to': 10 + n, 'line': 'en/outro'}]})
        make.new('three', W + '/film2.wav', W + '/m3.json', W + '/clips/set/three')
        with self.assertRaises(SystemExit):
            make.new('four', W + '/film.wav', W + '/m3.json', W + '/clips/set/four')


class Again(unittest.TestCase):
    def test_a_better_take_wins(self):
        import types

        first, second = W + '/clips/again/a', W + '/clips/again/b'
        x = made_up.voice(6)
        C.write_wav(W + '/film3.wav', x, 48000)
        C.write_json(
            W + '/m5.json', {'moments': [{'id': 'S1', 'from': 0, 'to': 60}, {'id': 'S2', 'from': 80, 'to': 150}]}
        )
        made_up.presenter()
        make.new('a', W + '/film3.wav', W + '/m5.json', first)
        home = [[first, i, 'film', 'en'] for i in ('S1', 'S2')]
        takes.begin(second, [make.under(x, 0, 60), make.under(x, 80, 150)], [7, 7], home, None)
        for w in (first, second):
            J = make.job(w)
            for m in J['moments']:
                m['state'] = 'made'
                for e in ('.mp4', '-m.mkv'):
                    with open(f'{w}/clips/{m["id"]}{e}', 'w') as f:
                        f.write(w)
            C.write_json(w + '/job.json', J)
        r = lambda c, d: {'conf': c, 'dist': d}
        said = {first: {'S1': r(4, 9.5), 'S2': r(7, 7)}, second: {'R1': r(6, 8), 'R2': r(6, 8)}}
        old = takes.judged, takes.subprocess
        takes.judged, takes.subprocess = said.get, types.SimpleNamespace(run=lambda *a, **k: None)
        try:
            takes.choose(second)
        finally:
            takes.judged, takes.subprocess = old
        read = lambda p: open(p).read()
        self.assertEqual(read(first + '/clips/S1.mp4'), second)  # the better one is in
        self.assertEqual(read(first + '/other/S1.mp4'), first)  # the first one is kept
        self.assertEqual(read(first + '/clips/S2.mp4'), first)  # the worse one is not
        self.assertEqual([m['seed'] for m in make.job(first)['moments']], [7, 42])

    def test_round_of_versions(self):
        import round as rounds

        made_up.presenter()
        C.write_wav(W + '/film4.wav', made_up.voice(4), 48000)
        C.write_json(W + '/m6.json', {'moments': [{'id': 'S1', 'from': 0, 'to': 60}]})
        w, R = W + '/clips/round/a', W + '/round1'
        make.new('r', W + '/film4.wav', W + '/m6.json', w)
        P = C.where.PRESENTER + '/trained'
        os.makedirs(P, exist_ok=True)
        with open(P + '/mouth-800.safetensors', 'w') as f:
            f.write('x')
        plan = {'clips': [[w, 'S1', 101]], 'versions': {'old': {}, 'new': {'mouth-800': 1.0, '_k': 1.0}}}
        C.write_json(W + '/plan.json', plan)
        rounds.order(R, W + '/plan.json')
        J = render.read_orders(R + '/orders')
        self.assertEqual([(c['parts'], c['k']) for c in J['clips']], [({}, 0.8), ({'mouth-800': 1.0}, 1.0)])
        os.makedirs(W + '/rc')
        for c in J['clips']:
            for e in ('.mp4', '-m.mkv'):
                open(f'{W}/rc/{c["clip"]}{e}', 'w').close()
        self.assertEqual(rounds.take(R, W + '/rc'), 0)
        self.assertTrue(os.path.exists(R + '/new/clips/T1.mp4') and os.path.exists(R + '/old/voice/T1.wav'))


def no_face_points(clip, pictures, late, out, folder):
    """cut_out without mouth.py: a drawing has no face points"""
    import json
    import sys

    a = [
        sys.executable,
        C.HERE + '/face/cutout.py',
        clip + '.mp4',
        clip + '-m.mkv',
        str(pictures),
        str(late),
        out,
        folder,
    ]
    r = subprocess.run(a, capture_output=True, text=True)
    assert not r.returncode, r.stderr
    return json.loads(r.stdout.strip().split('\n')[-1]), {}


class Card(unittest.TestCase):
    def test_moments(self):
        clock, said = [0.0], []
        c = lambda n, w, ctx='a': {'clip': n, 'windows': w, 'instruction': ctx}

        def window(q, n):
            clock[0] += 50
            if q['clip'] == 'bad':
                raise RuntimeError('no')
            said.append((q['clip'], n))

        def join(q):
            clock[0] += 10

        todo = [c('one', 2), c('bad', 2), c('unread', 1, 'b'), c('long', 9), c('last', 1)]
        r = moments.run(todo, window, join, lambda t: None, unread={'b': 'why'}, end=400, now=lambda: clock[0])
        self.assertEqual((r['one'], r['last']), ('made', 'made'))
        self.assertIn('piece 1', r['bad'])
        self.assertIn('why', r['unread'])
        self.assertIn('no time', r['long'])  # a clip is not begun when it does not fit any more
        self.assertEqual(said, [('one', 1), ('one', 2), ('last', 1)])

    def test_pieces_fade_into_each_other(self):
        a, b = (np.full((81, 2, 2, 3), v, np.uint8) for v in (10, 110))
        x = render.crossfade([a, b])
        self.assertEqual(len(x), 81 + 72)
        self.assertEqual((x[71, 0, 0, 0], x[76, 0, 0, 0], x[81, 0, 0, 0]), (10, 60, 110))


def tearDownModule():
    shutil.rmtree(W, ignore_errors=True)


if __name__ == '__main__':
    unittest.main()
