import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { RequestError } from "./requestError.ts";

// A file of the settings folder (docs/adr/ADR-2026-12-26-dst.md rule 1): JSON with mode 0600,
// read at each request, and replaced in one step. It holds keys, so no error quotes it.

function fileError(action: string, name: string, error: unknown): RequestError {
  const { code } = error as NodeJS.ErrnoException;
  const text = `The service cannot ${action} ${name} in its settings folder.`;
  return new RequestError(500, text, "settings-file", code);
}

/** The error for a file that holds something wrong. An empty setting would lose its keys. */
export function wrongFile(name: string, problem: string): RequestError {
  const text = `${name} ${problem}. Correct the file or delete it.`;
  return new RequestError(500, text, "settings-file");
}

/** The JSON of the file, or undefined when it does not exist. */
export function readSettingsFile(folder: string, name: string): unknown {
  let text: string;
  try {
    text = fs.readFileSync(path.join(folder, name), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw fileError("read", name, error);
  }
  try {
    return JSON.parse(text);
  } catch {
    // The message of the parser quotes the file, which holds the keys.
    throw wrongFile(name, "is not valid JSON");
  }
}

/** Replaces a file in one step. A reader sees the old text or the new one. */
export function replaceFile(file: string, text: string): void {
  const draft = path.join(path.dirname(file), `.${path.basename(file)}.${randomUUID()}`);
  try {
    fs.writeFileSync(draft, text, { mode: 0o600, flag: "wx" });
    fs.renameSync(draft, file);
  } finally {
    fs.rmSync(draft, { force: true });
  }
}

export function writeSettingsFile(folder: string, name: string, settings: unknown): void {
  try {
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    replaceFile(path.join(folder, name), `${JSON.stringify(settings, null, 2)}\n`);
  } catch (error) {
    throw fileError("write", name, error);
  }
}
