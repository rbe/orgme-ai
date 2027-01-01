import dns from "node:dns/promises";
import type http from "node:http";
import net from "node:net";
import type { AiToolAnswer } from "@rbe/orgme-contract";
import { textOf } from "../jsonValue.ts";
import { aiError } from "../requestError.ts";
import { readShortBody, type SendRequest } from "../outbound.ts";
import { answered, MAX_ANSWER_CHARS, refused, routeOf, type OfferedTool } from "./offeredTool.ts";
import { textOfPage } from "./pageText.ts";

// Web Fetch: one public page as text (docs/adr/ADR-2027-01-01-enk.md rule 8).

const MAX_REDIRECTS = 5;

/** The IPv4 addresses that are not on the public internet (the special registry of IANA). */
const NOT_PUBLIC = new net.BlockList();
for (const range of [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.88.99.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "224.0.0.0/4",
  "240.0.0.0/4",
]) {
  const [address, bits] = range.split("/");
  NOT_PUBLIC.addSubnet(address, Number(bits), "ipv4");
}

export function isPublicAddress(address: string): boolean {
  return net.isIPv4(address) && !NOT_PUBLIC.check(address, "ipv4");
}

/** Finds the IPv4 addresses of a name. */
export type FindAddresses = (host: string) => Promise<string[]>;

export const addressesOfName: FindAddresses = async (host) => {
  try {
    return (await dns.lookup(host, { family: 4, all: true })).map(({ address }) => address);
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    // No such name, mostly a wrong address of the model, which can correct it.
    if (code === "ENOTFOUND") return [];
    throw aiError("unreachable", code);
  }
};

function parsePageAddress(text: string): URL | string {
  if (!URL.canParse(text)) return "url is not a web address.";
  const url = new URL(text);
  if (url.protocol !== "http:" && url.protocol !== "https:")
    return "url does not start with http:// or https://.";
  // URL leaves the usual port of its protocol out.
  if (url.port && url.port !== "80" && url.port !== "443")
    return "url has a port other than 80 and 443.";
  if (url.username || url.password) return "url holds a user name or a password.";
  return url;
}

/** Rejects when the signal ends the call. The system has no way to stop its search for a name. */
export function orEnd<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason as Error), { once: true });
    work.then(resolve, reject);
  });
}

async function publicAddressOf(
  url: URL,
  find: FindAddresses,
  signal: AbortSignal,
): Promise<string | null> {
  if (net.isIP(url.hostname)) return isPublicAddress(url.hostname) ? url.hostname : null;
  const addresses = await orEnd(find(url.hostname), signal);
  // One private address among them is enough to refuse, because the name is then not a public page.
  return addresses.length > 0 && addresses.every(isPublicAddress) ? addresses[0] : null;
}

const plainHost = (url: URL) => url.hostname.replace(/^www\./, "");

function isSamePlace(from: URL, to: URL): boolean {
  const getsLessSafe = from.protocol === "https:" && to.protocol !== "https:";
  return plainHost(from) === plainHost(to) && !getsLessSafe;
}

function charsetOf(type: string): string {
  return /charset=["']?([\w-]+)/i.exec(type)?.[1] ?? "utf-8";
}

function decode(body: Buffer, type: string): string {
  try {
    return new TextDecoder(charsetOf(type)).decode(body);
  } catch {
    // The page names a charset that does not exist.
    return new TextDecoder().decode(body);
  }
}

function part(text: string, start: number): AiToolAnswer {
  if (text === "") return answered("The page has no text. It may need a browser.");
  if (start >= text.length)
    return refused(`The text has ${text.length} characters, so nothing is at ${start}.`);
  const end = start + MAX_ANSWER_CHARS - 100;
  const rest = end < text.length ? `\n[More text. Ask again with start ${end}.]` : "";
  return answered(text.slice(start, end) + rest);
}

async function readPage(answer: http.IncomingMessage, url: URL, start: number) {
  const type = answer.headers["content-type"] ?? "";
  if (!/^(text\/|application\/(.+\+)?(json|xml))/i.test(type)) {
    answer.destroy();
    return refused(`The address answers ${type || "no type"}, which is not a text.`);
  }
  const text = decode(await readShortBody(answer), type);
  return part(/html/i.test(type) ? textOfPage(text, url.href) : text, start);
}

/** Where a redirect leads, or null for an answer that is no redirect. */
function redirectOf(answer: http.IncomingMessage, url: URL): URL | string | null {
  const { statusCode = 0, headers } = answer;
  if (![301, 302, 303, 307, 308].includes(statusCode) || !headers.location) return null;
  return URL.canParse(headers.location, url)
    ? parsePageAddress(new URL(headers.location, url).href)
    : "The page moved to an address that is wrong.";
}

async function fetchPage(
  first: URL,
  start: number,
  { send, find, signal }: { send: SendRequest; find: FindAddresses; signal: AbortSignal },
): Promise<AiToolAnswer> {
  let url = first;
  for (let step = 0; step <= MAX_REDIRECTS; step += 1) {
    const address = await publicAddressOf(url, find, signal);
    if (!address) return refused(`${url.hostname} has no public IPv4 address.`);
    const answer = await send({
      method: "GET",
      url: url.href,
      address,
      headers: { accept: "text/html,text/*;q=0.9,application/json;q=0.8,application/xml;q=0.8" },
      signal,
    });
    const next = redirectOf(answer, url);
    if (next === null) {
      if (answer.statusCode === 200) return readPage(answer, url, start);
      answer.destroy();
      return refused(`The page answers with status ${answer.statusCode}.`);
    }
    answer.destroy();
    if (typeof next === "string") return refused(next);
    if (!isSamePlace(url, next))
      return refused(`The page moved to ${next.href}. Ask for that address if it is still needed.`);
    url = next;
  }
  return refused("The page moves too often.");
}

export function webFetchTool(
  send: SendRequest,
  find: FindAddresses = addressesOfName,
): OfferedTool {
  return {
    tool: {
      ...routeOf("web_fetch"),
      description:
        "Gets one public web page and answers its text. Use it for an address that the user names or that a search found. A long page comes in parts.",
      input: {
        type: "object",
        required: ["url"],
        properties: {
          url: { type: "string", description: "The full address, such as https://example.org/a" },
          start: {
            type: "integer",
            minimum: 0,
            description: "The character to start at, for the next part of a long page.",
          },
        },
      },
      kind: "read",
      external: true,
    },
    run: async ({ url, start }, signal) => {
      const page = parsePageAddress(textOf(url).trim());
      if (typeof page === "string") return refused(page);
      const from = Number.isInteger(start) ? Math.max(0, start as number) : 0;
      return fetchPage(page, from, { send, find, signal });
    },
  };
}
