---
id: H-2026-12-26-ai-service
title: The AI service with its settings page and its image
status: open
adrs: [ADR-2026-12-26-dst]
skills: [r-plan, r-record, r-onboard, r-develop, r-node, r-shell]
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

Not invoked yet.
