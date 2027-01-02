---
id: H-2027-01-02-login-service
title: The settings page of the AI service asks for a sign-in
adrs: [ADR-2026-12-26-dst]
skills: [r-plan, r-record, r-develop, r-node, r-shell, r-review, r-security, r-privacy, r-ux-ui-design, r-api-design, r-observability, r-performance]
roadmap: []
proposals: []
---

# The settings page of the AI service asks for a sign-in

## Plan

The AI service on its own lets the login service `rbe/orgme-login` sign the browser in, when its image is on the machine. Out of scope: the service in a pod, where each app has a token.

- rule change: [ADR-2026-12-26-dst](../adr/ADR-2026-12-26-dst.md): "Own login service", 2027-01-01. Rule 7 names the login service.
- size: large, because it changes who may read and change the settings and adds a protocol.
- boundary: `server/loginGate.ts` decides who may pass, and only it asks `server/loginService.ts`. The routes know nothing of the sign-in.
- pattern: the gate of `rbe/foodie`, in TypeScript, and the client of the service from `rbe/finance`.
- security: two new open routes, one secret read from a folder, one new outbound address on this machine. The check of `Host` and `Origin` stays and comes first.
- privacy: no personal data. No token and no code in the log.
- ux-ui-design: a link "Sign out", and a notice when the sign-in ends. German and English. Nothing of it shows inside OrgMe.
- api-design: two new codes of an error, `signed-out` and `login-service-silent`. Each route of the page can answer `503`. `shared/openapi.json` says so.
- observability: one line for each failure, in the form of the other lines.
- performance: at most one question a minute for each token.
- plan review: `r-reviewer` reads the plan together with the code, see Review.

## Develop

- node: the language skill for the server and the page.
- shell: `scripts/login-service.sh`, the same script as in `rbe/foodie`.
- Decided: the server writes the address of the login service into `index.html`, because the page then needs no new route. If wrong: a route can replace it.
- Decided: `make sign-in` prints a new link, as in the other apps. The sign-in is off on a host port other than 8451. If wrong: the login service needs the address of each port.

## Review

- security: `r-reviewer` sent 15 forms of addresses and many methods and bodies to the server. It found no way past the gate.
- privacy: no personal data. No token and no code in the log.
- ux-ui-design: the notice stayed after a new sign-in. Fixed: it goes away with the first answer. The notice stays in view while the owner scrolls.
- api-design: `shared/openapi.json` has the two codes and the answer `503`. The two pages of the sign-in are a named exception.
- observability: a refused sign-in wrote no line. Fixed.
- performance: one question a minute for each token, proven by a test.

Tested with the two images in a real browser: sign-in, sign-out, and the notice a minute later. Not tested on a Mac.

Gates: `make gates` passed after the last edit.

- plan: proven: the owner signs in, and a request without a sign-in is refused, `server/login.test.ts`.
- plan: proven: nothing changes in a pod and without the variable, `server/start.test.ts` and `server/login.test.ts`.
- plan: proven: `make run` starts the login service only with its image and on port 8451, `server/loginScript.test.ts`.
- plan: proven: the page shows the sign-out and the notice, and keeps an input, `ui/AiSettingsPage.test.tsx`.
- regression: none, this change fixes no fault.
