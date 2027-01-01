import type { AiToolAnswer, Tool } from "@rbe/orgme-contract";

/** One tool of this service with the function that runs it. */
export interface OfferedTool {
  tool: Tool;
  run: (args: Record<string, unknown>, signal: AbortSignal) => Promise<AiToolAnswer>;
}

/** The most characters of an answer that an app gets. */
export const MAX_ANSWER_CHARS = 20_000;

export function answered(text: string): AiToolAnswer {
  return { text, failed: false };
}

/** A failure that the model can correct, such as a wrong argument. */
export function refused(text: string): AiToolAnswer {
  return { text, failed: true };
}

const CUT_MARK = " [shortened]";

export function shortened(text: string): string {
  if (text.length <= MAX_ANSWER_CHARS) return text;
  return text.slice(0, MAX_ANSWER_CHARS - CUT_MARK.length) + CUT_MARK;
}

/** The route of a tool, as rule 17 of the contract names it. */
export function routeOf(name: string): Pick<Tool, "name" | "method" | "path"> {
  return { name, method: "POST", path: `/tools/${name}` };
}
