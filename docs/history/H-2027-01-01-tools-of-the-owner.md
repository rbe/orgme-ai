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

The server got `server/toolBox.ts` with one module for each source in `server/tools/`, and the file `tools.json` with `server/toolSettings.ts`. The reading and writing of a settings file moved from `server/settings.ts` to `server/settingsFile.ts`, so both files follow one rule. `server/outbound.ts` got `requestSender`, which answers each status, and the sender for a provider uses it. The settings page got the card "Tools for the assistant". `make run` mounts the folder of the notes. `GET /health` says `tools: true`, because the check of the contract wants it beside `GET /tools`. The version is 0.6.0. `r-node` was the language skill. `r-review` runs the gates.

- Failed: to let the MCP package report a broken stream, because it waits for an answer that no longer comes. The service now ends the work itself when the stream breaks.
- Decided: an added server saves with the button "Add the server", because it needs two fields, and the other fields of the page save by themselves. If wrong: one press more.
- Decided: the name and the address of a server cannot be edited, only its key. To change them, the owner removes the server and adds it again. If wrong: the owner types the values again.
- Decided: to remove the key of Brave Search turns its switches off, because the tool does nothing without a key. If wrong: the owner turns on one switch again.
- Decided: an address with a part after `?` is refused, because some servers want a key there, and an address is shown and logged by other programs. If wrong: such a server cannot be added.
- Decided: a model gets the text of an error that a server answers to a call, because it can then correct its argument. The server already knows the argument. If wrong: a text of a server more in the chat.
- Decided: the service reads at most 1,000,000 characters of the text of a page and 1,000 open tags, and for at most one second, because a hostile page could fill the memory. If wrong: the end of a very long page is missing.
- Decided: the service keeps one older version of each note in `.previous`, because the AI replaces a note without a question. If wrong: some small files more.

## Review

The six gates passed in the cloud session (`make gates TOOLS=host`), and no test was skipped. `make image-ci` built the image with Podman, and its smoke check passed. Not run: a request of Web Fetch and of Brave Search to the real internet, because the cloud session reaches it only through a proxy.

- security: `r-security-check` found 3 points, all fixed: a limit for the text, the depth, and the time of a web page, and a check of the key before each request.
- privacy: `r-privacy-check` found 1 point. The text of an error that an MCP server answers goes to the model, which the line `Decided:` above explains. The page now says that the last text of a note stays in `.previous`.
- ux-ui-design: `r-ux-ui-design-check` found 4 points, all fixed: an unsaved key stays in its field, the focus moves to a field that stays, a refusal stands at its field, and `CLAUDE.md` names the UI languages. Contrast was not measured, because the colours are tokens of `@rbe/orgme-ui`.
- api-design: `r-api-design-check` found 3 points, all fixed: the time limit answers 502, each answer has at most 20,000 characters, and `server/openapi.test.ts` compares answers with `shared/openapi.json`.
- observability: one line for each failure with a status, without an argument or an address. `server/httpServer.test.ts` reads the lines.
- performance: no gain is claimed. A web page blocks the service for at most one second, `server/tools/pageText.test.ts`.
- `r-reviewer` found 10 points, and its second read 3 open parts and 2 new points. All are fixed.
- Rules under "Gates", names, and the pattern: one module for each source, and only `server/outbound.ts` opens a connection. No break found.
- plan: proven: three built-in tools and own servers by address, `server/toolBox.test.ts` and `server/tools/mcpServer.test.ts`.
- plan: proven: one switch for each source and app, off at the start, `server/toolBox.test.ts` and `ui/ToolsCard.test.tsx`.
- plan: proven: an external call needs the header of the owner action, `server/httpServer.test.ts`.
- plan: proven: no key in an answer or a log line, `server/httpServer.test.ts` and `server/toolSettings.test.ts`.
- plan: proven: Web Fetch connects only to the public address that it checked, `server/tools/webFetch.test.ts` and `server/outbound.test.ts`.
- plan: proven: one call, no second try, and no redirect to another address, `server/tools/mcpServer.test.ts`.
- plan: proven: the rules for the notes, `server/tools/memory.test.ts`.
- plan: proven: the limit of 30 tools and of 25 seconds, `server/toolBox.test.ts`.
- plan: proven: the card in German and English with its empty and error case, `ui/ToolsCard.test.tsx` and a look at the built page in a browser at 900 and 375 pixels.

regression: none, this change fixes no fault.
