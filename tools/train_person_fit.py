"""Calibrate backend/person_fit.py. Learns on 'train', chooses every setting on 'validation'.
  python train_person_fit.py          -> fit and save
  python train_person_fit.py heldout  -> final, one-time report on people never used for either"""
import hashlib
import json
import os
import sys

import cv2
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path[:0] = [f'{ROOT}/backend', HERE]
import mpfb  # noqa: E402
from appearance import observe  # noqa: E402
from person_fit import GAIN, Engine, align, colour_features, hair_vector, shape_features  # noqa: E402
from photo_analysis import detect_steady, frontalize, measure  # noqa: E402

POP = mpfb.POP
E = Engine(mpfb.BASE)
N = E.lm


def _obs(a):
    f, m, t = a
    im = cv2.imread(f)
    d = detect_steady(im)
    return None if d is None else dict(meta=m, det=d, shape=im.shape, truth=t, obs=observe(im, d['xyz']))


def load(split):
    import pickle
    from concurrent.futures import ProcessPoolExecutor
    cache = f'{POP}/{split}/obs.pkl'
    if os.path.exists(cache):
        return pickle.load(open(cache, 'rb'))
    T = np.load(f'{POP}/{split}/truth.npz')['lm']
    with ProcessPoolExecutor(2) as ex:      # two workers: what an 8 GB machine can spare
        out = [o for o in ex.map(_obs, [(f'{POP}/{split}/{m["i"]:03d}.png', m, T[m['i']]) for m in json.load(open(f'{POP}/{split}/meta.json'))], chunksize=8) if o]
    pickle.dump(out, open(cache, 'wb'))
    return out


REF = align(np.load(f'{POP}/reference/truth.npz')['lm'][0], N)


def rel(t):   # truth relative to the average human (so the shared stylisation is never fitted away), placement and size removed
    return align(t, N) - REF


def measures(D):
    return {k: np.array([measure(N + d)[k] for d in D]) for k in E.neutral}


