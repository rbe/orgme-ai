---
id: H-2026-12-27-settings-save-themselves
title: The AI settings page saves by itself
adrs: [ADR-2026-12-26-dst]
skills: [r-develop, r-node, r-review, r-record, r-security, r-privacy, r-ux-ui-design, r-api-design, r-observability, r-performance]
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
- Saves run one after the other. Each one checks the settings as they are stored at that moment, so a quick change does not get lost and a new key does not get deleted.
- A failed save shows the button "Save again".
- The address of a provider has one stable form for the server and the page. Before, `https://ai.example//v1` changed at the next save, and its key was lost.
- The package version is 0.2.0.
- node: the language skill for the TypeScript files.

## Review

- security: no key goes into a log line or an answer. The server checks of an address and a key did not change, apart from the stable form of the address.
- privacy: no new personal data is stored or sent.
- ux-ui-design: 3 findings of this change. Fixed: a change during a save got lost, a failed switch showed "Saved.", and the reason for "not saved" was not announced and named no field. The reason of a refused value still stands below the form, not beside its field.
- api-design: no route and no body changed.
- observability: a failed save shows its reason and a button to save again.
- performance: does not apply, because each save is one small file.

The independent review had 8 findings. All are fixed: a key that a running save stores could be deleted, a change back to the old value got lost, a switch that is turned back stayed on, a failed save had no button, a click could miss its button when the status line appeared, the address had no stable form, the hints were not announced, and "Saved." stood beside a newer text.

`make gates TOOLS=host` passed: editorconfig, format, lint, test, integration, and coverage. No image was built here, because this machine has no Podman. The page was tried in Chromium with the real service and a stand-in for Ollama.

Left alone: `CLAUDE.md` does not name the languages of the page. This gap is older than the change.
