import { Parser } from "htmlparser2";

// The text of an HTML page for a model: no scripts, one line for each block, and links with
// their address. The parser reads the page once, so a hostile page costs no more than its length.

const SILENT = new Set(["script", "style", "noscript", "template", "svg", "iframe", "head"]);
const BLOCKS = new Set(
  "address article aside blockquote br dd div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section table td th tr ul".split(
    " ",
  ),
);

function webAddress(href: string | undefined, base: string): string | null {
  if (!href || !URL.canParse(href, base)) return null;
  const url = new URL(href, base);
  return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
}

function tidy(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line !== "")
    .join("\n");
}

export function textOfPage(html: string, base: string): string {
  const parts: string[] = [];
  const links: (string | null)[] = [];
  let title = "";
  let silent = 0;
  let inTitle = false;
  const parser = new Parser({
    onopentag(name, { href }) {
      if (name === "title") inTitle = title === "";
      if (SILENT.has(name)) silent += 1;
      if (BLOCKS.has(name)) parts.push("\n");
      if (name === "a") links.push(webAddress(href, base));
    },
    ontext(text) {
      if (inTitle) title += text;
      else if (silent === 0) parts.push(text);
    },
    onclosetag(name) {
      if (name === "title") inTitle = false;
      if (SILENT.has(name)) silent -= 1;
      if (BLOCKS.has(name)) parts.push("\n");
      const link = name === "a" ? links.pop() : null;
      if (link && silent === 0) parts.push(` (${link})`);
    },
  });
  parser.end(html);
  return tidy(`${title.replace(/\s+/g, " ")}\n${parts.join("")}`);
}
