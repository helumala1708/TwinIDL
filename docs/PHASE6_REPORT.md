# Phase 6 report: accounts and profiles (2026-11-29)

> **Correction (2026-11-29).** Where this report says that walking, waving, dancing, reactions or the desktop companion "work", that meant a re-creation written for this platform, not the original Kannamma's behaviour: it used 5 of her 21 clips, walked too slowly for its own feet, and had no arrival, confetti, startle, sad, shocked or stern scenes. It has been replaced by the original's own engine. See [MIGRATION.md](MIGRATION.md).

**Built:** welcome, sign up, log in, then photograph, base, avatar, appearance, theme, wardrobe, name, voice, personality, world; it resumes where it stopped. Local FastAPI server on 127.0.0.1 with a random port, answering only to the Electron process that started it (secret per launch), ending itself when the app closes. Argon2id passwords; session tokens stored as hashes, and in Electron encrypted with Windows DPAPI; lock-out after five failures. Pages never receive the token and can call only listed addresses. Profile editing, password change, export, history and avatar deletion, account deletion. Every row is scoped by user. `backend/server/interfaces.py` holds the seams for a cloud version.

**Not a cloud service:** accounts exist on this computer only. No email verification, no password recovery, no sync. Data files are not encrypted on disk; an administrator of the computer could read them.

**Tested:** 13 server tests (isolation, lock-out, expiry, deletion leaves no trace in the files, input limits) and the whole onboarding through the real interface with two people, including a server restart: all passed.

**Note:** an avatar saved by Phase 3 or 4 in the old `profiles/local` folder is not imported; it is left where it was.
