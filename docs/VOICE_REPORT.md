# Voice fix (2026-11-29)

**Cause.** With "Automatic", the app took the first voice in the user's language and never looked at the avatar. On this computer the first voice, and the Windows default, is Microsoft David. A missing saved voice fell back the same way.

**Now.** One pure function (`shared/voice.ts`, `chooseVoice`) picks the voice everywhere: user's exact choice, else the default of the wanted kind, else silence and a visible reason. It can not change gender (checked over all 196,608 combinations of installed voices, failures and settings). Voices are requested by exact id, and the answer must name the same id or nothing is played. The pitch slider is gone.

**Voices.** Kokoro-82M, on this computer, free (Apache-2.0): 5 feminine, 5 masculine, American and British. Defaults: Heart, Michael. Windows voices remain as plainer choices (Zira, David, Mark here). Pronunciation is our own code with the misaki lexicon (Apache-2.0); the usual GPL phonemizer is not used. `af_nicole` was left out: it whispers at 145 Hz, so its label could not be verified by measurement.

**Tested on real sound.** All ten natural voices are spoken and their pitch measured. In the app, pitch is measured at the audio node that feeds the speakers: greeting, conversation, two theme changes, both avatars, both overrides, Zira and David by id, removed voices, no feminine voice at all (silence), volume, preview, restart, a spoken reminder, and the desktop companion. Feminine 184 to 232 Hz, masculine 107 to 121 Hz.

**Not tested.** Nobody has listened to it: warmth, softness and naturalness are your judgement. Sound was measured before the sound card, not from the loudspeaker.

**Limits.**
- Speaking starts 2 to 7 s after a reply appears, depending on its length and how busy the computer is (measured 1.7 to 4.8 s in development runs, 3.5 to 6.9 s in the packaged build), so that no pause falls between sentences (at most 17 ms measured). While speech is made the room draws 20 frames a second instead of 60; otherwise the wait was 5 to 13 s.
- The voice process takes about 620 MB while in use and ends after 45 idle seconds.
- English only. Windows voices of other languages appear if installed. Homographs ("read", "lead") always use the commonest reading. Names are guessed.
- Voice choices saved before this fix are reset to "Match the avatar": they were positions in a browser list, not verified voices.
- The desktop companion speaks reminders only when "Speak reminders aloud" is on and the app window is closed.
