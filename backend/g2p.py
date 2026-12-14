"""English text to the phonemes Kokoro was trained on. Lexicon: misaki (Apache-2.0). Unknown words: the small g2p_en network (Apache-2.0), in numpy.
No network, no GPL code. Function words keep their weak forms: stressing every one of them is what makes synthetic speech sound robotic."""
import json
import os
import re

import numpy as np

WEAK = dict(a='ɐ', an='ɐn', am='ɐm', at='æt', of='ʌv', to='tə', **{'for': 'fɔɹ', 'and': 'ænd', 'as': 'æz', 'is': 'ɪz'}, i='ˌI', your='jʊɹ', you='ju', me='mi', my='mI', it='ɪt', that='ðæt', can='kæn', was='wʌz', are='ɑɹ', be='bi')
WEAK_GB = dict(WEAK, **{'for': 'fɔː', 'are': 'ɑː', 'of': 'ɒv', 'was': 'wɒz', 'your': 'jɔː'}, i='ˌI')
CONTR = {"i'm": 'ˌIm', "you're": 'jʊɹ', "i'll": 'ˌIl', "i've": 'ˌIv'}
ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split()
TENS = '_ _ twenty thirty forty fifty sixty seventy eighty ninety'.split()
ORD = dict(one='first', two='second', three='third', five='fifth', eight='eighth', nine='ninth', twelve='twelfth')
ARPA = dict(AA='ɑ', AE='æ', AH='ʌ', AO='ɔ', AW='W', AY='I', B='b', CH='ʧ', D='d', DH='ð', EH='ɛ', ER='ɜɹ', EY='A', F='f', G='ɡ', HH='h', IH='ɪ', IY='i', JH='ʤ', K='k', L='l', M='m', N='n', NG='ŋ', OW='O', OY='Y', P='p', R='ɹ', S='s', SH='ʃ', T='t', TH='θ', UH='ʊ', UW='u', V='v', W='w', Y='j', Z='z', ZH='ʒ')
PH = [f'{k}{s}' for k in sorted(ARPA) for s in (('', '0', '1', '2') if k == 'UW' else '012' if k[0] in 'AEIOU' else ('',))]      # the network's own table: 70 entries, UW also bare


