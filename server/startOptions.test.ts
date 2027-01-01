// id: ADR-2026-12-26-dst
import { describe, expect, it } from "vitest";
import { startOptions } from "./startOptions.ts";

describe("the start options", () => {
  it("runs alone on 127.0.0.1 with its certificate beside the settings", () => {
    expect(startOptions([], { XDG_CONFIG_HOME: "/config" })).toMatchObject({
      host: "127.0.0.1",
      port: 4175,
      settingsFolder: "/config/orgme-ai",
      dataFolder: null,
      certPath: "/config/orgme-ai/tls/cert.pem",
    });
  });

  it("takes the address of the container image", () => {
    const options = startOptions(["--host", "0.0.0.0"], {
      PORT: "8443",
      ORGME_AI_DIR: "/settings",
    });
    expect(options).toMatchObject({ host: "0.0.0.0", port: 8443, settingsFolder: "/settings" });
  });

  it("listens in a pod only on 127.0.0.1:4175, whatever the image says", () => {
    const env = { PORT: "8443", ORGME_AI_DIR: "/settings", ORGME_SUBSYSTEM_DIR: "/data" };
    expect(startOptions(["--host", "0.0.0.0"], env)).toMatchObject({
      host: "127.0.0.1",
      port: 4175,
      settingsFolder: "/settings",
      dataFolder: "/data",
      certPath: "/data/tls/cert.pem",
      keyPath: "/data/tls/key.pem",
    });
  });

  // id: ADR-2027-01-01-enk
  it("has a folder for the memory only when the environment names one", () => {
    expect(startOptions([], {}).memoryFolder).toBeNull();
    expect(startOptions([], { ORGME_AI_MEMORY_DIR: "/memory" }).memoryFolder).toBe("/memory");
  });

  it("refuses a port that is none, and an unknown option", () => {
    expect(() => startOptions(["--port", "99999"], {})).toThrow("Invalid port");
    expect(() => startOptions(["--prot", "1"], {})).toThrow();
  });
});
