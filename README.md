# WorkLedger

A mobile-first, multi-user employment and financial records app.

## Product direction

- Installable mobile-first web app (PWA), with Android as the first target.
- Each person signs in with their own Google account.
- Each person's records are stored in that person's Google Drive, in a dedicated **WorkLedger** folder.
- The app requests the narrow Google Drive `drive.file` permission, rather than broad access to a user's Drive.
- No shared database containing everyone's employment or financial records.
- User data is isolated by Google's account-level authorization. One user cannot read another user's Drive files through this app.

## Planned modules

1. Dashboard and monthly overview
2. Attendance and working hours
3. Salary and payment history
4. Leave balance and leave history
5. Overtime
6. Bonuses
7. Work-related expenses
8. Private document vault
9. Reports and CSV/PDF export
10. Backup and restore through the user's Google Drive

## Technology

- React + TypeScript + Vite
- Installable PWA
- Google Identity Services for Google sign-in / authorization
- Google Drive API for per-user cloud storage

## Local development

Requirements: Node.js 20+ and npm.

```bash
npm install
npm run dev
```

Create a Google OAuth 2.0 Web Client ID in Google Cloud Console, enable the Google Drive API, and add the app's origin to the authorized JavaScript origins. Set `VITE_GOOGLE_CLIENT_ID` in a local `.env` file.

Never commit OAuth secrets or private user data. The client ID is public configuration; OAuth access tokens must remain in memory and must never be written to source control or local storage.

## Google OAuth setup

1. Create a Google Cloud project and enable the **Google Drive API**.
2. Configure the OAuth consent screen and choose the correct audience for your intended users. Add test users while the app is in testing.
3. Create an OAuth Client ID with application type **Web application**.
4. Add your local development origin (for Vite, usually `http://localhost:5173`) and the final HTTPS website origin under **Authorized JavaScript origins**. This app uses Google's browser token flow, so configure the JavaScript origins for the deployed site.
5. Put the client ID in `.env` as `VITE_GOOGLE_CLIENT_ID=...`. The client ID is public; never add a client secret to this browser app or commit a real `.env` file.
6. Confirm the consent screen requests only the scopes used here: `openid`, `email`, `profile`, and `https://www.googleapis.com/auth/drive.file`.

The access token is kept in React memory and is not intentionally persisted to local storage, session storage, cookies, or the repository. Signing out revokes the current token where Google accepts the revocation request. A page refresh therefore requires signing in again.

## Important setup still required

- Google Cloud project, OAuth consent screen, and OAuth client ID.
- Production hosting and a verified HTTPS domain.
- Google OAuth verification may be required before broad public distribution.
- Privacy policy and terms before inviting the public.
- Real-device testing and security review before production use.
- A reviewed privacy policy with a real owner/contact and a public HTTPS URL before public release.
- Confirm the OAuth consent-screen audience, test-user restrictions, and any Google verification requirements before inviting external users.

## Current status

Project foundation is in progress. The workspace currently includes attendance with net-hour calculations, salary reconciliation, leave accrual estimates, monthly snapshots, expenses, overtime, bonuses, a Google Drive document vault and CSV reporting. Signed-in changes are automatically saved to Google Drive after a short pause, with a manual save option retained. GitHub Actions runs a build check on pushes and pull requests. Monthly salary figures use calendar-day proration for a mid-month start date; leave accrual is an estimate based on the configured employment anniversary. These calculations are informational and should be checked against the employer's policy. The app is not yet deployed, OAuth is not configured, and it should not yet be used as the only copy of important employment or financial records.