def words(n):
    if n < 20:
        return ONES[n]
    if n < 100:
        return TENS[n // 10] + (' ' + ONES[n % 10] if n % 10 else '')
    if n < 1000:
        return ONES[n // 100] + ' hundred' + (' ' + words(n % 100) if n % 100 else '')
    for d, w in ((10 ** 9, 'billion'), (10 ** 6, 'million'), (1000, 'thousand')):
        if n >= d:
            return words(n // d) + f' {w}' + (' ' + words(n % d) if n % d else '')


def ordinal(n):
    h, _, t = words(n).rpartition(' ')
    t = ORD.get(t) or (t[:-1] + 'ieth' if t.endswith('y') else t + 'th')
    return f'{h} {t}'.strip()


def clock(m):
    h, mi, ap = int(m[1]), int(m[2] or 0), (m[3] or '').lower()
    return f"{words(h)}{'' if mi == 0 else (' oh ' if mi < 10 else ' ') + words(mi)}" + (f' {ap[0]} m' if ap else (" o'clock" if mi == 0 and 1 <= h <= 12 else ''))


def year(m):
    n = int(m[0])
    return f'two thousand {words(n % 100)}' if 2000 < n < 2010 else words(n) if n % 1000 == 0 else f'{words(n // 100)} ' + ('hundred' if n % 100 == 0 else ('oh ' if n % 100 < 10 else '') + words(n % 100))


def normal(t):
    t = t.replace('’', "'").replace('“', '"').replace('”', '"').replace('—', ', ').replace('–', ', ')
    t = re.sub(r'https?://\S+', 'a link', t)
    t = re.sub(r'\bTwinIDL\b', 'Twin IDL', t, flags=re.I)      # the product name: "twin I D L", not "twindle"
    t = re.sub(r'\b(\d{1,2}):(\d\d)\s*([ap])(?:\.m\.|m\b)', lambda m: clock(m), t, flags=re.I)
    t = re.sub(r'\b(\d{1,2})()\s*([ap])(?:\.m\.|m\b)', lambda m: clock(m), t, flags=re.I)
    t = re.sub(r'\b(\d{1,2}):(\d\d)()\b', lambda m: clock(m), t)
    t = re.sub(r'\b(\d+)(?:st|nd|rd|th)\b', lambda m: ordinal(int(m[1])) if len(m[1]) < 10 else m[1], t)
    t = re.sub(r'\b(19|20)\d\d\b', year, t)
    t = re.sub(r'(\d),(?=\d{3})', r'\1', t)
    t = re.sub(r'(\d+)\.(\d+)', lambda m: m[1] + ' point ' + ' '.join(m[2]), t)
    t = re.sub(r'\d+', lambda m: words(int(m[0])) if len(m[0]) < 12 else ' '.join(ONES[int(c)] for c in m[0]), t)
    for a, b in (('Mr.', 'mister'), ('Mrs.', 'missus'), ('Dr.', 'doctor'), ('&', ' and '), ('%', ' percent'), ('@', ' at '), ('+', ' plus ')):
        t = t.replace(a, b)
    return t


class G2P:
    def __init__(self, folder, british=False):
        self.gb, p = british, 'gb' if british else 'us'
        self.lex = {**json.load(open(os.path.join(folder, f'{p}_silver.json'), encoding='utf8')), **json.load(open(os.path.join(folder, f'{p}_gold.json'), encoding='utf8'))}
        self.net, self.path = None, os.path.join(folder, 'g2p_en.npz')

    def get(self, w):
        for k in (w, w.lower(), w.capitalize()):
            v = self.lex.get(k)
            if v:
                return v if isinstance(v, str) else v.get('DEFAULT')

    def word(self, w, nxt=''):
        low = w.lower()
        vowel = nxt[:1].lower() in 'aeiou' and bool(nxt)
        if low == 'the':
            return 'ði' if vowel else 'ðə'
        if low == 'to' and vowel:
            return 'tʊ'
        if low in CONTR:
            return CONTR[low]
        weak = (WEAK_GB if self.gb else WEAK).get(low)
        if weak and (len(w) > 1 or low in 'ai') and nxt:      # at the end of a phrase they keep their full form
            return weak
        if w.isupper() and 1 < len(w) <= 4 and not self.lex.get(w) and not self.lex.get(low):
            return ' '.join(self.get(c) or '' for c in w)
        p = self.get(w)
        if p:
            return p
        if "'" in low:
            p = self.get(low.replace("'", ''))
            if low.endswith("'s") and self.get(low[:-2]):
                return self.s(self.get(low[:-2]))
            if p:
                return p
        for end, f in (('ies', lambda b: (b + 'y', self.s)), ('es', lambda b: (b, self.s)), ('s', lambda b: (b, self.s)), ('ing', lambda b: (b, lambda x: x + 'ɪŋ')), ('ed', lambda b: (b, self.d))):
            if low.endswith(end) and len(low) > len(end) + 2:
                b, g = f(low[:-len(end)])
                for c in (b, b + 'e', b[:-1]):
                    if self.get(c):
                        return g(self.get(c))
        return self.guess(low)

    @staticmethod
    def s(p):
        return p + ('ᵻz' if p[-1] in 'szʃʒʧʤ' else 's' if p[-1] in 'ptkfθ' else 'z')

    @staticmethod
    def d(p):
        return p + ('ᵻd' if p[-1] in 'td' else 't' if p[-1] in 'pkfθsʃʧ' else 'd')

    def guess(self, w):
        """names and new words: the g2p_en encoder-decoder"""
        w = re.sub('[^a-z]', '', w)
        if not w:
            return ''
        n = self.net = self.net or dict(np.load(self.path))
        sig = lambda x: 1 / (1 + np.exp(-x))  # noqa: E731

        def cell(x, h, k):
            a, b = x @ n[f'{k}_w_ih'].T + n[f'{k}_b_ih'], h @ n[f'{k}_w_hh'].T + n[f'{k}_b_hh']
            r1, u1, n1 = np.split(a, 3)
            r2, u2, n2 = np.split(b, 3)
            r, u = sig(r1 + r2), sig(u1 + u2)
            return (1 - u) * np.tanh(n1 + r * n2) + u * h
        h = np.zeros(n['enc_w_hh'].shape[1], np.float32)
        for c in [ord(c) - 94 for c in w] + [2]:      # <pad> <unk> </s> a..z
            h = cell(n['enc_emb'][c], h, 'enc')
        out, y = [], 2
        for _ in range(20):
            h = cell(n['dec_emb'][y], h, 'dec')
            y = int((h @ n['fc_w'].T + n['fc_b']).argmax())
            if y == 3:
                break
            out.append(PH[y - 4] if y >= 4 else '')
        return ''.join(({'1': 'ˈ', '2': 'ˌ'}.get(x[-1], '') + ('ə' if x == 'AH0' else 'əɹ' if x == 'ER0' else ARPA[x.rstrip('012')])) for x in out if x)

    def __call__(self, text):
        toks = re.findall(r"[A-Za-z]+(?:'[A-Za-z]+)*|[.,!?;:…]", normal(text))
        out = ''
        for i, t in enumerate(toks):
            if t[0].isalpha():
                nx = toks[i + 1] if i + 1 < len(toks) and toks[i + 1][0].isalpha() else ''
                out += (' ' if out else '') + (self.word(t, nx) or '')
            else:
                out += t
        return out
