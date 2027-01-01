// id: ADR-2027-01-01-enk
// id: ADR-2026-12-26-dst
import { fromJsonSchema } from "@modelcontextprotocol/server";
import { AI_APPS } from "@rbe/orgme-contract";
import { expect, it } from "vitest";
import openapi from "../shared/openapi.json" with { type: "json" };
import { ON_THE_MACHINE } from "./testing/fakeProvider.ts";
import { tempFolder } from "./testing/tempFolder.ts";
import { ToolBox } from "./toolBox.ts";
import { emptyTools, writeTools } from "./toolSettings.ts";

/** OpenAPI 3.0 writes null as nullable, which a check for JSON Schema does not know. */
function asJsonSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(asJsonSchema);
  if (typeof value !== "object" || value === null) return value;
  const { nullable, type, ...rest } = value as Record<string, unknown>;
  const entries = Object.entries(rest).map(([key, part]) => [key, asJsonSchema(part)]);
  const typed = type === undefined ? {} : { type: nullable ? [type, "null"] : asJsonSchema(type) };
  return { ...typed, ...Object.fromEntries(entries) };
}

async function problems(name: keyof typeof openapi.components.schemas, value: unknown) {
  const components = asJsonSchema(openapi.components);
  const schema = { $ref: `#/components/schemas/${name}`, components };
  const result = await fromJsonSchema(schema as never)["~standard"].validate(value);
  return result.issues ?? [];
}

it("describes what the routes of the tools answer", async () => {
  const on = { apps: ["orgme" as const] };
  const tools = [{ name: "find", inputSchema: { type: "object" as const } }];
  const server = { id: "1", name: "notes", url: "https://mcp.example/mcp", key: null, ...on };
  const settingsFolder = tempFolder();
  writeTools(settingsFolder, {
    ...emptyTools(),
    webFetch: on,
    memory: on,
    servers: [
      { ...server, tools },
      { ...server, id: "2", name: "other", tools: null },
    ],
  });
  const box = new ToolBox({
    settingsFolder,
    memoryFolder: tempFolder(),
    send: () => Promise.reject(new Error("no request in this test")),
    facts: ON_THE_MACHINE,
  });
  expect(await problems("ToolSettings", box.settings())).toEqual([]);
  expect(await problems("ToolList", box.list("orgme"))).toEqual([]);
  const { signal } = new AbortController();
  const answer = await box.call("orgme", "memory_find", {}, false, signal);
  expect(await problems("ToolAnswer", answer)).toEqual([]);
  expect(await problems("ToolAnswer", { text: 7 })).not.toEqual([]);
});

/** Each list of texts in the contract file that names an app and its neighbours. */
function appLists(value: unknown): string[][] {
  if (Array.isArray(value)) {
    const isAppList = value.includes("orgme") && value.length > 1;
    return isAppList ? [value as string[]] : value.flatMap(appLists);
  }
  if (typeof value !== "object" || value === null) return [];
  return Object.values(value).flatMap(appLists);
}

it("names each app of the contract in every list of apps", () => {
  const apps = [...AI_APPS].sort();
  const { required, properties } = openapi.components.schemas.CloudApps;
  expect([...required].sort()).toEqual(apps);
  expect(Object.keys(properties).sort()).toEqual(apps);
  const lists = appLists(openapi);
  expect(lists.length).toBeGreaterThan(1);
  for (const list of lists) expect([...list].sort()).toEqual(apps);
});
