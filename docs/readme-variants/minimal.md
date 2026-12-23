# Findingfold

**A GitHub-style research workspace: work privately, publish citable releases, and let readers help with the next check.**

Findingfold gives **SRM AP students and faculty researchers** (teachers and lab mentors) one place to collect evidence, write notes together, and publish fixed snapshots. A release can include a “What to check next” prompt. A signed-in reader can respond privately, and the project owner accepts or declines with a reason.

Current focus: SRM AP students and teacher-researchers. Cloudflare college sign-in is limited to invited accounts in the allowed domain (`srmap.edu.in` by default).

![Findingfold private research room and public library, shown with fictional demo data](../preview.png)

## Quick start

Requirements: **Node.js 24** (`>=24.0.0 <26`). No `npm install` is needed for local use.

```sh
git clone https://github.com/instictop-cmd/findingfold.git
cd findingfold

npm run demo   # synthetic demo with a temporary database
# or
npm start      # blank workspace at http://127.0.0.1:3000
```

`npm run demo` prints the local URL and fictional login accounts in the terminal. The demo data is discarded when you stop.

## What it does

- Private project rooms with a question, notebook pages, linked evidence, discussions, tasks, and roles.
- Numbered notebook revisions that reject stale saves instead of overwriting a collaborator's work.
- Immutable public releases built from selected revisions and evidence, with citation downloads.
- Private reader contributions, owner decisions with reasons, and receipts for contributors.
- A clear boundary: publishing never opens the rest of the private room.
- Two runtimes: local Node.js + SQLite, or Cloudflare Workers + Durable Objects.
- No frontend build step: plain HTML, CSS, and JavaScript.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run demo` | Start the synthetic demo on loopback with a temporary SQLite database. |
| `npm start` | Start a blank local workspace at `http://127.0.0.1:3000`. |
| `npm run check` | Syntax-check JavaScript and confirm local HTML assets exist. |
| `node --test --test-concurrency=1 test/integration.test.mjs test/email.test.mjs` | Run 25 server integration tests and 3 email tests. No install needed. |
| `npm install && npm test` | Install Wrangler, then run all tests including Cloudflare Worker runtime tests. |
| `node scripts/preflight.mjs` | Check local production HTTPS, secure cookies, restart persistence, and backup/restore. Needs OpenSSL. |

## Privacy in one minute

**Private:** question and description, drafts, revision history, unselected evidence, discussions, tasks, members, reader contributions, decisions, and room exports.

**Public after publishing:** only the selected revisions and evidence, release title and summary, author display name, date, linked editions, and the next-check prompt if one was added.

Public releases are readable without an account. The server enforces owner, editor, and viewer roles on every request.

## Scope and limits

- Findingfold is a self-hostable, single-instance, invite-only **research pilot**, not a finished public platform.
- It is **not** a public Q&A board, issue tracker, topic marketplace, or file host yet.
- Not built yet: raw file uploads, admin dashboard, automated student-to-topic matching, and scheduled off-Cloudflare backups.
- Not verified yet: external security audit, production load test, real multi-user pilot, and user study.
- Local Node mode has no Google OAuth or outbound email delivery. Cloudflare mode adds invited Google Workspace sign-in and queued Resend email.
- Do not store participant records, regulated data, or secrets.

## Docs

- [Plain-language operator guide](../getting-started.md)
- [Product brief](../product-brief.md)
- [Deployment and operations](../deploy.md)
- [Cloudflare deployment](../cloudflare.md)
- [Pilot playbook](../pilot-playbook.md)
- [Verification notes](../verification.md) and [review log](../review-log.md)

Findingfold is the new name for Open Margin. Existing installs keep their data and legacy `open-margin` identifiers; there is no migration to run. See [compatibility notes](../deploy.md#compatibility-with-existing-open-margin-installs).
