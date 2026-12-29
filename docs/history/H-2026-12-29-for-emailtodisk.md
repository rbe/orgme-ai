---
id: H-2026-12-29-for-emailtodisk
title: The service gives emailtodisk what its model calls need
status: closed
adrs: [ADR-2026-12-26-dst]
skills: [r-record, r-develop, r-node, r-review]
roadmap: []
proposals: []
---

# The service gives emailtodisk what its model calls need

## Plan

Slice 4 of the plan "A shared service for settings and AI" of `rbe/finanzdesk`.

## Develop

node: the language skill. The service passes on each sampling value, says with which status the provider refused, reports the generation time, and frees the local model. It refuses a model that Ollama hands to its cloud. Version 0.4.0.

## Review

`make gates TOOLS=host` passed. security: no new listener; `POST /model/unload` needs the token. privacy: an Ollama cloud model is no local AI. api-design: new optional fields and one route, no field removed. performance, observability: no change. ux-ui-design: one new error text in German and English. regression: none on the old code; the gap with the cloud models of Ollama has a test. Not run: a real model.

## Release

The owner merges and sets the tag `v0.4.0`.
