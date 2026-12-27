// id: ADR-2026-12-26-dst
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  emptySettings,
  parseConnection,
  parseSettings,
  readSettings,
  settingsView,
  writeSettings,
  type Settings,
} from "./settings.ts";
import { ON_THE_MACHINE } from "./testing/fakeProvider.ts";
import { tempFolder } from "./testing/tempFolder.ts";

const OLLAMA = { provider: "ollama", baseUrl: "http://localhost:11434", model: "small" };
const CLOUD = { provider: "openai-compat", baseUrl: "https://ai.example", model: "big" };
const OFF = emptySettings().cloudApps;

function parse(change: Record<string, unknown>, stored: Settings = emptySettings()): Settings {
  return parseSettings(
    { local: null, cloud: null, cloudApps: OFF, ...change },
    stored,
    ON_THE_MACHINE,
  );
}

describe("the settings file", () => {
  it("starts with no AI and with every cloud switch off", () => {
    const settings = readSettings(tempFolder());
    expect(settings).toEqual(emptySettings());
    expect(Object.values(settings.cloudApps)).not.toContain(true);
  });

  it("keeps the settings, and only its owner can read it", () => {
    const folder = path.join(tempFolder(), "new");
    const settings = parse({ local: OLLAMA, cloud: { ...CLOUD, apiKey: "key-1" } });
    writeSettings(folder, settings);
    expect(readSettings(folder)).toEqual(settings);
    expect(fs.statSync(path.join(folder, "settings.json")).mode & 0o777).toBe(0o600);
    expect(fs.readdirSync(folder)).toEqual(["settings.json"]);
  });

  it("does not take a broken file for empty settings, and does not quote it", () => {
    const folder = tempFolder();
    fs.writeFileSync(path.join(folder, "settings.json"), '{"apiKey": key-1"}');
    expect(() => readSettings(folder)).toThrow(
      /^settings.json is not valid JSON. Correct the file or delete it.$/,
    );
  });

  it("says when it cannot write the file", () => {
    const file = path.join(tempFolder(), "file");
    fs.writeFileSync(file, "");
    expect(() => writeSettings(file, emptySettings())).toThrow("cannot write settings.json");
  });

  it("turns the switch on only for the value true", () => {
    const folder = tempFolder();
    fs.writeFileSync(
      path.join(folder, "settings.json"),
      JSON.stringify({ cloudApps: { orgme: true, reelbox: "yes" } }),
    );
    expect(readSettings(folder).cloudApps).toEqual({ ...OFF, orgme: true });
  });
});

describe("a wrong entry in the settings file", () => {
  const LOCAL = { ...OLLAMA, apiKey: null };
  const HOSTED = { ...CLOUD, apiKey: "key-1" };

  // id: ADR-2026-12-26-dst
  it.each([
    ["local", "ollama"],
    ["local", { ...LOCAL, provider: "anthropic" }],
    ["local", { ...LOCAL, baseUrl: "private text" }],
    ["local", { ...LOCAL, baseUrl: "ftp://localhost" }],
    ["local", { ...LOCAL, model: 1 }],
    ["local", { ...OLLAMA }],
    ["cloud", { ...HOSTED, provider: "ollama" }],
    ["cloud", { ...HOSTED, apiKey: 1 }],
    ["cloud", { ...HOSTED, baseUrl: "http://ai.example" }],
  ])("is an error of the file: %s %j", (place, entry) => {
    const folder = tempFolder();
    fs.writeFileSync(path.join(folder, "settings.json"), JSON.stringify({ [place]: entry }));
    expect(() => readSettings(folder)).toThrow(
      expect.objectContaining({ code: "settings-file", status: 500 }),
    );
  });
});

