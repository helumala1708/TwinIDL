"""Writes one WAV per voice to voice-samples/, all saying the same thing, so they can be compared by ear."""
import os, sys, wave
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(R, 'backend'))
import numpy as np  # noqa: E402
from voice import RATE, Voice  # noqa: E402
T = ["Hi! I'm Kannamma, your personal AI companion.", "Let's create a world that's uniquely yours.", "Your meeting starts in five minutes. Shall I open the link?", "You did it! I'm so proud of you."]
v, d = Voice(), os.path.join(R, 'voice-samples'); os.makedirs(d, exist_ok=True)
for n, k in (('Heart', 'af_heart'), ('Bella', 'af_bella'), ('Sarah', 'af_sarah'), ('Emma', 'bf_emma'), ('Isabella', 'bf_isabella'), ('Michael', 'am_michael'), ('Fenrir', 'am_fenrir'), ('Puck', 'am_puck'), ('George', 'bm_george'), ('Fable', 'bm_fable')):
    a = np.concatenate([np.concatenate([v.say(t, k), np.zeros(RATE // 4, np.float32)]) for t in T])
    with wave.open(os.path.join(d, n + '.wav'), 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(RATE); w.writeframes((np.clip(a, -1, 1) * 32767).astype('<i2').tobytes())
    print(n, '%.1f s' % (len(a) / RATE), 'peak %.2f' % abs(a).max())
