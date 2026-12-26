import fs from "node:fs";

// The machine of the owner, as this program reaches it. In a Podman container
// "localhost" is the container, so the model server of the machine has another
// name there.
//
// The proof of the name host.containers.internal is its entry in /etc/hosts,
// which Podman writes when it starts the container. DNS is no proof: any DNS
// server of the network could answer the name. Podman before 5.6 writes no
// entry on a Mac. There the Make targets set ORGME_PODMAN_MACHINE=1, and the
// container uses the fixed address that the Podman machine forwards to
// 127.0.0.1 of the Mac.

const PODMAN_HOST = "host.containers.internal";
const MACHINE_ADDRESS = "192.168.127.254";
export const MACHINE_VARIABLE = "ORGME_PODMAN_MACHINE";

export interface ContainerFacts {
  inContainer: boolean;
  hostsFile: string;
  podmanMachine: boolean;
}

function readHostsFile(): string {
  try {
    return fs.readFileSync("/etc/hosts", "utf8");
  } catch {
    // Without the file there is no proof, and the caller then uses the flag.
    return "";
  }
}

export function containerFacts(env: NodeJS.ProcessEnv = process.env): ContainerFacts {
  return {
    // Podman creates this file in each container, and no other program does.
    inContainer: fs.existsSync("/run/.containerenv"),
    hostsFile: readHostsFile(),
    podmanMachine: env[MACHINE_VARIABLE] === "1",
  };
}

function hasPodmanEntry(hostsFile: string): boolean {
  return hostsFile
    .split("\n")
    .some((line) => line.split("#")[0].trim().split(/\s+/).slice(1).includes(PODMAN_HOST));
}

/** The name or address of the machine in this container, or null when there is none. */
function machineFromContainer(facts: ContainerFacts): string | null {
  if (!facts.inContainer) return null;
  if (hasPodmanEntry(facts.hostsFile)) return PODMAN_HOST;
  return facts.podmanMachine ? MACHINE_ADDRESS : null;
}

/** True for a literal loopback host. It asks no DNS server. */
export function isLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "localhost" || host === "[::1]" || /^127(\.\d{1,3}){3}$/.test(host);
}

/** True when the address is on the machine of the owner. */
export function isOnThisMachine(url: URL, facts: ContainerFacts): boolean {
  if (isLoopbackHost(url.hostname)) return true;
  return url.hostname === PODMAN_HOST && machineFromContainer(facts) !== null;
}

/** The host name to connect to for an address on the machine of the owner. */
export function connectHost(url: URL, facts: ContainerFacts): string {
  const machine = isOnThisMachine(url, facts) ? machineFromContainer(facts) : null;
  return machine ?? url.hostname.replace(/^\[|\]$/g, "");
}
