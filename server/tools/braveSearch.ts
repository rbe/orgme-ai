import { BRAVE_HOST } from "../../shared/tools.ts";
import { listOf, objectOf, textOf } from "../jsonValue.ts";
import { codeOfStatus, readJson, type SendRequest } from "../outbound.ts";
import { aiError } from "../requestError.ts";
import { answered, refused, routeOf, type OfferedTool } from "./offeredTool.ts";
import { textOfPage } from "./pageText.ts";

// Brave Search: one web search with the key of the owner (docs/adr/ADR-2027-01-01-enk.md).

const MAX_QUERY_LENGTH = 400;
const RESULTS = 10;

/** One hit as text. Brave marks the found words with HTML. */
function hitText(hit: unknown): string {
  const { title, url, description } = objectOf(hit);
  const plain = (html: unknown) => textOfPage(textOf(html), `https://${BRAVE_HOST}`);
  return `${plain(title)}\n${textOf(url)}\n${plain(description)}`;
}

export function braveSearchTool(send: SendRequest, key: string): OfferedTool {
  return {
    tool: {
      ...routeOf("brave_search"),
      description:
        "Searches the web with Brave Search. Answers the title, the address, and a short text of each hit.",
      input: {
        type: "object",
        required: ["query"],
        properties: {
          query: {
            type: "string",
            description: `The words, at most ${MAX_QUERY_LENGTH} characters`,
          },
        },
      },
      kind: "read",
      external: true,
      hosts: [BRAVE_HOST],
    },
    run: async ({ query }, signal) => {
      const words = textOf(query).trim();
      if (!words || words.length > MAX_QUERY_LENGTH)
        return refused(`query is not a text of 1 to ${MAX_QUERY_LENGTH} characters.`);
      const search = new URLSearchParams({ q: words, count: String(RESULTS) });
      const answer = await send({
        method: "GET",
        url: `https://${BRAVE_HOST}/res/v1/web/search?${search}`,
        headers: { accept: "application/json", "x-subscription-token": key },
        signal,
      });
      const { statusCode = 0 } = answer;
      if (statusCode !== 200) {
        answer.destroy();
        throw aiError(codeOfStatus(statusCode), `status ${statusCode}`, statusCode);
      }
      const hits = listOf(objectOf(objectOf(await readJson(answer)).web).results);
      return answered(hits.length > 0 ? hits.map(hitText).join("\n\n") : "No hit.");
    },
  };
}