describe("the keys", () => {
  const stored = parse({ cloud: { ...CLOUD, apiKey: "key-1" } });

  it("does not show a key", () => {
    const view = settingsView(stored);
    expect(view.cloud).toEqual({ ...CLOUD, apiKeySet: true });
    expect(JSON.stringify(view)).not.toContain("key-1");
  });

  it("keeps the key for the same provider and address", () => {
    expect(parse({ cloud: { ...CLOUD, model: "other" } }, stored).cloud?.apiKey).toBe("key-1");
  });

  it("does not use the key for another address or another provider", () => {
    const moved = parse({ cloud: { ...CLOUD, baseUrl: "https://other.example" } }, stored);
    expect(moved.cloud?.apiKey).toBeNull();
    expect(() => parse({ cloud: { provider: "anthropic", model: "m" } }, stored)).toThrow(
      "Anthropic needs a key.",
    );
  });

  it("removes the key with null", () => {
    expect(parse({ cloud: { ...CLOUD, apiKey: null } }, stored).cloud?.apiKey).toBeNull();
  });

  it("sends a key to another machine only over https", () => {
    const plain = { ...CLOUD, baseUrl: "http://ai.example", apiKey: "key-1" };
    expect(() => parse({ cloud: plain })).toThrow("only over https");
  });

  it("refuses a key that does not fit into a header", () => {
    expect(() => parse({ cloud: { ...CLOUD, apiKey: "a\r\nb" } })).toThrow("no key has");
  });
});

describe("the address", () => {
  it("keeps the local AI on this machine and the cloud AI away from it", () => {
    expect(() => parse({ local: { ...OLLAMA, baseUrl: "http://192.168.1.5:11434" } })).toThrow(
      "is not on this machine",
    );
    expect(() => parse({ local: { ...OLLAMA, baseUrl: "http://localhost.evil.example" } })).toThrow(
      "is not on this machine",
    );
    expect(() => parse({ cloud: { ...CLOUD, baseUrl: "http://127.0.0.1:8000" } })).toThrow(
      "is on this machine",
    );
  });

  it("drops a slash and /v1 at the end", () => {
    for (const baseUrl of ["https://ai.example/v1/", "https://ai.example//v1"])
      expect(parse({ cloud: { ...CLOUD, baseUrl } }).cloud?.baseUrl).toBe("https://ai.example");
  });

  it("uses the one address of Anthropic", () => {
    const given = { provider: "anthropic", baseUrl: "https://x.example", model: "m", apiKey: "k" };
    expect(parse({ cloud: given }).cloud?.baseUrl).toBe("https://api.anthropic.com");
  });

  it.each(["ftp://localhost", "nothing", "http://user:pass@localhost", "http://localhost/?a=1"])(
    "refuses %s",
    (baseUrl) => {
      expect(() => parse({ local: { ...OLLAMA, baseUrl } })).toThrow("The address of the provider");
    },
  );
});

describe("a stored address that this copy refuses", () => {
  const machine = { ...OLLAMA, baseUrl: "http://host.containers.internal:11434" };
  const stored: Settings = { ...emptySettings(), local: { ...machine, apiKey: null } as never };

  // id: ADR-2026-12-26-dst
  it("does not block a save while it stays as it is", () => {
    const saved = parse({ local: machine, cloud: CLOUD }, stored);
    expect(saved.local).toEqual(stored.local);
    expect(saved.cloud?.model).toBe("big");
  });

  // id: ADR-2026-12-26-dst
  it("is refused with a new key, with another address, and for a list of models", () => {
    expect(() => parse({ local: { ...machine, apiKey: "k" } }, stored)).toThrow(
      "is not on this machine",
    );
    const moved = { ...machine, baseUrl: "http://host.containers.internal:1" };
    expect(() => parse({ local: moved }, stored)).toThrow("is not on this machine");
    expect(() => parseConnection("local", machine, stored.local, ON_THE_MACHINE)).toThrow(
      "is not on this machine",
    );
  });
});

describe("a wrong body", () => {
  it.each([
    [{ local: { ...OLLAMA, provider: "anthropic" } }, "local.provider"],
    [{ local: { ...OLLAMA, model: " " } }, "local.model"],
    [{ local: "ollama" }, "local is not an object"],
    [{ cloudApps: { ...OFF, orgme: "yes" } }, "cloudApps.orgme"],
  ])("names the field of %j", (change, text) => {
    expect(() => parse(change)).toThrow(text);
  });
});
