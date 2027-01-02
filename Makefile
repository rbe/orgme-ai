# The AI service, delivered as a container image.
# Make contract: project-setup. help is the default goal. This makefile
# sets the command variables of the contract and defines none of the
# contract targets again. The GitHub makefile is the installed sdlc.mk of
# github-pipeline. It is included before any target.
#
# image, run, and stop need Podman and make only. Podman is the only
# container engine.

NAME ?= orgme-ai
OWNER ?= rbe
# PORT is the https port inside the container. HOST_PORT is the port of the
# host that make run and the launcher bind. This project sets it here, and no
# two projects share it (references/ports.md of r-github-pipeline). In the pod
# of an app the service listens on 4175 (rule 18 of rbe/orgme-contract).
PORT ?= 8443
HOST_PORT ?= 8451
PACKAGE ?= $(OWNER)/$(NAME)
KEEP_VERSIONS ?= 2
NODE_VERSION ?= 24

HELP_LEAD ?= Podman is the only container engine, on a laptop and in CI. make run starts the service with its settings page on https://127.0.0.1:$(HOST_PORT).

# The command variables of the contract. NODE_SETUP, NODE_DEPS, NODE_TYPECHECK,
# and VITEST_COVERAGE come from r-node/node.mk.
SETUP_CMD = $(NODE_SETUP)
# build writes the server and the page to build/dist. Then it runs image-ci of
# container.mk, which builds the image from build/dist and runs SMOKE_CMD.
BUILD_CMD = set -eu; \
	$(DIST_CMD); \
	$(THIS_MAKE) --no-print-directory image-ci
DIST_CMD = $(NODE_DEPS); \
	$(NODE) npm run build:page; \
	$(NODE) npm run build:server; \
	cp package.json build/dist/
TEST_CMD = set -eu; \
	$(NODE_DEPS); \
	mkdir -p build/test-results build/coverage; \
	$(NODE) npm test -- --coverage --reporter=default --reporter=json --outputFile.json=build/test-results/results.json
FORMAT_CMD = set -eu; $(NODE_DEPS); $(NODE) npm exec -- prettier --check .
FORMAT_FIX_CMD = set -eu; $(NODE_DEPS); $(NODE) npm exec -- prettier --write .
LINT_CMD = set -eu; $(NODE_DEPS); $(NODE) npm exec -- eslint . && $(NODE_TYPECHECK) && $(NODE) npm run --silent contract-check
# There is no integration entry. make test runs every test.
INTEGRATION_CMD = true
COVERAGE_CMD = $(VITEST_COVERAGE)

RENDER_DOCS = 1
PUBLISH_IMAGE = 1

# The image targets come from container.mk. The image is built from the tested
# files in build/dist, so the image build needs no secret. The smoke check
# reads the settings of a service without any, and the page.
IMAGE_FROM_DIST = 1
IMAGE_BUILD_ARGS = --build-arg NODE_VERSION=$(NODE_VERSION) --label org.opencontainers.image.title="$(NAME)"
SMOKE_PATH = /settings
SMOKE_NEEDLE = cloudApps
SMOKE_PAGE_NEEDLE = id="root"
# run and stop come from container.mk. The settings stay on the host, in the
# folder that every copy of the service on this machine mounts. The label z is
# shared, because two containers can mount it at the same time.
RUN_IMAGE = 1
SETTINGS_DIR = $${XDG_CONFIG_HOME:-$$HOME/.config}/orgme-ai
# The notes of the tool Memory are in a folder that the owner can open
# (docs/adr/ADR-2027-01-01-enk.md rule 9). The pod of OrgMe mounts the same one.
AGENT_MEMORY_DIR ?= $(HOME)/OrgMe/agent-memory
# Podman takes a relative name as a volume and not as a folder.
AGENT_MEMORY_PATH = $(abspath $(AGENT_MEMORY_DIR))
RUN_PREPARE = mkdir -p "$(SETTINGS_DIR)" "$(AGENT_MEMORY_PATH)" && chmod 700 "$(SETTINGS_DIR)" "$(AGENT_MEMORY_PATH)" || exit 1; $(LOGIN_PREPARE)
# In a container on a Mac, the service needs this to find Ollama on the Mac
# when Podman is older than 5.6 (server/thisMachine.ts).
MAC_ENV = $(if $(filter Darwin,$(shell uname -s)),-e ORGME_PODMAN_MACHINE=1)
RUN_ARGS = -v "$(SETTINGS_DIR):/settings:z" -v "$(AGENT_MEMORY_PATH):/memory:z" -e ORGME_AI_MEMORY_DIR=/memory $(MAC_ENV) $(LOGIN_ARGS)

# With the image of the login service rbe/orgme-login, make run also starts that
# service, prints its sign-in link, and mounts the client folder of this service
# (docs/adr/ADR-2026-12-26-dst.md rule 7). Its name there is ai. LOGIN_PREPARE
# sets the shell variable login_client, which LOGIN_ARGS reads in the same recipe.
LOGIN_IMAGE ?= localhost/orgme-login:local
LOGIN_STATE_DIR ?= $${XDG_STATE_HOME:-$$HOME/.local/state}/orgme-login
LOGIN_SERVICE = LOGIN_IMAGE="$(LOGIN_IMAGE)" LOGIN_STATE_DIR="$(LOGIN_STATE_DIR)" sh scripts/login-service.sh ai
LOGIN_PREPARE = login_client=$$($(LOGIN_SERVICE) "$(HOST_PORT)" 8451) || exit 1
LOGIN_ARGS = $${login_client:+-e ORGME_LOGIN_CLIENT_DIR=/login-client -v "$$login_client:/login-client:ro,z"}

# After a push to the default branch passed, the CI job release-tag tags the
# version of this file, if it is higher than the newest v* tag.
TAG_VERSION_FILE = package.json

include .claude/skills/r-github-pipeline/sdlc.mk
include .claude/skills/r-node/node.mk

# Project targets.

.PHONY: dist sign-in

dist: ## Build the server and the page into build/dist, without the image
	@set -eu; $(DIST_CMD)

sign-in: ## Print a new sign-in link of the login service
	@client=$$($(LOGIN_SERVICE) 8451 8451) || exit 1; \
	if [ -z "$$client" ]; then echo "sign-in: the image $(LOGIN_IMAGE) is missing. Without it, the settings page needs no sign-in." >&2; exit 1; fi
