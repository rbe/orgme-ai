// id: ADR-2026-12-26-dst
import { describe, expect, it } from "vitest";
import { ON_THE_MACHINE } from "./testing/fakeProvider.ts";
import { connectHost, containerFacts, isLoopbackHost, isOnThisMachine } from "./thisMachine.ts";

const LOCALHOST = new URL("http://localhost:11434");
const PODMAN_NAME = new URL("http://host.containers.internal:11434");
const IN_CONTAINER = { ...ON_THE_MACHINE, inContainer: true };
const WITH_ENTRY = {
  ...IN_CONTAINER,
  hostsFile: "127.0.0.1 localhost\n169.254.1.2\thost.containers.internal host.docker.internal\n",
};

describe("this machine", () => {
  it.each(["localhost", "LOCALHOST", "127.0.0.1", "127.1.2.3", "[::1]"])("takes %s", (host) => {
    expect(isLoopbackHost(host)).toBe(true);
  });

  it.each(["127.0.0.1.evil.example", "10.0.0.1", "0.0.0.0", "example.org"])(
    "does not take %s",
    (host) => {
      expect(isLoopbackHost(host)).toBe(false);
    },
  );

  it("takes the name of Podman only with its entry in /etc/hosts", () => {
    expect(isOnThisMachine(PODMAN_NAME, WITH_ENTRY)).toBe(true);
    expect(isOnThisMachine(PODMAN_NAME, IN_CONTAINER)).toBe(false);
    expect(isOnThisMachine(PODMAN_NAME, { ...WITH_ENTRY, inContainer: false })).toBe(false);
    const comment = { ...IN_CONTAINER, hostsFile: "# 1.2.3.4 host.containers.internal" };
    expect(isOnThisMachine(PODMAN_NAME, comment)).toBe(false);
  });

  it("connects localhost of a container to the machine of the owner", () => {
    expect(connectHost(LOCALHOST, ON_THE_MACHINE)).toBe("localhost");
    expect(connectHost(LOCALHOST, WITH_ENTRY)).toBe("host.containers.internal");
    expect(connectHost(LOCALHOST, { ...IN_CONTAINER, podmanMachine: true })).toBe(
      "192.168.127.254",
    );
    expect(connectHost(new URL("https://ai.example"), WITH_ENTRY)).toBe("ai.example");
  });

  it("reads the flag of the Make targets", () => {
    expect(containerFacts({ ORGME_PODMAN_MACHINE: "1" }).podmanMachine).toBe(true);
    expect(containerFacts({}).podmanMachine).toBe(false);
  });
});
