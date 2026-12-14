# Privacy as built (2026-11-29)

Everything stays on this computer, in `%APPDATA%/KannammaPlatform`. Nothing is uploaded, except your own sign-in and reading requests to Google or Microsoft after you connect them.

| Data | Where | Protection |
|---|---|---|
| Photograph | worker memory only | never stored |
| Avatar, wardrobe, profile, reminders, history | local database | **not encrypted**; readable by your Windows user and administrators |
| Subjects, senders and one-line summaries of recent email; calendar titles | local database, after you connect an account | **not encrypted**; replaced at each read, deleted on disconnect |
| Password | argon2id hash | |
| Session | hash in the database; token sealed with Windows DPAPI | |
| Google and Microsoft tokens | sealed with Windows DPAPI | deleted on disconnect; Google's revoked |
| Microphone recording | memory, only between Speak and Stop | dropped after recognition |
| Camera frames | worker memory, one at a time | overwritten at once; nothing identifies or judges anyone |
| Window in front | size and state only, to notice fullscreen | never a title; not stored |

Controls: export, delete history, delete avatar, disconnect accounts, delete account, withdraw the camera permission. Deleting an account removes its rows and compacts the database; secure overwriting on an SSD cannot be promised.

The Phase 1 plan below is kept for reference. Where it promises more (encryption of stored data, storing photographs on request), that part is **not built**.

---

# Privacy

**Status:** permission denial, CSP and schema rules are built. Everything about accounts, photographs and camera use is designed, not built. This is an engineering policy, not legal advice.

## Data

| Data | Where | Kept |
|---|---|---|
| Source photograph | local worker memory; encrypted file only if the user opts in | deleted after generation by default (`keepSourcePhoto: false`) |
| Facial landmarks | worker memory | discarded after fitting |
| Identity values and avatar | local, encrypted, per user | until the user deletes them |
| Password | Argon2id hash only | until account deletion |
| Email and calendar tokens | Windows DPAPI | until disconnect |
| Email content | memory; summaries only if enabled | shortest possible |
| Foreground app | category in memory | not stored |
| Camera frames, audio | memory | never stored |

Facial measurements may count as biometric data in some jurisdictions (for example under Illinois BIPA or the GDPR). Get legal review before public release, and ask for explicit consent before the first upload.

## Photographs

1. Consent screen before the first upload: what is processed, where, for how long.
2. Decode safely: size and pixel limits, format check, EXIF and location removed.
3. Users confirm the photo is of themselves or that they have permission.
4. Controls: **delete photograph**, **delete avatar**, **delete account and all data**. Deletion covers originals, thumbnails, caches and temporary files.
5. Encrypted with a per-user key protected by DPAPI. Secure overwrite cannot be promised on SSDs; deleting the key is the reliable method.
6. Never in logs, crash reports, test fixtures or Git. `.gitignore` blocks common photo and database formats.

## Camera and microphone

- Off by default. **Currently refused outright** by the app; the smoke test checks the camera.
- Separate opt-in per feature: presence, gestures, wave, visual interaction.
- Visible indicator while active, with one-click off. It stops when the feature or session ends.
- Local processing only. No continuous recording, no stored footage, no face recognition of bystanders.
- **No inference of emotion or mental health from faces.** Presence and gesture detectors output only "present" or a gesture name.

## Local security limits

Accounts separate users within the app. They do not protect against a person or malware with control of the same Windows account. DPAPI and encryption protect against copied files, not against that.

## Network

Nothing is sent anywhere in Phase 1. Fonts and code are local. Email and calendar (Phase 6) talk only to the provider the user connects, with minimal read scopes. Any cloud AI requires approval of cost and an explicit opt-in.

## Separation from the existing Kannamma

Its database, `.env` files, uploads and credentials are never copied, and the platform never reads them. (The Phase 1 integrity check computed checksums over small files in the original, which includes its database. No contents were displayed or kept.) The platform uses its own data folder (`%APPDATA%\KannammaPlatform`).
