# Glossary

Each row is one term that the user and the agents use for one thing. `r-record` writes each row. The communication contract says when an agent reads this file.

| Term | Meaning | Path |
| --- | --- | --- |
| adapter | The module that translates between the service and the API of one provider. | `server/providers/` |
| app | OrgMe or one of its subsystems, as a program that asks the service with its own token. | `server/clients.ts` |
| client folder | The folder of one app with its token and a copy of the certificate. | `server/clients.ts` |
| cloud AI | The provider that is not on the machine of the owner. | `shared/settings.ts` |
| cloud switch | The switch of one app that lets it use the cloud AI. It is off at the start. | `ui/CloudAppsCard.tsx` |
| local AI | The provider on the machine of the owner, such as Ollama or oMLX. | `shared/settings.ts` |
| login service | The program of `rbe/orgme-login` that signs the browser of the owner in, for OrgMe and each app that runs on its own. | `server/loginService.ts` |
| MCP server | A program behind a web address that offers tools in the Model Context Protocol. The owner adds it by this address. | `server/tools/mcpServer.ts` |
| memory | The notes that the AI keeps as Markdown files in a folder of the owner. | `server/tools/memory.ts` |
| owner action | A button or a command of the owner that starts a request. The app says so with the header `x-orgme-owner-action`. | `server/httpServer.ts` |
| provider | The program or the company that runs the model. | `server/providers/` |
| tool switch | The switch of one source of tools for one app. It is off at the start. | `ui/ToolSource.tsx` |
| tool | One function that an app can offer to a model, such as a web search. | `server/toolBox.ts` |
