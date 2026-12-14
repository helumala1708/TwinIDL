# Final refinement report (2026-11-30)

A development build for a demonstration, not a finished commercial product. Nothing has been judged by a person yet.

## Start it
- **Current source:** double-click `START_KANNAMMA.cmd`, or in `desktop`: `npm start`.
- **Package:** `release\Kannamma-LATEST-2026-11-30\` (run `setup.cmd` once; needs Python 3.13 and internet; then `Kannamma.exe`). **Built and its contents checked, but never started.**
- `release\OUTDATED-do-not-use_...` is the old build.
- Checkpoint: `final_dev_2026-11-30`.

## What was found and done
| Problem | Cause | Result |
|---|---|---|
| Hair see-through on the desktop | alpha-to-coverage also wrote partial alpha into the window | 4.4 to 6.2 % of the figure -> 0.13 to 0.17 % |
| Missing irises, both characters | small mipmaps blended them into the white | visible at desktop size |
| Kannamma's brows flicker | four samples are too few for a card two pixels high | 10/17/18/22 % -> 5/10/9/4 % (idle/walk/dance/talk). Measured **before** the last thickness adjustment |
| Brow thickness | | 18.0 against a supersampled 16.5: about 9 % bolder |
| Masculine bald patch and helmet hair | the scalp map is wrong at the nape; hair was one shape | new layered waves, square nape; worst transparency 0.35 % |
| Masculine walk | same clips as the feminine body | hip roll 21.4 -> 8.5 degrees, one-armed wave; ground speed 0.59 against 0.58 before, so no added foot sliding |
| 31 frames a second | the room was slowed on purpose while a voice was made | 60 quiet, 54 to 57 while a voice is made |
| Jaw 0.31 | the test measured her own greeting | 0.62, limit unchanged; the test now waits until she is silent |

**Not improved:** the fine sparkle of her hair at desktop size (3.2 -> 3.0). Higher resolution does not help it.

## Photographs
`test_photos/` is empty: **no real photograph has been tested and no likeness is claimed.** With synthetic people and one drawn portrait: the same face in other light, size and compression moves the fit by about 0.04, different people by 0.18 to 0.53; no face and a tiny face are refused; with two faces the larger is used. Glasses were not tested. Two such characters passed the behaviour checks. To use your own: My Companion, Create personalized companion, choose a base, choose a photograph. It is measured on this computer and never saved.

## Speech delay (7.6 to 17.5 s to the first sound)
**Cause:** the natural voice process (about 660 MB) is started for the first sentence and ends when idle; sentences are made one after another on the CPU; a line that was interrupted is still finished before the next; the player waits until no later sentence can come late; and removing the frame limit gave the room more of the processor.
**Possible solutions, none paid, none done yet:**
1. Start the process when the app opens or the user begins typing (costs about 660 MB earlier).
2. Drop interrupted requests from its queue.
3. Make the greeting and common phrases once and keep the sound on disk.
4. Start after the first sentence, accepting a possible pause.
5. Use the installed Windows voice for short replies (starts in about 1 s, less natural).

## Tests
**Last passed on 2026-11-30, no failures in the latest run** (checks): photo 23, customization 30, photo-made characters 36 each, reactions 18, conversation 26, Kannamma 31, interruptions 29, surface 5.
**Passed the same session, before the last hair and brow edits:** quality 7, accounts 30, productivity 27, connections 8, camera 17, mind 20, studio visits 5, real three-minute wait 17. Frame-rate and jaw checks (`perf`) passed for Kannamma and masculine before the brow edits.

**NOT rerun on the current code, so not claimed:** desktop behaviour (Kannamma, feminine, masculine), rooms (the same three), presentation mode, voice, system, test lab, wardrobe, desktop memory, the unit tests, the server tests. The app suites last passed on 2026-11-29; 145 server tests passed that day.

**Tests that were changed:** the older desktop, conversation, productivity, Kannamma and voice tests were rewritten for the new engine. Some waits became longer because the original scenes are longer (answer to departure 12 -> 40 s; meeting 6 -> 30 s, she now walks in and asks; first drawing 40 -> 60 s). The goodbye limit was raised to 15 s without good reason and is back at 5 s. Two retired unit tests have 16 runtime replacements; writing them showed a lost rule, which is restored.

## Memory
Room with Kannamma about 680 to 710 MB for all processes; with a voice being made about 660 MB more; desktop and app window together about 1.2 to 1.6 GB. Some earlier totals counted an unrelated program because Windows reuses process numbers; this is fixed, and older figures should be read with caution.

## Never verified
Real photograph, real camera and hand, real microphone speaker, real Google or Microsoft account, answers of a language model inside the app, the voice by ear, the package being started, a whole day of use.

## External configuration
Google and Microsoft developer registrations (docs/CONNECTIONS.md). A language model only if Ollama is installed by the user; without it the conversation is **rules, not a language model**.

## Licensing, before any distribution
Mixamo rig and clips (unsettled); CC BY 4.0 credit for Kannamma's hair (shown in Settings, must stay); OFL text for the two fonts; see LICENSES.md.

## Evidence
`docs/evidence/`. The room, wardrobe and animation pictures were taken on 2026-11-29, before the last brow and hair adjustments; `m0_*` and `e_*` are current.

## Addition on 2026-11-30: repeating reminders and clocks
Built on the existing scheduler. New: end on a date or after a number of times, this time or the whole series (edit and delete), no duplicates, wall-clock time kept through daylight saving, routines answered calmly. Clocks: `renderer/clock.ts` is the one heartbeat for the header and the five rooms.
Tests on this code: 60 checks through the interface, 169 server tests, 32 unit tests, all passed. The other app suites listed above as not rerun were **not** rerun. Some changed on purpose: reminders that repeat no longer lead to dancing, and the reminder page has a new layout, so the older `productivity` test needs adapting before it is run again.
Known: a missed time counts towards "after N times"; editing one time makes it a separate single reminder; frames 46.7 with and 47.0 without the clock, measured while another copy of the application was open.
The package in `release/` does not contain this yet.

## Fix on 2026-11-30: outfits follow the world
Cause: the link skipped the original Kannamma, who became the default companion in the product refinement, and the setting was off by default in every kept checkpoint since Phase 5. The migration did not remove it. Now in `main/outfits.ts`, on by default; a stored "off" from before is treated as the old default and switched on once. The original Kannamma wears the existing feminine garments as extra meshes on her own skeleton (`life/kannammaOutfit.ts`); her file is unchanged and in Bloom she is exactly as approved.
Checks, all passed: outfits 66, kannamma 31, wardrobe 22, custom 30 (with the setting off), unit 32. Reminders and clocks code was not changed and their suite was not rerun. The package does not contain this.

## Conversation latency and emotion, 2026-11-30
Bottleneck: speech synthesis (Windows slowed the hidden voice process; whole long sentences were made before a word was heard; interrupted lines were finished; the room competes for a 15 W processor). Fixed with a kept, prewarmed engine at full power, phrases made ahead (fixed ones kept in `voice-phrases`, personal ones in memory only), pre-emption, breath-sized pieces, spoken short forms, streamed model sentences and a recogniser that listens along.
First sound, before -> after (ms): hello 3353 -> 254, time 2811 -> 2218, thanks 1817 -> 160, what can you do 12717 -> 164, reminder 8014 -> 2649, joke 3202 -> 166, wave 1623 -> 183. The "before" was cold, the "after" warm with the phrases made. Fresh sentences still take about 2 to 3 s.
Argue 2 and the other feelings: `server/emotion.py` decides by meaning, `life/director.ts` performs from the first audible sound.
Passed: feelings 64 of 65, then recognition alone; conversation 26; voice 31; parity T3, T4, T7 for Kannamma 27; perf for Kannamma; server 179; unit 32. The feelings, conversation, parity and server runs were before the last thread-count change (8 -> 4), voice before 6 -> 4. Not rerun: recurring, outfits, interruptions, system, demo, rooms, and everything for the desktop. Streaming from a real language model was tested only with a stand-in.
