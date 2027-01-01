// id: ADR-2027-01-01-enk
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ON_THE_MACHINE } from "./testing/fakeProvider.ts";
import { tempFolder } from "./testing/tempFolder.ts";
import {
  emptyTools,
  parseTools,
  readTools,
  toolsView,
  writeTools,
  type ToolSettings,
} from "./toolSettings.ts";

const NEW = { name: "notes", url: "https://mcp.example/mcp", key: "secret-key", apps: [] };
const OFF = { webFetch: { apps: [] }, braveSearch: { apps: [] }, memory: { apps: [] } };
const TOOL = { name: "find", inputSchema: { type: "object" as const } };

const parse = (body: object, stored = emptyTools()) =>
  parseTools({ ...OFF, servers: [], ...body }, stored, ON_THE_MACHINE);

/** One server with a key and tools, switched on for OrgMe. */
function stored(): ToolSettings {
  const settings = parse({ servers: [NEW], braveSearch: { key: "brave-key", apps: ["orgme"] } });
  return { ...settings, servers: [{ ...settings.servers[0], apps: ["orgme"], tools: [TOOL] }] };
}

describe("the tools that the page saves", () => {
  it("gives a new server an id, and no switch before its tools are known", () => {
    const [server] = parse({ servers: [{ ...NEW, apps: ["orgme"] }] }).servers;
    expect(server).toMatchObject({ name: "notes", key: "secret-key", apps: [], tools: null });
    expect(server.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("keeps the key and the tools for the same address", () => {
    const now = stored();
    const [{ id, url }] = now.servers;
    const next = parse({ servers: [{ id, name: "other", url, apps: ["orgme"] }] }, now);
    expect(next.servers).toEqual([{ ...now.servers[0], name: "other" }]);
    expect(next.braveSearch.key).toBe("brave-key");
  });

  it("drops the key, the tools, and the switch for a new address", () => {
    const now = stored();
    const draft = { ...NEW, key: undefined, id: now.servers[0].id, apps: ["orgme"] };
    const [server] = parse(
      { servers: [{ ...draft, url: "https://new.example/mcp" }] },
      now,
    ).servers;
    expect(server).toMatchObject({ key: null, apps: [], tools: null });
  });

  it("removes a key with null", () => {
    expect(parse({ braveSearch: { key: null, apps: [] } }, stored()).braveSearch.key).toBeNull();
  });

  it.each([
    [{ name: "Notes" }, "name-wrong"],
    [{ name: "my-notes" }, "name-wrong"],
    [{ name: "memory" }, "name-wrong"],
    [{ name: "a".repeat(16) }, "name-wrong"],
    [{ url: "ftp://mcp.example" }, "address-wrong"],
    [{ url: "https://user:word@mcp.example" }, "address-wrong"],
    [{ url: "https://mcp.example/mcp?key=secret" }, "address-wrong"],
    [{ url: 7 }, "address-wrong"],
    [{ url: "http://mcp.example/mcp" }, "key-needs-https"],
    [{ key: "two\nlines" }, "key-wrong"],
  ])("refuses %j with %s", (wrong, code) => {
    expect(() => parse({ servers: [{ ...NEW, ...wrong }] })).toThrow(
      expect.objectContaining({ status: 400, code }),
    );
  });

  it("refuses two servers with one name, and a server that is gone", () => {
    const twice = { servers: [NEW, { ...NEW, url: "https://b.example" }] };
    expect(() => parse(twice)).toThrow(expect.objectContaining({ code: "name-taken" }));
    expect(() => parse({ servers: [{ ...NEW, id: "gone" }] })).toThrow(
      expect.objectContaining({ status: 409 }),
    );
  });

  it("refuses a body of another shape", () => {
    for (const body of [{ servers: "x" }, { webFetch: { apps: ["nobody"] } }, { memory: {} }])
      expect(() => parse(body)).toThrow(expect.objectContaining({ status: 400 }));
  });

  it("takes a key over http for a server of this machine", () => {
    const [server] = parse({ servers: [{ ...NEW, url: "http://localhost:3000/mcp" }] }).servers;
    expect(server.key).toBe("secret-key");
  });
});

describe("the file tools.json", () => {
  it("holds the tools for the owner only, and the view has no key", () => {
    const folder = tempFolder();
    expect(readTools(folder)).toEqual(emptyTools());
    writeTools(folder, stored());
    const { servers } = readTools(folder);
    expect(servers).toMatchObject([{ name: "notes", key: "secret-key", tools: [TOOL] }]);
    expect(fs.statSync(path.join(folder, "tools.json")).mode & 0o777).toBe(0o600);
    const view = toolsView(readTools(folder), true);
    expect(view).toMatchObject({
      braveSearch: { keySet: true, apps: ["orgme"] },
      memory: { available: true },
      servers: [{ keySet: true, tools: [{ name: "notes_find", description: "", kind: "delete" }] }],
    });
    expect(JSON.stringify(view)).not.toMatch(/secret-key|brave-key/);
  });

  it.each([
    "secret-key",
    "{}",
    '{"servers":[{"id":"1","name":"Wrong"}]}',
    '{"servers":[],"braveSearch":{"key":7}}',
  ])("is not replaced when it holds %s", (text) => {
    const folder = tempFolder();
    fs.writeFileSync(path.join(folder, "tools.json"), text);
    const error = expect.objectContaining({ status: 500, code: "settings-file" });
    expect(() => readTools(folder)).toThrow(error);
    expect(() => readTools(folder)).not.toThrow(/secret-key/);
  });
});
