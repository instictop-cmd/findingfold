# Findingfold, in plain language

This is for you, the person running it, not for the researchers using it. It explains what exists today, what is still missing, and what only you can do.

## Live now

The app is deployed at **https://findingfold.instictop.workers.dev** on Cloudflare (account instictop@gmail.com). The first administrator account is `instictop@gmail.com`. College Google sign-in is not active yet because it needs OAuth credentials from Google Cloud Console.

## Letting students and faculty join

Sign in as an admin, open **Admin → Signup settings**, and enable **Google auto-signup**. With `srmap.edu.in` allowed, any college Google account can enter without an invitation. You can turn it off at any time; existing accounts keep working. Password signup is a separate switch and can stay off.

## What is built

**The app itself (Node + SQLite, the original):**
- Researchers sign in, create a private project, and work together: write notebook pages, add evidence links, discuss, track tasks.
- Every notebook save keeps an old version. If two people edit at once, one is told to merge instead of silently overwriting.
- The project owner can publish a frozen, public "release" with a citation and a "what to check next" prompt. Readers can send a private contribution back; the owner accepts or declines with a reason.
- 23 automated tests check all of this against the real server.

**The Cloudflare version (the launch target):**
- The same app logic runs on Cloudflare Workers. The database lives in a Cloudflare "Durable Object" (a small SQLite database Cloudflare keeps for you).
- College Google sign-in: only accounts in your allowed domain (`srmap.edu.in`) can sign in, and only if an administrator invited them first.
- Email queue: invitations, contribution notices, decisions and password resets are queued in the database and sent by a scheduled job through Resend (an email service).
- In-app notices page, and a password-reset screen.

## What is NOT built yet

- Uploading files (PDFs, datasets, images). Today evidence is a link plus a note.
- An admin dashboard with a list of users.
- Privacy policy, terms, and data-retention rules.
- Real backups, monitoring and alerts for a live deployment.
- The friends pilot has not been run yet.

## Where the research data lives

| When | Where |
| --- | --- |
| Friends pilot, running on your laptop or a server | One SQLite file on that machine (`data/open-margin.sqlite`). Back it up with `scripts/backup.mjs`. |
| Cloudflare launch | Inside your Cloudflare account: a Workspace Durable Object keeps the database; uploaded files (later) will go to R2; backups must be exported off Cloudflare on a schedule. |
| Sign-in | Google checks the college account. Findingfold stores only the verified email and Google's account ID, never your Google password or tokens. |
| Email | Resend receives the recipient address and message content to deliver it. |

## What I need from you

Four things are needed for a real college deployment; only the first two block sign-in:

1. **A domain and place to host it.** You need a hostname such as `research.srmap.edu.in` (or any domain you control), pointed at Cloudflare, with a Cloudflare account that has Workers access.
2. **Google OAuth credentials** for the college Google Workspace. That means a Google Cloud project with an OAuth client (web application), created by you or by college IT, plus the client ID and secret. The redirect address is `https://<your hostname>/api/auth/google/callback`.
3. **Permission from college IT** to use the college Google accounts and host the data. They will ask what data you store and who can see it; `docs/cloudflare.md` describes it.
4. **An email sender (optional but recommended).** A Resend account and an API key, with your domain verified, so invitations and reset links actually reach people.

## What you can do without me

- Run the friends pilot now with `npm run demo` (synthetic data, local only) using `docs/pilot-playbook.md`.
- Read `docs/cloudflare.md` for the deployment commands.
- Decide with your college whether student research data may be hosted on Cloudflare at all; that is a policy decision, not a technical one.

## What I can keep doing

- File uploads in R2.
- Admin dashboard.
- Privacy policy and terms drafts.
- A backup and restore procedure for the Cloudflare database.
- Whatever breaks during the pilot.
