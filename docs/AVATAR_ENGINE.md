# Avatar engine

**Status:** Phase 2 built a working feminine prototype: results and limits are in [PHASE2_REPORT.md](PHASE2_REPORT.md), which supersedes this design where they differ (28 controls; identity is a warp field; option A vs B was resolved by the `base.human` release). Resemblance to real people is untested and not claimed.

## Two independent layers

| | Identity | Expression |
|---|---|---|
| Meaning | who the face is | what the face is doing |
| Storage | `avatar-parameters.schema.json` | never stored |
| Keys | `jaw.width`, `nose.length`, ... (33) | `X_JawOpen`, ... (35) |
| Range | -1 to 1 | 0 to 1 |
| Applied | once, baked into base vertex positions | every frame, as morph weights |

```
final vertex = skin( base + sum(identity_i * D_i)  +  sum(expression_j * E_j) )
                     └── baked once, frozen ──┘       └── GPU, per frame ──┘
```

Why baking:

- Expression code has no identity weights to touch, so it cannot change identity.
- H5 already carries 37 morphs on the body. Adding 33+ identity morphs would cost memory on every frame for values that never change.
- Hair and garment collision fit themselves to the rest pose at load, and their cloth test ignores morphs. Baking first and fitting afterwards gives them the right shape.

`src/shared/avatar.ts` rejects keys from the wrong layer, freezes results, derives blink correctives, and refuses `X_LipOptA/B/C` (shapes, not expressions) and `X_V_MBP` (a duplicate).

## Why identity morphs are feasible

The H5 GLB contains **no** identity morphs. Its Blender master does hold what is needed: the `Human` mesh (20,951 vertices) keeps 199 non-expression shape keys, many of them native MPFB/MakeHuman targets for head, chin, eyes, nose, mouth and cheeks. The full MPFB target library for that topology is installed on this computer.

Kannamma's own look comes from those targets **plus** custom sculpt keys. A new user's face must not inherit her sculpt. Phase 2 therefore starts with one decision by experiment:

- **A. Offset from Kannamma:** identity deltas added to the finished H5 face. Best mesh quality, but every face is pulled towards hers.
- **B. Offset from neutral MPFB (preferred to try first):** remove her custom sculpt, apply the user's targets, then apply a shared anime stylization. Better identity range, but expressions and lids need refitting.

## Known risks

1. **Expression deltas were sculpted for one face.** Blink moves the lid about 14 mm. A changed eye shape can leave gaps or let the eye poke through. Each baked identity needs recomputed lid closure and an automatic seal check.
2. **Dependent parts.** Brows, lashes, eyes, teeth and tongue are separate meshes with their own keys. They need identity deltas transferred from the body surface.
3. **Export mapping.** The exported `K_Body` has 11,164 vertices in its skin primitive, after masks and modifiers. Deltas must go through the same export, not be matched by index.
4. **Normals.** Expression targets carry positions only. Recompute base normals after baking.
5. **Wardrobe.** Head and body changes affect hairline, collars and garments. Body sliders come after face identity works.

## Photo pipeline (designed, all local)

1. **Validate:** one face, size, blur, exposure, near-frontal pose. Explain rejections.
2. **Landmarks:** MediaPipe Face Landmarker (478 points) with head pose.
3. **Normalize:** undo roll and pose, scale by a stable facial distance.
4. **Measure:** the ratios and angles named in `avatar/identity-controls.json`, with a confidence for each.
5. **Fit:** bounded, regularised least squares over identity values so that the model's own landmarks match the measurements. Use a fixed landmark-to-vertex map, with base-specific priors.
6. **Appearance:** estimate skin tone from several cheek and forehead patches, with the user confirming. Skin and hair never substitute for geometry.
7. **Bake, rebuild dependents, check lids, then show for refinement.** User edits are stored separately (`userOffsets`), so refitting keeps them.

Limits to be honest about: one frontal photo says little about nose and chin projection. Controls with no measurement stay neutral unless the user adjusts them. An optional three-quarter or profile photo is a later improvement. Lens distortion, smiling and heavy makeup bias measurements.

## Resemblance acceptance tests (required before any claim)

| Test | Requirement (initial targets) |
|---|---|
| Synthetic recovery | Random identities rendered and refitted: median error of measured controls at most 0.10 |
| Geometry responds | Two different faces give visibly different meshes with skin and hair held equal |
| Discrimination | Grey, hairless renders matched to photos among 8 people: top-1 clearly above the 12.5% chance level, in a blind human test |
| Stability | Two photos of one person are closer than photos of different people |
| Expression independence | Baked base is byte-identical after every expression and clip |
| Theme independence | Identity hash identical across all five themes |
| Face safety | All 21 clips, full blink and jaw: no lid gaps or eye penetration above tolerance |
| Fairness | Results reported across skin tones, ages and face shapes, with no group markedly worse |

Test photographs require written consent and never enter the repository.

Face-recognition embedding models are avoided by default: many have non-commercial licences, and they create a biometric template that the product does not need.

## Bases

- **Feminine:** H5.
- **Masculine:** built later on the same MPFB topology and skeleton, so identity keys, expressions and clips carry over. Until then the masculine choice must be shown as unavailable, never silently replaced.

## Lip synchronization (new work)

H5 has usable shapes: jaw, close, press, pucker, funnel, wide, upper raise, lower depress, lower tuck. Start with amplitude plus text-timed visemes from the system voice. `Web Speech` gives no audio stream, so accuracy is limited. A local TTS engine with phoneme timing is a later option.
