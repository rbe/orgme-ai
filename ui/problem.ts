import { ApiProblem } from "./api.ts";
import { isTextKey, type Translate } from "./language.ts";

/** The text for a failed call. host is the provider or the host of the tool that it was about. */
export function problemText(
  problem: unknown,
  t: Translate,
  host = "",
  about: "provider" | "tool" = "provider",
): string {
  if (!(problem instanceof ApiProblem) || problem.status === 0) return t("noAnswer");
  const ofTool = `tool_${problem.code}`;
  if (about === "tool" && isTextKey(ofTool)) return t(ofTool, { host });
  const key = `code_${problem.code}`;
  if (isTextKey(key)) return t(key, { host });
  return problem.message || t("errorStatus", { status: problem.status });
}
