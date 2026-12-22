# Findingfold
Research others can pick up, check, and build on.

Findingfold gives research collaborators a private place to work through a question, track what changed, and share a citable snapshot when they’re ready. A reader can see what the team found, what backs it up, and what’s still worth checking.

![Findingfold private research room and public library, shown with fictional demo data](docs/preview.png)

## Try it locally

Findingfold requires **Node.js 24** (`>=24.0.0 <26`; tested with Node 24.24.0). It has no third-party npm dependencies, so there is nothing to install with `npm install`.

For a self-contained synthetic demo:

```sh
npm run demo
```

The command starts a loopback-only server with a temporary database, prints the local URL (`http://127.0.0.1:<port>`) and synthetic demo accounts, and discards the database when you stop it. Open the printed URL and sign in with one of the fictional demo accounts shown in the terminal. The demo is a fictional field study; none of its observations are real, so do not use `npm run demo` to host real projects.

For a blank local install:

```sh
npm start
```

Open <http://127.0.0.1:3000> and complete the first-user setup to create the administrator account. The SQLite database is created locally at `data/open-margin.sqlite` (the filename predates the Findingfold rename and is kept for compatibility). Only the first administrator can bootstrap the installation; later accounts join through single-use, email-bound invitations issued by an administrator.

## One concrete workflow

1. **Start with a question.** Create a private project with a title, a research question, and an optional description. Move it through stages such as Question, Researching, Writing, Review, and Published; changing a stage never publishes anything.
2. **Work in a private room.** Invite collaborators as editors or viewers. Write notebook pages, collect evidence as links with notes, attach evidence to specific notebook revisions, and use discussion threads and tasks for unresolved decisions and next steps. Owners can archive a finished project, reopen it, or hand off ownership with the recipient’s consent.
3. **Review evidence and revisions.** Every notebook save creates a numbered revision; a stale save is rejected instead of silently overwriting a collaborator’s work, and restoring an older draft appends a new revision. Compare revision history, follow sources attached to a revision, review private contributions in the project inbox, and record a reasoned decision.
4. **Publish a citable release.** The project owner selects exact document revisions and evidence, adds a summary, and publishes an immutable snapshot with a concrete “What to check next” prompt. Each release can be cited in text or downloaded as CSL JSON, and earlier editions stay citable even after newer edits or editions. Withdrawal closes the public link, including when an installation administrator performs an emergency withdrawal without access to the private room.
5. **Give the next researcher a clear follow-up.** A signed-in reader can respond to a release’s next check with a private observation or proposed check. The project owner accepts or declines with a written reason, and the reader keeps a receipt and the decision even if the release is later withdrawn. New editions can explicitly link to earlier ones without exposing withdrawn editions.

## What stays private and what publishing makes public

**Private to the working room:** the project question and description, unselected pages and drafts, full revision history, evidence you have not selected, discussion threads, tasks, the member list, private reader contributions and the owner’s decisions, and room JSON exports. The server enforces membership and roles (owner, editor, viewer) on every request. Room exports do not include readers’ private submissions.

**Public when you publish:** only the snapshot’s deliberately selected document revisions and evidence, plus the release title, summary, author display name, publication date, any linked edition history, and the next-check prompt. Published releases and the public library are readable without an account. Publishing never opens the rest of the working room.

## Verify and test

With Node.js 24 active, run:

```sh
npm run check
npm test
```

`npm run check` syntax-checks the project’s JavaScript and confirms the local app assets referenced by the HTML exist. `npm test` runs the 23 integration tests against the real HTTP entry point using temporary SQLite databases.

To exercise production-mode HTTPS, secure cookies, restart persistence, and the streaming backup/restore path on loopback, run the local preflight (it also needs OpenSSL with `req -addext` support):

```sh
node scripts/preflight.mjs
```

The optional Chromium browser smoke test is documented in [verification notes](docs/verification.md#repeat-the-optional-browser-smoke); it requires Python Playwright and a Chromium build.

## Deployment, backup, and documentation

Findingfold is a **self-hostable pilot**: this repository does not deploy or host an instance for you. For a single-host pilot with one app process, a local persistent disk, and SQLite, see [deployment and operations](docs/deploy.md). To run it on Cloudflare Workers with a Durable Object workspace database and college Google Workspace sign-in, see [deploying on Cloudflare](docs/cloudflare.md).

For a friends pilot before any launch, see the [pilot playbook](docs/pilot-playbook.md). The deployment guide covers the HTTPS origin, Docker Compose and Caddy configuration, running behind an existing private gateway, a staging acceptance worksheet, and pilot growth limits.

- Backups and restores: [back up without stopping the app](docs/deploy.md#back-up-without-stopping-the-app) and [restore and reconcile](docs/deploy.md#restore-and-reconcile).
- Design rationale: [product brief](docs/product-brief.md).
- What was tested and what remains unverified: [verification notes](docs/verification.md) and the [review log](docs/review-log.md).

## Upgrading from Open Margin

Findingfold is the new name for the same project and the same workspace data. There is no rename migration to run. Stateful identifiers keep their legacy `open-margin` names so existing installs keep their database, Compose volumes, backups, and signed-in sessions; those identifiers are listed with reasons in [compatibility with existing Open Margin installs](docs/deploy.md#compatibility-with-existing-open-margin-installs). New exports and downloaded citations use Findingfold names.

## Pilot scope and boundaries

Findingfold targets a **single-instance, invite-only research pilot** for a small lab or team. Public snapshots are deliberately visible without an account. There is no third-party sign-in, automated email, raw file upload, institutional compliance certification, independent security audit, production load test, or user study. Validate the app on staging, rehearse restore, check proxy settings, and agree on data-handling rules before asking real users to trust it with sensitive material. Do not store participant records or other regulated research data in this pilot.

Source: <https://github.com/instictop-cmd/findingfold>
