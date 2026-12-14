# Installing the Windows development build

Needs Windows 10 or 11, 8 GB RAM, and [Python 3.13](https://www.python.org/downloads/) with the `py` launcher.

1. Copy the folder `Kannamma-dev-win32-x64` somewhere you can write to (not Program Files).
2. Run `setup.cmd` once. It downloads the Python packages into the folder (about 600 MB installed).
3. Start `Kannamma.exe`. It is not signed, so Windows may ask; choose More info, Run anyway, only if you built it yourself.

To remove it: in the app, Settings, Delete account; then delete the folder and `%APPDATA%\KannammaPlatform`.

## From source
Node 24 and Python 3.13: `py -3.13 -m venv .venv`, `.venv\Scripts\python -m pip install -r backend\requirements.txt`, `cd desktop`, `npm install`, `npm start`. Models and 3D assets are not in Git. Package: `node tools/package.mjs`.

Tests: `npm test` and, from the root, `.venv\Scripts\python -m unittest discover -s backend/tests -t .`; app tests: `npm run smoke` (or `KP_ONLY=accounts,productivity,...`). They end themselves and never use the real microphone or camera.
