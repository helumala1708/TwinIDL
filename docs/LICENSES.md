# Third-party inventory (2026-11-29)

| What | Where | Licence | Note |
|---|---|---|---|
| **Mixamo rig and 21 animation clips** | inside `neutral_base.glb` of both bases | Adobe Mixamo terms | **Unsettled for distribution** |
| MPFB / MakeHuman base mesh, targets, weights | head, body, expressions, garments' shape | CC0 (as recorded in the original project) | confirm per asset used |
| **Kannamma's hair** | `assets/master/kannamma_master.glb` | **CC BY 4.0** | credit required wherever she is shown: Hair: "Curly Long Hair Girl Head Practice" by outcast945 (Sketchfab), CC BY 4.0, modified (extracted, refit, reshaped, recoloured). An earlier version of this list wrongly said it was not used |
| Fraunces, Manrope (fonts) | `desktop/engine/fonts` | SIL OFL 1.1 | ship the licence text |
| Original Kannamma engine and brain | `desktop/engine/original`, `backend/original` | the user's own work | unmodified copies |
| Llama 3.2 1B (only if the user has it in Ollama) | not distributed | Llama 3.2 Community License | never downloaded by the app |
| Eyes, teeth, brow cards, original outfit meshes and textures | from the approved Kannamma master | own work, as recorded in the original project | personalized companions do not use the original's hair |
| Rooms, furniture, painted textures, 65 generated garments, hair, fabrics | made in code here | own work | |
| MediaPipe and its models (face landmarker, hand landmarker, BlazeFace, selfie multiclass) | `models/`, Python | Apache-2.0 | keep the notice; depends on opentelemetry-api (an interface with no exporter installed, so it sends nothing) |
| Vosk and the small Indian English model | `models/`, Python | Apache-2.0 (from the project site; the packages state none) | confirm before distribution |
| Kokoro-82M v1.0 weights and voices (ONNX) | `models/kokoro` | Apache-2.0 | pinned and hashed: tools/voices.sha256 |
| misaki lexicon; g2p_en weights (from ttstokenizer) | `models/kokoro` | Apache-2.0 | keep notices |
| ONNX Runtime, protobuf | Python | MIT, BSD-3 | |
| OpenCV | Python | Apache-2.0 | wheels include FFmpeg (LGPL) |
| NumPy, SciPy, Pillow | Python | BSD-3, BSD-3, MIT-CMU | |
| FastAPI, Starlette, Uvicorn, Pydantic, h11, anyio | Python | MIT / BSD-3 | |
| argon2-cffi, cffi, pycparser, python-dateutil, tzdata, srt, requests, urllib3, idna, websockets, sounddevice | Python | MIT / BSD / Apache-2.0 | |
| certifi, tqdm | Python | MPL-2.0 | keep source availability notice |
| matplotlib, contourpy, fonttools, kiwisolver, cycler, pyparsing | Python (dependencies of MediaPipe) | PSF-style / BSD / MIT | |
| Electron (Chromium, Node) | desktop | MIT and others | ship `LICENSES.chromium.html` |
| React, React DOM, Three.js, Ajv, esbuild | desktop | MIT | |
| TypeScript | build only | Apache-2.0 | |
| Windows voices and fonts | the user's computer | Microsoft | not distributed |
