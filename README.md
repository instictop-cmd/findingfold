# Findingfold

**Findingfold** is a shared research workspace for SRM AP students and faculty researchers (teachers and lab mentors). Teams collect evidence, write notes together, and publish fixed, citable releases that others can check and build on.

Think of it as GitHub for researchers. A project starts with a question, stays private until the team chooses to publish, and can end with one clear “What to check next” prompt for a reader to pick up. On Cloudflare, college Google sign-in is limited to invited accounts in the allowed domain (`srmap.edu.in` by default); the local demo uses fictional accounts.

![Findingfold private research room and public library, shown with fictional demo data](docs/preview.png)

---

## Features

- **Question-first projects:** start a private room with a title, a research question, and an optional description. Move it through stages such as Question, Researching, Writing, Review, and Published without publishing anything.
- **Private teamwork:** invite editors and viewers, write notebook pages, collect evidence as links with notes, attach evidence to specific revisions, and use discussion threads and tasks for open decisions.
- **Reliable revision history:** every notebook save creates a numbered revision. A stale save is rejected instead of overwriting a teammate’s work, and restoring an old draft adds a new revision.
- **Citable releases:** publish only selected revisions and evidence. Releases are immutable, can be cited in text or downloaded as CSL JSON, and earlier editions stay citable.
- **Reader follow-ups:** a signed-in reader can respond to a release’s next-check prompt with a private observation or proposed check. The owner accepts or declines with a written reason, and the reader keeps a receipt.
- **Ownership and access controls:** owners can archive, reopen, or hand ownership to another member with their consent. Withdrawal closes a public link, including emergency withdrawal by an installation admin.
- **Local and Cloudflare modes:** run on Node.js + SQLite, or on Cloudflare Workers + Durable Objects with invited Google sign-in and queued Resend email.
- **No frontend build step:** the UI is plain HTML, CSS, and JavaScript.

---

## How it works

Findingfold is built around a simple loop: ask a question, work on it privately, publish a fixed release, and leave a clear next step for someone else.

**Start with a question.** Create a private project with a title, a research question, and an optional description. Use stages such as Question, Researching, Writing, Review, and Published to track progress; changing a stage never publishes anything.

**Work in a private room.** Invite collaborators as editors or viewers. Write notebook pages, collect evidence as links with notes, attach evidence to specific notebook revisions, and use discussion threads and tasks for open decisions and next steps. Owners can archive a finished project, reopen it, or hand off ownership with the recipient’s consent.

**Review evidence and revisions.** Every notebook save creates a numbered revision. A stale save is rejected instead of silently overwriting a collaborator’s work, and restoring an older draft appends a new revision. Compare history, follow sources attached to a revision, review private contributions in the project inbox, and record a decision with a reason.

**Publish a citable release.** The owner selects exact document revisions and evidence, adds a summary, and publishes an immutable snapshot. Add a concrete “What to check next” prompt if readers should be able to respond. Each release can be cited in text or downloaded as CSL JSON, and earlier editions stay citable after newer edits. Withdrawal closes the public link, including when an installation administrator performs an emergency withdrawal without access to the private room.

**Give the next researcher a clear follow-up.** A signed-in reader can respond to a release’s next check with a private observation or proposed check. The owner accepts or declines with a written reason, and the reader keeps a receipt and the decision even if the release is later withdrawn. New editions can link to earlier ones without exposing withdrawn editions.

Findingfold is not a public Q&A board, issue tracker, or topic marketplace. Public topic requests and student-to-topic matching are not built yet.

---

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | HTML, CSS, vanilla JavaScript |
| Local app | Node.js 24 (`node:http`, built-in `node:sqlite`) |
| Local database | SQLite in WAL mode; default file `data/open-margin.sqlite` |
| Cloudflare app | Workers, static assets, and one Workspace Durable Object (SQLite) |
| Sign-in | Email + password locally; invited Google Workspace accounts on Cloudflare |
| Email | Optional Resend delivery through a queued scheduled Worker job |
| Deployment | Docker Compose + Caddy, or Wrangler |
| Testing | Node.js test runner, local preflight, and an optional Python Playwright smoke test |

---

## Getting started

### Prerequisites

