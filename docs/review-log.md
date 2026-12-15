# Critique and revision log

This is an engineering review, not evidence of external user research, a security audit, or a public deployment. Reviewers assess the single-instance, invite-only pilot described in the product and deployment docs. Each reviews several aspects, regardless of specialty.

| Aspect | Points | Evidence |
| --- | ---: | --- |
| Use and feel | 20 | Readable responsive layout, feedback, navigation, keyboard/accessibility basics |
| Workflow | 25 | Private project through collaboration, document history, and deliberate release |
| Research fit | 20 | Research questions, evidence, explanation and provenance, citation and portability |
| Privacy and reliability | 20 | Server-enforced access, data minimization, safe publication, recovery and regression tests |
| Pilot launch readiness | 15 | Clean setup, realistic deploy path, docs, honest remaining operational requirements |

Each round reports each reviewer's score out of 100 and the improvements made before the next round. Exit bar: at least five complete rounds and every reviewer at 95 or above. Scores are judgments against the pilot scope, not a guarantee.

## Round 1 · Initial integrated build

| Product | Platform | Domain | Interface | Testing | Operations |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 71 | 82 | 78 | 82 | 76 | 81 |

Revisions before round 2: fixed mislabeled optional fields and small-screen overflow; bound publication to exact reviewed document revisions; made source URLs fully visible in the publication review and required extra acknowledgement for query strings or fragments. Added the public next-check API and release display. All 12 integration cases and the Chromium editing and publication journey passed. An additional review was needed to ensure a publisher could author the next check in the UI itself.

## Round 2 · Publication and responsive review

| Product | Platform | Domain | Interface | Testing | Operations |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 83 | 88 | 86 | 84 | 88 | 85 |

Reviewers found that the API and release reader supported a next check but the authoring form omitted it. They also identified a dead end between reading the next check and offering to help. Revisions in progress: expose the field, search projects by stage before pagination, and add a private submission and reasoned owner decision flow for registered readers.

## Round 3 · Reader-to-owner research loop

| Product | Platform | Domain | Interface | Testing | Operations |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 90 | 90 | 90 | 89 | 90 | 89 |

The previous revisions passed 14 integration tests and a browser journey covering authoring a next check, reader sign-in and return, a private response, and an owner’s decision with a reason. Revisions before round 4: preserve the submitting reader’s own receipt and decision after withdrawal without resurfacing the withdrawn release, and show owners a pending count with a direct route to their contribution inbox.

## Round 4 · Private follow-through

| Product | Platform | Domain | Interface | Testing | Operations |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 92 | 92 | 93 | 91 | 91 | 91 |

Revisions before round 5: attach an ordered set of evidence references to each notebook revision; preserve references when restoring or merging; require owners to select referenced evidence independently during publication; remap references to public IDs. Completed projects can be archived and reopened. Admin offboarding suspends login and existing sessions without erasing research, and pending-review notices refresh after decisions. 17 integration cases and matching browser workflows passed.

## Round 5 · Research integrity and stewardship

| Product | Platform | Domain | Interface | Testing | Operations |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 93 | 94 | 95 | 93 | 94 | 94 |

The five-round minimum was met, but not the updated score threshold. Review identified a continuity gap when a sole owner is suspended, and a citation gap when an edition is corrected. Revisions in progress: consented ownership transfer, audited emergency withdrawal without access to private material, linked public follow-up editions, and a repeatable production-mode HTTPS preflight.

## Round 6 · Continuity and operational preflight

| Product | Platform | Domain | Interface | Testing | Operations |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 94 | 95 | 96 | 94 | 95 | 96 |

Owners can transfer their room only with the recipient’s consent. Workspace administrators can remove a public edition for an explicit emergency reason without acquiring access to its private room. Earlier editions keep their citations and content; readers can see explicitly linked follow-ups. All 20 integration tests and the local HTTPS backup/restore preflight passed. The staging host and its actual domain, Docker volume, backups and alerts were not thereby verified.

Revisions before round 7: bridge visible editions over withdrawn intermediates without exposing withdrawn IDs, titles, content or notes; bound room and export growth; add a portable citation format and a target-host staging acceptance worksheet.

## Round 7 · Bounded rooms and citation continuity

| Product | Platform | Domain | Interface | Testing | Operations |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 95 | 96 | 97 | 95 | 95 | 97 |

All six reviewers cleared the 95/100 bar on the seventh round. The room budgets and exact UTF-8 checks are enforced within transactions. An interrupted chain of public editions now points across withdrawn intermediates without revealing them. Citations can be downloaded as CSL JSON. Keyboard and small-screen paths passed in Chromium. The host acceptance worksheet and HTTPS checker are included; reviewers did not claim the app had been deployed or tested with a real cohort.

Residual limits: staged hosting and multi-user capacity remain unverified, retention needs an operator policy, owners should coordinate a handoff directly with the recipient, and the packaged app does not automatically promote accepted submissions into publicly credited revisions.
