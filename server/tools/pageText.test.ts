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

it("stops at a page that is too deep or has too much text", () => {
  const started = performance.now();
  const deep = textOfPage(`top${"<b>".repeat(1_300_000)}end`, "https://page.example");
  expect(deep).toBe("top\n[The page is too large. The rest is left out.]");
  const links = `<a href="#">x</a>`.repeat(200_000);
  const long = textOfPage(links, `https://page.example/${"y".repeat(450)}`);
  expect(long.length).toBeLessThan(5_000_000);
  expect(long).toContain("too large");
  const unmatched = `${"<b>".repeat(900)}${"</x>".repeat(1_000_000)}`;
  expect(textOfPage(unmatched, "https://page.example").length).toBeLessThan(100);
  expect(performance.now() - started).toBeLessThan(5_000);
});

it("leaves out an address that is very long", () => {
  const html = `<a href="/${"y".repeat(600)}">x</a>`;
  expect(textOfPage(html, "https://page.example")).toBe("x");
});
