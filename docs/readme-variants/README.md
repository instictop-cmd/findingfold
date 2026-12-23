# README variants

Three README options for Findingfold. Pick the one that fits the audience.

| Option | File | Best for |
| --- | --- | --- |
| A — Newcomer-friendly (recommended) | [README.md](../../README.md) | First-time visitors, students, and new contributors. Matches the reference layout: Features, Tech Stack, Getting Started, commands, deployment, privacy, and limits. |
| B — Minimal quick start | [minimal.md](minimal.md) | Developers or evaluators who want the shortest path to running the app and seeing the commands. |
| C — Researcher story | [researcher-story.md](researcher-story.md) | Researchers and community readers who need the “GitHub for researchers” idea explained before the setup steps. |

## Use a variant as the root README

```sh
cp docs/readme-variants/minimal.md README.md
# or
cp docs/readme-variants/researcher-story.md README.md
```

Variant links use `../` paths because the files live in `docs/readme-variants/`. The root README uses `docs/` paths directly.
