---
id: H-2027-01-01-tools-of-the-owner
title: The service holds the tools of the owner
adrs: [ADR-2027-01-01-enk, ADR-2026-12-26-dst]
skills: [r-plan, r-develop, r-review, r-record, r-node, r-security, r-privacy, r-ux-ui-design, r-api-design, r-observability, r-performance]
roadmap: []
proposals: []
---

# The service holds the tools of the owner

## Plan

The owner sets Web Fetch, Brave Search, Memory, and MCP servers by address in the AI service, switches each one on for an app, and the app gets and calls their tools through the service. Out of scope: the assistant of OrgMe, which changes in its own pull request of rbe/orgme; OAuth for a server; tools in ernaehrung and emailtodisk, which give no tools to a model today.

- size: large, because it is a new part of the system with a storage format and a protocol.
- boundary: the service owns the tool settings, the keys, and each call; an app owns the confirmation; `server/toolBox.ts` composes one module for each source, and only `server/outbound.ts` opens a connection.
- Question to the owner: which servers stay, and how are others added. Answer, 2027-01-01: two built in, own ones by address, "and add "Memory" with a solution to store memory in ~/OrgMe/agent-memory".
- rule change: [ADR-2026-12-26-dst](../adr/ADR-2026-12-26-dst.md): "We shall move their configuration into orgme-ai.", 2027-01-01.
- security: two new routes for an app behind its token, three for the page behind the rule of the settings. Input is a web address from a model, so Web Fetch connects only to public addresses. Keys are in a file with mode 0600.
- privacy: a call sends only its arguments. The app shows them to the owner first when the call leaves the machine. Memory stays in a folder of the owner.
- ux-ui-design: a card "Tools" on the settings page, in German and English, which saves by itself as the other cards do. Empty case: no server, and a form to add one. Error case: one line that names the host and what to do.
- api-design: `GET /tools` and `POST /tools/{name}` as rule 18 says; `GET` and `PUT /settings/tools` and `POST /settings/tools/load` for the page.
- observability: one line for each failure, with the tool and the kind.
- performance: `GET /tools` reads files only. No gain is claimed.
- plan review: `r-reviewer` found 8 points, all taken. One tool outside rule 17 would have removed the whole list, so names, descriptions, and hosts are fitted. A hint of a server no longer switches the confirmation off. Memory got a rule for names and keeps the previous text. Web Fetch got IPv4, ports, and redirect rules. The MCP package must not repeat a call, reconnect, or follow a redirect. The limit counts each source that is on. The call limit is below the one of OrgMe.
- Merge order: the pod of OrgMe must mount the memory folder and set `ORGME_AI_MEMORY_DIR` (`orgme/Makefile`), or Memory does not show there. That is part of the pull request in rbe/orgme. The mount in this repository only lets the settings page alone show that Memory is available.
- Edge cases: the same server name twice is refused. A call of a tool that the owner removed in between answers 404. Two writes of one memory note: the last one wins, and each write replaces the file in one step. A stop of the app stops the request.

## Develop

Not invoked yet.

## Review

Not invoked yet.
