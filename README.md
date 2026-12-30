# Findingfold

**Findingfold** is a shared research workspace for SRM AP students and teachers. Students and faculty can work on a research question together, keep notes and sources in one place, and publish a final version others can read and cite.

Think of it as GitHub for researchers. Work stays private until the team publishes. Each public release can end with one clear “What to check next” question so another student or researcher can help. On Cloudflare, administrators can allow college Google sign-up for `@srmap.edu.in` accounts or require invitations. The local demo uses fake accounts.

![Findingfold private research room and public library, shown with fictional demo data](docs/preview.png)

---

## Features

- **Private projects:** start with a question, invite editors and viewers, and move through simple stages. A stage change never publishes your work.
- **Notes and sources:** write notebook pages, add source links with notes, upload PDFs, images, or datasets (up to 5 MB), and attach sources to the exact page version.
- **Safe editing:** every save creates a new revision. Old saves are rejected instead of overwriting a teammate’s work.
- **Public releases:** publish only what you choose. Releases can be cited or downloaded, and older versions stay online unless withdrawn.
- **Reader feedback:** readers can send a private suggestion on a release. The owner accepts or declines with a reason, and the reader keeps a receipt.
- **Admin and policies:** admins can open self-signup for allowed email domains, see every account, suspend or restore access, and edit the public Privacy, Terms, and Data retention pages.
- **Theme switcher:** choose system, light, or dark mode from the header. The choice is saved in the browser.

---

## How it works

**1. Start a project.** Create a private room with a title, research question, and optional description. Stages help track progress, but never make anything public.

**2. Work together.** Invite editors and viewers. Write pages, add sources, discuss open points, and track tasks. Every save keeps a numbered revision, so stale edits cannot silently replace someone else’s work.

**3. Publish a release.** The owner picks exact page versions and sources, adds a summary, and can add a “What to check next” prompt. Releases are frozen and citable; withdrawal closes the public link. An admin can also withdraw an emergency release without opening the private room.

**4. Follow up.** A signed-in reader can send a private check or observation. The owner accepts or declines with a reason, and the reader keeps the receipt even if the release is later withdrawn. New releases can link to older ones without showing withdrawn ones.

Findingfold is not a public Q&A site, issue tracker, or topic marketplace yet.

---

## Tech stack

| Part | Technology |
| --- | --- |
| Frontend | HTML, CSS, plain JavaScript |
| Local app | Node.js 24 with built-in HTTP and SQLite |
| Cloudflare app | Workers, Durable Objects, static assets |
| Sign-in | Email + password locally; eligible college Google accounts on Cloudflare |
| Email | Optional Resend delivery from a scheduled Worker |
| Deployment | Docker Compose + Caddy, or Wrangler |

---

## Getting started

### Prerequisites

- **Node.js 24** (`>=24.0.0 <26`).
- No `npm install` needed for local use.
- Run `npm install` only for Cloudflare Worker tools.

### 1. Clone the repository

```sh
git clone https://github.com/instictop-cmd/findingfold.git
cd findingfold
```

### 2. Try the demo

```sh
npm run demo
```

Open the URL shown in the terminal and sign in with a demo account. Data is temporary and fake; do not use it for real research.

### 3. Or start a blank local workspace

```sh
npm start
```

Open `http://127.0.0.1:3000` and create the first admin account. Data is saved in `data/open-margin.sqlite` (old name kept for compatibility). New users join with one-time invites from an admin.

---

## Checks and tests

```sh
npm run check
node --test --test-concurrency=1 test/integration.test.mjs test/email.test.mjs
```

This checks the JavaScript and runs 24 server tests and 3 email tests. No install needed.

For Cloudflare tests, install dependencies once and run `npm test`, or `npm run worker:test` for Worker tests only. For local HTTPS, cookie, restart, and backup/restore checks, run `node scripts/preflight.mjs` (needs OpenSSL). The optional browser check runs with `python qa/browser-smoke.py qa-output` (needs Playwright and Chromium).

---

## Deployment

Findingfold can run on one server with Docker Compose, Caddy, and SQLite. Use a persistent disk, take backups often, and test a restore before real use. Backups strip sessions and pending invites from the copy.

On Cloudflare, data is stored in one Durable Object with SQLite. Invited Google accounts sign in, and email goes through Resend. Cloudflare storage is not a backup, so keep copies outside Cloudflare.

---

## Contributing

Found a bug or want a small fix? Open an issue or pull request. For bigger changes, explain the problem and plan first.

Findingfold was earlier called Open Margin. Existing data works without migration; old `open-margin` names stay for compatibility.
