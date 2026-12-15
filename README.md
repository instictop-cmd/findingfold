# Open Margin

**A research workspace that opens with a question, not a file tree.**

Keep the working notebook, source evidence, decisions, and collaborators together. Invite people into a private working room. When a draft is ready to share, publish a separate, read-only snapshot containing only the material you select.

Open Margin is a standalone, independently implemented research workspace. The name is a working label.

![Open Margin private research room and mobile public library, shown with fictional demo data](docs/preview.png)

## Try it locally

**Requires Node.js 24 LTS.** The runtime uses the built-in HTTP server and SQLite. There is no package install required.

```sh
npm run demo
```

Open the loopback address shown in the terminal and sign in with one of the synthetic demo accounts shown there. The example is a fictional field study; none of its observations are real. The demo uses its own temporary database, and stopping the process discards it. Do not use the demo command to host real projects.

For a blank local install:

```sh
npm start
```

Open `http://127.0.0.1:3000` and complete the first-user setup. The database is created locally. Only the first administrator can bootstrap the installation. Subsequent signups use single-use, email-bound invitations issued by an administrator.

## A typical workflow

1. Open a room with a research question and an initial description.
2. Add notebook pages. Saves create numbered revisions; a stale save is rejected rather than silently overwriting a collaborator’s edits.
3. Collect evidence as links with notes. Attach references to particular notebook revisions, not just to the room. Use discussion and tasks for unresolved decisions and the next work.
4. Add collaborators as editors or viewers. Rooms are private; ownership and roles are enforced by the server. Archive a finished room to pause new work without removing the published record.
5. Select pages and sources for an immutable public snapshot. Share the edition, not the working room. Add a concrete next check if you want input. Registered readers can respond privately and receive a reasoned decision, even if the public release is later withdrawn.
6. Earlier editions stay citable, and readers can download a CSL JSON citation. Export the room as JSON when you need a portable record. Private submissions from readers are not included in room exports.

## Verify and deploy

```sh
npm run check
npm test
```

See [deployment and operations](docs/deploy.md) for the HTTPS origin, bootstrap configuration, persistent disk and backup procedure. See [product brief](docs/product-brief.md) for the design rationale and [verification notes](docs/verification.md) for what was actually tested.

This package targets a **single-instance, invite-only research pilot**. Public snapshots are deliberately visible without an account. There is no third-party sign-in, automated email, raw file upload, institutional compliance certification, or independent security audit. Deploy to staging, test restore and proxy settings, and agree on data-handling rules before asking real users to trust it with sensitive material. Do not store participant records or other regulated research data in this pilot.
