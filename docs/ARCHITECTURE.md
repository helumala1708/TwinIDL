# Architecture as built (2026-11-29)

```
Electron main ── the only process that is always there: tray, windows, session token, permissions
 ├─ App window (React, Three.js)      rooms, pages, conversation            destroyed when closed
 ├─ Companion window (Three.js)       the whole work area, click-through     exists only while she is there
 ├─ Local server (Python, FastAPI)    127.0.0.1, random port, launch secret ends when its pipe closes
 ├─ Photo worker, speech worker       one run per request
 └─ Camera worker                     exists only while the camera is on
```

- **One behaviour engine:** the original Director (`engine/original`, byte-identical, hash-checked at every build), extended only by `life/director.ts`. One contract: the original `CompanionCharacter`; `life/character.ts` gives it to Kannamma and to every personalized body. Same engine on the desktop and in rooms. `life/nav.ts` finds ways around furniture.
- **One brain:** `main/brain.ts` implements the original `BrainSource`; `server/brain.py` asks the original's engine, expression and voice modules (`backend/original`, also hash-checked). `interrupt.decide` is the gate.
- **Bodies:** `avatar/provider.ts` makes them and decides nothing. `avatar/future.ts` reserves the interfaces for GLB import, storage, retargeting, expressions and collision.
- **Data:** SQLite, every row scoped by user. `auth.py`, `items.py`, `parse.py`, `interrupt.py`, `chat.py`, `connect.py`, each tested on its own. `interfaces.py` holds the seams for a cloud version.
- **Decisions are pure functions:** `interrupt.decide`, `parse.parse`, `gestures`. They take everything as input and can be tested without a clock, a camera or a window.
- **Pages** are sandboxed, have a strict content policy, call only listed addresses, and never see the session token, the camera or the file system.
- **Tests** build into `dist-qa`, use their own profile, refuse to start without enough free memory, and end themselves (CLAUDE.md).

Everything below is the Phase 1 design, kept for reference. As built, the text above wins.

---

# Architecture

Status labels: **built** (in this repository), **designed** (documented only).

## Overview

```
Electron main (built)          always running: tray, windows, theme, IPC guard
 ├─ App window (built)         React + lazy Three.js; destroyed when closed
 ├─ Companion window (built)   transparent placeholder, no React or Three.js yet
 └─ Local backend (designed)   Python + FastAPI on 127.0.0.1, started by main
      ├─ identity service      accounts and sessions
      ├─ avatar service        photo -> landmarks -> identity values
      ├─ productivity          tasks, reminders, connectors
      └─ interruption engine   decides whether and how to speak up
contracts/ (built)             JSON Schemas and data shared by TypeScript and Python
```

`contracts/` is the single source of truth. TypeScript validates against it in tests; the backend will validate against the same files.

## Process model

- Only the main process is always alive. Closing the app window destroys it; minimizing unmounts the 3D scene and releases its GL context.
- The companion window is created on demand and destroyed on dismissal.
- **Photo processing will run in a short-lived worker process** that exits when finished, so MediaPipe and OpenCV hold no memory between uses.

## Security (built)

- Sandboxed renderers with context isolation and no Node access; strict CSP; `kplatform://` serves only `dist/renderer`.
- IPC accepts only our own top-level pages and validates arguments.
- Navigation, pop-ups and all permissions (camera, microphone, and so on) are refused.

## Backend interface (designed)

- Binds to 127.0.0.1 on a random port. Main generates a per-launch secret and passes it through the environment, not the command line. Renderers never see it: calls go renderer -> IPC -> main -> backend.
- API prefix `/v1`. Every row carries `user_id`, and every query is scoped by it.
- Interfaces that let the backend move to a cloud later:

| Interface | Local | Cloud later |
|---|---|---|
| `AuthProvider` | Argon2id password hash, opaque session tokens | OIDC |
| `Repository` | SQLite | PostgreSQL |
| `BlobStore` | encrypted files | object storage |
| `SecretStore` | Windows DPAPI | managed key service |
| `JobRunner` | worker process | queue |

Local accounts separate profiles on a shared PC. They do not protect against someone with administrator access to that PC; see [PRIVACY.md](PRIVACY.md).

---

# Read-only audit of `Kannama_agent` (2026-11-28)

Method: source read, every GLB in `assets/companion/build` parsed, morph deltas measured, and a scratch copy of the H5 Blender master inspected. Nothing in the original was built, run or edited. Findings about runtime behaviour come from reading code, not from running it.

## Stable asset: H5

| | |
|---|---|
| Folder | `assets/companion/work/kannamma_R/checkpoints/h5_approved_rollback/` |
| GLB | `kannamma_head_v73_hair5_candidate.glb`, 39,207,416 bytes |
| SHA-256 | `907538f125f114afcf84f9c8ed8c1fcc6e242b564eca27b1488ef2a6f0d20a11` |
| Blender master | `kannamma_head_v73_hair4_h5source.blend` |

