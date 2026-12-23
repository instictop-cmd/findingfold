# Findingfold

### GitHub for research questions — without the public issue tracker.

Someone has a question they cannot answer alone. Another person has the skill to check it. Findingfold gives that exchange a home: a private room for the team, a citable public release for the finding, and an optional “What to check next” prompt for the reader who wants to help.

![Findingfold private research room and public library, shown with fictional demo data](../preview.png)

## The idea in one table

| GitHub idea | Findingfold today |
| --- | --- |
| Repository | A private project room with a question, notebook, evidence, discussions, and tasks |
| Commit history | Numbered notebook revisions with conflict detection and restore |
| Release | An immutable public snapshot of selected revisions and evidence |
| Issue or call for help | An optional “What to check next” prompt on a public release; it must be present for readers to contribute |
| Maintainer review | The project owner accepts or declines a private contribution with a written reason |
| Citation | A text citation and CSL JSON download for every edition |

There is no public issue thread. A reader sends a **private contribution** tied to a release. The owner decides, the reader keeps a receipt, and the private room stays private.

## Who it is for

- **SRM AP students and faculty researchers** (teachers and lab mentors) working in small project teams.
- **Student researchers** who want a shared place to collect sources and write together.
- **Readers and contributors** who want to help with a specific check without joining the private room.
- **Teachers and lab mentors** running an invite-only pilot on one server or Cloudflare.

The current pilot is focused on SRM AP students and teacher-researchers. On Cloudflare, college Google sign-in is limited to invited accounts in the allowed domain (`srmap.edu.in` by default).

## What a project looks like

1. **Start with a question.** Create a private project with a title, research question, and optional description. Move it through stages such as Question, Researching, Writing, Review, and Published; changing a stage never publishes anything.
2. **Work in the room.** Invite editors and viewers. Write notebook pages, attach evidence links to notes and specific revisions, discuss open points, and track tasks. Owners can archive, reopen, or hand off ownership with the recipient's consent.
3. **Keep a reliable history.** Each notebook save creates a numbered revision. A stale save is rejected instead of overwriting someone else's work, and restoring an older draft appends a new revision. Compare history and review private contributions in the project inbox.
4. **Publish a release.** Pick exact document revisions and evidence, add a summary, and optionally write one “What to check next” prompt. Releases are immutable, can be cited in text or downloaded as CSL JSON, and earlier editions stay citable. Withdrawal closes the public link, including emergency withdrawal by an installation administrator without private-room access.
5. **Let a reader pick it up.** A signed-in reader sends a private observation or proposed check. The owner accepts or declines with a written reason, and the reader keeps a receipt even if the release is later withdrawn. New editions can link to earlier ones without exposing withdrawn editions.

## What you can do today

- Run a private research room with owner, editor, and viewer roles.
- Save revision history, compare versions, restore old drafts, and attach evidence to exact revisions.
- Publish selective, immutable releases with citations and linked follow-up editions.
- Receive private reader contributions and record reasoned decisions.
- Hand off project ownership with consent, archive and reopen projects, and withdraw public releases.
- Run locally on Node.js + SQLite, or on Cloudflare Workers + Durable Objects with invited Google Workspace sign-in and queued email.

## What is not built yet

Findingfold does **not** currently have:

- A public board where anyone can raise a research topic as an issue.
- A marketplace or matching system where students claim open topics.
- Public comment threads on releases.
- Raw file uploads such as PDFs, datasets, or images. Evidence is a link plus a note.
- An admin dashboard, automated off-Cloudflare backups, external security audit, production load test, or completed user study.

If you want a public topic-and-contributor marketplace, treat it as a future product idea, not current behavior. The working loop today is **private room → public release → private follow-up → recorded decision**.

## Try it locally

Requires **Node.js 24** (`>=24.0.0 <26`). No `npm install` is needed for local use.

```sh
git clone https://github.com/instictop-cmd/findingfold.git
cd findingfold

npm run demo   # synthetic demo, temporary database, fictional accounts
```

Open the printed `http://127.0.0.1:<port>` URL and sign in with one of the fictional accounts in the terminal. Stop the process to discard the demo database.

For a blank workspace:

```sh
npm start      # http://127.0.0.1:3000
```

The local database is saved at `data/open-margin.sqlite` (legacy filename kept for compatibility).

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | HTML, CSS, vanilla JavaScript |
| Local server | Node.js 24 (`node:http`, built-in `node:sqlite`) |
| Local database | SQLite in WAL mode |
| Cloudflare | Workers, static assets, Workspace Durable Object (SQLite) |
| Sign-in | Email + password locally; Google Workspace OAuth on Cloudflare |
| Email | Resend through a queued scheduled Worker job |
| Deployment | Docker Compose + Caddy, or Wrangler |
| Tests | Node.js test runner, local preflight, optional Python Playwright smoke test |

## Verify it

```sh
npm run check
node --test --test-concurrency=1 test/integration.test.mjs test/email.test.mjs
node scripts/preflight.mjs          # needs OpenSSL
```

For the full suite including Cloudflare Worker tests, run `npm install && npm test`.

## Privacy and pilot limits

- **Private by default:** question, drafts, unselected material, revision history, discussions, tasks, members, reader contributions, and decisions.
- **Public only when published:** selected revisions and evidence, title, summary, author display name, date, linked editions, and the next-check prompt if one was added.
- **Pilot only:** start with synthetic or low-risk data. Do not store participant records, regulated data, or secrets.
- **No external audit or load test yet:** validate on staging and rehearse backup and restore before inviting real users.

## Learn more

- [Plain-language operator guide](../getting-started.md)
- [Product brief](../product-brief.md)
- [Deployment and operations](../deploy.md)
- [Cloudflare deployment](../cloudflare.md)
- [Friends pilot playbook](../pilot-playbook.md)
- [Verification notes](../verification.md)
- [Review log](../review-log.md)

Findingfold is the new name for Open Margin. Existing installs keep their data and legacy identifiers; no rename migration is needed. See [compatibility with existing installs](../deploy.md#compatibility-with-existing-open-margin-installs).
