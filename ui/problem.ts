import { ApiProblem } from "./api.ts";
import { isTextKey, type Translate } from "./language.ts";

/** The text for a failed call. host is the provider that the call was about. */
export function problemText(problem: unknown, t: Translate, host = ""): string {
  if (!(problem instanceof ApiProblem) || problem.status === 0) return t("noAnswer");
  const key = `code_${problem.code}`;
  if (isTextKey(key)) return t(key, { host });
  return problem.message || t("errorStatus", { status: problem.status });
}
