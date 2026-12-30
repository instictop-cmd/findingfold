# Findingfold V2 goals

Draft for review. Targets are proposed pilot criteria. The baseline uses the current V2 branch at `d968424`. Review metrics in order when tradeoffs arise.

## Project goals

### G1 — Find a research task

- **Metric:** Number of five readers who independently find a relevant open question, identify the source release and its authors, and explain the next action within two minutes.
- **Baseline:** The current demo supports discovery and search persistence. Human task time and completion are unmeasured. Run the current-site trial before testing the prototypes.
- **Target:** At least 4 of 5 by prototype selection.
- **Guardrail:** All five can explain which action sends a response to the owner and which creates a private project before choosing.
- **Method:** Use the [timed task and rubric](research/v2-research-continuity.md#prototype-test). Log the first action, seconds elapsed, source verification and audience answer for each participant.

### G2 — Preserve access and attribution

- **Metric:** Correct read, visibility and credit results across the follow-up access matrix.
- **Baseline:** The browser smoke passes the existing private contribution, citation and withdrawal flows. There is no cross-project follow-up path to test at `d968424`.
- **Target:** Every matrix case passes before the pilot on Node and Workers. Every published follow-up shows the exact original edition when the reader can access it.
- **Guardrail:** Zero private project or withdrawn-title disclosures. Original edition text and citation remain identical through publication of a follow-up.
- **Method:** Run `npm test` on Node 24. Verify the browser workflows with Rustwright in Moli, using `qa/browser-smoke.py` as the scenario reference. Add matrix assertions for guest/campus access, a private follow-up, both directions after publication and withdrawal, source archive, and legacy citations.

### G3 — Complete a handoff between cohorts

- **Metric:** Number of handoffs in which a second team publishes a result with new evidence, explains what changed and links back to the first team's edition.
- **Baseline:** Zero supported cross-project linked publications at `d968424`. Campus demand and completion in a real cohort are unmeasured.
- **Target:** Two complete handoffs from three seeded questions during a two-week synthetic pilot.
- **Guardrail:** Each completed handoff includes explicit follow-up credit and a usable source reference. Private work remains within its selected audience.
- **Method:** The faculty lead scores one row per seeded question using the child release URL, source edition URL, named authors, method or evidence change, and audience check. Count a success when every field is verified. Log private contributions with a reasoned decision within seven days separately.

## Subsystem goals

| Subsystem and project goal | Metric and baseline | Target and guardrail | Method |
|---|---|---|---|
| Discover → G1 | Unassisted time to find the correct release. Human baseline pending. | Within two minutes for at least four readers. Preserve the search when switching views. | Timed prototype task and existing browser search test. |
| Publishing → G2, G3 | Valid cross-project relationships and correct audience behavior. Current cross-project path is absent. | Pass the access matrix and complete two pilot handoffs. Keep published credits fixed. | API tests and faculty handoff rows. |
| Workspace → G2, G3 | Unassisted creation of the private linked project. Current create flow starts a standalone project. | Every pilot team can identify its source and audience before editing. No source content is copied into a draft automatically. | Observe create and open, then inspect the created project and linked edition. |
