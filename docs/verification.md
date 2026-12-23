# Verification notes

Findingfold (formerly Open Margin) is a clean-room, single-instance candidate for a small invite-only pilot. No real workspace or participant data were used in QA. The demo is synthetic.

## Evidence

- Runtime: Node.js 24.24.0. SQLite files were created in temporary directories; synthetic users signed in through the browser and the HTTP API.
- API/operations: 27 integration cases pass, covering admission, origin checks, roles, save conflicts and restore, selective publication, private responses, ownership, withdrawal, lineage, room quotas, scoped password recovery, online backup/restore, and evidence file uploads with private/public access rules. The full suite (including Cloudflare Worker runtime and email tests) runs with `npm test`.
- Rebrand verification: after the rename to Findingfold, `npm run check`, `npm test` (23 passing), `node scripts/preflight.mjs`, and the optional Chromium smoke (`qa/browser-smoke.py`, run with Playwright's Chromium headless shell) were rerun on Node.js 24.24.0. The browser smoke confirmed the Findingfold title, wordmark and footer tagline on the public library, and the new CSL citation publisher, id and filename; no page or console errors were reported. `docs/preview.png` was regenerated from that synthetic demo workspace.
- HTTPS: local Caddy 2.11.9 with a temporarily trusted loopback certificate and Node in production mode passed health, first-admin setup, Secure/HttpOnly session cookies, invitation, and persistence after restart. Compose configuration and Caddy syntax were validated. This is not evidence of live DNS, ACME issuance, a built container image, or a hosted deployment.
- Chromium: the synthetic flow reached the library, signed in, opened the workspace and all six content tabs, viewed document history, saved a revision, and published it through the UI. Tested widths 320, 390, 768, 1024 and 1440 CSS px with no page console errors in the checked flow.
- Local production HTTPS/recovery: the shipped preflight ran successfully. The anonymous staging checker also ran through a real loopback Caddy proxy with a disposable trusted certificate. Target Docker, external DNS/ACME, real multi-user load, and target-host recovery remain separate gates.
- Review scores and what changed between rounds: [review log](review-log.md).

## Compatibility names

The rename retains legacy Open Margin identifiers for existing data, volumes, sessions and restore paths. The retained names and why they stay are listed in [compatibility with existing Open Margin installs](deploy.md#compatibility-with-existing-open-margin-installs).

## Release boundaries

There is no external security audit, production load test, or user study. On public release, the explicitly selected material and the publishing name are visible to anyone; withdrawal cannot remove copies already saved. Start with a small, low-risk pilot. Do not collect identifiable participant records, restricted datasets, or protected research until your institution’s controls and agreements are in place.

Use staging to verify container execution, monitoring, backups, restore, and access against your actual domain before real data or public promotion. See [deployment](deploy.md).

## Pilot sizing sample

On the cloud test computer, one loopback client loaded one synthetic room 25 times after seeding 24 documents (48 revisions), 18 sources, six threads with 24 replies and 16 tasks. The room payload was about 113 KB; these sequential, warmed reads measured **3.04 ms median and 5.79 ms p95**. Its 306 KB archive exported in **16.82 ms**. These are local measurements, not production latency, concurrency, a service-level target, or permission to widen the pilot. Repeat the exercise on the actual host with a representative synthetic room.


## Repeat the optional browser smoke

The runtime and `npm test` do not need Playwright. For the optional browser suite, install Python Playwright and its Chromium in a development environment. Then run from this repository:

```sh
python -m playwright install chromium
python qa/browser-smoke.py qa-output
```

If using an existing compatible headless Chromium, set `CHROMIUM_PATH` instead. The smoke launches a new loopback-only synthetic workspace with a temporary database, checks sign-in, protected reading, revision/source selection, publishing, a private submission and reasoned decision, withdrawal receipts, archive behavior, responsive layouts, and the citation download. The output directory contains only synthetic browser screenshots. The test does not deploy anything or use a real account.
