---
id: H-2026-12-31-entry-file-import
title: Keep only the project facts in the entry file
status: in_progress
adrs: []
skills: [r-plan, r-develop, r-review, r-record]
roadmap: []
proposals: []
---

# Keep only the project facts in the entry file

## Plan

`CLAUDE.md` loses the text that the imported `rules.md` states: the entry file line, the order of the stages with the skill lists, and the text before the import. Out of scope: the facts of the project, which stay word for word, and the version of RalfSkills.

- size: small, because it only deletes text in one file.
- The next version of RalfSkills rejects the copy, so the automatic update would fail. This change must merge before that update.
- `rules.md` of the pinned v0.45.0 does not state the order of the stages. It comes with the update. Until then, `docs/skill-index.toon` and the skills state the lists.

## Develop

Only `CLAUDE.md` changed. No code and no test changed. Decided: nothing without the owner.

## Review

`make gates` passed after the last edit. The session read the whole diff.

- security, privacy, ux-ui-design, api-design, observability, performance: do not apply, because the change only deletes text for the agent.
- plan: proven: only the shared text is gone and the import line stays, in the text of `CLAUDE.md`.
- plan: proven: `CLAUDE.md` passes the check of the next RalfSkills version, by a run of its `check_docs.py`.

regression: none, this change fixes no fault.
