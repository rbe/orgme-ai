# Pipeline rules

The rules of the pipeline stand once, in the skills `r-project-setup` (the Make contract) and `r-github-pipeline` (the GitHub contract). This file does not repeat them. It holds only the facts of this repository and its divergences.

## This repository

|                |                        |
| -------------- | ---------------------- |
| Image          | `ghcr.io/rbe/orgme-ai` |
| Default branch | `main`                 |
| Toolchain      | Node 24 in Podman      |
| Host port      | 8451                   |

`npm ci` installs `@rbe/orgme-contract` and `@rbe/orgme-ui` from their public repositories. Thus `make setup` needs no `DEPS_TOKEN`.

`TAG_VERSION_FILE` names `package.json`. After a merge to the default branch that raises the version there, the CI job `release-tag` creates the tag `vX.Y.Z`. The tag starts no workflow.

Vite puts the server and the packages that it imports into one file. Thus the image has no `node_modules`.

## Divergences

None.
