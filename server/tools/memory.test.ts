// id: ADR-2027-01-01-enk
import fs from "node:fs";
import path from "node:path";
import { toolListProblems } from "@rbe/orgme-contract";
import { beforeEach, describe, expect, it } from "vitest";
import { tempFolder } from "../testing/tempFolder.ts";
import { memoryTools } from "./memory.ts";

let folder: string;
beforeEach(() => {
  folder = path.join(tempFolder(), "agent-memory");
});

const run = (name: string, args: Record<string, unknown> = {}) =>
  memoryTools(folder)
    .find(({ tool }) => tool.name === `memory_${name}`)!
    .run(args, AbortSignal.timeout(5000));
const file = (name: string) => path.join(folder, name);

describe("the memory", () => {
  it("has five tools that stay on the machine", () => {
    const tools = memoryTools(folder).map(({ tool }) => tool);
    expect(toolListProblems({ tools })).toEqual([]);
    expect(tools.map(({ name, kind, external }) => [name, kind, external])).toEqual([
      ["memory_find", "read", false],
      ["memory_read", "read", false],
      ["memory_add", "write", false],
      ["memory_replace", "delete", false],
      ["memory_delete", "delete", false],
    ]);
  });

  it("starts a note, adds to it, and finds it by its words", async () => {
    expect((await run("find")).text).toBe("There is no note.");
    await run("add", { name: "coffee", text: "Drinks it black." });
    await run("add", { name: "coffee", text: "Not after 16:00." });
    await run("add", { name: "tea", text: "Green." });
    expect(fs.readFileSync(file("coffee.md"), "utf8")).toBe("Drinks it black.\nNot after 16:00.\n");
    expect(fs.statSync(file("coffee.md")).mode & 0o777).toBe(0o600);
    expect((await run("find", { query: "BLACK coffee" })).text).toMatch(
      /^coffee \(\d{4}-\d\d-\d\d\): Drinks it black\. Not after 16:00\.$/,
    );
    expect((await run("find", { query: "milk" })).text).toBe("No note has these words.");
    expect((await run("read", { name: "tea" })).text).toBe("Green.\n");
  });

  it("finds a note that the owner wrote with an editor", async () => {
    fs.mkdirSync(folder);
    fs.writeFileSync(file("garden.md"), "Roses");
    fs.writeFileSync(file("Other File.md"), "Roses");
    expect((await run("find", { query: "roses" })).text).toMatch(/^garden \(.*\): Roses$/);
  });

  it("keeps the text that a replace or a delete removes", async () => {
    await run("add", { name: "coffee", text: "one" });
    await run("replace", { name: "coffee", text: "two" });
    expect(fs.readFileSync(file("coffee.md"), "utf8")).toBe("two\n");
    expect(fs.readFileSync(file(".previous/coffee.md"), "utf8")).toBe("one\n");
    await run("delete", { name: "coffee" });
    expect(fs.existsSync(file("coffee.md"))).toBe(false);
    expect(fs.readFileSync(file(".previous/coffee.md"), "utf8")).toBe("two\n");
    for (const action of ["read", "replace", "delete"])
      expect(await run(action, { name: "coffee", text: "x" })).toMatchObject({ failed: true });
  });

  it.each(["../secret", "/etc/passwd", "a/b", ".previous", "", "A", "a\n", 7])(
    "refuses the name %j",
    async (name) => {
      for (const action of ["read", "add", "replace", "delete"])
        expect(await run(action, { name, text: "x" })).toMatchObject({ failed: true });
      expect(fs.existsSync(folder)).toBe(false);
    },
  );

  it("never goes through a link", async () => {
    fs.mkdirSync(folder);
    const secret = path.join(path.dirname(folder), "secret.md");
    fs.writeFileSync(secret, "secret");
    fs.symlinkSync(secret, file("link.md"));
    expect((await run("find")).text).toBe("There is no note.");
    for (const action of ["read", "add", "replace", "delete"])
      expect(await run(action, { name: "link", text: "x" })).toMatchObject({ failed: true });
    expect(fs.readFileSync(secret, "utf8")).toBe("secret");
  });

  it("has a limit for a note and keeps the old text at the limit", async () => {
    await run("add", { name: "long", text: "x".repeat(20_000) });
    expect(await run("add", { name: "long", text: "y" })).toMatchObject({ failed: true });
    expect(await run("replace", { name: "long", text: "y".repeat(20_001) })).toMatchObject({
      failed: true,
    });
    expect((await run("read", { name: "long" })).text).toBe(`${"x".repeat(20_000)}\n`);
    expect(await run("add", { name: "empty", text: " " })).toMatchObject({ failed: true });
  });

  it("has a limit for the number of notes, and shows the first 30 that it finds", async () => {
    fs.mkdirSync(folder);
    for (let note = 0; note < 1000; note += 1) fs.writeFileSync(file(`n${note}.md`), "x");
    expect(await run("add", { name: "more", text: "x" })).toMatchObject({ failed: true });
    expect(await run("add", { name: "n1", text: "y" })).toMatchObject({ failed: false });
    expect((await run("find")).text).toContain("[970 more notes]");
  });
});
