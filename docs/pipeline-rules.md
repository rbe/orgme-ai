# Pipeline rules

The rules of the pipeline stand once, in the skills `r-project-setup` (the Make contract) and `r-github-pipeline` (the GitHub contract). This file does not repeat them. It holds only the facts of this repository and its divergences.

## This repository

|                |                        |
| -------------- | ---------------------- |
| Image          | `ghcr.io/rbe/orgme-ai` |
| Default branch | `main`                 |
| Toolchain      | Node 24 in Podman      |
| Host port      | 8451                   |

`npm ci` installs `@rbe/orgme-contract` and `@rbe/orgme-ui` from private repositories. Thus `make setup` needs `DEPS_TOKEN`, a token that reads both. In CI it is the repository secret `DEPS_TOKEN`.

Vite puts the server and the packages that it imports into one file. Thus the image has no `node_modules`.

Temporary (until rbe/orgme-contract has the tag v0.12.0): `package.json` pins a commit of `rbe/orgme-contract` that is not on its default branch. After the tag, a pull request here moves the pin to `v0.12.0` and removes this block.

## Divergences

None.