Evidence: the folder name and the code comments "approved H5". Three traps:

- **The original still launches v21 by default**, and `PROGRESS.md` still calls v21 current. H5 is newer.
- **The hair4, hair5, hair6 and hair6c GLBs are byte-identical.** They differ only in runtime code, so the GLB alone does not identify H5.
- **The working source has moved past H5** (H6 in review, H6c "parked, not approved"). `glbCharacter`, `hairGarmentFix` and `handSkirtGuard` differ. Copy these from the rollback folder, not from `desktop/src`.

## Verified contents

| Claim | Finding |
|---|---|
| 21 body animations | **Confirmed.** 21 clips |
| 37 facial controls | **37 morphs on `K_Body`, plus 4 gaze morphs on `K_Eyes`.** Of the 37: 3 are lip-shape options (`X_LipOptA/B/C`), not expressions; `X_V_MBP` is identical to `X_LipPress`; 2 are blink correctives. That leaves 31 independent expressions |
| Controls driven by the app | **13 of 41**: blink, blink correctives, eye-wide, lid-smile, gentle smile, gaze. The inspector can preview others |
| Blinking | **Present** (`eyeLife.ts`), including correctives and gaze |
| Lip synchronization | **Not present for this model.** The audio level only drives shader uniforms of the older painted face. The mouth morphs exist, but nothing drives them |
| Moods | Eyes and smile respond. Brow and mouth moods do not reach the morphs |
| Skeleton | One skin, 54 joints: Mixamo rig plus `HairA`/`HairB` |
| Geometry | 33 meshes, 92,163 triangles, 25 materials, 16 textures |
| Hair and clothing collision | **Present.** `hairSpring`, `hairCollide`, `hairGarmentFix`, `handSkirtGuard` |
| Desktop overlay | **Present**, with click-through by polling the cursor about 30 times a second |
| Agent and reminders | Python engine, policy, quiet hours and text understanding exist. The Electron app has only a demo brain; the two are not connected |
| Multi-user | **None.** Single profile, no accounts |
| Connectors | Interface and mock only. No working Gmail, Outlook or calendar |

## Reuse decisions

| Component | Decision |
|---|---|
| H5 GLB, rig, clips, face morphs | Copy in Phase 3, verified by hash |
| H5 Blender master | Copy in Phase 2 as the source for identity morphs |
| `hairSpring`, `hairCollide`, `hairGarmentFix`, `handSkirtGuard` | Copy from the rollback folder |
| `eyeLife` | Copy from `desktop/src`. It is not in the rollback folder, but was last changed on 2026-11-26, before H5 was frozen |
| `glbCharacter` | Adapt. Features are switched by **filename pattern**, so a renamed file silently loses collision. Replace with explicit flags in an asset manifest |
| `director`, `clickthrough`, `bubble` | Adapt; buttons become context-specific |
| `policy.py`, `quiet.py`, `understand.py`, `timeutil.py` | Copy and adapt. Hourly and 3-hourly repeats conflict with "no repeats after dismissal" |
| `companion_service.py`, `voice.py` | Adapt; tied to one user and the old answers |
| `fakeBrain`, sprites, PySide companion, old GLBs | Do not copy |
| `data/`, `.env*`, uploads | **Never copy** |
| Hardcoded user name in `main.ts` and female-voice preference in `webSpeech.ts` | Replace with profile fields |

## Integration strategy

1. Copy by an explicit allowlist that checks SHA-256 and refuses anything else. No imports, links or paths into the original.
2. Keep Three.js at 0.170.0, the version the collision code was written against, until regression tests exist.
3. Every copied file records its source and hash.
4. Compress textures (39 MB GLB) in a platform copy only. The three lace texture sets are the largest part.

## Licensing to settle before distribution

- **Mixamo rig and clips.** The original's own notes say they are used inside the app and not redistributed as standalone files. A distributed app contains an extractable GLB, so review the terms first.
- **Hair: CC BY 4.0** (outcast945, Sketchfab) was recorded for final v2. H5 hair was rebuilt since; confirm what remains and keep the credit if any does.
- **Body: MPFB/MakeHuman**, recorded as CC0. Record the licence of each target used.
- The original has no repository licence file.

## Measured on this computer (8 GB RAM, Intel UHD)

From `npm run smoke`, using placeholder scenes. A real avatar and real environments will cost more.

| | Result |
|---|---|
| Frame rate, all five themes | about 60 FPS |
| Private memory, application mode | about 280 to 380 MB; levels off over 20 theme switches |
| Private memory, companion only | about 170 MB |

The original's notes record 104 MB of JavaScript heap for the final v2 character.
