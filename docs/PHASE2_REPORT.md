# Phase 2 report: feminine identity feasibility

Date: 2026-11-28. Verdict: **feasible, with limits.** Photographs change real geometry, expressions survive, and Kannamma is unchanged. All test faces are synthetic. **Resemblance to real people has not been tested and is not claimed.**

## A. Master

| | |
|---|---|
| Blender master | `assets/master/kannamma_master.blend`, SHA-256 `50ffca2ec18f645b...` |
| Immutable backup | `assets/master/backup/kannamma_master.IMMUTABLE.blend` (read-only, same hash) |
| Export | `assets/master/kannamma_master.glb`, SHA-256 `907538f125f114af...` |
| All hashes | `assets/master/SHA256SUMS` |

### H5 or H6?

- H6 exists (`head73h6`). **The H5 and H6 GLBs are byte-identical**, and no separate H6 Blender file was found. H6 is runtime code only (`hairSideGuard`, under-layer depth offset). The identity master is therefore the same either way.
- **No approval of H6 is recorded.** Comments call H5 "approved" and label H6 "REVIEW"; H6c is "parked, not approved".
- The original's own review data, summarised by `tools/compare_h5_h6.py`:

| | H5 | H6 |
|---|---|---|
| Hair flicker: walk side / walk 3-quarter / dance / wave / walk back (%) | 19.7 / 39.1 / 23.6 / 16.2 / 17.2 | 23.5 / 48.9 / 30.0 / 18.9 / 29.1 |
| Mean hair points inside shoulder / upper arm | 25.4 / 35.2 | 27.3 / 37.7 |
| Worst upper arm / shoulder | 186 / 104 | 105 / 121 |
| Mean hair points inside body: bend 45 / walk / dance / wave | 103 / 37 / 114 / 91 | 87 / 35 / 95 / 81 |

H6 removes the worst arm collision and slightly lowers body penetration, but **flicker is higher in all five clips**, which is what H6 was meant to fix. These are single captures at different animation phases, so they are indicative only. Both runtimes are snapshotted (`runtime-h5`, `runtime-h6`). Choosing one is deferred to Phase 3 and needs the user's eye. The Studio uses neither.

## B. Shape-key audit

`contracts/avatar/shape-key-audit.json`: 199 keys = Basis + 198, plus 37 `X_` keys.

