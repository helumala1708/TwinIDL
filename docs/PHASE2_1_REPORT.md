# Phase 2.1 report: generalized photo-to-avatar engine

Date: 2026-11-28. **All inputs are synthetic.** `test_photos/` did not exist, so no real photograph has been tested. Resemblance to real people is unknown.

## Final run, 2026-11-29 (supersedes earlier statements where they differ)

The checks stopped by low memory were rerun one at a time and all finished.

- **App test:** every check passed on the current code. Dancing with long curly hair: 60.4 FPS (was 31). Photo to avatar 3.6 s. Companion only: 277 MB. **Studio: 847 MB after analysis, 777 MB dancing**, higher than the 690 to 750 MB reported before. Home measured after each Studio visit: 742, 734, 771, 808, 798 MB; it passes the limit but a slow leak is not ruled out.
- **Smile: FAILS visually.** Mouth corners barely lift and some smiles look like a pucker. The 123/123 expression result tests eye coverage, teeth leaks, folds and whether the jaw opens. It never tested whether an expression can be recognised, so it is not evidence of good expressions.
- **Held-out pictures (10 people):** 6 of 10 hairstyles right. Wrong: 001 bun as ponytail (98% confidence), 005 ponytail as bun (96%), 007 long curly as shoulder straight (43%), 010 shoulder straight as shoulder wavy (61%). The confidence figure is unreliable. 001's grey hair came out brown-grey.
- **Faces:** colours and broad proportions follow the person, but several look heavy-jawed, with enlarged lips and the same wide eyes. Resemblance in these pictures is weak to moderate. Open mouths are boxy; closed lids show stray lines.
- **"Match" lines in the review reports** compare the avatar with the estimate, not with the person. They do not show the estimate was right.
- **Hair motion:** stays attached, but long hair splits into rope-like strands in front and its ends look like dreadlocks. Long hair has a doll-like outline.
- **Geometry:** lowest warp determinant 0.28 in this set (0.40 earlier). No folds.
- These 10 people have now been inspected. Any tuning based on what they show needs a fresh held-out set before new claims.
- **Checkpoint:** `checkpoints/phase2_1` saved read-only after the run. Individual milestone checkpoints were not made during the work.

## A. Diagnosis

| Defect | Cause | Evidence |
|---|---|---|
| Holes, jagged and broken curls | mesh topology and alpha textures: 149 disconnected card islands, texture 69% transparent, cut-out edges | mesh analysis; opaque render |
| Disappearing sections | dependence on back faces | front-only render removes them |
| Helmet crown | three stacked layers | layer ablations |
| Dark hairline and nape blocks | painted into the skin texture | texture inspection |
| Cap drawn twice | our Phase 2 runtime treated any blended material as an eye | code; fixed by explicit roles |
| Identity deformation | not the main cause | same defects at neutral |
| Collision | not the cause in the Studio: Phase 2 did not run it there | code |
| Yellow skin | baked orange albedo (linear 0.194 : 0.068 : 0.032) multiplied by a sample, under warm light | texture statistics |

## B. Neutral head or Kannamma-derived

A neutral base won. `assets/neutral/neutral_base.glb` (14.4 MB; master 37.4 MB) keeps the rig, 21 clips, expressions, eyes, garments. It drops her sculpt, skin paint, normal map and hair. The head is a plain average MPFB human. Only the eyes stay stylised, as shared art direction. Expressions were re-derived, mirrored to remove a lopsided smile, and limited in strength.

## C. Identity

53 controls (median R² 0.99, minimum 0.54), plus a small smooth residual per photograph. The fit is closed-form ridge regression from 478 points, pose and expression scores. **No neural network was trained.** Learned on 320 synthetic people, settings chosen on 60 others, reported once on 60 held-out.

| Held-out (60 people; varied pose, lens, light, expression, hair) | Result |
|---|---|
| Shape error, against the spread between people | 1.13 mm against 1.48 mm |
| Right person ranked first of 60 | 52% (chance 1.7%) |
| In the top three | 75% (chance 5%) |
| Strength of differences before the likeness gain | 0.49 of the true size (the app multiplies by 1.3) |

**Best** (correlation): mouth position .89, mouth width .88, chin length .86, face width .84, eye position .81, brow position .78. **Weak:** chin prominence .37, chin width .43, cheek fullness .50, nose projection .54, cheekbones .56, brow arch .58.

Held-out error is worse than validation (1.13 against 0.99 mm), so validation figures were optimistic. Roughly 42% of the shape variance is explained. Phase 2's "21 of 24" used far easier, exaggerated faces and is not comparable.

The held-out images were built by the same generator as training. They are unseen people, not an unseen kind of image.

## D. Materials

Independent skin, lips, brows, iris, lashes, hair, lipstick, blush and freckles. The skin texture holds masks, not colour, and the light rig is neutral. Held-out colour recovery (R², log colour): lips .95, skin .94, brows .94, hair .91, **iris .02**. Iris colour is not estimated for small faces; a default is used and reported.

## E. Hair

14 styles covering all 12 requested types. Solid tapered locks grown from each person's own scalp in 5 to 25 ms, with no alpha, independent of identity.

- Style recognised on held-out people: 67% first choice, 88% in the first two (chance 8%). The test hair came from the same generator, so expect worse on photographs.
- Grey hair on a grey background was not seen. It is reported as not seen, with a placeholder bun.
- Not estimated: part side, the back, exact density.

## F and G. Validation

| Check | Result |
|---|---|
| Expression geometry, 123 cases including 16 generated people (not whether expressions are recognisable) | 0 failures; at most 9 px of eye when closed (open about 3,800); no teeth leak; no folds |
| Hair roots | attached within 0.0001 mm |
| Hair stretch | at most 0.01% |
| Hair visible, 210 runs (3 people, 10 styles, 7 clips) | always |
| Guide centre line inside the skull | 0 mm for 5 of 10 styles; worst **5.9 mm** (short straight), 5.4 (short curly), 2.1, 2.1, 1.0 |
| Largest hair step in a frame | 90 to 127 mm, mostly at clip loops, where the character itself jumps. **Not separated from genuine jumps, so not a pass** |
| **Hands inside skirt** | **fails**: up to 16 finger points remain in some clips |
| Hair against garments while moving | capsules only; not measured |
| Hair time per frame | 2.5 to 10.8 ms |

Collision is configured in `assets/neutral/asset.json`; filename patterns are gone.

## App

Superseded by the final run above. Earlier test: passed, including independent hair and colour changes, regenerate, remove photograph and no renderer errors. Photo to avatar 5.6 s. Studio about 690 to 750 MB (Phase 2: 860). Companion only after Studio use: about 290 MB.

## Artistic judgement

Much better than Phase 2, and no longer Kannamma. Still visible: faces are somewhat plain and mannequin-like, light skin looks flat, lips are full on many faces, open-mouth corners are angular, long hair ends are thin, everyone shares garments and eye style.

## Not built

Asymmetry is measured and reported but not applied. Eyelid crease, lash length, freckle placement and make-up are manual or only reported. Body customization is untouched.

## Would neural training help?

Possibly, for real-photo robustness. It would need thousands of licensed or consented photographs (most public face datasets forbid commercial use), a small landmark or 3DMM regressor, a GPU for hours to days, and biometric consent handling. It is not recommended until real consented photographs show where the current method fails.

## Safety

`Kannama_agent`: 36,506 files identical before and after. Master hashes and the Phase 2 checkpoint (`checkpoints/phase2`, read-only) verified. `test_photos/` and `checkpoints/` are excluded from Git. New model: MediaPipe selfie multiclass segmenter (16 MB, local).
