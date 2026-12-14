import ast
import os
import unittest

import numpy as np

from backend.gestures import Gestures, Presence, shape

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def hand(kind='open', x=.5, y=.6, size=.12, lean=0.):
    """21 landmarks of a schematic upright hand; y grows downwards"""
    p = np.zeros((21, 2))
    cols = [(-.28, 5), (-.09, 9), (.1, 13), (.28, 17)]
    for cx, i in cols:
        p[i] = (cx, -1.)
        p[i + 1:i + 4] = [(cx, -1.45), (cx, -1.75), (cx, -2.0)] if kind == 'open' else [(cx, -1.2), (cx, -.85), (cx, -.6)]
    p[1:5] = [(-.3, -.3), (-.5, -.6), (-.7, -.8), (-.9, -1.)] if kind == 'open' else [(-.25, -.4), (-.3, -.6), (-.2, -.75), (-.1, -.8)]
    if kind in ('thumb_down', 'thumb_up'):
        s = 1 if kind == 'thumb_down' else -1
        p[1:5] = [(-.25, -.5), (-.4, -.5), (-.45, -.5 + s * .6), (-.45, -.5 + s * 1.1)]
    if kind == 'two':
        for cx, i in cols[:2]:
            p[i + 1:i + 4] = [(cx, -1.45), (cx, -1.75), (cx, -2.0)]
    r = np.array([[np.cos(lean), np.sin(lean)], [-np.sin(lean), np.cos(lean)]])
    return p @ r * size + [x, y]


def run(frames, g=None, fps=12, t0=0.):
    g = g or Gestures()
    return [e for e in (g.feed(t0 + i / fps, f) for i, f in enumerate(frames)) if e]


def wave(n=30, amp=.12, period=8, score=.95, **k):
    return [[(score, hand(x=.5 + amp * np.sin(2 * np.pi * i / period), **k))] for i in range(n)]


class Shapes(unittest.TestCase):
    def test_shapes(self):
        for k in ('open', 'fist', 'thumb_down', 'thumb_up'):
            self.assertEqual(shape(hand(k)), k)
        self.assertEqual(shape(hand('two')), 'other')


class Waving(unittest.TestCase):
    def test_wave(self):
        self.assertEqual(run(wave())[:1], ['wave'])

    def test_wave_from_the_wrist(self):
        self.assertEqual(run([[(.95, hand(lean=.55 * np.sin(2 * np.pi * i / 8)))] for i in range(30)])[:1], ['wave'])

    def test_not_a_wave(self):
        rnd = np.random.default_rng(1)
        cases = dict(
            still=[[(.95, hand())]] * 40, tremble=[[(.95, hand(x=.5 + rnd.normal(0, .006)))] for _ in range(60)], passing=[[(.95, hand(x=.1 + i * .02))] for i in range(40)],
            one_swing=[[(.95, hand(x=.5 + .12 * np.sin(np.pi * min(i / 8, 2))))] for i in range(40)], slow=wave(80, period=40), unsure=wave(score=.52), far=wave(size=.03, amp=.04),
            fist=wave(kind='fist'), pointing=wave(kind='two'), upside_down=wave(lean=np.pi), two_people=[[(.95, hand(x=.3)), (.95, hand(x=.7))]] * 40,
            reaching=[[(.95, hand(x=.5 + .12 * np.sin(2 * np.pi * i / 8), y=.3 + i * .03))] for i in range(20)], nothing=[[]] * 40)
        for name, f in cases.items():
            e = [x for x in run(f, Gestures('thumb_down')) if x]
            self.assertEqual(e, [], name)

    def test_random_hand_movement_rarely_triggers(self):
        rnd, hits = np.random.default_rng(3), 0
        for _ in range(200):                                      # two hundred ten-second clips of ordinary gesturing
            x, y, f = .5, .6, []
            for i in range(120):
                x, y = np.clip(x + rnd.normal(0, .018), .2, .8), np.clip(y + rnd.normal(0, .018), .3, .9)
                f.append([(.95, hand(rnd.choice(['open', 'two', 'fist'], p=[.8, .12, .08]), x, y))])
            hits += 'wave' in run(f)
        self.assertLessEqual(hits, 1)

    def test_cooldown(self):
        g = Gestures()
        self.assertEqual(run(wave(45), g), ['wave'])
        self.assertEqual(run(wave(12), g, t0=45 / 12), [])      # still within four seconds
        self.assertEqual(run(wave(30), g, t0=12.)[:1], ['wave'])

    def test_one_lost_frame_is_forgiven(self):
        f = wave()
        f[7] = []
        self.assertEqual(run(f)[:1], ['wave'])


class Dismissing(unittest.TestCase):
    def test_hold(self):
        for k in ('fist', 'thumb_down', 'open'):
            self.assertEqual(run([[(.95, hand(k))]] * 30, Gestures(k)), ['dismiss'], k)

    def test_needs_a_full_second_held_still(self):
        self.assertEqual(run([[(.95, hand('fist'))]] * 9), [])
        self.assertEqual(run([[(.95, hand('fist', x=.2 + i * .03))] for i in range(20)]), [])

    def test_only_the_chosen_one(self):
        self.assertEqual(run([[(.95, hand('fist'))]] * 30, Gestures('thumb_down')), [])


class Here(unittest.TestCase):
    def test_presence_has_patience(self):
        p = Presence()
        ev = [(i, e) for i, e in ((i, p.feed(i * .5, f)) for i, f in enumerate([1] * 10 + [0] * 20 + [1] * 4 + [0] * 60 + [1] * 10)) if e]
        self.assertEqual([e for _, e in ev], ['away', 'back'])


class Privacy(unittest.TestCase):
    def test_pictures_leave_the_worker_only_for_the_test_page(self):
        src = open(os.path.join(HERE, 'camera.py'), encoding='utf8').read()
        self.assertEqual(src.count('imencode'), 1)
        self.assertIn("if opt.get('preview')", src[:src.index('imencode')].rsplit('\n', 2)[-2])

    def test_the_worker_cannot_store_or_send(self):
        """reads the source: no file writing, recording, networking or face analysis can be in it"""
        src = open(os.path.join(HERE, 'camera.py'), encoding='utf8').read() + open(os.path.join(HERE, 'gestures.py'), encoding='utf8').read()
        code = ast.unparse(ast.parse(src))
        for word in ('imwrite', 'VideoWriter', 'socket', 'urllib', 'requests', 'http', 'FaceLandmarker', 'blendshape', 'tofile', 'savez', "'w'", "'wb'"):
            self.assertNotIn(word, code.split('def main', 1)[1] if word in ('http',) else code.replace('resize', ''), word)


if __name__ == '__main__':
    unittest.main()
