# Image of the AI service. This file compiles nothing. make build writes the
# tested output to build/dist: the server in one file, the settings page, and
# package.json. IMAGE_PREPARE copies it into the image context as dist/.
# The server imports no package at run time, so the image has no node_modules.
# NODE_VERSION is the Node major. The CI workflow passes the same value.

ARG NODE_VERSION=24

FROM docker.io/library/node:${NODE_VERSION}-bookworm-slim

WORKDIR /app

COPY dist/ ./

# Root inside the container is the invoking user under rootless Podman,
# so the mounted settings file stays owned by that user.
USER root

ENV PORT=8443 ORGME_AI_DIR=/settings
EXPOSE 8443

# The server defaults to 127.0.0.1, which published ports cannot reach.
ENTRYPOINT ["node", "server/main.js"]
CMD ["--host", "0.0.0.0"]
