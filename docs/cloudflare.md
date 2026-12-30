# Deploy Findingfold on Cloudflare

The Cloudflare deployment runs the same `auth.mjs` and `research.mjs` logic as the Node server, but inside a single **Workspace Durable Object** with SQLite storage (`worker/workspace.mjs`). `worker/index.mjs` serves the static app and forwards API requests; `worker/do-db.mjs` adapts Durable Object SQLite to the database interface the shared logic already uses.

Why not D1: D1 has no interactive transactions, and Findingfold relies on them for owner uniqueness, revision conflicts, one-use invitations and release freezing. Durable Object SQLite provides synchronous transactions, so the tested logic runs unchanged. One workspace instance is plenty for a college pilot; requests to it are serialized, exactly like the single SQLite database on the Node server.

## What gets stored where

| Data | Location |
| --- | --- |
| Users, sessions, invitations, projects, notebook revisions, evidence, discussions, tasks, releases, private contributions, OAuth identities | Workspace Durable Object SQLite storage (Cloudflare-managed, encrypted at rest, replicated) |
| App shell (`index.html`, `app.js`, `styles.css`) | Worker static assets, deployed from `public/` |
| Google OAuth client secret, setup key | Worker secrets (`wrangler secret put`) |
| Uploaded research files (planned) | R2 bucket, private, served only through the Worker |
| Backups | Encrypted SQLite exports stored off Cloudflare (see below) |

Do not treat Durable Object storage as a backup: an accidental delete is replicated too. Keep independent backups.

## First deploy

Prerequisites: a Cloudflare account with the Workers paid plan for Durable Objects, `npm install` in this repository, and Node 24 for the local checks.

```sh
npx wrangler login
npx wrangler deploy
npx wrangler secret put SETUP_KEY          # at least 32 random characters
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
# Variables (not secrets) live in wrangler.toml: APP_ORIGIN, ALLOWED_EMAIL_DOMAINS
```

Set `APP_ORIGIN` to the exact public HTTPS origin (for example `https://research.yourcollege.edu`) and `ALLOWED_EMAIL_DOMAINS` to the college domains, comma separated (for example `college.edu,students.college.edu`). Attach the custom domain in the Cloudflare dashboard (Workers → findingfold → Settings → Domains & Routes). Cloudflare terminates TLS and forwards requests to the Worker.

Open the HTTPS origin and complete first-admin setup with the setup key. The Workspace Durable Object is created on first request and keeps its data across deploys.

## Google Workspace sign-in

1. In Google Cloud Console create a project (or ask college IT to), configure the OAuth consent screen for the college Workspace, and create an OAuth client of type **Web application**.
2. Authorized redirect URI: `https://<your-origin>/api/auth/google/callback`.
3. Scopes: `openid`, `email`, `profile`. If the consent screen is **Internal** to the Workspace, only college accounts can consent; Findingfold additionally checks the allowed domains server-side.
4. Put the client ID and secret into Worker secrets as above.
5. People join in one of two ways:
   - **Invitation:** an administrator invites a college email with **Invite researcher** (or the API). The first Google sign-in with that exact address creates the linked account.
   - **Google self-signup:** in **Admin → Signup settings**, enable "Let college accounts sign in with Google and create their account automatically". Then any verified Google account in the allowed domains (`srmap.edu.in`) can join without an invitation. Allowed domains come from the signup domain list, or from `ALLOWED_EMAIL_DOMAINS` when that list is blank. Turn it off to return to invitation-only access.
   Other domains are always refused, with or without self-signup.

The sign-in page shows **Continue with college email**. The password form stays available as a break-glass path for the administrator.

## Email

Email leaves through [Resend](https://resend.com) (or another API provider; `worker/email.mjs` is the only integration point). Requests never send mail directly: they queue messages in the Workspace database (`email_outbox`), and the scheduled Worker run (every 10 minutes, see `[triggers]` in `wrangler.toml`) delivers them with retries. Invitations, contribution notices, decisions and password resets use this queue.

```sh
npx wrangler secret put RESEND_API_KEY
# MAIL_FROM is a plain var in wrangler.toml, e.g. "Findingfold <no-reply@yourcollege.edu>"
```

Verify your sending domain with Resend and add its SPF, DKIM and DMARC records in Cloudflare DNS. Without `RESEND_API_KEY` messages stay queued instead of being lost.

## Notifications and password reset

- Signed-in members get in-app notices for new private contributions (to project owners) and decisions (to contributors), at `#/notifications`, plus the same events by email when `RESEND_API_KEY` is set.
- **Forgot password?** offers email recovery when `APP_ORIGIN`, `MAIL_FROM` and `RESEND_API_KEY` are set. Otherwise it directs users to the workspace administrator. Verify delivery with a test mailbox after configuring the sender.
- For a valid email, the configured request endpoint returns the same response whether or not an account exists. Reset links expire after 30 minutes. Successful confirmation invalidates all outstanding links and sessions for that account. The self-hosted Node server uses the operator reset script.

## Local development and tests

```sh
npm test                 # Node server tests, Worker tests and the full Worker workflow
npm run worker:test      # only the Cloudflare runtime tests
npx wrangler dev         # run the Worker locally at http://127.0.0.1:8787
```

`test/worker-workspace.test.mjs` runs a complete research workflow through `wrangler dev`: setup, invitation, project, evidence-linked notebook revisions with a conflicting save, publication, a private reader contribution and decision, withdrawal, receipt retention and restart persistence.

The Google OAuth flow can be checked locally against a fake Google endpoint with `node qa/oauth-preflight.mjs` (needs `wrangler`; no real Google account or network access).

## Backups and restore

Create a scheduled export of the Workspace database. The durable object's SQLite API supports reading the database from inside the Worker; a small admin-only Worker route or a one-off `wrangler` script can stream `VACUUM INTO`/`sqlite3_backup` output to R2, then download and encrypt it off-site. Keep at least 30 days, test a restore monthly, and store a copy outside the Cloudflare account.

## Limits to watch

- One Durable Object serializes all workspace writes. That is appropriate for hundreds of college users but needs measurement before a whole-college rollout.
- Durable Object SQLite storage limits and Worker request limits apply; see Cloudflare's current documentation.
- Rate limiting in the Durable Object is per-instance and in memory; put Cloudflare rate-limiting rules at the edge before wider exposure.
- Workers CPU time per request is limited. PBKDF2 password hashing (admin break-glass only) is the most expensive path; college sign-in uses no password hashing.

## Security notes

- Cloudflare account access is effectively workspace access: enable 2FA and limit who holds the account, the Worker secrets and the deployment token.
- Sessions use HttpOnly, SameSite=Lax cookies; `__Host-` prefixed cookies are used on HTTPS.
- Google access tokens are never stored; only the Google subject ID and verified email are linked to an account.
- There has been no external security audit. Keep pilot data low-risk and agree data-handling rules with the college before launch.