- **Node.js 24** (`>=24.0.0 <26`).
- No `npm install` is needed for the local demo or local Node server.
- For Cloudflare development, install Wrangler with `npm install`.

### 1. Clone the repository

```sh
git clone https://github.com/instictop-cmd/findingfold.git
cd findingfold
```

### 2. Try the synthetic demo

```sh
npm run demo
```

Open the printed `http://127.0.0.1:<port>` URL and sign in with one of the fictional accounts shown in the terminal. The demo uses a temporary SQLite database, prints the local URL and accounts, and deletes the database when you stop. It is synthetic, so do not use it for real research.

### 3. Or start a blank local workspace

```sh
npm start
```

Open <http://127.0.0.1:3000> and complete the first-user setup to create the administrator account. The database is saved at `data/open-margin.sqlite` (the old filename is kept for compatibility). Later accounts join through single-use invitations from an administrator.

---

## Checks and tests

Run the local checks from the project root with Node.js 24:

```sh
npm run check
node --test --test-concurrency=1 test/integration.test.mjs test/email.test.mjs
```

`npm run check` syntax-checks JavaScript and confirms local HTML assets exist. The test command runs 24 server integration tests and 3 email tests without any install.

For Cloudflare Worker tests, install dependencies once and run the full suite:

```sh
npm install
npm test                # all tests, including Worker runtime tests
npm run worker:test     # Worker tests only
```

To check production-mode HTTPS, secure cookies, restart persistence, and backup/restore on loopback (needs OpenSSL), run:

```sh
node scripts/preflight.mjs
```

The optional browser smoke test needs Python Playwright and Chromium. See [verification notes](docs/verification.md#repeat-the-optional-browser-smoke).

---

## Project structure

```text
.
├── public/                  # Browser UI: index.html, app.js, styles.css
├── auth.mjs                 # Accounts, sessions, invitations, access
├── research.mjs             # Projects, revisions, releases, contributions
├── server.mjs               # Local Node.js + SQLite server
├── worker/                  # Cloudflare Workers + Durable Object runtime
├── scripts/                 # Demo, checks, preflight, backup, password reset
├── test/                    # Integration, email, and Worker tests
├── docs/                    # Deployment, pilot, verification, README variants
├── compose.yaml             # Docker Compose app + Caddy
├── Dockerfile               # Production app image
└── wrangler.toml            # Cloudflare Worker configuration
```

---

## Deployment

Findingfold is a self-hostable pilot; this repository does not host an instance for you. For a first single-host pilot, use [Docker Compose and Caddy](docs/deploy.md) with one app process, a persistent disk, and SQLite. That guide also covers backups, restore, offboarding, and the staging checklist.

To run on Cloudflare Workers with Durable Object SQLite, invited Google Workspace sign-in, and queued Resend email, follow [deploying on Cloudflare](docs/cloudflare.md). Before inviting real users, read the [friends pilot playbook](docs/pilot-playbook.md) and the [verification notes](docs/verification.md).

---

## Documentation

- [Plain-language operator guide](docs/getting-started.md) — what exists today and what is still missing.
- [Product brief](docs/product-brief.md) — who it is for and how to judge a first release.
- [Deployment and operations](docs/deploy.md) — HTTPS, Docker Compose, Caddy, backups, restore, and staging checks.
- [Cloudflare deployment](docs/cloudflare.md) — Workers, Durable Objects, Google sign-in, and email.
- [Friends pilot playbook](docs/pilot-playbook.md) — a one-to-two week test with 5–10 people.
- [Verification notes](docs/verification.md) and [review log](docs/review-log.md) — what was tested and what remains unverified.

---

## Contributing

Contributions are welcome. Open an issue or pull request on GitHub; for larger changes, describe the problem and your proposed approach first so the scope is clear before code is written.

---

## Upgrading from Open Margin

Findingfold is the new name for the same project and the same workspace data. There is no rename migration to run. Some internal identifiers keep their legacy `open-margin` names so existing databases, volumes, backups, and sessions keep working. See [compatibility with existing Open Margin installs](docs/deploy.md#compatibility-with-existing-open-margin-installs).

Source: <https://github.com/instictop-cmd/findingfold>
