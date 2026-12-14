# Phase 2.2 report: generalized character quality

Date: 2026-11-29. All inputs are synthetic; `test_photos/` is empty, so **resemblance to real people is still unknown**. Phase 2.2 has not been visually accepted; that is the user's decision.

## A. Why faces shared heavy jaws, big lips and wide eyes (tools/diag_stages.py)

| Suspect | Finding |
|---|---|
| Base anatomy | **Main cause.** Against the canonical MediaPipe face: upper lip 0.073 against 0.038 of face width, nose +16%, mouth +15%, eyes 45% more open. The detector saw the same thickness, so landmarks were not the cause. The neutral base added more: upper lip 0.093, eye width 0.259 |
| Training people | **Main cause.** Same heavy average, with odd, unnatural feature combinations |
| Stylisation | **Cause.** A smooth warp kept 85% of one character's eye shape for everyone |
| Fitting | Contributed: differences shrunk to half; lip and eye variation too small |
| Controls | Contributed: too coarse around eyes and lips |
| Expressions | Separate defect: re-derived from one character's sculpt |

Changes: exact average-human vertices; average calibrated once to female proportions (`tools/calibrate_base.py`; goals are rounded anthropometry plus some art choices, not one cited table); eyes enlarged 24% around each person's own eye; finer controls; new population (560 train, 80 validation); detection averaged over seven copies; kernel regression (closed form, no neural training); likeness gain 1.12 chosen on validation.

## Held-out (80 new people, secret random seed, model frozen first, hash b955d3d9badac2a3)

| | Phase 2.1 | Phase 2.2 |
|---|---|---|
| Right person first | 52% of 60 | 70% of 80 |
| Top three | 75% | 88% |
| Error per axis against spread | 1.13 / 1.48 mm | 1.09 / 1.61 mm |
| Variance explained | 42% | 54% |
| Strength of differences in the avatar | 0.49 before gain | 0.66 after gain |
| Hairstyle first / first two | 67 / 88% | 88 / 98% |
| Wrong at 80% stated confidence or more | not measured | 0 of 47 |
| Colour R2 | skin .94 lips .95 brow .94 hair .91 iris .02 | .97 .97 .89 .92 -.04 |

The two held-out sets differ, so the columns are not a strict like-for-like test. The evaluation images come from the same generator as training and from Phase 2.2's own hair, which favours Phase 2.2. A script error interrupted the first held-out report and the earlier-phase columns were blank; only reporting code was fixed and the model hash was unchanged. Weak: cheek width, chin width and depth, nose projection.

Resemblance (true face, not the estimate): mean point error 1.59 mm; an average face would be 2.46 mm.

## B, C. Expressions

Recognised by an independent detector (score rise of 0.25 or more) on 24 held-out people: smile 21, closed eyes 24, open mouth 24. Geometry: 125 cases, 0 px of eye when closed; 3 exceed the teeth limit by 1 to 2 px, only at slider extremes. One of 16 people needs the fold guard (smallest determinant 0.22).

Blink moves real lid-edge rings on the eyeball's own surface; lashes are new and ride the lid edge; smile, jaw and mouth shapes are anatomical units on the average head; skin shading now follows expressions.

## D. Hair

Cause of ropes: each lock was one 13 mm tube with its own random twist and a blunt end. Now each guide carries 5 to 9 fine tapered ribbons expanded on the GPU, over a scalp layer, routed over the shoulders and lying on the body.

## E. Recognition

Grid description of coverage, direction and texture; calibrated confidence; alternatives as one-click buttons. Parting measured (validation R2 0.87). **Volume, exact length and highlights cannot be recovered**, and are reported so. Hair not seen: 2 of 80; colour is then guessed from the brows.

## F. Collisions, whole timelines (12 styles, 21 clips, two loops each, 5,249 frames per style)

| | Result |
|---|---|
| Skull | 0 to 1.0 mm (was 5.9) |
| Hair in clothing | 0 to 8.8 mm for 10 of 12 styles; long wavy 15; **long straight 51 mm (waist tips at the hem): fails** |
| Jumps | largest head-relative step 14 to 78 mm at 30 fps, all in fast clips; loop cuts settle before they are seen. No unexplained jump found |
| Hands in skirt | 15 of 5,249 frames remain, in breakdance and walkBack. **Not fully fixed.** The arm is moved up to 64 degrees in the worst frame |

## G. Memory and speed

Leak found: serving files with net.fetch kept about 4 MB per visit in the main process. Fixed: 20 visits, -0.8 MB per visit; all geometries and textures released; JavaScript heap flat. 60 FPS with long curls; photograph to avatar 3.0 s. **Higher than before:** 934 MB right after analysis, 860 MB dancing, and about 900 MB stays on Home after visiting the Studio (GPU driver pool, about 680 MB) until the window closes. Companion only: 284 MB.

## Artistic judgement

Much better, and people now look different from each other. Still visible: realistic-mannequin rather than anime; similar eye styling and default brown irises; plain skin; tongue large in open mouths; tied hairlines look like a cap edge; grey hair can take a colour cast; some lips pout; garments have small holes in the pattern and are shared.

## Not done

Real photographs; asymmetry; body; separate freckle placement; iris colour; per-person lash length.
