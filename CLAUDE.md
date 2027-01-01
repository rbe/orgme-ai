# orgme-ai

orgme-ai is the AI service of OrgMe and its subsystems: it holds the AI settings of the owner, and it asks the model for each app.

This project ships as a container image, with a manual publish.

| Product        | Value                                                                |
| -------------- | -------------------------------------------------------------------- |
| Image          | `ghcr.io/rbe/orgme-ai`                                               |
| Alone          | https://127.0.0.1:8451 (`make run`), only the settings page          |
| In a pod       | https://127.0.0.1:4175, with a token for each app                    |
| Settings       | `~/.config/orgme-ai/settings.json`, folder changed by `ORGME_AI_DIR` |
| UI package     | `@rbe/orgme-ai/ui`, the settings page for OrgMe                      |
| API            | `shared/openapi.json`                                                |
| Smoke needle   | `cloudApps`                                                          |
| UI languages   | German and English                                                   |
| Default branch | `main`                                                               |

The rules inside the service are [ADR-2026-12-26-dst](docs/adr/ADR-2026-12-26-dst.md). The rule between the service and an app is rule 18 of [ADR-0001 of rbe/orgme-contract](https://github.com/rbe/orgme-contract/blob/main/docs/adr/ADR-0001.md). A change of a route changes `shared/openapi.json` in the same commit. The pipeline facts are in `docs/pipeline-rules.md`.

- A test asks no real provider. `server/testing/fakeProvider.ts` is the model server of the tests.
- Never put a key into a file of the repository, a log line, or an answer.

@.claude/skills/r-project-setup/rules.md
