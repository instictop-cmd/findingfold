# Research continuity in Findingfold V2

**Verdict:** adapt

The broader campus platform proposal becomes a focused test of whether a second student team can act on an earlier team's research. This verdict covers prototype scope. It does not establish student demand.

## Claim

An explicit path to start a private follow-up from a release will let at least four of five readers identify the source and intended action within two minutes (G1), preserve visibility and credit (G2), and support two cross-team handoffs from three seeds (G3). The candidate follows P1–P5 in the [V2 plan](../V2-plan.md).

## Evidence collected

- **Current behavior.** On `d968424` in the synthetic demo, `CHROMIUM_PATH=/path/to/chrome python3 qa/browser-smoke.py /tmp/findingfold-plan-baseline` passed search persistence, ordered authors and citation export, private contributions with an owner decision, release withdrawal and the nine responsive widths. This is workflow evidence only. It provides no measure of student behavior.
- **Missing path.** `rg -n 'priorEditionId|function editionLinks|function contribute' research.mjs public/app.js` locates the current edition and contribution flows. `release()` requires the earlier edition to share the project ID, and `editionLinks()` walks within that project. The demo's successful earlier-edition test therefore proves continuity for the original team. A new team cannot publish a built-in cross-project link today.
- **Prior art.** Protocols.io distinguishes changes to an existing protocol from a related independent fork and displays the original in its attribution. This supports a distinct source relationship for Findingfold. [Protocols.io versions and forks](https://www.protocols.io/help/getting-started/copy-fork-version)
- **Prior art.** OSF searches public research metadata across several record types. Findingfold can keep the small existing release search and test whether the next check gives students enough context to choose. [OSF Search](https://help.osf.io/article/588-getting-started-with-osf-search)
- **Prior art.** GitHub preserves an upstream relationship while giving people space to work independently. For this pilot, reference the original release and let the student write new material in their own project. [GitHub forks](https://docs.github.com/en/enterprise-cloud%40latest/pull-requests/get-started/about-forks)

## Prototype test

Five student readers, three matched fictional releases per treatment, the existing site as baseline. Rotate prototype order and vary seed titles to reduce practice effects. Start from Discover on at least three phones and two desktops. Time from showing the task to the participant identifying the edition and showing how they would start. Use the same questions and definitions to score each version.

**Prompt.** “You have one afternoon to check whether the shade readings depend on time of day. Find the relevant work. Tell me what you'd test and where you'd put the result if it were a separate study.”

**Rubric.** Pass for an unassisted choice of the correct edition, authors and next check within two minutes. Then ask the reader to show how they would send just one observation to the original team. Record whether they can explain who sees the observation, the private project and its eventual release.

**Decision rules.** Advance a treatment if four of five complete the task and all five get the audience right. If readers find the study but confuse the two actions, revise labels or placement and retest. If the current view already meets the discoverability threshold, preserve its list. If two or more readers complete the task yet prefer to send their result directly to the owner, interview for why and run the existing contribution flow before investing in the new project relationship. The two-week pilot measures whether participants actually use either path.

**Measurements pending.** No prototype comparison or student pilot has run. The scope decision rests on the existing workflow and the missing relationship. The Elemental checker was missing from the installed skill directories, so goal fields and links were checked locally.
