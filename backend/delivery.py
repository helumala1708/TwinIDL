"""How a feeling sounds. Kokoro has no emotion input. What it has is a style vector of two halves: the first is the voice itself, the second steers the prosody
(pitch movement, pace, stress). Only the second half is moved here, towards voices of the same gender or away from the average, so the speaker stays the speaker.
Loudness and brightness follow, gently. Everything scales with the intensity, and an unknown feeling is the plain voice."""
import numpy as np

RATE = 24000
# push: how far the prosody goes towards the named kind of voice; far: away from (or towards, below 0) the average; row: the table row (shorter sentences are livelier)
# rate: pace; gain: loudness in dB; tilt: brightness in dB at high frequencies; gap: silence added after a piece, seconds
FEEL = dict(
    happy=dict(kind='lively', push=.5, rate=.04, gain=1.2, tilt=1.5), excited=dict(kind='lively', push=.8, row=-8, rate=.09, gain=2.6, tilt=3.), playful=dict(kind='lively', push=.65, far=.5, rate=.02, gain=.8, tilt=1.),
    sad=dict(kind='quiet', push=.75, row=40, rate=-.1, gain=-4., tilt=-5., gap=.12), caring=dict(kind='quiet', push=.5, row=16, rate=-.06, gain=-2.4, tilt=-3.), calm=dict(kind='quiet', push=.35, row=10, rate=-.06, gain=-1.2, tilt=-1.5),
    surprised=dict(kind='lively', push=.45, far=1., row=-12, rate=.05, gain=2.2, tilt=2.5), disagree=dict(kind='firm', push=.6, row=-4, rate=0., gain=2.4, tilt=1.8), annoyed=dict(kind='firm', push=.85, row=14, rate=-.05, gain=1.6, tilt=-.5), thinking=dict(kind='quiet', push=.25, rate=-.07, gain=-1., tilt=-1.))
STYLE = dict(warm=dict(gain=-.8, tilt=-1.2, rate=-.02), gentle=dict(gain=-1.6, tilt=-2., rate=-.04), hushed=dict(gain=-4., tilt=-4., rate=-.04), playful=dict(kind='lively', push=.3, gain=.5), lively=dict(kind='lively', push=.25, rate=.04, gain=.8), firm=dict(kind='firm', push=.3, gain=1., rate=-.01), firm_playful=dict(kind='firm', push=.3, gain=.8, rate=.02))
WHO = dict(f=dict(lively=('af_sarah', 'af_bella'), quiet=('bf_emma', 'af_heart'), firm=('af_bella', 'bf_emma')), m=dict(lively=('bm_fable', 'am_fenrir'), quiet=('bm_fable', 'am_michael'), firm=('am_puck', 'bm_fable')))


def parse(emo):
    """"happy", "surprised/playful/0.6" -> (feeling, style, intensity), or None"""
    p = str(emo or '').split('/')
    if p[0] not in FEEL:
        return None
    try:
        k = float(p[2]) if len(p) > 2 else .7
    except ValueError:
        k = .7
    return p[0], p[1] if len(p) > 1 and p[1] in STYLE else '', min(1., max(.15, k)) if k == k else .7


def plan(emo):
    e = parse(emo)
    if not e:
        return None
    f, s = FEEL[e[0]], STYLE.get(e[1], {})
    k = e[2] / .7
    p = {n: (f.get(n, 0) * min(k, 1.3) + s.get(n, 0)) for n in ('rate', 'gain', 'tilt', 'gap', 'far', 'row')}
    p['mix'] = [(f['kind'], min(.95, f['push'] * k))] + ([(s['kind'], s['push'])] if 'kind' in s and s['kind'] != f['kind'] else [])
    return p


def bend(style, n, voice, load, p):
    """the style row for n tokens, with only its prosody half moved"""
    row = int(np.clip(n + p['row'], 0, len(style) - 1))
    v = style[row].copy()
    g = voice[1]
    if row != n:
        v[:, :128] = style[n][:, :128]
    for kind, w in p['mix']:
        d = next(x for x in (WHO[g][kind][::-1] if p['far'] and g == 'm' else WHO[g][kind]) if x != voice)
        v[:, 128:] = v[:, 128:] * (1 - w * .8) + load(d)[row][:, 128:] * (w * .8)
    if p['far'] and g == 'f':      # for the low voices the average lies above them, and leaving it would only deepen them
        mean = np.mean([load(x)[row][:, 128:] for x in {y for k in WHO[g].values() for y in k} | {voice}], 0)
        v[:, 128:] = mean + (1 + .5 * p['far']) * (v[:, 128:] - mean)
    return v


def finish(a, p):
    """brightness, loudness (never clipped) and the pause after it"""
    if not len(a):
        return a
    if abs(p['tilt']) > .1:
        S = np.fft.rfft(a)
        f = np.fft.rfftfreq(len(a), 1 / RATE)
        S *= 10 ** (p['tilt'] * np.clip(np.log2(np.maximum(f, 1) / 700) / 3, 0, 1) / 20)
        a = np.fft.irfft(S, len(a)).astype(np.float32)
    a = a * 10 ** (p['gain'] / 20)
    top = np.abs(a).max()
    if top > .95:
        a = a * (.95 / top)
    return np.r_[a, np.zeros(int(p['gap'] * RATE), np.float32)].astype(np.float32)
