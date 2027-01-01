---
id: H-2027-01-01-new-app-names
title: The apps have the names bookmarks, foodie, and odisee
adrs: [ADR-2026-12-26-dst]
skills: [r-plan, r-develop, r-review, r-record, r-node, r-api-design]
roadmap: []
proposals: []
---

# The apps have the names bookmarks, foodie, and odisee

## Plan

The service takes the names of the apps from `@rbe/orgme-contract`. The pin moves to v0.20.0. Since v0.19.0, `dashboard` is `bookmarks`, `ernaehrung` is `foodie`, and `odisee26` is `odisee`. The contract file, the README, and the tests get the same names. The contract file also gets `finance`, which the service already had and the file did not. Out of scope: the stored settings and client folders of the owner, which `make move-names` of `rbe/orgme` moves.

- size: normal, because the contract file changes, and the other changes are names.
- boundary: `SUBSYSTEM_PORTS` of `@rbe/orgme-contract` owns the names. The service has no list of its own.
- security: each app keeps its own token. Only the name of its client folder changes.
- privacy: no personal data. A cloud switch under an old name has no effect, so the cloud stays off for that app.
- ux-ui-design: the switches on the settings page show the new names.
- api-design: the names in `cloudApps` and in the answers with an app name change. This breaks a client that sends an old name, so the version of the API is 2.0.0. The version of the package is 0.7.0.
- observability: no message changes.
- performance: no data path changes.

## Develop

The pin, the names in `shared/openapi.json`, the README, and the tests changed. No code of the service changed. The language skill is `r-node`.

- Decided: the service reads no old name. If wrong: without `make move-names`, each renamed app gets a new token, and the owner turns on its cloud switch again.

## Review

All six gates passed on this machine with `TOOLS=host` after the last edit, and no test was skipped. The image was not built here, because there is no Podman; the CI job `build` builds it.

- security: no secret in the diff; the tokens, the listener, and the outbound requests are unchanged.
- privacy: no personal data in the diff.
- ux-ui-design: the switches take their names from the contract, `ui/AiSettingsPage.test.tsx`.
- api-design: the contract file has each app of `AI_APPS`, and a new test compares them.
- observability: no message changes.
- performance: no data path changes.
- r-reviewer: three findings, all fixed: `finance` was missing in the contract file, no test compared the lists of apps, and the version of the API did not change.
- regression: `server/openapi.test.ts`, the test "names each app of the contract in every list of apps" failed without `finance`.
- plan: proven: the names of the client folders, `server/clients.test.ts` and `server/start.test.ts`.
- plan: proven: the names in the contract file, `server/openapi.test.ts`.
- plan: proven: no old name is left, `git grep` over the repository.
