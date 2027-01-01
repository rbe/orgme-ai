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

The service takes the names of the apps from `@rbe/orgme-contract`. The pin moves to v0.20.0, where `dashboard` is `bookmarks`, `ernaehrung` is `foodie`, and `odisee26` is `odisee`. The contract file, the README, and the tests get the same names. Out of scope: the stored settings and client folders of the owner, which `make move-names` of `rbe/orgme` moves.

- size: normal, because the contract file changes, and the other changes are names.
- boundary: `SUBSYSTEM_PORTS` of `@rbe/orgme-contract` owns the names. The service has no list of its own.
- security: each app keeps its own token. Only the name of its client folder changes.
- privacy: no personal data. A cloud switch under an old name has no effect, so the cloud stays off for that app.
- ux-ui-design: the switches on the settings page show the new names.
- api-design: the names in `cloudApps` and in the answers with an app name change. The version is 0.7.0.
- observability: no message changes.
- performance: no data path changes.

## Develop

The pin, the names in `shared/openapi.json`, the README, and the tests changed. No code of the service changed. The language skill is `r-node`.

- Decided: the service reads no old name. If wrong: the owner turns on one switch again.

## Review

Not invoked yet.
