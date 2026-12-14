# TwinIDL: Twin in Digital Life

A personalized AI digital companion with customizable 3D avatars, voice interaction, and contextual memory for users seeking a natural and interactive AI experience. A Windows desktop app (Electron, React, Three.js) with a local Python backend (FastAPI) that decides when to speak, when to wait, and what to remind you of.

## Quick start (Windows 10 or 11, 8 GB RAM)

Needs [Node.js 24](https://nodejs.org) and [Python 3.13](https://www.python.org/downloads/) with the `py` launcher. From the repository folder:

```powershell
py -3.13 -m venv .venv
.venv\Scripts\python -m pip install -r backend\requirements.txt   # about 4 minutes
cd desktop
npm ci                                                            # about 30 seconds
npm start                                                         # builds, downloads Electron on the first run, opens the app
```

The app opens on the sign-in page. Create a local account (it is stored only on your computer). Every account has its own profile, and all data stays in `%APPDATA%\KannammaPlatform`.

To look around with sample data, open **Settings** and choose **Start the presentation**. It opens a temporary demo account with a fictional profile, sample reminders, tasks, meetings and one sample email, and deletes it when you end it.

Closing the window keeps the companion in the tray; quit from the tray.

## What works in this version, and what does not

Tested from a clean copy on 2026-12-14 (fresh profile, no avatar files, no API key). See `PROTOTYPE.md` for the full results.

| | Status |
|---|---|
| Local backend starts and connects | Works |
| Demo (Presentation) account with sample data | Works |
| Reminders and tasks: "Remind me to stretch in 1 minute", "What are my tasks today?" | Works (rules mode, no model needed) |
| Proactive decisions: a due reminder is shown, held or delayed by the interruption policy, with the reason logged in History | Works |
| Chat without a language model (prepared replies) | Works; open questions get short fallback answers |
| Open conversation with a language model | Optional: a local model through [Ollama](https://ollama.com) (needs enough free memory), or an external service with your own key, used only after you consent in Settings |
| **3D avatar and animations** | **Not included** (privacy and licensing). The app shows a notice instead: "The original 3D avatar is not included in this version because of privacy and licensing restrictions." |
| Voice (text-to-speech, speech recognition), camera gestures | Need model files that are not in the repository (`models/`); off by default |
| Email and calendar | Optional connections with your own Google account; the demo uses sample data only |

Known limitations:
- Without the avatar, the room shows no companion, and the notice sits low on the screen behind the home panel.
- In rules mode, "Remind me to ..." can list the same title twice in Today (as a reminder and as a task).
- No installer yet, and no automated setup script or startup check (planned).

## Tests

```powershell
cd desktop; npm test; npm run typecheck
.venv\Scripts\python -m unittest discover -s backend/tests -t .
```

`npm run smoke` drives the real app for about four minutes (it needs the avatar and model files).

## Reporting a problem

Open a GitHub issue for a bug, a wrong answer, an unexpected action by the companion, or a feature request. Say what you did (the steps), what you expected, and what happened. Leave out personal data: no real reminders, emails, names or keys.

## Documents

**Start here:** [install](docs/INSTALL.md), [user guide](docs/USER_GUIDE.md), [architecture](docs/ARCHITECTURE.md), [known issues](docs/KNOWN_ISSUES.md), [licences](docs/LICENSES.md), [production requirements](docs/PRODUCTION_REQUIREMENTS.md), [roadmap](docs/MASTER_DEVELOPMENT_ROADMAP.md).

More: [vision](docs/PRODUCT_VISION.md), [avatar](docs/AVATAR_ENGINE.md), [themes](docs/THEME_ENGINE.md), [interruption](docs/INTERRUPTION_ENGINE.md), [privacy](docs/PRIVACY.md), [Phase 2](docs/PHASE2_REPORT.md), [Phase 2.1](docs/PHASE2_1_REPORT.md), [Phase 2.2](docs/PHASE2_2_REPORT.md), [Phase 3](docs/PHASE3_REPORT.md).

Credits: hair of the original Kannamma avatar (not included here): "Curly Long Hair Girl Head Practice" by outcast945 (Sketchfab), CC BY 4.0, modified. Fonts: Fraunces and Manrope, SIL OFL 1.1.
