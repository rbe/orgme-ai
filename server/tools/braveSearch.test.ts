// id: ADR-2027-01-01-enk
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import type { OutboundRequest } from "../outbound.ts";
import { fakeProvider, json, sendToHost, type FakeProvider } from "../testing/fakeProvider.ts";
import { braveSearchTool } from "./braveSearch.ts";

let host: FakeProvider;
let asked: OutboundRequest[];

beforeAll(async () => {
  host = await fakeProvider();
});
beforeEach(() => {
  asked = [];
});
afterAll(() => host.close());

const search = (query: unknown) =>
  braveSearchTool(sendToHost(host, asked), "secret-key").run({ query }, AbortSignal.timeout(5000));

it("sends the words and the key only to Brave, and answers the hits as text", async () => {
  const hit = { title: "A <strong>b</strong>", url: "https://a.example", description: "c &amp; d" };
  host.reply(json({ web: { results: [hit, hit] } }));
  const one = "A b\nhttps://a.example\nc & d";
  expect(await search(" tea & milk ")).toEqual({ text: `${one}\n\n${one}`, failed: false });
  expect(asked).toMatchObject([
    {
      url: "https://api.search.brave.com/res/v1/web/search?q=tea+%26+milk&count=10",
      headers: { "x-subscription-token": "secret-key" },
    },
  ]);
});

it("says when nothing was found", async () => {
  host.reply(json({ type: "search" }));
  expect(await search("x")).toEqual({ text: "No hit.", failed: false });
});

it("refuses an empty and a long query without a request", async () => {
  for (const query of ["  ", "x".repeat(401), 7])
    expect(await search(query)).toMatchObject({ failed: true });
  expect(asked).toEqual([]);
});

it("says that Brave refused the key", async () => {
  host.reply(json({}, 401));
  await expect(search("x")).rejects.toMatchObject({ code: "rejected-key" });
});
