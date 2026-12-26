---
id: H-2026-12-26-ai-service
title: The AI service with its settings page and its image
status: open
adrs: [ADR-2026-12-26-dst]
skills: [r-plan, r-record, r-onboard, r-develop, r-node, r-shell, r-review, r-security, r-privacy, r-ux-ui-design, r-api-design, r-observability, r-performance]
roadmap: []
proposals: []
---

# The AI service with its settings page and its image

## Plan

The plan is P-2026-12-26-6tg of rbe/finanzdesk, slice 1, and its roadmap row is W-2026-12-26-gr6 there. On 2026-12-26 the owner chose to build it now as rbe/orgme-ai: the service, its settings page, and its image. OrgMe does not change in this slice. The owner chose an own container, AI settings only, one cloud switch for each app with all off at the start, and that an app without OrgMe starts this service with it.

The boundary: an app may call this service, and only this service calls a provider. The pattern: one module sends, one adapter for each provider, and the settings are one file that each request reads.

## Develop

node: the language skill for the TypeScript files. shell: the recipes of the `Makefile`. The rules are [ADR-2026-12-26-dst](../adr/ADR-2026-12-26-dst.md). The server and the page are new. The certificate module comes from rbe/dashboard, and the rule for the machine of the owner in a container comes from rbe/emailtodisk. The built program ran on the host with a small stand-in for Ollama, and a browser set the AI, saved it, and sent the test question. `r-review` runs the gates.

## Review

`make gates TOOLS=host` passed: editorconfig, format, lint, test, integration, and coverage. The image build and its smoke check did not run, because the build machine has no Podman. No real provider was asked.

security: 3 findings, fixed. A broken `settings.json` put a part of a key into the log at the start. A stored local address is now checked again before each request. An answer without an end is now cut.
privacy: the same finding on the log, fixed. The test data is invented.
ux-ui-design: 6 findings, fixed. An old test result stayed after a new key, a button lost the keyboard focus, and the German page showed English reasons.
api-design: 3 findings, fixed. A field of the wrong type now gets 400.
observability: 5 findings, fixed. The start line names the settings folder, and a failure line names the error code of Node or the place in the code.
performance: 3 findings. Two are fixed. The arguments of an earlier tool call are parsed twice, which costs little and stays.
review: 6 findings, fixed. A switch on one page could turn on the switch of another app that a second page had turned off. An app that stopped an answer was logged as a failure of the provider.

Left alone: OrgMe loads only the colours of `@rbe/orgme-ui`, so the slice for OrgMe must also bring the styles of its components. The thinking of Anthropic is not kept between two requests.
