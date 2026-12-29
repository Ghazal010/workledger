# WorkLedger

**A mobile-first app for managing employment and personal work-related financial records.**

WorkLedger brings attendance, salary history, leave, overtime, bonuses, expenses, and important work documents into one place. It is being built as an installable Progressive Web App (PWA), with Google sign-in and user-owned Google Drive storage.

> **Project status:** WorkLedger is under active development. It is not yet a production-ready service. Google OAuth setup, deployment, real-device testing, and a security review are still required.

## Why WorkLedger?

Employment information is often scattered across spreadsheets, email attachments, paper documents, and separate apps. WorkLedger aims to give individuals one organised place to maintain and review those records.

## Current features

The project foundation currently includes:

- **Attendance and working hours** with net-hour calculations.
- **Salary records and reconciliation**, including calendar-day proration for mid-month start dates.
- **Leave accrual estimates** based on a configured employment anniversary.
- **Monthly snapshots** for reviewing records over time.
- **Overtime and bonus records.**
- **Work-related expense tracking.**
- **Document vault** for storing work-related files in the user's Google Drive.
- **CSV reporting.**
- **Automatic cloud saving** after a short pause, with a manual save option.

Some calculations are estimates and may not match every employer's policy. Users should verify results against their employment agreement and applicable workplace rules.

## Data storage and privacy approach

WorkLedger is designed around individual Google accounts:

- Each user signs in with their own Google account.
- Each user's WorkLedger records are stored in a dedicated **WorkLedger** folder in that user's Google Drive.
- The app uses Google's `drive.file` scope, intended to limit access to files created or opened through the app.
- The project does not use a shared application database to store everyone's employment records.
- Google access tokens are kept in React memory and are not intentionally saved to browser storage or committed to the repository. A page refresh therefore requires signing in again.

This is the intended data-isolation design, not a substitute for an independent security audit. Do not use WorkLedger as the only copy of important records while the project is in development.

## Technology

- React
- TypeScript
- Vite
- Progressive Web App (PWA)
- Google Identity Services
- Google Drive API

## Getting started

### Requirements

- Node.js 20 or later
- npm
- A Google Cloud project for Google sign-in and Drive access

### 1. Clone the repository

```bash
git clone https://github.com/Ghazal010/workledger.git
cd workledger
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure Google OAuth

1. Create a project in the [Google Cloud Console](https://console.cloud.google.com/).
2. Enable the **Google Drive API**.
3. Configure the OAuth consent screen and choose the audience appropriate for your testing.
4. Create an OAuth Client ID with application type **Web application**.
5. Add your local development origin, usually `http://localhost:5173`, under **Authorized JavaScript origins**.
6. Copy the example environment file to `.env` and add your client ID:

```bash
cp .env.example .env
```

Then set:

```env
VITE_GOOGLE_CLIENT_ID=your-google-oauth-client-id.apps.googleusercontent.com
```

The OAuth client ID is public browser configuration. Do not put a client secret in this app, and never commit a real `.env` file or access tokens.

The app uses the following Google scopes: `openid`, `email`, `profile`, and `https://www.googleapis.com/auth/drive.file`. Configure the consent screen and test users accordingly. Google verification may be required before broad public distribution.

### 4. Run the development server

```bash
npm run dev
```

Vite will print the local URL in the terminal, usually `http://localhost:5173`.

## Available scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the local development server |
| `npm run build` | Run TypeScript build checks and create a production build |
| `npm run preview` | Preview the production build locally |
| `npm run typecheck` | Run the TypeScript project checks |

## Roadmap and release requirements

Before a public release, the project still needs:

- A production deployment on a verified HTTPS domain.
- Final Google OAuth consent-screen configuration and any required verification.
- A public privacy policy and terms with accurate ownership and contact details.
- More automated tests, real-device testing, and an independent security review.
- Clear user guidance for backups, recovery, and data handling.
- Further documentation and contribution workflows for the open-source community.

## Contributing

WorkLedger is open source and contributions are welcome. If you find a bug, have a feature idea, or want to improve the documentation, please open a GitHub issue to discuss it before starting a large change. Small, focused pull requests are easier to review.

Please do not include real employment records, personal documents, OAuth tokens, or other private information in issues, pull requests, screenshots, or test fixtures.

## License

WorkLedger is licensed under the [MIT License](LICENSE).

---

WorkLedger is an independent project and is not affiliated with or endorsed by Google.
