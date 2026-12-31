---
id: H-2026-12-31-language-of-the-shell
title: The settings page follows the language of OrgMe
adrs: [ADR-2026-12-26-dst]
skills: [r-plan, r-develop, r-review, r-node, r-ux-ui-design, r-security, r-privacy, r-api-design, r-observability, r-performance]
roadmap: []
proposals: []
---

# The settings page follows the language of OrgMe

## Plan

`AiSettingsPage` takes an optional `language`. With it, the page follows it and shows no switch. Out of scope: the pages of the subsystems, and the contract of `rbe/orgme-contract`.

The owner asked on 2026-12-31: the page `/settings/ai` in OrgMe and OrgMe itself "must be aligned". Before, OrgMe had two switches on that page.

- size: small.
- boundary: OrgMe owns the language and passes it. The page owns its language only when nobody passes one.
- security: no listener, no secret, no input.
- privacy: nothing new is stored.
- ux-ui: one switch on the screen. A change of the language keeps what the owner typed.
- api-design: one optional property of `AiSettingsPage`, so an older OrgMe builds as before. Version 0.5.0.
- observability: no new failure.
- performance: no new read.

## Develop

`r-node` was used. Rule 10 of [ADR-2026-12-26-dst](../adr/ADR-2026-12-26-dst.md) names the behaviour.

- Decided: the language that OrgMe passes is not stored under `orgme-ai.language`. If wrong: the page alone opens in another language than OrgMe.

## Review

- plan: met, with a test for the change of the language and the kept entry.
- regression: the page alone keeps its switch and its stored choice. A test that was there before shows it.
- security, privacy, observability, performance: nothing changed.
- api-design: the new property is optional.
- ux-ui: seen inside OrgMe in both languages.
- Not run: the page on the Mac of the owner.
