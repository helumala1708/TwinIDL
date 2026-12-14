# Connecting Gmail, Google Calendar, Outlook and Microsoft Calendar

**Status: awaiting configuration.** Built and tested against a local stand-in. No real account has been connected, no registration has been made for you, and no credentials exist in this project. Both registrations are free.

## Google (about 10 minutes)
1. https://console.cloud.google.com: create a project, for example "Kannamma".
2. APIs and Services, Library: enable **Gmail API** and **Google Calendar API**.
3. OAuth consent screen (Google Auth Platform): External. Keep it in **Testing**. Add your own address under Test users.
4. Data access, add exactly these scopes:
   - `https://www.googleapis.com/auth/gmail.readonly`
   - `https://www.googleapis.com/auth/calendar.events.readonly`
   - `https://www.googleapis.com/auth/userinfo.email`
5. Clients, Create client, type **Desktop app**. **No redirect address has to be entered**; the app uses `http://127.0.0.1:<any free port>/callback`.
6. Copy the client id and the client secret.

In Testing, only listed test users can connect, and the connection expires after about 7 days. `gmail.readonly` is a restricted scope: a public release needs Google's verification.

## Microsoft (about 10 minutes)
1. https://entra.microsoft.com, App registrations, New registration. Accounts: any organization and personal Microsoft accounts.
2. Authentication, Add a platform, **Mobile and desktop applications**, custom redirect address, exactly: `http://localhost/callback`
   (An earlier version of this page said `http://127.0.0.1`. The portal does not accept that.)
3. Authentication, Allow public client flows: Yes.
4. API permissions, Microsoft Graph, Delegated: `User.Read`, `Mail.Read`, `Calendars.Read`, `offline_access`.
5. Copy the Application (client) ID. There is no secret.

## On this computer
Create `config/oauth.json` in the program's folder (it is excluded from Git; never share it):

```json
{ "google": { "client_id": "...", "client_secret": "..." }, "microsoft": { "client_id": "..." } }
```

Restart the app, open Settings, Connected accounts, and press Connect. You sign in in your own browser.

## What is asked for, and what is not
| | Asked for | Never asked for |
|---|---|---|
| Email | read | send, change, delete |
| Calendar | read | create, change, delete |
| Profile | your address | contacts, files |

Tokens are sealed with Windows DPAPI. Disconnect deletes them and what was read, and revokes Google's; for Microsoft also remove the app at https://myapps.microsoft.com. Which emails are important is decided by rules on this computer; email text is never given to a language model.
