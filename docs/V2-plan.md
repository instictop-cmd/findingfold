# Findingfold V2 plan

**Selected layout B · `findingfold-v2` · baseline `d968424`**

Findingfold V2 helps a student at SRM AP pick up a question from an earlier team, run the next check, and publish a result readers can trace to the exact edition that started it.

Start with one faculty-led cohort and the research continuity workflow. The current branch already has a searchable Open questions view, fixed releases, private contributions, and edition history inside a project. The working app links an original release to follow-ups by other teams. See the [evidence and experiment](research/v2-research-continuity.md) and [proposed success measures](GOALS.md).

## First release

1. **Discover.** Use the existing Open questions list. A row leads with the question and shows the source release and its authors. Reading a release shows the finding, its evidence, and a specific next check.
2. **Choose how to help.** Keep **Contribute privately** for an observation or source to send to the existing team. Offer **Start a follow-up** for a separate study. Explain who can see each action before the student confirms.
3. **Start a private project.** Open a creation form with the next check as an editable starting question and a link to the exact source edition. Use the existing notebook, membership and evidence flows. The link carries provenance. The student supplies their own methods and evidence.
4. **Publish a linked release.** Show the source edition, the follow-up authors, the chosen content and the audience in the publication preview. Use the existing edition and citation mechanics. Show **Builds on** on the follow-up and **Follow-ups** on the source once the new release is visible to the reader.

**Example with synthetic data.** A student finds the shaded-walk study, checks whether time of day explains the difference, then publishes a paired measurement. The result links to the original protocol. Each edition keeps its own credits and citation.

## Proposed design principles

In priority order. These are draft decision rules for Shubham to review before they become canonical.

| Principle | Tradeoff it resolves | Example |
|---|---|---|
| P1 — Publish deliberately | Favor explicit selection and a named audience whenever sharing could expose more than the author intended. | The source page lists published follow-ups only. A private follow-up never appears there. |
| P2 — Cite the edition | Prefer a link to the exact published edition when a project link would be easier to maintain or explain. | Later corrections never change the source edition of an existing follow-up. |
| P3 — Give authorship explicitly | When credit can be inferred or confirmed, require confirmation. | The source authors are credited in the source reference. The follow-up team confirms who wrote the new work. |
| P4 — Lead with the next action | When space is limited, show the action the reader came to take and keep secondary controls close to their context. | A phone reader reaches the check and next action before navigating an edition history. |
| P5 — Reuse the workflow | When two approaches can deliver the task, use the existing notebook, publishing and permissions until a usability test identifies a gap. | Start a follow-up with the existing project form and a source reference. |

## Unslop direction

- **Product.** A campus workspace for students and faculty to verify and continue earlier research.
- **Character.** Studious, readable, understated.
- **World.** Black and white campus field reports. Use type, spacing and thin rules to separate the evidence from the actions.
- **Moments.** A release shows the evidence behind a claim. Its follow-up shows the exact edition and the next check.
- **Signature.** A thin rule connects the source citation and follow-up in the release margin, with text labels that work on their own.

The current interface has a recognizable mark, editorial typography and an illustration. The polish audit found tracked uppercase labels in Discover, a large hero ahead of results for signed-out readers, and a question row that makes the full next-check paragraph the strongest heading. Use sentence case, reduce the hero footprint on filtered result views, and separate the question, source and action with type and spacing. Keep the existing icons and theme. Use a 4px spacing scale, plain text for counts and a visible focus state independent of color.

### Compare three clickable treatments

Use the same synthetic releases, copy, actions and tasks at 390px and 1440px. Prototype only Discover → release → private follow-up preview and timebox each treatment to half a day.

| Treatment | Structure | What it tests |
|---|---|---|
| A. Question list | Searchable list → release → next steps in the page | Whether the familiar list is fast enough on a phone |
| B. Release with a margin | Full reading page with a margin for the next check, source and action. On phones the same information appears inline. | Whether the reader can act with the evidence in view |
| C. Edition history | Release opens on a short sequence of related editions with each entry expandable | Whether putting continuity first clarifies the source and follow-up |

Open the [working prototypes and review instructions](V2-prototype-review.md). Shubham selected **B** for the working app. Compare against the current list and the other two treatments using the proposed task in [the experiment](research/v2-research-continuity.md). Keep the clearest treatment if participants can find the task and explain who sees the result.

## Implementation order

Use Rustwright connected to the local Moli Browser over CDP for prototype reviews and browser checks. Record the viewport and result for each check.

| Phase | Work | Exit evidence |
|---|---|---|
| 1. Validate | Seed three fictional releases with realistic next checks. Run the current workflow as a baseline and compare the three layouts with five readers. | Record unassisted completions, times and audience mistakes. Choose a layout using G1. |
| 2. Build the follow-up | Reuse the current web client, Node and Worker API, and SQLite. Store a distinct cross-project source relationship and validate that the reader can access the source at creation and publication. | A non-member of the source project can publish from their own project. Same-project edition history and old citations still work. |
| 3. Check visibility and recovery | Test guest, campus member and project owner views, plus withdrawal, archive, repeat submit, keyboard use and mobile. When a linked source is unavailable, omit its restricted details and show a neutral status. | Node, Worker, and Rustwright checks in Moli cover G2. Staging verifies real college sign-in and restores the synthetic pilot data from a backup. |
| 4. Pilot | Run the earlier-team → new-team handoff with one faculty lead and 8–12 students over two weeks, using synthetic studies. | Count completed continuations and separately track private responses that got an owner decision. Review G1–G3 before expanding. |

Phase 2 keeps same-project edition history separate from cross-project follow-ups. Existing edition content, citations, IDs and URLs stay valid. The only new public metadata is the permitted relationship between visible releases. Tests should cover both directions so a relationship never exposes a private project or a withdrawn release title.

**Later backlog.** Course collections, mentorship and richer editing are candidates once the pilot shows where students need help. Real-time editing or a platform migration would need evidence from the existing collaboration flow. Campus-wide rollout follows the pilot and deployment checks.
