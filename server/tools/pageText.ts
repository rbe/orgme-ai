import { Parser } from "htmlparser2";

// The text of an HTML page for a model: no scripts, one line for each block, and links with
// their address. A page comes from a stranger, so the text the depth, and the time have a limit.

const MAX_TEXT = 1_000_000;
const MAX_DEPTH = 1_000;
const MAX_MS = 1_000;
const MAX_LINK = 500;
/** The limits are checked after each part, so a hostile page goes over them by one part only. */
const PART = 64 * 1024;

const SILENT = new Set(["script", "style", "noscript", "template", "svg", "iframe", "head"]);
const BLOCKS = new Set(
  "address article aside blockquote br dd div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section table td th tr ul".split(
    " ",
  ),
);

function webAddress(href: string | undefined, base: string): string | null {
  if (!href || !URL.canParse(href, base)) return null;
  const url = new URL(href, base);
  const isWeb = url.protocol === "http:" || url.protocol === "https:";
  return isWeb && url.href.length <= MAX_LINK ? url.href : null;
}

function tidy(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "")
    .join("\n");
}

/** Collects the text while the parser reads the page. */
class PageText {
  private readonly parts: string[] = [];
  private readonly links: (string | null)[] = [];
  private readonly base: string;
  private title = "";
  private inTitle = false;
  private silent = 0;
  private depth = 0;
  private length = 0;

  constructor(base: string) {
    this.base = base;
  }

  get isTooLarge(): boolean {
    return this.length > MAX_TEXT || this.depth > MAX_DEPTH;
  }

  get text(): string {
    return tidy(`${this.title.replace(/\s+/g, " ")}\n${this.parts.join("")}`);
  }

  private add(text: string): void {
    this.parts.push(text);
    this.length += text.length;
  }

  onopentag(name: string, { href }: { href?: string }): void {
    this.depth += 1;
    if (name === "title") this.inTitle = this.title === "";
    if (SILENT.has(name)) this.silent += 1;
    if (BLOCKS.has(name)) this.add("\n");
    if (name === "a") this.links.push(webAddress(href, this.base));
  }

  ontext(text: string): void {
    if (this.inTitle) this.title += text;
    else if (this.silent === 0) this.add(text);
  }

  onclosetag(name: string): void {
    this.depth -= 1;
    if (name === "title") this.inTitle = false;
    if (SILENT.has(name)) this.silent -= 1;
    if (BLOCKS.has(name)) this.add("\n");
    const link = name === "a" ? this.links.pop() : null;
    if (link && this.silent === 0) this.add(` (${link})`);
  }
}

export function textOfPage(html: string, base: string): string {
  const page = new PageText(base);
  const parser = new Parser({
    onopentag: (name, attributes) => page.onopentag(name, attributes),
    ontext: (text) => page.ontext(text),
    onclosetag: (name) => page.onclosetag(name),
  });
  // The parser blocks each other request, so it also has a limit in time.
  const end = performance.now() + MAX_MS;
  for (let start = 0; start < html.length; start += PART) {
    parser.write(html.slice(start, start + PART));
    if (page.isTooLarge || performance.now() > end)
      return `${page.text}\n[The page is too large. The rest is left out.]`;
  }
  parser.end();
  return page.text;
}
