# Findingfold

**A GitHub-style home for research questions: work privately, publish something others can check, and let the next person pick it up.**

Findingfold is a shared research workspace for **SRM AP students and faculty researchers** (teachers and lab mentors). Teams collect evidence, write notes together, and publish fixed, citable releases.

Think of it as **GitHub for researchers**: a project starts with a question, stays private until the team publishes, and can end with one clear “What to check next” prompt. On Cloudflare, college Google sign-in is limited to invited accounts in the allowed domain (`srmap.edu.in` by default); the local demo uses fictional accounts.

![Findingfold private research room and public library, shown with fictional demo data](docs/preview.png)

## Features

- **Question-first projects:** start a private room with a title, a research question, and an optional description.
- **Private teamwork:** invite editors and viewers. Owners can archive, reopen, or hand off ownership with the recipient’s consent.
- **Evidence-linked notebook:** write pages, save numbered revisions, and attach source links to exact revisions.
- **Safe editing:** a stale save is rejected instead of silently overwriting a collaborator’s work.
- **Citable releases:** publish only selected revisions and evidence. Earlier editions stay citable.
- **Reader follow-ups:** readers can respond to a “What to check next” prompt with a private observation or proposed check. The owner accepts or declines with a written reason.
- **Clear privacy line:** publishing never opens the rest of the working room.
- **Local and Cloudflare modes:** run on Node.js + SQLite, or on Cloudflare Workers + Durable Objects.
- **No frontend build step:** plain HTML, CSS, and JavaScript.

## One concrete workflow

1. **Start with a question.**
   - Create a private project with a title, a research question, and an optional description.
   - Use stages such as Question, Researching, Writing, Review, and Published. Changing a stage never publishes anything.

2. **Work in a private room.**
   - Invite collaborators as editors or viewers.
   - Write notebook pages, collect evidence as links with notes, link evidence to specific notebook revisions, and use threads and tasks for open decisions and next steps.
   - Owners can archive a project, reopen it, or hand ownership to someone else with their consent.

3. **Review evidence and revisions.**
   - Every notebook save creates a numbered revision. A stale save is rejected instead of overwriting a teammate’s work; restoring an old draft adds a new revision.
   - Compare history, follow sources attached to a revision, review private contributions in the project inbox, and record a decision with a reason.

4. **Publish a citable release.**
   - The owner selects exact document revisions and evidence, adds a summary, and publishes an immutable snapshot. Add a “What to check next” prompt if readers should be able to respond.
   - Each release can be cited in text or downloaded as CSL JSON. Earlier editions stay citable after newer edits or editions.
   - Withdrawal closes the public link. An installation admin can also do an emergency withdrawal without access to the private room.

5. **Give the next researcher a clear follow-up.**
   - A signed-in reader can respond to the next check with a private observation or proposed check.
   - The owner accepts or declines with a written reason. The reader keeps a receipt and the decision even if the release is later withdrawn.
   - New editions can link to earlier ones without exposing withdrawn editions.

> Findingfold is **not** a public Q&A forum, issue tracker, or topic marketplace. Public topic requests and student-to-topic matching are not built yet.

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

## Getting started

### Prerequisites

- **Node.js 24** (`>=24.0.0 <26`).
- No `npm install` is needed for the local demo or local Node server.
- For Cloudflare development, run `npm install` once to get Wrangler.

### 1. Clone the repository

```sh
git clone https://github.com/instictop-cmd/findingfold.git
cd findingfold
```

### 2. Try the synthetic demo (fastest)

```sh
npm run demo
```

Open the printed `http://127.0.0.1:<port>` URL and sign in with one of the fictional accounts shown in the terminal. The demo uses a temporary SQLite database, is synthetic, and is deleted when you stop — do not use it for real research.

### 3. Or start a blank local workspace

```sh
npm start
```

Open <http://127.0.0.1:3000> and complete the first-user setup to create the administrator account.

The database is saved at `data/open-margin.sqlite` (the old filename is kept for compatibility). Later accounts join through single-use invitations from an administrator.

## Checks and tests

| Command | What it does |
| --- | --- |
| `npm run check` | Syntax-checks JavaScript and confirms local HTML assets exist. |
| `node --test --test-concurrency=1 test/integration.test.mjs test/email.test.mjs` | Runs 23 server integration tests and 3 email tests. No install needed. |
| `npm install` | Installs Wrangler for Cloudflare development and Worker tests. |
| `npm test` | Runs the full test suite, including Worker runtime tests. |
| `npm run worker:test` | Runs only the Cloudflare Worker tests. |
| `node scripts/preflight.mjs` | Checks production-mode HTTPS, secure cookies, restart persistence, and backup/restore on loopback. Needs OpenSSL. |

The optional browser smoke test needs Python Playwright and Chromium. See [verification notes](docs/verification.md#repeat-the-optional-browser-smoke).

## Deployment

Findingfold is a **self-hostable pilot**. This repository does not host an instance for you.

- **Single host:** Docker Compose + Caddy with one app process, a persistent disk, and SQLite. Good for a first pilot. See [deployment and operations](docs/deploy.md).
- **Cloudflare Workers:** Durable Object SQLite, invited Google Workspace sign-in, and queued Resend email. See [deploying on Cloudflare](docs/cloudflare.md).
- **Before real users:** follow the [pilot playbook](docs/pilot-playbook.md), read the [verification notes](docs/verification.md), and complete the staging worksheet in the deployment guide.
- **Backups:** [back up without stopping the app](docs/deploy.md#back-up-without-stopping-the-app) and [restore and reconcile](docs/deploy.md#restore-and-reconcile).

## Documentation

- [Plain-language operator guide](docs/getting-started.md) — what exists today and what is still missing.
- [Product brief](docs/product-brief.md) — who it is for and how to judge a first release.
- [Deployment and operations](docs/deploy.md) — HTTPS, Docker Compose, Caddy, backups, restore, and staging checks.
- [Cloudflare deployment](docs/cloudflare.md) — Workers, Durable Objects, Google sign-in, and email.
- [Friends pilot playbook](docs/pilot-playbook.md) — a one-to-two week test with 5–10 people.
- [Verification notes](docs/verification.md) and [review log](docs/review-log.md) — what was tested and what remains unverified.

## Upgrading from Open Margin

Findingfold is the new name for the same project and the same workspace data. There is no rename migration to run. Some internal identifiers keep their legacy `open-margin` names so existing databases, volumes, backups, and sessions keep working. See [compatibility with existing Open Margin installs](docs/deploy.md#compatibility-with-existing-open-margin-installs).

Source: <https://github.com/instictop-cmd/findingfold>
