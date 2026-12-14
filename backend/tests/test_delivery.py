"""The feeling in the voice: what it may change, and that it is really there in the sound."""
import os
import sys
import unittest

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
import delivery  # noqa: E402
from backend.server import companion  # noqa: E402
from backend.tests.test_voice import f0  # noqa: E402

DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), 'models', 'kokoro')


class Plan(unittest.TestCase):
    def test_unknown_is_plain(self):
        for x in ('', None, 'neutral', 'evil', 'happy2', '{}', 'nan', 'HAPPY'):
            self.assertIsNone(delivery.plan(x))

    def test_strength_is_bounded(self):
        for x, k in (('happy//9', 1.), ('happy//0', .15), ('happy//nan', .7), ('happy//x', .7), ('sad/hushed/0.50', .5)):
            self.assertEqual(delivery.parse(x)[2], k)
        self.assertEqual(delivery.parse('happy/shout/0.5')[1], '')

    def test_only_the_prosody_half_moves(self):
        st = {v: np.random.default_rng(i).normal(size=(510, 1, 256)).astype(np.float32) for i, v in enumerate(('af_heart', 'af_sarah', 'af_bella', 'bf_emma', 'am_michael', 'am_fenrir', 'am_puck', 'bm_fable'))}
        for voice in ('af_heart', 'am_michael', 'af_sarah', 'bm_fable'):
            for f in delivery.FEEL:
                used = []
                v = delivery.bend(st[voice], 30, voice, lambda n: (used.append(n), st[n])[1], delivery.plan(f + '//1'))
                self.assertTrue((v[:, :128] == st[voice][30][:, :128]).all(), f)
                self.assertFalse((v[:, 128:] == st[voice][30][:, 128:]).all(), f)
                self.assertTrue(all(n[1] == voice[1] for n in used), (voice, f, used))      # never borrowed from the other gender

    def test_never_clips(self):
        a = np.sin(np.arange(24000) / 20).astype(np.float32)
        for f in delivery.FEEL:
            self.assertLessEqual(np.abs(delivery.finish(a, delivery.plan(f + '/lively/1'))).max(), .951)


class Metadata(unittest.TestCase):
    def read(self, raw, said='I think cats are liquid.'):
        got = []
        r = companion.Reader(said, lambda s, e, **k: got.append((s, e, k)))
        for c in raw:
            r.put(c)
        r.end()
        return got

    def test_manner_and_strength(self):
        self.assertEqual(self.read('[surprised, playful, 0.6] Wait, you seriously did that?'), [('Wait, you seriously did that?', 'surprised', dict(style='playful', intensity=.6))])

    def test_one_word_still_works(self):
        self.assertEqual(self.read('[happy] Good for you.'), [('Good for you.', 'happy', {})])

    def test_unknown_is_dropped_and_never_spoken(self):
        for raw in ('[furious, deadly, 7] Hm, fine then.', '[happy, rm -rf, 0.5] Hm, fine then.', '[disagree firm_playful 0.5] Hm, fine then.', '[explode] Hm, fine then.'):
            for s, e, k in self.read(raw):
                self.assertEqual(s, 'Hm, fine then.')
                self.assertIn(e, companion.MOODS.values())
                self.assertIn(k.get('style') or '', ('',) + companion.STYLES)
                self.assertLessEqual(k.get('intensity') or 0, 1)

    def test_nobody_hurting_is_teased_or_argued_with(self):
        for raw in ('[playful, lively, 1] Oh well.', '[disagree, firm, 1] Oh well.', '[annoyed, firm, 1] Oh well.'):
            for s, e, k in self.read(raw, 'My grandmother died yesterday.'):
                self.assertEqual(e, 'caring')
                self.assertEqual(k.get('style') or '', '')


@unittest.skipUnless(os.path.isfile(os.path.join(DIR, 'model_quantized.onnx')), 'run tools/get_voices.sh first')
class Sound(unittest.TestCase):
    def test_the_feelings_are_in_the_sound_and_the_speaker_stays(self):
        import voice
        v = voice.Voice()
        for who, lo, hi in (('af_heart', 150, 260), ('am_michael', 80, 150)):
            rms = lambda a: 20 * np.log10(np.sqrt((a[np.abs(a) > .01] ** 2).mean()))  # noqa: E731
            a = {f: v.say("I can't believe you did that.", who, 1., .14, None, f and f + '//0.80') for f in ('', 'excited', 'sad', 'caring', 'disagree')}
            for f, x in a.items():
                self.assertTrue(lo < f0(x) < hi, (who, f, f0(x)))
            self.assertGreater(rms(a['excited']) - rms(a['sad']), 5, who)
            self.assertGreater(len(a['sad']) / len(a['excited']), 1.2, who)
            self.assertGreater(rms(a['disagree']) - rms(a['caring']), 3, who)
            self.assertTrue((v.say('Hello.', who) == v.say('Hello.', who, 1., .14, None, 'neutral')).all())