def main():
    STY = mpfb.STYLES or ['short-straight', 'shoulder-straight', 'long-straight', 'short-wavy', 'shoulder-wavy', 'long-wavy', 'short-curly', 'long-curly', 'coily', 'ponytail', 'bun', 'shoulder-bangs']
    if 'heldout' not in sys.argv:
        ref = frontalize((r := load('reference')[0])['det'], r['shape'], 40.)[:468]
        ref = ref - ref.mean(0)
        tr, va = load('train'), load('validation')
        tr = [t for t in tr if t['meta']['i'] > 0]
        va = [t for t in va if t['meta']['i'] > 0]
        print('detected: train %d, validation %d' % (len(tr), len(va)))
        fx = lambda S: np.array([shape_features(s['det'], s['shape'], 40., ref) for s in S])  # noqa: E731
        fy = lambda S: np.array([rel(s['truth']).ravel() for s in S])  # noqa: E731
        Xt, Yt, Xv, Yv = fx(tr), fy(tr), fx(va), fy(va)
        xm, ym = Xt.mean(0), Yt.mean(0)
        wts = np.r_[np.ones(468 * 3), np.full(Xt.shape[1] - 468 * 3, .08)]        # put pose and expression on the scale of the points
        U, S, V = np.linalg.svd((Xt - xm) * wts, full_matrices=False)  # observed components
        _, Sy, Vy = np.linalg.svd(Yt - ym, full_matrices=False)
        # points are metres-scale after alignment; bring them to comparable units
        best = None
        for kx in (15, 22, 30, 45, 60, 80):
            for ky in (15, 25, 40):
                for al in (.1, .5, 2, 8, 25, 70):
                    pc = V[:kx] * wts
                    sd = ((Xt - xm) @ pc.T).std(0)
                    z = np.c_[(Xt - xm) @ pc.T / sd, np.ones(len(Xt))]
                    W = np.linalg.solve(z.T @ z + al * np.eye(kx + 1), z.T @ ((Yt - ym) @ Vy[:ky].T))
                    p = np.c_[(Xv - xm) @ pc.T / sd, np.ones(len(Xv))] @ W @ Vy[:ky] + ym
                    e = np.sqrt(((p - Yv) ** 2).mean())
                    if best is None or e < best[0]:
                        best = (e, kx, ky, al, pc, sd, W, p)
        e, kx, ky, al, pc, sd, W, p = best
        print('shape: kx %d ky %d ridge %g | validation rms %.2f mm (spread %.2f mm)' % (kx, ky, al, 1e3 * e, 1e3 * np.sqrt(((Yv - ym) ** 2).mean())))
        lm_sd = np.clip(np.sqrt(((p - Yv) ** 2).reshape(len(Yv), 468, 3).mean((0, 2))), .0006, None)
        ztr, zva = (np.clip((X_ - xm) @ pc.T / sd, -3.5, 3.5) for X_ in (Xt, Xv))
        rt = (Yt - ym) @ Vy[:ky].T - np.c_[ztr, np.ones(len(ztr))] @ W
        d2 = lambda a, b: ((a[:, None] - b[None]) ** 2).sum(2)  # noqa: E731
        Dtt, Dvt, kb = d2(ztr, ztr), d2(zva, ztr), None
        for ks in (4., 6., 9., 13.):
            for kl in (.3, 1, 3, 10):
                a_ = np.linalg.solve(np.exp(-Dtt / (2 * ks ** 2)) + kl * np.eye(len(ztr)), rt)
                p_ = p + np.exp(-Dvt / (2 * ks ** 2)) @ a_ @ Vy[:ky]
                e_ = np.sqrt(((p_ - Yv) ** 2).mean())
                if e_ < (kb[0] if kb else e * .995):
                    kb = (e_, ks, kl, a_, p_)
        extra = {}
        if kb:
            print('kernel part: width %g ridge %g | validation rms %.2f mm' % (kb[1], kb[2], 1e3 * kb[0]))
            e, p, extra = kb[0], kb[4], dict(k_z=ztr, k_s=kb[1], k_a=kb[3])
        model = dict(**extra, ref=ref, x_mean=xm, x_pc=pc, x_sd=sd, W=W, y_pc=Vy[:ky], y_mean=ym, lm_sd=lm_sd)
        mp_, mt_ = measures(p.reshape(-1, 468, 3)), measures(Yv.reshape(-1, 468, 3))
        info = dict(train=len(tr), validation=len(va), rmsMm=float(1e3 * e), spreadMm=float(1e3 * np.sqrt(((Yv - ym) ** 2).mean())), styles=STY, measures={})
        for k in E.neutral:
            info['measures'][k] = dict(r2=round(float(1 - ((mp_[k] - mt_[k]) ** 2).sum() / ((mt_[k] - mt_[k].mean()) ** 2).sum()), 3), sd=round(float((mp_[k] - mt_[k]).std()), 5))
        # colours
        tgt = dict(skin=lambda m: m['skin'], lips=lambda m: m['lips'], iris=lambda m: m['iris'], brow=lambda m: (np.array(m['hair']['color']) * .5), hair=lambda m: m['hair']['color'])
        info['colourSd'], info['colourR2'] = {}, {}
        for k, f in tgt.items():
            A, B = (np.array([colour_features(s['obs'])[k] for s in S_]) for S_ in (tr, va))
            ya, yb = (np.log(np.array([f(s['meta']) for s in S_])) for S_ in (tr, va))
            b = min(((np.sqrt(((B @ (w := np.linalg.solve(A.T @ A + al_ * np.eye(A.shape[1]), A.T @ ya)) - yb) ** 2).mean()), al_, w) for al_ in (.01, .1, 1, 5, 20)), key=lambda t: t[0])
            model['col_' + k] = b[2]
            info['colourSd'][k] = float(b[0])
            info['colourR2'][k] = round(float(1 - ((B @ b[2] - yb) ** 2).sum() / ((yb - yb.mean(0)) ** 2).sum()), 3)
        # hairstyle: shrinkage LDA
        Fh, yh = np.array([s['obs']['hairFeatures'] for s in tr]), np.array([STY.index(s['meta']['hair']['style']) for s in tr])
        Fv, yv = np.array([s['obs']['hairFeatures'] for s in va]), np.array([STY.index(s['meta']['hair']['style']) for s in va])
        Gt, Gv = (np.array([s['obs']['hairGrid'] for s in S_]) for S_ in (tr, va))
        hb = None
        gm = Gt.mean(0)
        _, _, Vg = np.linalg.svd(Gt - gm, full_matrices=False)
        for kg in (20, 40, 70, 110):
            for sh in (.05, .1, .2, .35, .5, .7):
                mm = dict(h_mean=Fh.mean(0), h_sd=Fh.std(0) + 1e-6, g_mean=gm, g_pc=Vg[:kg], g_sd=((Gt - gm) @ Vg[:kg].T).std(0))
                Z, Zv = (np.array([hair_vector(mm, s['obs']) for s in S_]) for S_ in (tr, va))
                mu = np.array([Z[yh == c].mean(0) for c in range(12)])
                w = np.linalg.solve((1 - sh) * np.cov((Z - mu[yh]).T) + sh * np.eye(Z.shape[1]), mu.T)
                bb = -.5 * (mu.T * w).sum(0)
                sc = Zv @ w + bb
                for T_ in (.1, .15, .2, .3, .4, .5, .7, 1.):
                    q = sc * T_
                    lp = q - q.max(1, keepdims=True)
                    lp = lp - np.log(np.exp(lp).sum(1, keepdims=True))
                    nll = -lp[np.arange(len(yv)), yv].mean()
                    if hb is None or nll < hb[0]:
                        hb = (nll, kg, sh, T_, dict(mm, h_W=w, h_b=bb, h_T=T_), (sc.argmax(1) == yv).mean(), Z, Zv, np.exp(lp))
        print('hair: grid components %d shrink %g temperature %g | validation accuracy %.2f, mean stated confidence %.2f' % (hb[1], hb[2], hb[3], hb[5], hb[8].max(1).mean()))
        model.update(hb[4])
        info['hairAccuracyValidation'], info['hairAttr'] = round(float(hb[5]), 3), {}
        Z1, Zv1 = np.c_[hb[6], np.ones(len(hb[6]))], np.c_[hb[7], np.ones(len(hb[7]))]
        loose = lambda S_: np.array([s['meta']['hair']['style'] not in ('ponytail', 'bun', 'coily') for s in S_])  # noqa: E731
        ka, kb_ = loose(tr), loose(va)
        for k in ('part', 'volumeScale', 'lengthScale', 'highlightAmount'):
            ya, yb = (np.array([s['meta']['hair'][k] for s in S_]) for S_ in (tr, va))
            best_a = None
            for al_ in (5, 30, 100, 300, 1000):
                w = np.linalg.solve(Z1[ka].T @ Z1[ka] + al_ * np.eye(Z1.shape[1]), Z1[ka].T @ ya[ka])
                r_ = 1 - ((Zv1[kb_] @ w - yb[kb_]) ** 2).sum() / ((yb[kb_] - yb[kb_].mean()) ** 2).sum()
                if best_a is None or r_ > best_a[0]:
                    best_a = (r_, w)
            model['a_' + k], info['hairAttr'][k] = best_a[1], round(float(best_a[0]), 3)
        print('hair attributes r2:', info['hairAttr'])
        bh = (hb[5],)
        if any(s['meta'].get('beard') for s in tr):
            Ab, Av = (np.array([s['obs']['beard'] for s in S_]) for S_ in (tr, va))
            yb1, yb2 = (np.array([s['meta']['beard'] for s in S_]) for S_ in (tr, va))
            q2 = lambda A: np.c_[A, A[:, :7] ** 2, A[:, [6]] * A[:, [4]]]  # noqa: E731
            wb = np.linalg.solve(q2(Ab).T @ q2(Ab) + .02 * np.eye(16), q2(Ab).T @ yb1)
            model['col_beard'] = wb
            info['beardR2'] = round(float(1 - ((q2(Av) @ wb - yb2) ** 2).sum() / ((yb2 - yb2.mean()) ** 2).sum()), 3)
            print('beard r2', info['beardR2'])
        np.savez_compressed(f'{mpfb.ASSET}/fit-model.npz', **model)
        json.dump(info, open(f'{mpfb.ASSET}/fit-model.json', 'w'), indent=1)
        E.m, E.info = model, info
        # solver settings, also on validation: closeness of the finished avatar to the true face
        res = []
        for pr in (1,):
            for rl in (.005, .02, .05, .25):
                E.prior, E.res_lam = pr, rl
                g = np.array([E.solve(E.predict_shape(x))[2] for x in Xv])
                res.append((np.sqrt(((np.array([align(N + q, N) - (N - N.mean(0)) for q in g]) - Yv.reshape(-1, 468, 3)) ** 2).mean()), pr, rl))
        b = min(res)
        print('solver: prior %g residual %g | avatar rms %.2f mm (best %.2f, worst %.2f)' % (b[1], b[2], 1e3 * b[0], 1e3 * b[0], 1e3 * max(res)[0]))
        src = open(f'{ROOT}/backend/person_fit.py').read()
        import re
        open(f'{ROOT}/backend/person_fit.py', 'w', newline='\n').write(re.sub(r'    prior, res_lam = .*', f'    prior, res_lam = {b[1]}, {b[2]}', src))
        P_ = np.array([E.predict_shape(x) for x in Xv]).reshape(len(Xv), -1)
        Tc, Pc = Yv - Yv.mean(0), P_ - P_.mean(0)
        print('strength of predicted differences on validation: %.2f -> gain for full strength %.2f' % ((Pc * Tc).sum() / (Tc * Tc).sum(), np.sqrt((Tc ** 2).sum() / (Pc ** 2).sum())))
        print('measures r2:', {k: v['r2'] for k, v in info['measures'].items()})
        print('colour r2:', info['colourR2'], '| hairstyle accuracy %.2f (chance 0.08)' % bh[0])
    else:
        S_ = [s for s in load('heldout') if s['meta']['i'] > 0]
        D, G, T = [], [], []
        hit = hit2 = 0
        conf = []
        cr = {k: [] for k in ('skin', 'lips', 'iris', 'brow', 'hair')}
        for s in S_:
            x = shape_features(s['det'], s['shape'], 40., E.m['ref'])
            D.append(E.predict_shape(x))
            G.append(E.solve(D[-1], GAIN)[2])
            T.append(rel(s['truth']))
            h = E.hair(s['obs'])
            conf.append((h['confidence'], h.get('style') == s['meta']['hair']['style'], h['visible']))
            hit += h.get('style') == s['meta']['hair']['style']
            hit2 += s['meta']['hair']['style'] in [h.get('style')] + [a['style'] for a in h.get('alternatives', [])[:1]]
            cf = colour_features(s['obs'])
            for k, f in dict(skin=s['meta']['skin'], lips=s['meta']['lips'], iris=s['meta']['iris'], brow=np.array(s['meta']['hair']['color']) * .5, hair=s['meta']['hair']['color']).items():
                cr[k].append((cf[k] @ E.m['col_' + k], np.log(f)))
        G = np.array([align(N + g, N) - (N - N.mean(0)) for g in G])
        D, T = np.array(D), np.array(T)
        mg, mt = measures(G), measures(T)
        r2 = {k: round(float(1 - ((mg[k] - mt[k]) ** 2).sum() / ((mt[k] - mt[k].mean()) ** 2).sum()), 2) for k in mg}
        cor = {k: round(float(np.corrcoef(mg[k], mt[k])[0, 1]), 2) for k in mg}
        q = lambda M: (M - M.mean(0)).reshape(len(M), -1)  # noqa: E731
        a, t = q(G), q(T)
        C = (a @ t.T) / np.outer(np.linalg.norm(a, axis=1), np.linalg.norm(t, axis=1))
        rank = (C > np.diag(C)[:, None]).sum(1)
        rep = dict(people=len(S_), hairStatedConfidence=float(np.mean([c[0] for c in conf])), hairNotSeen=int(sum(not c[2] for c in conf)), hairWrongAbove80=int(sum(c[0] >= .8 and not c[1] for c in conf)), hairAbove80=int(sum(c[0] >= .8 for c in conf)), pointErrorMm=float(1e3 * np.sqrt(((G - T) ** 2).sum(2)).mean()), averageFacePointErrorMm=float(1e3 * np.sqrt(((T - E.m['y_mean'].reshape(-1, 3)) ** 2).sum(2)).mean()), rmsMm=float(1e3 * np.sqrt(((G - T) ** 2).mean())), spreadMm=float(1e3 * np.sqrt(((T - T.mean(0)) ** 2).mean())), top1=float((rank == 0).mean()), top3=float((rank < 3).mean()), chance=1 / len(S_),
                   strength=float((a * t).sum() / (t * t).sum()), measureR2=r2, measureCorrelation=cor, hairTop1=hit / len(S_), hairTop2=hit2 / len(S_),
                   colourR2={k: round(float(1 - sum(((p - y) ** 2).sum() for p, y in v) / ((np.array([y for _, y in v]) - np.mean([y for _, y in v], 0)) ** 2).sum()), 2) for k, v in cr.items()},
                   model=hashlib.sha256(open(f'{mpfb.ASSET}/fit-model.npz', 'rb').read()).hexdigest()[:16])
        json.dump(rep, open(f'{ROOT}/phase2-output/heldout_report.json', 'w'), indent=1)
        print(json.dumps(rep, indent=1))


if __name__ == '__main__':
    main()
