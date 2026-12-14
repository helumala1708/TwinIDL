# What a public release would still need

1. **Licences:** the Mixamo rig and 21 clips are inside the avatar files, and a distributed app contains them extractably. Review Adobe's terms or replace them. Settle the rest of LICENSES.md.
2. **Real people:** consented photographs across skin tones, ages and face shapes, with the tests in AVATAR_ENGINE.md; real voices; real cameras and hands.
3. **Accounts:** a hosted identity provider (OIDC), email verification, recovery, rate limits, monitoring. The seams are in `backend/server/interfaces.py`. Nothing cloud-side exists.
4. **Data at rest:** encrypt the local database.
5. **Google:** OAuth verification; `gmail.readonly` is restricted and may need a paid annual security assessment. **Microsoft:** publisher verification.
6. **Distribution:** code signing certificate (paid), installer, automatic updates, bundled Python (for example a frozen worker), crash reporting with consent.
7. **Security:** an independent review; Electron fuses; dependency audit in CI.
8. **Privacy and law:** policy, terms, age limits; photographs and voices may be biometric or sensitive data in some places.
9. **Performance:** compressed textures and lighter garments to reach a sensible footprint on 8 GB.
10. **Accessibility and languages:** screen-reader pass, keyboard-only pass, translations.
11. **Safety:** the conversation has one crisis response with helplines for India, the US and Canada; have it reviewed by professionals and localised.
