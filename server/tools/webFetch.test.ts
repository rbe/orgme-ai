// id: ADR-2027-01-01-enk
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { OutboundRequest } from "../outbound.ts";
import { fakeProvider, sendToHost, type FakeProvider } from "../testing/fakeProvider.ts";
import { addressesOfName, isPublicAddress, orEnd, webFetchTool } from "./webFetch.ts";

const PUBLIC = "93.184.215.14";
const NAMES: Record<string, string[]> = {
  "page.example": [PUBLIC],
  "www.page.example": [PUBLIC],
  "other.example": ["1.1.1.1"],
  "home.example": ["192.168.1.1"],
  "mixed.example": [PUBLIC, "127.0.0.1"],
};

let host: FakeProvider;
let asked: OutboundRequest[];

beforeAll(async () => {
  host = await fakeProvider();
});
beforeEach(() => {
  asked = [];
});
afterAll(() => host.close());

const fetchPage = (url: unknown, start?: number) =>
  webFetchTool(sendToHost(host, asked), async (name) => NAMES[name] ?? []).run(
    { url, start },
    AbortSignal.timeout(5000),
  );

const page = (type: string, body: string | Buffer) =>
  host.reply((_req, res) => res.writeHead(200, { "content-type": type }).end(body));

const moveTo = (...locations: string[]) => {
  const left = [...locations];
  host.reply((_req, res) => {
    const location = left.shift();
    if (location) res.writeHead(302, { location }).end();
    else res.writeHead(200, { "content-type": "text/plain" }).end("arrived");
  });
};

describe("the search for the address of a name", () => {
  it("finds the addresses of a name, and none for a name that does not exist", async () => {
    // A hosts file can name the address twice.
    expect(new Set(await addressesOfName("localhost"))).toEqual(new Set(["127.0.0.1"]));
    expect(await addressesOfName("no-such-name.invalid")).toEqual([]);
  });

  it("ends with the call", async () => {
    const never = new Promise<string[]>(() => undefined);
    await expect(orEnd(never, AbortSignal.timeout(10))).rejects.toThrow();
  });
});

describe("Web Fetch", () => {
  it("answers the text of a page and connects to the address that it checked", async () => {
    page("text/html; charset=utf-8", "<title>T</title><p>Hello</p><script>x()</script>");
    expect(await fetchPage("https://page.example/a")).toEqual({ text: "T\nHello", failed: false });
    expect(asked).toMatchObject([{ url: "https://page.example/a", address: PUBLIC }]);
    expect(Object.keys(asked[0].headers ?? {})).toEqual(["accept"]);
  });

  it.each([
    "http://127.0.0.1/",
    "http://2130706433/",
    "http://0x7f.1/",
    "http://10.0.0.1/",
    "http://169.254.169.254/latest",
    "http://[::1]/",
    "http://[::ffff:127.0.0.1]/",
    "https://home.example/",
    "https://mixed.example/",
    "https://unknown.example/",
    "https://page.example:8443/",
    "https://user:word@page.example/",
    "file:///etc/passwd",
    "no address",
    7,
  ])("refuses %s without a request", async (url) => {
    expect(await fetchPage(url)).toMatchObject({ failed: true });
    expect(asked).toEqual([]);
  });

  it("knows the addresses that are not public", () => {
    for (const address of ["100.64.0.1", "172.31.255.255", "224.0.0.1", "255.255.255.255", "::1"])
      expect(isPublicAddress(address)).toBe(false);
    expect(isPublicAddress("172.32.0.1")).toBe(true);
  });

  it("follows a redirect on the same host and to its www name", async () => {
    moveTo("/b", "https://www.page.example/c");
    expect(await fetchPage("http://page.example/a")).toEqual({ text: "arrived", failed: false });
    expect(asked.map(({ url }) => url)).toEqual([
      "http://page.example/a",
      "http://page.example/b",
      "https://www.page.example/c",
    ]);
  });

  it.each(["https://other.example/x", "http://page.example/x"])(
    "answers the address %s and does not go there",
    async (location) => {
      moveTo(location);
      const answer = await fetchPage("https://page.example/");
      expect(answer.failed).toBe(true);
      expect(answer.text).toContain(location);
      expect(asked).toHaveLength(1);
    },
  );

  it("stops after five redirects", async () => {
    moveTo(..."abcdefgh".split(""));
    expect(await fetchPage("https://page.example/")).toMatchObject({ failed: true });
    expect(asked).toHaveLength(6);
  });

  it("gives a long text in parts", async () => {
    const text = "0123456789".repeat(3000);
    page("text/plain", text);
    const first = (await fetchPage("https://page.example/")).text;
    expect(first.length).toBeLessThanOrEqual(20_000);
    const start = Number(/start (\d+)/.exec(first)?.[1]);
    const second = (await fetchPage("https://page.example/", start)).text;
    expect(first.split("\n")[0] + second).toBe(text);
    expect(await fetchPage("https://page.example/", 99_999)).toMatchObject({ failed: true });
  });

  it("reads the charset of the page", async () => {
    page("text/plain; charset=iso-8859-1", Buffer.from("für", "latin1"));
    expect((await fetchPage("https://page.example/")).text).toBe("für");
    page("text/plain; charset=nonsense", "für");
    expect((await fetchPage("https://page.example/")).text).toBe("für");
  });

  it("refuses a file that is no text, and says the status of a failure", async () => {
    page("image/png", "x");
    expect((await fetchPage("https://page.example/")).text).toContain("image/png");
    host.reply((_req, res) => res.writeHead(404).end());
    expect((await fetchPage("https://page.example/")).text).toContain("404");
  });

  it("says when a page has no text", async () => {
    page("text/html", "<div id=root></div><script>x()</script>");
    expect((await fetchPage("https://page.example/")).text).toContain("no text");
  });

  it("stops reading a page that never ends", async () => {
    page("text/plain", "x".repeat(4 * 1024 * 1024 + 1));
    await expect(fetchPage("https://page.example/")).rejects.toMatchObject({
      code: "provider-error",
    });
  });
});
