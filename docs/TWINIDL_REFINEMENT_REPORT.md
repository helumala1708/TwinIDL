# TwinIDL refinement report (2026-11-30)

Everything below was measured in the running app unless it says otherwise. Groq was a pretended service on this computer. Nobody has listened to the voices.

## Fully implemented and tested in the app
- **Customization.** Cause of the fault: face edits waited for 140 ms of stillness and each change then rebuilt every expression shape, the hair and three pictures; body sliders ran while only the face was in view; a second, unpatched eye material covered the iris; 78 sliders showed no value; "Likeness" had nothing to act on. No overlay, z-index, pointer-event or disabled-state fault was found. Before: 0 redraws in a 1.1 s face drag, 3 to 4 in a 1.9 s body drag. After (mains power): 20 to 23 and 7 to 16 in 1.2 s, both characters. All 89 controls checked on each character; the only ones without effect are disabled and say why (Likeness without a measurement, fringe on cropped styles, part and fringe on coily hair, length on a bun).
- **Bottom bar**: Back left, Save & Continue right, outside the panel, reachable while scrolling and at 1024x620. Three quick clicks save once. Unsaved edits survive Back (in memory; saved ones survive a restart).
- **Onboarding**: home, account, how to begin, character, appearance, world, that world's outfits, voice and personality, enter. One progress indicator; clothes are chosen once; the appearance page uses a plain outfit. Older half-finished accounts continue at the nearest step.
- **TwinIDL branding**: home, accounts, onboarding, header, loading, window title, tray, package metadata. Internal names, folders, data paths and API routes are unchanged.
- **Home page**: real controls, five rooms as pictures, hover, click, one live room at a time, View All, sign in; fits 1366x700, 1024x600, 760x560.
- **Wardrobe**: 51 outfits (26 feminine, 25 masculine) with 78 new garments, all real geometry on the existing rigs. Earlier garment files are byte-identical. 76 combinations (original Kannamma, feminine, masculine) drawn and animated through the available clips: each shows exactly its own garments, nothing is left on the graphics card.
- **Outfit memory**: per user, world and kind of companion; restart, manual change and reset tested.
- **Text, voice and body together**: this did not exist before. Words now follow the sound's own clock (mean difference 4 to 7 % of the answer), wait when it is paused, stop when interrupted, and stay in the conversation. Without a voice the text appears at once.

## Partially implemented
- **Emotional voice.** Kokoro accepts only text, a 256-number style and a speed. It has no emotion, pitch or emphasis input and no word timing. The second half of the style steers prosody; that half alone is moved, so timbre stays. Loudness, brightness and pauses follow. Measured on one sentence (Heart): pitch movement 7.7 to 13.0 semitones, length 1.35 to 2.13 s, loudness over an 8 dB span, median pitch 185 to 195 Hz. Whether that is *convincing* has to be judged by ear: `voice-samples/emotion/`. Sadness in the masculine voice raises pitch slightly; fine emphasis on single words is not possible with this model. Windows voices have no feeling.
- **Groq metadata**: mood, manner and strength in one bracket before the words (no second request, no JSON to speak by accident), checked locally against fixed lists; the Director chooses the action. Untested with the real Groq.
- **Word timing** is estimated inside each piece; piece boundaries are real.
- **Home artwork**: both companions are rendered from the app. The realistic human at the mirror and `references/twinidl_homepage.png` do not exist in the project, so the page follows the written description and was not compared with the approved picture.

## Measurements (mains power)
| | Kannamma | Masculine |
|---|---|---|
| FPS, room quiet | 59 | 60 |
| FPS while a voice is made | 45.7 | 50.3 |
| FPS over a whole answer | 48 to 55 | 52 to 58 |
| First sound, new 80-character sentence, neutral | 5.4 s | 6.8 s |
| same, sad (longer audio) | 7.0 s | 9.0 s |
| Changing an outfit | 0.06 s, first 0.26 s (was 2.8 s) | 0.8 s |

On battery: 47 FPS quiet, 39 while speaking; the code before this work gave 47 and 40 in the same conditions. App memory 0.7 to 1.1 GB in test runs, of which the voice is about 0.66 GB.

## Test results
Server 247 passed. Unit 33 passed. In the app: customization, TwinIDL flow (58 lines), outfits 2, theme outfits 66, speech 33, Kannamma 30, accounts, wardrobe, recurring reminders and clocks, natural conversation, Groq conversation (pretended): all passed at their last run. Account and Kannamma suites were rewritten where the flow changed; their identity, voice, privacy and storage checks were kept. Checks that Kannamma stands on the welcome page were replaced, because the page no longer runs 3D.

Found and fixed on the way: edits lost when going back with a photograph; double save; a crash when a companion left while a garment was loading; a 2.8 s freeze at Kannamma's first change of clothes; interrupted answers shown as fully said.

## Not tested
Real Groq; desktop companion window; the full default smoke run including 40 Studio visits; presentation mode; microphone; email and calendar with real accounts; the packaged build (not rebuilt). Clipping was looked at in front, back and one dance pose, not in every clip. Hair against every collar was not inspected.

## Remaining limits
- **First sound is too slow** for long sentences (5 to 9 s). It is the local voice engine on this processor, not Groq and not the feeling.
- Fitted garments are close to the body; collars are simple, and long jackets end at the hip.
- Kannamma herself is never reshaped; only her clothes change.

## Checkpoints
`twinidl_00b_before`, `twinidl_01_customization`, `twinidl_02_flow_home_wardrobe`, `twinidl_03_voice_sync`, `twinidl_04_final`. (`twinidl_00_before` is incomplete, from an interrupted command, and must not be used.)

## Evidence
`docs/evidence/twinidl/`, `voice-samples/emotion/`.
