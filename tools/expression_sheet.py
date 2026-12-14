"""Every expression of the neutral face, rendered."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import look

BL = lambda w: {'X_BlinkLeft': w, 'X_BlinkRight': w, 'X_BlinkLeftMid': 4 * w * (1 - w), 'X_BlinkRightMid': 4 * w * (1 - w)}  # noqa: E731
SM = {'X_SmileGentle': 1, 'X_LidSmileLeft': .6, 'X_LidSmileRight': .6}
EX = [('neutral', {}), ('smile', SM), ('smile half', {k: v / 2 for k, v in SM.items()}), ('big smile', {**SM, 'X_JawOpen': .25, 'X_UpperLipRaise': .3}), ('jaw half', {'X_JawOpen': .5}), ('jaw', {'X_JawOpen': 1}),
      ('blink 25', BL(.25)), ('blink 50', BL(.5)), ('blink 75', BL(.75)), ('blink', BL(1)), ('wink left', {'X_BlinkLeft': 1}), ('squint', {'X_SquintLeft': 1, 'X_SquintRight': 1}), ('wide', {'X_EyeWideLeft': 1, 'X_EyeWideRight': 1}),
      ('pucker', {'X_LipPucker': 1}), ('funnel', {'X_LipFunnel': 1}), ('mouth wide', {'X_MouthWide': 1}), ('press', {'X_LipPress': 1}), ('tuck', {'X_LowerLipTuck': 1}), ('upper lip', {'X_UpperLipRaise': 1}), ('lower lip', {'X_LowerLipDepress': 1}),
      ('brow up', {'X_BrowUpL': 1, 'X_BrowUpR': 1}), ('brow down', {'X_BrowDownL': 1, 'X_BrowDownR': 1}), ('brow inner', {'X_BrowInnerUp': 1}), ('look left', {'X_LookLeft': 1})]
J = [(n, [dict(op='expression', expression=e)], {}) for n, e in EX]
J += [(f'{n} 40', [dict(op='expression', expression=e)], dict(yaw=40)) for n, e in (('neutral', {}), ('smile', SM), ('jaw', {'X_JawOpen': 1}), ('blink', BL(1)))]
J += [('side', [dict(op='expression', expression={})], dict(yaw=88))]
look.run(J, 'expr_m' if os.environ.get('KP_BASE') == 'masculine' else 'expr22', 6, px=440, maxw=2000, head=[dict(op='person', on=True, weights={}), dict(op='distance', distance=.62), look.MAT, dict(op='hairStyle', hair=dict(style='crop' if os.environ.get('KP_BASE') == 'masculine' else 'bun'))])
