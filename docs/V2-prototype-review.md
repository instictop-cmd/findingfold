# Findingfold V2 prototype review

Shubham selected B with a black and white palette for V2. Three clickable treatments of the same synthetic flow. The question is whether a reader can identify a source edition and choose the right next action.

Open the [local prototype](http://127.0.0.1:4173/v2-prototype/?variant=b). If the local server has stopped, run this command from the repository root.

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory public
```

| Treatment | Where it puts the next check |
|---|---|
| [A · Question list](http://127.0.0.1:4173/v2-prototype/?variant=a) | Search returns questions first. The release places the check before the supporting evidence. |
| [B · Release margin](http://127.0.0.1:4173/v2-prototype/?variant=b) | On desktop, the check sits beside the evidence. On a phone, it appears inline after the summary. |
| [C · Edition history](http://127.0.0.1:4173/v2-prototype/?variant=c) | The check appears inside the current edition. Expand the earlier edition to compare what changed. |

Try the shaded walking routes study. Start a follow-up, edit the question and make a private draft. Check that **Builds on** names the exact edition. Then return to the release and try **Contribute privately**. The drafts and responses live in the demo tab, so a reload clears them. The prototype uses fictional studies and has no campus account or mail connection.

## Verification

Rustwright connected to Moli 1.1.28. All three layouts passed at 390×844 and 1440×900. Checks covered search and empty results, source title and authors, the editable draft, layout switching with the draft intact, the contribution preview and horizontal overflow. The history view also passed the earlier-edition expansion check. Rustwright triggered the interactions through the page DOM. Rustwright’s native click timed out. A direct Moli pointer check then verified that tapping the study title opened the release at 390px.

## Reader comparison

Start with B. On desktop it keeps the source evidence and the two actions in view together. Score the layouts with the [five-reader task and rubric](research/v2-research-continuity.md#prototype-test). Record times, unaided completions and audience answers before selecting the treatment. The browser checks verify prototype mechanics. Student task timing and layout preference still need to be measured.
