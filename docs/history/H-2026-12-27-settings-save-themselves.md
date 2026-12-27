---
id: H-2026-12-27-settings-save-themselves
title: The AI settings page saves by itself
adrs: [ADR-2026-12-26-dst]
skills: [r-develop, r-node, r-review, r-record, r-security, r-privacy, r-ux-ui-design]
roadmap: []
proposals: []
---

# The AI settings page saves by itself

## Plan

The owner asked on 2026-12-27 that changed settings are saved automatically. The settings page of OrgMe does this since pull request 202 of rbe/finanzdesk. This slice does the same on the AI settings page. `r-plan` was not invoked, because the behaviour is the one of OrgMe.

The page owns the form, and the service owns the stored settings. No route and no body changes.

Declined: a save that deletes a stored key without a button, because the key cannot be read again.

## Develop

- A choice (provider, model of the list, switch of an app) is stored at once. A text is stored when the owner leaves its field or presses Enter.
- A provider is stored only when each needed field has a value. Until then, the page says that the change is not saved yet, and the stored provider stays.
- A stored key belongs to its provider and address. When a change would delete it, the page says so and waits for a new key or for a button.
- `useSaving` runs saves one after the other, so two quick changes do not overwrite each other.
- The package version is 0.2.0.
- node: the language skill for the TypeScript files.

## Review

Not invoked yet.
