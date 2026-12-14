# Product vision

A multi-user Windows desktop app in which every user has an animated 3D anime companion made from their own photograph. The companion helps with reminders, calendar and email without becoming irritating.

## Principles

1. **The avatar is the user.** There is no character picker. The photograph must change facial geometry, not only skin tone and hair.
2. **Honesty.** No faked photo-to-avatar output, and no resemblance claim without a passing test ([AVATAR_ENGINE.md](AVATAR_ENGINE.md)).
3. **Identity is stable.** Themes, outfits and expressions never change facial identity.
4. **Quiet by default.** Interrupting is the exception ([INTERRUPTION_ENGINE.md](INTERRUPTION_ENGINE.md)).
5. **Private by default.** Local processing, camera off, easy deletion ([PRIVACY.md](PRIVACY.md)).
6. **Runs on an 8 GB laptop** with integrated graphics, without paid APIs unless approved.

## User journey

1. Create an account and log in.
2. Upload a photograph and explicitly choose a masculine or feminine base. The base is never inferred from the photograph.
3. Review the generated avatar; refine face, skin, hair and body.
4. Choose clothing, accessories, and the companion's name, voice and personality.
5. Pick one of five themes: Rebel, Noir, Muse, Bloom, Dream (fierce to soft).
6. Live with it in two modes:
   - **Application mode:** immersive 3D environment with dashboard, reminders, calendar, email, wardrobe and settings.
   - **Desktop mode:** a light transparent companion over other apps, which keeps running when the main window is closed.

## Context-specific actions

These replace the old Done / Not Yet / Forgot buttons and are enforced by `contracts/companion-event.schema.json`.

| Event | Actions |
|---|---|
| Meeting | Join / Snooze / Dismiss |
| Task | Complete / Snooze / Reschedule |
| Email | Open / Remind later / Dismiss |
| Daily briefing (proposed) | Open / Dismiss |

## Reactions

Listening, thinking, speaking, smiling, waving, celebrating, gentle reminders, walking away, dancing and natural idle. Each has an intensity budget: completing a small task earns a smile, not a dance.

## Not in scope

- Predefined characters.
- Emotion or mental-health inference.
- Continuous recording.
- A browser-only version.
