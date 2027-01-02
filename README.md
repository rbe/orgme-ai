# AI service of OrgMe

You set the AI once, here. OrgMe and each app, such as foodie, then ask it through this service. Only this service holds the keys.

- **Local AI:** Ollama, oMLX, LM Studio, or llama.cpp on your machine. No question leaves the machine.
- **Cloud AI:** Anthropic, or a provider with the API of OpenAI. An app uses it only when its own switch is on. All switches are off at the start. A request to the cloud also needs a button or a command of yours.
- When the AI of an app fails, the app gets an error. The service does not ask the other AI.

OrgMe, foodie, and emailtodisk use this service. `make run` of each one starts it too.

## Run

You need Make and Podman. You need no GitHub token.

```sh
make setup
make build
make run
```

Open https://127.0.0.1:8451. The certificate is self-signed, so the browser asks once. `make stop` stops the service.

With the image of the login service [rbe/orgme-login](https://github.com/rbe/orgme-login) on your machine, `make run` starts that service too and prints its sign-in link. Only a signed-in browser then sees the settings page. `make sign-in` prints a new link. "Sign out" on the page opens the page of the login service, and this page follows within one minute. `make stop` leaves the login service running, because other apps use it too.

On the page:

1. Choose the provider of the local AI, such as Ollama.
2. Keep or change the address. Type it as on your machine, such as `http://localhost:11434`. The service finds your machine from its container.
3. Press "Load models" and choose a model.
4. The page saves by itself when every field has a value. Then press "Send a test question".

## Tools for the assistant

The card "Tools for the assistant" on the same page holds the tools that a model can use. Today OrgMe gives them to its assistant. Every switch is off at the start.

| Tool            | What it does                                                 | What leaves the machine                                 |
| --------------- | ------------------------------------------------------------ | ------------------------------------------------------- |
| Web Fetch       | reads one public web page                                    | the address of the page                                 |
| Brave Search    | searches the web, with your own key of Brave                 | the words of the search                                 |
| Memory          | keeps notes as Markdown files in `~/OrgMe/agent-memory`      | nothing, except to a cloud AI                           |
| Your MCP server | what the server offers, such as the search in a document set | the arguments of the call, and your key for this server |

- Before each call of Web Fetch, Brave Search, or your own server, OrgMe shows you what it sends and waits for your yes. Memory does not ask.
- To add an MCP server, type a short name and its web address, and a key if it needs one. Then press "Load the tools from ..." and turn on the switch. The service starts no program on your machine. It cannot sign in to a server with OAuth.
- You can read, change, and delete the notes of Memory with any editor. Before the AI replaces or deletes a note, the service keeps the old text in the folder `.previous`. `make run AGENT_MEMORY_DIR=<folder>` takes a different folder.

## Settings file

The settings are in `~/.config/orgme-ai/settings.json`, or in `$XDG_CONFIG_HOME/orgme-ai`. The file holds your keys in plain text, and only your user can read it. The tools are in `tools.json` beside it, with the same protection. The page never shows a stored key. To remove everything, stop the service and delete the folder.

## In the pod of an app

With `ORGME_SUBSYSTEM_DIR` the service listens only on `https://127.0.0.1:4175`, and it writes one folder for each app: `clients/<app>/token` and `clients/<app>/cert.pem`. An app mounts only its own folder. [Rule 18 of the contract](https://github.com/rbe/orgme-contract/blob/main/docs/adr/ADR-0001.md) states what an app does.

| Route                        | Who    | What                                                        |
| ---------------------------- | ------ | ----------------------------------------------------------- |
| `GET /health`                | all    | name, version, contract version                             |
| `GET /status`                | an app | which AI the app gets, and if a question leaves the machine |
| `POST /v1/chat/completions`  | an app | a question, in the shape of the OpenAI API                  |
| `POST /model/unload`         | an app | frees the memory of the local model, for Ollama and oMLX    |
| `GET /tools`                 | an app | the tools that are on for this app                          |
| `POST /tools/{name}`         | an app | runs one tool                                               |
| `GET`, `PUT /settings`       | OrgMe  | the settings, without the keys                              |
| `POST /settings/models`      | OrgMe  | the models of a provider                                    |
| `POST /settings/test`        | OrgMe  | one fixed test question                                     |
| `GET`, `PUT /settings/tools` | OrgMe  | the tools, without the keys                                 |
| `POST /settings/tools/load`  | OrgMe  | asks one MCP server for its tools                           |

A question may also hold `think`, `num_ctx`, `top_k`, and `repeat_penalty`, which are not in the OpenAI API. The last three are only for Ollama.

[shared/openapi.json](shared/openapi.json) describes the routes.

## When it does not work

| The page says                         | Do this                                                                                                                         |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| "... does not answer"                 | Start Ollama or oMLX. Check the port. On Linux, the model server must also listen on the address that Podman uses for the host. |
| "... refused the key"                 | Type the key again.                                                                                                             |
| "... does not have this model"        | Load the models again and choose one.                                                                                           |
| "... did not answer as an MCP server" | Check the address. Many servers end with `/mcp`.                                                                                |

The log (`podman logs`) has one line for each failure, with the app and the kind. It holds no question, no answer, no argument of a tool, and no key.
