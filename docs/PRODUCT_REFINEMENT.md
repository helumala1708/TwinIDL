# Product refinement: progress

> **Correction (2026-11-29).** Where this report says that walking, waving, dancing, reactions or the desktop companion "work", that meant a re-creation written for this platform, not the original Kannamma's behaviour: it used 5 of her 21 clips, walked too slowly for its own feet, and had no arrival, confetti, startle, sad, shocked or stern scenes. It has been replaced by the original's own engine. See [MIGRATION.md](MIGRATION.md).

## A. Original Kannamma restored
- **Asset:** `assets/master/kannamma_master.glb`, SHA-256 `907538f125f114af...`. Byte-identical to `Kannama_agent/.../checkpoints/h5_approved_rollback/kannamma_head_v73_hair5_candidate.glb`, and to the file named in the H5 review captures. Copied in Phase 2; the original project was only read.
- **Not used:** `build/kannamma.glb` (`ec95f951`, the older production file). H6 and H6c are the same GLB with extra runtime code marked "review" and "parked, not approved".
- The app checks the hash when it loads her and refuses anything else. The H5 hair and hand code is the original's own (now `engine/original/`; earlier a copy in `avatar/original/`) and runs at the scale it was tuned for.
- She is drawn in her approved light in a second pass, so worlds never tint her. Forehead colour: (228,148,104) in all five worlds; (233,153,111) in the approved capture (different pose).
- Known, unchanged, part of the approved asset: small gaps of skin through the cardigan at the raised arms; hair limits recorded in KNOWN_ISSUES. Her `wave` clip raises both arms.

## B. Name and onboarding
- Default name Kannamma. "Nila" was the name used in our own tests and reports, never a product default (which was blank). Names chosen by users are kept; blank ones become Kannamma. A masculine companion is not offered the name Kannamma.
- Welcome, Login, Register, Meet Kannamma, Feminine or Masculine (live), optional photograph, look, clothes, name, voice, personality, world.

## C. Two separate modes
- Original (`provider: kannamma`, nothing adjustable) and personalized (`provider: procedural`). Both stay saved; switching or resetting changes only which one is shown.

## D to L, in short
- D voices: Kokoro, chosen by the user; nobody has judged them by ear yet. E language model: optional, the user's own Ollama; **in-app answers with a model are not verified** (needs about 3 GB free before start). F memory, G accounts: built; **no real Google or Microsoft account was ever connected**. H quality levels. I test lab: **no person has done its tests**. J polish, K presentation mode: tested by machine.
- L final verification was interrupted by the architecture audit and is superseded by [MIGRATION.md](MIGRATION.md).
