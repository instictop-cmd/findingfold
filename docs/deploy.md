# Run an invite-only pilot

Use **one server, one app process and one local persistent disk**. This is a single workspace. It does not isolate multiple institutions, send mail, manage OAuth or support active replicas. SQLite runs in [WAL mode](https://www.sqlite.org/wal.html); do not mount the live database on shared network storage.

**Decide who can reach this host first.** The Compose configuration publishes HTTPS on the internet. The working rooms require membership, but published snapshots can be read without an account. For an entirely internal lab, use an organization-controlled private HTTPS gateway instead. Do not put participant records, protected data or secrets in this pilot.

## Run the local HTTPS preflight

From the project root, use Node 24 and OpenSSL with `req -addext` support:

```sh
npm run check
npm test
node scripts/preflight.mjs
```

The preflight starts the production-mode app on loopback behind a disposable TLS proxy. It trusts the generated certificate only for the test requests. It checks the real HTTPS origin, HSTS, secure session cookies, setup, invitation redemption, restart persistence and the streamed backup/restore path. It uses fictional accounts and temporary files, not your deployment configuration, real database or system trust store. It does not exercise Docker, Caddy or live certificate issuance.

## Compatibility with existing Open Margin installs

Findingfold is the new name for the same project and the same workspace data. There is no rename migration to run, and existing installs keep their data after updating the code. These identifiers intentionally keep their legacy `open-margin` / `margin` names because changing them would detach existing data, volumes or sessions:

| Identifier | Where | Why it stays |
| --- | --- | --- |
| Compose project name `open-margin` | `compose.yaml` | Compose derives network and default resource names from it. Keeping it preserves the `workspace`, `certificates` and `proxy_config` volumes and the proxy's certificate state across upgrades. |
| Default volume name `open-margin-data-01` (and the `open-margin-data-02` restore example) | `.env.example`, this guide | Existing deployments already have a volume with this name. Reusing it keeps the live database mounted instead of starting a blank workspace. |
| Container data path `/var/lib/open-margin/store/open-margin.sqlite` and mount `/var/lib/open-margin` | `Dockerfile`, `compose.yaml` | Existing named volumes already contain the database at this path. |
| Local database filename `data/open-margin.sqlite` | `server.mjs`, `scripts/backup.mjs`, `scripts/reset-password.mjs` | Existing local installs, backups and password-recovery commands use this default path. Set `DB_PATH` if you host the database elsewhere. |
| Session cookies `__Host-margin` and `margin_session` | `auth.mjs` | Keeping the cookie names lets signed-in users stay signed in across the rename. Renaming them would sign everyone out. |
| Backup scratch prefix `.margin-backup-` | `scripts/backup.mjs` | Temporary working directory inside the destination, removed after each run. No stored snapshot depends on the name. |

New user-facing names do change: the browser title, wordmark, metadata, invitation copy, server startup line (`Findingfold listening on ...`), JSON export filename (`findingfold-<projectId>.json`), and newly downloaded CSL citation publisher, id and filename (`Findingfold`, `findingfold-<snapshotId>`, `findingfold-citation-<snapshotId>.json`). Citations and exports downloaded before the rename remain valid, and nothing in existing databases is rewritten. Database table names and the `DOMAIN`, `SETUP_KEY` and `DATA_VOLUME` environment variable names are unchanged.

If you operate an existing install, keep your current `.env` (including its `DATA_VOLUME`) and Compose project directory as they are. Do not run `docker compose down -v`, point an existing install at a new volume, or change `DB_PATH` just because the product name changed. A fresh install can use the sample `open-margin-data-01` name or choose its own dedicated volume name.

## First deployment

Use a dedicated Linux host with an encrypted disk, Docker Engine and recent Docker Compose, OpenSSL, curl and a DNS hostname you control. Work from the project root. Use a separate staging host and fictional data for the first run.

1. Point the hostname's A record, and AAAA if used, to this host. Permit TCP 80/443 for [Caddy's certificate issuance and redirects](https://caddyserver.com/docs/automatic-https); UDP 443 is optional for HTTP/3. Do not publish port 3000.
2. Create a new `.env` using the fields in `.env.example`. Replace the sample hostname below. Use only the hostname, not a URL. Keep this file off Git and out of support logs. Shell variables [override the file](https://docs.docker.com/compose/how-tos/environment-variables/variable-interpolation/), so use a clean shell. The sample volume keeps its legacy `open-margin` prefix so existing installs stay attached to their data ([details](#compatibility-with-existing-open-margin-installs)).

```sh
unset DOMAIN SETUP_KEY DATA_VOLUME
(
  set -euC
  umask 077
  secret=$(openssl rand -hex 32)
  printf 'DOMAIN=%s\nSETUP_KEY=%s\nDATA_VOLUME=%s\n' \
    'research.example.org' "$secret" open-margin-data-01 > .env
)
```

3. Check the configuration without printing the interpolated secret. Build the app, validate the proxy and start both services:

```sh
docker compose config -q
docker compose build --pull app
docker compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile
docker compose up -d --wait
docker compose ps
curl -fsS https://research.example.org/api/health
```

4. Expect `{"ok":true}` over a trusted TLS connection. Open that same HTTPS hostname, complete setup with the secret from your protected file and save the administrator password in a password manager. The first account closes setup. The key is still required at startup; it is **not** a password reset mechanism. Never put it in a URL.
5. Create a single-use invitation for a known email address and give the token privately to that person. Tokens expire in 48 hours; reissuing one replaces the previous token for that address. There is no automatic proof of mailbox ownership. A workspace account alone does not grant access to a room.

The app image runs as a non-root user. Docker [populates a fresh named volume](https://docs.docker.com/engine/storage/volumes/) with a writable `store/` directory. Preserve `DATA_VOLUME`, the Compose project name and the proxy's certificate volume across updates. Never use `down -v` or volume pruning on this host. A fresh volume starts a blank workspace: **if setup reappears unexpectedly, stop the proxy and check the mount instead of registering again.**

Compose configuration, Caddy syntax and the app behind local HTTPS were checked. The container build and live DNS and ACME certificate issuance still need validation on your staging host. Only the assigned operator should have shell, Docker, backup and `.env` access. Docker access is effectively host-administrator access. Project owners and workspace admins do not otherwise need those privileges.

### Existing private gateway instead of Compose

Run `node server.mjs` under a dedicated service account on Node 24, with a process supervisor and a protected environment file. Set `NODE_ENV=production`, `HOST=127.0.0.1`, `PORT=3000`, `DB_PATH=/var/lib/open-margin/store/open-margin.sqlite`, `APP_ORIGIN=https://research.example.org` and a random `SETUP_KEY` of at least 32 characters. Create the parent directory owned by that account with mode 0700. The server does not automatically load `.env`.

Proxy the entire origin, not a subpath. Preserve Host, Origin, cookies and the server's security headers. Disable caching for API responses. Restrict access at the gateway, including to public snapshots if needed. Do not let the gateway log request bodies, secrets or search queries.

## Before admitting real users

- Check a second account can redeem its invitation only once. Verify editor and viewer permissions, a conflicting save and access from a signed-out window. Publish a harmless sample with a deliberately unselected page, check what a guest sees, then withdraw it. Withdrawal cannot retrieve copies already downloaded.
- Use a fictional member to check offboarding: suspend the account, reload a second browser that was already signed in, and attempt a fresh sign-in. Both must fail to get private access. Reactivate it and verify that it must sign in again. Archive a sample project and verify that writes and new contributions stop while already published releases and contribution receipts still work. Reopen it and recheck a write.
- Rehearse a handoff: offer an existing member ownership, verify nothing changes before they accept, then confirm the new owner can manage access and the original owner is an editor. On a separate harmless release, rehearse emergency withdrawal from an administrator account that is not a project member. Verify the public link stops working, the project owner sees the private reason, and the administrator still cannot read or export that project.
- Restart the app and confirm the same account and room still work. Complete the backup and restore drill below. Assign an operator for recovery and takedown requests. Decide retention and acceptable data types with your lab.
- Monitor external HTTPS health, errors, free disk, backup age and certificate renewal. Health checks confirm the HTTP service can read the database, not that writes or recovery work. Docker's restart policy does not restart an unhealthy process that stays alive.
- Apply per-client limits at a trusted gateway before wider exposure. The built-in counters use the connecting peer rather than trusting forwarded addresses. Behind Caddy, the pilot shares 1,200 API requests/minute, including 240 writes and 60 auth writes. Login is also limited to 10 attempts per email per five minutes. These in-memory limits reset on restart.

After admin setup, run the same quick infrastructure check from an authorized client even if you use a private gateway instead of Compose. Do not bypass the workstation's certificate checks:

```sh
node scripts/staging-check.mjs https://research.example.org
```

The checker makes one HEAD and two anonymous GET requests. It checks trusted TLS, HSTS, CSP, a healthy initialized app, and a signed-out session; it does not follow redirects, send credentials, or print responses. For an internal CA, configure your workstation's approved trust chain rather than disabling checks. An anonymous health response is not an admission, permissions or write test.

### Staging acceptance worksheet

Record the release tag or ZIP checksum, staging origin, date, operator and approver. Leave an item open until someone records the corresponding evidence. Keep credentials and private observations out of the worksheet.

| Gate | Evidence to record |
| --- | --- |
| Start the real target | On the intended Docker host, build the image, start Compose and record app and Caddy status. Verify the app can write to the intended named volume as its unprivileged user. Create a synthetic room, recreate the app container and confirm the room is still there. Confirm port 3000 is not reachable from the client network. |
| Check DNS and TLS | Resolve the hostname from a client, confirm the intended address, verify trusted ACME or organization-managed TLS and its renewal method, confirm HTTP redirects to HTTPS, and save the passing staging-check result. Inspect Secure and HttpOnly on a synthetic sign-in cookie. |
| Test admission and project access | Record results for the invite, viewer/editor, owner handoff, incident takedown and offboarding checks above. Confirm a guest only reads selected published material. |
| Restore from off-host | Restore the encrypted off-host snapshot into a named volume that did not previously exist. Sign in afresh, verify a known revision and publication state, and spot-check suspensions, project access and withdrawal. Record backup age (potential data loss) and restore time; agree on acceptable targets. |
| Set the pilot size and watch it | Record the approved teams, number of named users, planned rooms, concurrent-session expectation and permitted data types. Give one operator and a backup operator the incident and takedown contacts. Verify alerts for HTTPS health, server errors, disk space, stale backups and certificate expiry. Exercise one synthetic alert. |
| Rehearse rollback | Record the previous release, volume and compatible verified backup. Rehearse closing traffic, switching to the last known-good release and data, validating HTTPS and permissions, and then reopening traffic. Name the person who makes the go/no-go decision. |

Start with one lab and low-risk data, not an open registration launch. A successful local test or hard write quota is not measured capacity. Measure response times and resource use with representative staging traffic before increasing the number of rooms, participants or stored revisions. Keep the current release closed to real users if any gate is unverified.

### Room growth limits

| Per project | Hard write limits |
| --- | --- |
| People | 100 members, including the owner |
| Notebook | 64 documents and 1 MiB across current titles and bodies; 2,048 saved revisions and 8 MiB across historical titles, bodies and revision notes |
| Evidence | 160 linked sources and 768 KiB across source titles, links and notes |
| Discussion and tasks | 96 threads; 384 replies; 2 MiB of discussion text; 250 tasks |
| Published editions | 40 total editions including withdrawn ones; 8 MiB cumulative frozen JSON; 2 MiB per edition |

The byte counts use UTF-8 stored text or snapshot JSON, not HTTP response size or disk use. Exceeding a cumulative room limit returns `409 room_limit`; an individual edition over 2 MiB is rejected separately. Reading, exporting, archiving and withdrawing remain available. Do not raise limits on an untested host or create duplicate accounts to get around them. Plan another project for a genuinely separate research question if one room reaches its useful lifetime.

## Offboard a researcher or close a project

- **One project:** The project owner can remove a member or make them a viewer in **People**. This does not change access to any other project. Keep the installation administrator account for administration, not routine research, and give new collaborators the lowest project role that lets them do their work.
- **The whole workspace:** The workspace administrator can open the account menu, choose **Manage accounts**, and select **Suspend access** or **Restore access** for a researcher's email. Suspension revokes that person's active sessions and blocks new sign-ins without removing projects, membership, attribution or earlier contributions. Reactivation lets them sign in again; it does not revive old sessions. Check and narrow project access before reactivation. Suspension cannot be used on the installation administrator.
- **A project ending:** The project owner can choose **Archive project** from the project header. This pauses editing, new releases and new contributions. Owners can still manage member access, decide existing submissions and withdraw releases. Archive is not withdrawal or deletion: existing releases remain public and members can still read and export the project. Use **Reopen project** to resume work.

**Hand off ownership before a planned departure.** In **People → Ownership handoff**, the current owner selects **Offer ownership**, chooses an active editor or viewer and supplies a reason. The recipient can accept or decline from the same section. The owner can cancel a pending offer. On acceptance the recipient becomes owner; the former owner remains an editor. The new owner can manage existing private contributions and decisions. The handoff works on archived projects too, but both accounts must still be active when it is accepted. It does not let a workspace administrator assign themself to a project.

**Emergency public takedown.** If a harmful or mistakenly public release needs to come down and the project owner is unavailable, the workspace administrator can open its public release page, choose **Emergency withdrawal**, supply a private reason, acknowledge the action, and choose **Withdraw public release**. This closes the public link and future responses without changing the underlying project or broadening the administrator's private access. The database records who acted, when and why; only the project owner can see the reason in the app's project view. Keep the reason brief and exclude confidential details, passwords or raw research data. Do not log request bodies at the reverse proxy. Verify the link from a signed-out browser. The previous edition cannot be reopened, and copies readers saved cannot be retrieved.

For compromised accounts, suspend access first. If the owner is already unavailable or suspended, emergency withdrawal does not transfer ownership. Follow your lab's recovery process rather than silently taking the project over. Suspension, archive and withdrawal are not data erasure. Keep a protected operator record of access changes and any decisions that must be reconciled after a restore.

## Back up without stopping the app

Take a snapshot daily and before upgrades. Allow space for another full database on both the app volume and backup destination. The script uses [SQLite's online backup API](https://nodejs.org/api/sqlite.html), checks integrity and foreign keys, and removes sessions and pending invitations **only from the copy**. It refuses an uninitialized workspace. Never copy just the live `.sqlite` file or use a room's JSON export for disaster recovery.

```sh
(
  set -eu
  umask 077
  base="$HOME/findingfold-backups"
  mkdir -p "$base"
  chmod 700 "$base"
  run=$(mktemp -d "$base/$(date -u +%Y%m%dT%H%M%SZ).XXXXXX")
  docker compose exec -T app node scripts/backup.mjs - > "$run/workspace.sqlite.partial"
  test -s "$run/workspace.sqlite.partial"
  mv "$run/workspace.sqlite.partial" "$run/workspace.sqlite"
  (cd "$run" && sha256sum workspace.sqlite > SHA256SUMS)
  printf 'Saved %s\n' "$run"
)
```

Treat a failed command or a `.partial` file as a failed backup. The finished file still contains private notes, addresses and password hashes. Transfer it and its checksum to access-controlled, encrypted off-host storage. Keep the deployment configuration separately. Automate this procedure with your host's scheduler and alert on failure; nothing in Compose schedules it. Test a restore monthly and after schema changes.

Without Docker, use `DB_PATH=/absolute/live.sqlite node scripts/backup.mjs /secure/new-copy.sqlite`. The destination must not already exist. Use a local filesystem that supports hard links.

## Restore and reconcile

Only use a trusted snapshot from this application. A checksum detects damage, not a malicious replacement. Restore the matching release in isolation first. Verify the administrator can sign in, inspect recent revisions, and reconcile membership changes, ownership offers and transfers, suspensions or reactivations, password resets, project archives or reopenings, and snapshot withdrawals or emergency takedowns made **after** the backup. Otherwise previously removed access or public content could return. If you changed the restored workspace, take a fresh snapshot of that reconciled copy before switching over.

For a rehearsal without Docker, use a fresh private directory and the matching Node 24 release:

```sh
DB_PATH=/secure/rehearsal/findingfold.sqlite node scripts/backup.mjs --restore /secure/workspace.sqlite
```

For a Compose cutover, stop public traffic first. If the current app is readable, save a final backup before stopping it. Keep the original volume untouched. Replace the archive path and choose a **new** volume name:

```sh
archive=/secure/verified-backup
(cd "$archive" && sha256sum -c SHA256SUMS) && \
  docker compose stop caddy && \
  docker compose stop app && \
  DATA_VOLUME=open-margin-data-02 docker compose run --rm --no-deps -T app \
    node scripts/backup.mjs --restore - < "$archive/workspace.sqlite"
```

Only after `Restored and verified.` update `DATA_VOLUME` in `.env` to that exact new name. The script refuses to replace an existing database or stale sidecar. Start the app alone and check the administrator exists:

```sh
docker compose up -d --force-recreate --wait app
docker compose exec -T app node -e "fetch('http://127.0.0.1:3000/api/session').then(r=>r.json()).then(x=>process.exit(x.setupRequired===false?0:1))" && \
  docker compose up -d --wait caddy
```

Recheck HTTPS and permissions. Everyone must sign in again; send new invitations if appropriate. If checks fail, keep traffic closed. Return to the last working app release and its original volume, or another verified backup. Never roll older code over a changed database in place.

## Password recovery and upgrades

Verify the account holder through a trusted channel, save a backup, then use a private terminal. The reset command prompts without echoing the password and revokes that account's sessions.

```sh
docker compose stop caddy app
docker compose run --rm --no-deps app node scripts/reset-password.mjs researcher@example.org
docker compose up -d --wait
```

For a native service, stop it and run `DB_PATH=/absolute/live.sqlite node scripts/reset-password.mjs researcher@example.org` as its service account. Never pass a password on the command line.

For updates, keep the previous release and snapshot together. Review and refresh the pinned Node and Caddy image digests for security updates. Test the new release against a restored copy before the maintenance window. After a final backup, stop traffic, rebuild with `docker compose build --pull app`, then `docker compose up -d --force-recreate --wait` and repeat the admission checks. This is a single-host release, so plan for downtime.
