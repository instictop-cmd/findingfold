# Friends pilot playbook

A one-to-two week, low-risk test of Findingfold with 5–10 people before a college launch. Use **synthetic or fictional research only**. Do not ask friends to put real unpublished data, participant records or personal information in this pilot.

## What you are testing

Findingfold is a structured research notebook, not a chat or file-sharing app. The pilot answers four questions:

1. Can a team go from a research question to a citable public release without help?
2. Do readers understand what is private and what publishing makes public?
3. Can an outside reader contribute something useful, and does the owner's decision reach them?
4. Would these people actually use it for a real project next semester?

## Before the pilot (about one hour)

1. Run the app with a temporary database:
   ```sh
   npm run demo
   ```
   Or run a normal server and share it through a temporary HTTPS tunnel:
   ```sh
   npm start
   # in a second terminal, if cloudflared is installed:
   cloudflared tunnel --url http://127.0.0.1:3000
   ```
   Only share the link with the pilot group. Stop the process when the pilot is over.
2. Create the following accounts (invite each person by code and have them register):
   - 1 workspace admin (you)
   - 2 faculty-like project owners
   - 2 student-like editors
   - 1 viewer
   - 2 outside readers who are *not* members of the project
3. Create one fictional project, for example: *"Does shade change the temperature on the walk to class?"* Add a short description and a few synthetic documents and sources.
4. Send each person a role sheet (below) and the feedback form link.
5. Agree on a bug channel (WhatsApp group, Discord or a shared sheet) and a cut-off date.

## Role sheets

**Workspace admin:** invite accounts, suspend/reactivate one test account, keep the server running, collect feedback.

**Project owner (faculty-like):** create a project, add members, write and revise a document, add sources, publish a release with a "What to check next" prompt, review a private contribution and record a decision.

**Editor (student-like):** edit the same document, deliberately create a save conflict, restore an older revision, add a source and a discussion reply, complete a task.

**Viewer:** read, export the project, try to edit (should be refused), and report whether the read-only state was clear.

**Outside reader:** open the public release while signed out, sign in, submit one private contribution, and later check the decision in **My contributions**. Report whether you understood that the contribution is private and not part of the release.

## Scripted scenarios (do them in order)

| # | Who | Task | What to observe |
| --- | --- | --- | --- |
| 1 | Admin + owner | Admin creates an invitation; owner registers and signs in. | Was the invite code easy to share? Any confusion about where to paste it? |
| 2 | Owner | Create a project with a question and description; add the student as editor and the viewer as viewer. | Did the new members find the project? Did the email/account step confuse anyone? |
| 3 | Owner + editor | Owner writes a notebook page. Editor edits it. Editor opens an old tab and saves again to trigger a conflict, then restores an old revision. | Was the conflict explained? Was any text lost? |
| 4 | Owner + editor | Add 2–3 evidence links with notes and stances, reference them from a revision, start a discussion thread, add and complete a task. | Did people understand evidence vs. notebook text vs. discussion? |
| 5 | Owner | Publish a release selecting one exact document revision, the referenced sources and a next-check prompt. | Did the release form make the public/private boundary clear? Was any private item (task, thread, unselected page) visible on the public page? |
| 6 | Reader + owner | Reader opens the public link signed out, signs in, sends a private contribution. Owner accepts or declines with a reason. Reader checks **My contributions**. | Did the reader expect their text to appear publicly? Did the decision reach them? |
| 7 | Everyone | Use a phone, refresh the page, sign out and back in, export the project JSON and download the citation. | Layout problems, lost state, confusing errors. |
| 8 | Admin + owner | Suspend/reactivate the editor. Archive and reopen the project. Offer ownership to another member and have them accept. Withdraw a release. | Were the consequences of each action understandable? Did the reader keep their receipt after withdrawal? |
| 9 | Admin | Back up and restore (Node server):
   ```sh
   node scripts/backup.mjs /tmp/pilot-backup.sqlite
   # stop the server, then:
   DB_PATH=/tmp/restored.sqlite node scripts/backup.mjs --restore /tmp/pilot-backup.sqlite
   DB_PATH=/tmp/restored.sqlite PORT=3001 npm start
   ```
   Sign in and confirm the project and revisions survived. | Is the recovery procedure something you could run without help? |

## Feedback form

Keep it short; send it after scenario 6 and again at the end.

1. What was the most useful thing you did in Findingfold?
2. Where did you get stuck or have to guess?
3. Did you always know what was private and what was public? Give an example.
4. Would you use this for a real research project next semester? Why or why not?
5. What one feature would make you stop using it (or make you switch to Google Docs + WhatsApp)?

Also ask separately: "Did anything feel too slow, break on your phone, or lose your text?"

## Metrics and exit criteria

Record, per person: scenarios completed without help, time to first published release, number of blocked steps, bugs found, willingness to use again (1–5).

**Ready to move to the college staging phase when:**
- Every scripted scenario was completed at least once by a non-admin user without you taking over their screen.
- No data loss, no private content visible on a public release, and no account able to see a project it is not a member of.
- The backup restored into a fresh database and the restored app signed in successfully.
- At least half the group says they would use it for a real project.
- The bug list is triaged: every crash, privacy issue and data-loss issue fixed; smaller UX issues written down.

**Stop and fix before inviting more people if:** anyone loses text on a conflict, a private item appears publicly, the app is unusable on a phone, or people cannot explain private room vs. public release after using it.

## After the pilot

Write a one-page result note: who tested, what they completed, the top five problems, and the decision (continue / redesign / stop). Keep it with the bug list. Then decide whether the next investment is the Cloudflare launch hardening, a missing feature (files, email notifications, discovery), or a product change.