| Identity | Unsupported (Kannamma's own sculpt) | Body proportions | Corrective | Helper |
|---|---|---|---|---|
| 70 | 74 | 38 | 14 | 2 |

The 37 `X_` keys are counted separately (31 distinct expressions, 2 correctives, 3 lip options, 1 duplicate). Categories are rule-based (name plus measured region) and have not been reviewed key by key. **No shape key was added to the master.** Controls use 37 targets already in it and 37 read from the installed MPFB library. The reader reproduces existing keys exactly.

## C. Identity controls

28 controls in eight groups. Identity is a smooth 3D warp rather than per-vertex deltas: `x + sum(w * f(x))`, fitted to the MPFB targets (R² 0.72 to 0.999; the weakest is nose bridge). One warp moves skin, lashes, brows, eyeballs, teeth, tongue and hairline together. Expressions are re-derived as `warp(base + E) - warp(base)`, so closed lids stay closed. The iris texture is re-mapped to stay round.

A first version added these controls to Kannamma directly. Statistics looked good, but every result looked like her relative. `base.human` was added: a warp that **releases her sculpt** towards ordinary anatomy (R² 0.97). It is off at neutral, 0.85 for generated avatars, and exposed as the Style slider.

Neutral is **bit-identical** to the approved export: hash `831c0d43` before, after and for the original arrays.

## D. Expressions

`tools/validate_expressions.py`: 124 cases (six people, human base, every control at both limits on both bases, harsh combinations) across blink, blink with smile and gaze, smile, jaw, speech shapes and several views. Eyeballs, teeth and tongue are painted a marker colour and counted.

| Check | Result |
|---|---|
| Eyes fully closed | 0 px visible for all six people on the final base; at most 6 px in any case (open eye: about 3,800 px) |
| Teeth or tongue through closed lips | pass, all cases |
| Folding | pass; the runtime guard scales back 5 extreme combinations (to 0.8 or 0.9) |
| Expression strength | 0.8 to 1.5 times the approved one for the six people |
| **Failures** | **1 of 124**: `eye.tilt` at minimum on the original Kannamma shape shows 89 px at 85% closed with sideways gaze |
| Negative control | adding expressions without re-deriving them fails 5 of 124 |

**Defect found in the approved master:** looking sideways with closed lids exposes up to 382 px of eyeball. Our runtime fades gaze out as lids close; the master is untouched.

**Not tested:** the 21 body clips, hair and cloth collision on modified faces (Phase 3).

## E and F. Photo analysis and fitting

`backend/photo_analysis.py`, `backend/fit.py`. MediaPipe, 478 landmarks, locally. Rotation and perspective are corrected. Uncertainty comes from repeated detection under eight image changes, alternative camera assumptions, pose and expression. Fitting is bounded regularised least squares and is deterministic. Each measurement is calibrated on 48 *separate* synthetic people, so features the detector cannot see barely move the avatar.

- 16 of 25 measurements are reliable (r² of at least 0.5 on the calibration people).
- Avatar proportion against true proportion, six held-out people (correlation): mouth width .99, eye width .99, face width .99, chin height .98, eye openness .95, nose width .95, lower face .94, mouth position .91, jaw .90, eye spacing .89.
- **Weak:** nose length, nose bridge, mouth corners, eye tilt, eye position, cheek fullness.
- **Never fitted:** nose projection and chin prominence. Depth is not trustworthy from one photo. They remain manual sliders.
- **Skin tone** assumes neutral light, and flags uneven light.
- Six people are few for a correlation, so read these as indicative.

## G. Avatar Studio

Upload, original preview, avatar side by side, front / three-quarter / side, drag to turn, 28 sliders with confidence, per-control reset, reset all, regenerate, remove photograph, expressions, style, skin toggle, approved Kannamma for comparison. The photograph goes to a short-lived process through a pipe and is not written to disk.

## H. Validation

Evaluation methods are defined in code. There is no "resemblance percentage".

| Test | Result | Chance |
|---|---|---|
| Closest person by proportions, 24 photos of 6 people (front, turned, tilted, close) | 21 of 24 | 1 in 6 |
| Pixel closed loop: photograph the rendered avatar, measure it, find its person | 6 of 6, permutation p = 0.0014 | 1 in 6 |
| Strength of differences | about 65% of the input's | |
| Same person, different photos, against different people (weight distance) | 0.61 against 1.72 | |

The worst same-person distance (1.02) exceeds the smallest different-person distance (0.85), so identities are separated on average, not always. The design was improved while looking at the six test people, which makes those results optimistic. Only real, unseen people settle it.

**Visible weaknesses:** a square jaw is softened; lips pout and look slightly lopsided at high human base; hair, hairline and eye style are still Kannamma's; everyone shares one hairstyle and make-up texture.

**Synthetic limits:** the test faces share the avatar's topology, skin texture and renderer. Real photographs add lighting, hair, glasses, make-up, lenses and expressions.

## I. Performance

| | |
|---|---|
| Photo to avatar | about 3.6 s |
| Baking an identity | about 0.45 s |
| Studio memory | about 860 MB private: **high for 8 GB**, reduced from 1,130 MB |
| After leaving the Studio | 540 to 840 MB, fluctuating but not growing over five visits |
| Companion only, after Studio use | about 310 MB (170 MB if the Studio was never opened) |

The GPU process keeps memory after the Studio closes. Reducing this is a Phase 3 requirement.

## Reproduce

```powershell
bash tools/rebuild_identity.sh          # about 5 minutes; needs phase2-output/master_keys.npz from tools/dump_master.py
.venv\Scripts\python tools\make_sheets.py
.venv\Scripts\python tools\closed_loop.py
.venv\Scripts\python tools\validate_expressions.py
.venv\Scripts\python tools\negative_control.py
cd desktop; npm run smoke
```

Review images: `phase2-output/compare.png`, `phase2-output/expressions.png`, `phase2-output/faces.png` (not committed).

## Licences added

MediaPipe and its landmark model (Apache 2.0), OpenCV (Apache 2.0), NumPy and SciPy (BSD), Pillow (MIT-CMU). MPFB targets are recorded by the original project as CC0.
