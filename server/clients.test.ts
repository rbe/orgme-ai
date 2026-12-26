// id: ADR-2026-12-26-dst
import fs from "node:fs";
import path from "node:path";
import { AI_APPS } from "@rbe/orgme-contract";
import { describe, expect, it } from "vitest";
import { appOfRequest, prepareClients } from "./clients.ts";
import { tempFolder } from "./testing/tempFolder.ts";

const CERT = Buffer.from("cert");

describe("the client folders", () => {
  it("gives each app its own token and the certificate", () => {
    const folder = tempFolder();
    const tokens = prepareClients(folder, CERT);
    expect(fs.readdirSync(path.join(folder, "clients")).sort()).toEqual([...AI_APPS].sort());
    expect(new Set(tokens.values()).size).toBe(AI_APPS.length);
    const file = path.join(folder, "clients", "orgme", "token");
    expect(fs.readFileSync(file, "utf8").trim()).toBe(tokens.get("orgme"));
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(fs.readFileSync(path.join(folder, "clients", "orgme", "cert.pem"))).toEqual(CERT);
  });

  it("keeps the tokens of the last start", () => {
    const folder = tempFolder();
    expect(prepareClients(folder, CERT)).toEqual(prepareClients(folder, CERT));
  });

  it("does not start with a token that others can read, or that is no token", () => {
    const folder = tempFolder();
    prepareClients(folder, CERT);
    const file = path.join(folder, "clients", "orgme", "token");
    fs.chmodSync(file, 0o644);
    expect(() => prepareClients(folder, CERT)).toThrow("must have mode 0600");
    fs.chmodSync(file, 0o600);
    fs.writeFileSync(file, "short\n");
    expect(() => prepareClients(folder, CERT)).toThrow("64 lower-case hexadecimal");
  });

  it("names the app of a token, and no app for another text", () => {
    const tokens = prepareClients(tempFolder(), CERT);
    expect(appOfRequest(`Bearer ${tokens.get("ernaehrung")}`, tokens)).toBe("ernaehrung");
    for (const header of [undefined, "", "Bearer ", "Bearer x", `Basic ${tokens.get("orgme")}`])
      expect(appOfRequest(header, tokens)).toBeNull();
  });
});
