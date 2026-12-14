"""Gestures from hand landmarks over time. Pure and camera-free, so every rule can be tested. Deliberately hard to trigger by accident."""
import numpy as np

TIPS, PIPS = (8, 12, 16, 20), (6, 10, 14, 18)
MIN_SCORE, COOLDOWN, HOLD = .58, 4.0, 1.0      # the score is the detector's left-or-right certainty; its own 0.6 thresholds decide whether there is a hand at all


def shape(p):
    """p: 21 x 2 landmarks in image widths -> open, fist, thumb_down, thumb_up or other"""
    p = np.asarray(p, float)[:, :2]
    wrist, size = p[0], np.linalg.norm(p[9] - p[0]) + 1e-6
    out = [np.linalg.norm(p[t] - wrist) > np.linalg.norm(p[k] - wrist) * 1.12 for t, k in zip(TIPS, PIPS)]
    thumb = np.linalg.norm(p[4] - p[9]) / size
    if sum(out) == 4 and thumb > .45:
        return 'open'
    if not any(out):
        d = (p[4] - p[2]) / size
        if abs(d[1]) > .55 and abs(d[1]) > 1.6 * abs(d[0]):
            return 'thumb_down' if d[1] > 0 else 'thumb_up'
        return 'fist'
    return 'other'


class Gestures:
    """feed(t, hands) with hands = [(score, 21x2 landmarks)] -> 'wave', 'dismiss' or None"""

    def __init__(self, dismiss='fist'):
        self.dismiss, self.last, self.reset_ = dismiss, -1e9, None
        self.track, self.hold = [], None

    def clear(self):
        self.track, self.hold = [], None

    def feed(self, t, hands):
        good = [(s, np.asarray(p, float)) for s, p in hands if s >= MIN_SCORE]
        if len(good) != 1:                     # no hand, or two people's hands: start again rather than guess
            if not good and self.track and t - self.track[-1][0] < .25:
                return None                    # one missed frame is forgiven
            self.clear()
            return None
        p = good[0][1]
        size = float(np.linalg.norm(p[9, :2] - p[0, :2]))
        if size < .045:                        # far away: probably not addressed to us
            self.clear()
            return None
        s = shape(p)
        if t - self.last < COOLDOWN:
            self.clear()
            return None
        # wave: an open hand going left and right at least three times within two seconds, held upright
        up = s == 'open' and p[12, 1] < p[0, 1]
        self.track.append((t, float(p[[0, 5, 9, 13, 17], 0].mean() + .6 * (p[12, 0] - p[0, 0])), float(p[0, 1]), size, up))
        self.track = [x for x in self.track if t - x[0] <= 2.0]
        if up and self._waving():
            self.last = t
            self.clear()
            return 'wave'
        # dismissal: the chosen sign, held still for a second
        if s == self.dismiss:
            c = p[:, :2].mean(0)
            if self.hold is None or np.linalg.norm(c - self.hold[1]) > .6 * size:
                self.hold = (t, c)
            elif t - self.hold[0] >= HOLD:
                self.last = t
                self.clear()
                return 'dismiss'
        else:
            self.hold = None
        return None

    def _waving(self):
        """an open hand for nearly the whole time, swinging clearly sideways, at an even pace"""
        T = np.array([a[0] for a in self.track])
        x = np.array([a[1] for a in self.track])
        size = np.median([a[3] for a in self.track])
        if len(x) < 10 or T[-1] - T[0] < .8 or np.mean([a[4] for a in self.track]) < .9 or np.ptp([a[2] for a in self.track]) > .9 * size:
            return False
        turns, ref, way = [], 0, 0
        for i in range(1, len(x)):
            v, r = x[i], x[ref]
            if way == 0:
                if abs(v - r) >= .5 * size:
                    way, ref = (1 if v > r else -1), i
            elif (v - r) * way > 0:
                ref = i
            elif abs(v - r) >= .5 * size:      # a real reversal, not a tremble
                turns.append((T[ref], r))
                way, ref = -way, i
        if len(turns) < 3:
            return False
        gaps, ends = np.diff([a for a, _ in turns]), np.array([b for _, b in turns])
        left, right = ends[::2], ends[1::2]
        even = np.ptp(left) < .6 * size and np.ptp(right) < .6 * size      # swings return to about the same places
        return bool(even and gaps.min() > .1 and gaps.max() < .75 and gaps.max() < 2.6 * gaps.min())


class Presence:
    """someone is there, with patience in both directions so it never flickers"""

    def __init__(self, arrive=1.5, leave=20.0):
        self.here, self.since, self.arrive, self.leave = None, None, arrive, leave

    def feed(self, t, face):
        want = bool(face)
        if self.here is None:
            self.here, self.since = want, None
            return None
        if want == self.here:
            self.since = None
            return None
        self.since = self.since or t
        if t - self.since >= (self.arrive if want else self.leave):
            self.here, self.since = want, None
            return 'back' if want else 'away'
        return None
