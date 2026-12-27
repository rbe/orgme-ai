import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  AI_APPS,
  AI_CLIENT_CERT_FILE,
  AI_CLIENTS_FOLDER,
  TOKEN_FILE_NAME,
  type AiApp,
} from "@rbe/orgme-contract";

// The client folder of each app (rule 18 of the contract of rbe/orgme-contract):
// its token and a copy of the certificate.

const TOKEN_PATTERN = /^[0-9a-f]{64}$/;

export type ClientTokens = ReadonlyMap<AiApp, string>;

function assertOwnerOnly(file: string, stat: fs.Stats): void {
  if ((stat.mode & 0o077) !== 0)
    throw new Error(`Token file ${file} must have mode 0600: other users can read or write it`);
  if (process.getuid && stat.uid !== process.getuid())
    throw new Error(`Token file ${file} must belong to the user that runs the AI service`);
}

function writeNewToken(file: string): string {
  const token = crypto.randomBytes(32).toString("hex");
  fs.writeFileSync(file, `${token}\n`, { mode: 0o600, flag: "wx" });
  return token;
}

function loadToken(file: string): string {
  if (!fs.existsSync(file)) return writeNewToken(file);
  assertOwnerOnly(file, fs.statSync(file));
  const token = fs.readFileSync(file, "utf8").replace(/\n$/, "");
  if (!TOKEN_PATTERN.test(token))
    throw new Error(`Token file ${file} must hold 64 lower-case hexadecimal characters`);
  return token;
}

/** Writes what is missing in the client folder of each app, and returns the tokens. */
export function prepareClients(dataFolder: string, cert: Buffer): ClientTokens {
  const tokens = new Map<AiApp, string>();
  for (const app of AI_APPS) {
    const folder = path.join(dataFolder, AI_CLIENTS_FOLDER, app);
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
    tokens.set(app, loadToken(path.join(folder, TOKEN_FILE_NAME)));
    fs.writeFileSync(path.join(folder, AI_CLIENT_CERT_FILE), cert, { mode: 0o644 });
  }
  return tokens;
}

function digest(text: string): Buffer {
  return crypto.createHash("sha256").update(text).digest();
}

/** The app that sent the header Authorization, or null for no token or an unknown one. */
export function appOfRequest(header: string | undefined, tokens: ClientTokens): AiApp | null {
  if (!header?.startsWith("Bearer ")) return null;
  const given = digest(header.slice("Bearer ".length));
  let found: AiApp | null = null;
  // Compares every token, so the time says nothing about which one fits.
  for (const [app, token] of tokens) if (crypto.timingSafeEqual(given, digest(token))) found = app;
  return found;
}
