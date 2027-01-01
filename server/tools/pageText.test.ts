// id: ADR-2027-01-01-enk
import { expect, it } from "vitest";
import { textOfPage } from "./pageText.ts";

it("keeps the text, one line for each block, and the address of each link", () => {
  const html = `<html><head><title> My
    page </title><style>p{}</style></head><body><h1>Top</h1>
    <p>One <b>two</b>   three</p><ul><li><a href="/a">A</a></li><li><a href="javascript:x()">B</a></li></ul>
    <svg><title>icon</title></svg>&amp; end</body></html>`;
  expect(textOfPage(html, "https://page.example/x")).toBe(
    "My page\nTop\nOne two three\nA (https://page.example/a)\nB\n& end",
  );
});

it("reads a page with many open tags in one pass", () => {
  expect(textOfPage(`${"<div>".repeat(50_000)}end`, "https://page.example")).toBe("end");
});
