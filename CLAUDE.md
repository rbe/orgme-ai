# orgme-ai

orgme-ai is the AI service of OrgMe and its subsystems: it holds the AI settings of the owner, and it asks the model for each app.

`CLAUDE.md` is the only entry file. The skills are under `.claude/skills/`, installed from `rbe/ralfskills` by APM (see `apm.yml`; do not edit them).

Stages, in order: `r-plan`, `r-develop`, `r-review`, `r-release`. A new or vague request starts at `r-plan`. A request that names a source file, a failing test, or a roadmap defect starts at `r-develop`. Other skills: `r-record`, `r-project-report`, `r-project-setup`, `r-github-pipeline`, `r-skills-review`, `r-component-upgrade`, `r-onboard`, `r-system-state-report` (say `state report`), `r-board-merge-report`, `r-board-merge`. Language skills: `r-node`, `r-shell`. Subskills `r-plan` asks and `r-review` checks: `r-security`, `r-privacy`, `r-ux-ui-design`, `r-api-design`, `r-observability`, `r-performance`. A project skill is an extra name listed here. If `CLAUDE.md` lists a project skill `<project>-<stage>`, the stage reads it after its own steps. The addendum holds only what is true for that project. There is no project skill.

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
| Default branch | `main`                                                               |

The rules inside the service are [ADR-2026-12-26-dst](docs/adr/ADR-2026-12-26-dst.md). The rule between the service and an app is rule 18 of [ADR-0001 of rbe/orgme-contract](https://github.com/rbe/orgme-contract/blob/main/docs/adr/ADR-0001.md). A change of a route changes `shared/openapi.json` in the same commit. The pipeline facts are in `docs/pipeline-rules.md`.

- A test asks no real provider. `server/testing/fakeProvider.ts` is the model server of the tests.
- Never put a key into a file of the repository, a log line, or an answer.

The general rules, the Agents section, and the communication contract stand once, in `rules.md` of `r-project-setup`. The next line imports that file. Do not copy it here.

@.claude/skills/r-project-setup/rules.md
