# Development roadmap

Each phase ends with a report and the user's approval. A phase is finished only when its exit test passes.

| Phase | Work | Exit test |
|---|---|---|
| **1. Foundation** (done) | Audit, contracts, documents, launchable shell | Contract tests and smoke test pass; original unchanged |
| **2. Identity feasibility** (done, see PHASE2_REPORT.md) | Copy the H5 master by hash; build about 8 identity morphs; transfer to lashes, brows, eyes, teeth; option A vs B | Grey renders show distinct faces; blink seals at the range limits; expressions work |
| **3. Avatar runtime** | Load H5 in the platform; clips, blink, collision, lip sync; desktop mode | All 21 clips; collision parity with H5; about 60 FPS; memory budget |
| **4. Accounts and photo to avatar** | FastAPI backend, login, consent, landmarks, fitting, refinement, deletion | Resemblance tests in AVATAR_ENGINE.md; deletion verified |
| **5. Reminders and interruption** | Tasks, natural language, context-specific actions, engine, focus mode, history | Engine property tests; a week of simulated use |
| **6. Calendar and email** | Google, Microsoft, meeting reminders and join buttons, summaries, briefing | Works on test accounts; tokens protected; disconnect deletes data |
| **7. Themes and wardrobe** | Final environments, garments for both bases, skin lighting | Budgets met; identity unchanged in every theme |
| **8. Masculine base** | Same topology and skeleton | Phase 2 to 4 tests repeated |
| **9. Camera features** | Presence, gestures, wave | Consent, off by default, nothing stored |
| **10. Release** | Installer, updates, signing, licence and legal review | Clean-machine install test |

**Why identity comes before accounts:** it is the riskiest part of the product. If photo-driven geometry does not work on this mesh, that should be known before building around it.

## Decisions needed

1. **Is H5 the approved version to build on?** The evidence says yes. H6 was still in review on 2026-11-28.
2. **Phase order:** identity feasibility first (recommended), or accounts first.
3. **Mixamo and hair licences** before any public release.
4. **Gmail:** reading message content uses restricted OAuth scopes, and a public app then needs Google verification, possibly with a paid security assessment. Test users work without it.
5. **Consenting photo volunteers** for resemblance tests (at least 8 people).

## Not verified yet

- H5 was not run. Lip-sync and driver findings come from reading its code.
- No identity morph has been built.
- MediaPipe and OpenCV were confirmed to be published for Python 3.13, but not installed or tried.
- Frame rates use placeholder scenes with no avatar.
- Desktop mode has no click-through for transparent areas yet, and no installer exists.
