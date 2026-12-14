"""Every natural voice is spoken for real and its audio is measured. The labels in voices.ts must agree with what is heard."""
import os
import re
import unittest

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DIR = os.path.join(ROOT, 'models', 'kokoro')
TEXT = ("Hello. It is lovely to see you today.", "Your meeting starts in five minutes.")


def f0(a, rate=24000):
    out, w = [], int(.04 * rate)
    for i in range(0, len(a) - w, w // 2):
        x = a[i:i + w] - a[i:i + w].mean()
        if np.sqrt((x * x).mean()) < .03:
            continue
        c = np.correlate(x, x, 'full')[w - 1:]
        lo, hi = rate // 400, rate // 65
        k = lo + int(c[lo:hi].argmax())
        if c[k] > .45 * c[0]:
            out.append(rate / k)
    return float(np.median(out)) if len(out) > 10 else 0.


@unittest.skipUnless(os.path.isfile(os.path.join(DIR, 'model_quantized.onnx')), 'run tools/get_voices.sh first')
class Audio(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from backend.voice import Voice
        cls.v = Voice()

    def test_every_label_matches_its_sound(self):
        src = open(os.path.join(ROOT, 'desktop', 'src', 'main', 'voices.ts'), encoding='utf8').read()
        labels = dict(re.findall(r"([ab][fm]_[a-z]+): \['\w+', '(\w+)'", src))
        self.assertGreaterEqual(len(labels), 10)
        self.assertEqual(sorted(labels), sorted(f[:-4] for f in os.listdir(os.path.join(DIR, 'voices'))))
        for k, g in labels.items():
            p = f0(np.concatenate([self.v.say(t, k) for t in TEXT]))
            with self.subTest(k, pitch=round(p)):
                self.assertTrue(165 < p < 300 if g == 'feminine' else 70 < p < 155, f'{k} {g} {p:.0f} Hz')

    def test_unknown_voice_is_an_error_not_another_voice(self):
        for bad in ('af_nobody', '../voices/af_heart', ''):
            with self.assertRaises(KeyError):
                self.v.say('Hello.', bad)

    def test_no_long_silence(self):
        for k in ('af_heart', 'am_michael'):
            for t in TEXT:
                a = np.abs(self.v.say(t, k))
                on = np.flatnonzero(a > .01)
                self.assertLess(on[0], .08 * 24000)
                self.assertLess(len(a) - on[-1], .25 * 24000)
                self.assertLess(np.diff(on).max(), .6 * 24000)

    def test_speed(self):
        a, b = (len(self.v.say(TEXT[1], 'af_heart', r)) for r in (.7, 1.4))
        self.assertGreater(a, 1.5 * b)


@unittest.skipUnless(os.path.isfile(os.path.join(DIR, 'us_gold.json')), 'run tools/get_voices.sh first')
class Words(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from backend.g2p import G2P
        cls.g = G2P(DIR)

    def test_numbers_and_times(self):
        from backend.g2p import normal
        for a, b in (('7:05 pm', 'seven oh five p m'), ('9:56 PM. You', 'nine fifty six p m. You'), ('6 p.m.', 'six p m'), ('2026', 'twenty twenty six'), ('1,250', 'one thousand two hundred fifty'), ('3rd', 'third'), ('20th', 'twentieth'), ('5%', 'five percent'), ('10:00', "ten o'clock"), ('2005', 'two thousand five')):
            self.assertEqual(normal(a), b)

    def test_the_product_name_is_spelled_out(self):
        from backend.g2p import normal
        self.assertEqual(normal('Welcome to TwinIDL.'), 'Welcome to Twin IDL.')
        self.assertEqual(self.g.word('IDL', '.'), ' '.join(self.g.get(c) for c in 'IDL'))      # "I D L", not "twindle"

    def test_weak_forms(self):
        self.assertEqual(self.g("I'm in the room."), 'ˌIm ɪn ðə ɹˈum.')
        self.assertIn('ði ', self.g('the apple'))

    def test_phoneme_table_matches_the_network(self):
        from backend.g2p import PH
        self.assertEqual(len(PH) + 4, np.load(os.path.join(DIR, 'g2p_en.npz'))['dec_emb'].shape[0])

    def test_unknown_names_are_spoken(self):
        for w in ('Zarvessa', 'Nila', 'Kannamma', 'Zzyx'):
            self.assertGreater(len(self.g(w)), 2)


class Saved(unittest.TestCase):
    def test_old_and_wrong_settings_become_safe(self):
        from backend.server.profile import clean_profile
        v = clean_profile(dict(companion=dict(voice=dict(voiceId='Microsoft David - English (United States)', rate=9, volume=-1, gender='x'))))['companion']['voice']
        self.assertEqual(v, dict(gender='auto', voiceId=None, rate=1.6, volume=0., enabled=True))
        v = dict(gender='masculine', voiceId='kokoro:am_puck', rate=1.2, volume=.5, enabled=True)
        self.assertEqual(clean_profile(dict(companion=dict(voice=v)))['companion']['voice'], v)


if __name__ == '__main__':
    unittest.main()
