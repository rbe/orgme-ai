import type { ReactNode } from "react";
import type { Translate } from "./language.ts";
import { problemText } from "./problem.ts";
import type { ActionState } from "./useAction.ts";

/** What an action does now, for the eye and for a screen reader. */
export function ActionResult<T>({
  now,
  running,
  done,
  t,
  host,
  about,
}: {
  now: ActionState<T>;
  running: string;
  done: (result: T) => ReactNode;
  t: Translate;
  host?: string;
  about?: "provider" | "tool";
}) {
  return (
    <div className="orgme-ai-result" role="status">
      {now.state === "running" && <p>{running}</p>}
      {now.state === "done" && <p>{done(now.result)}</p>}
      {now.state === "failed" && (
        <p className="orgme-ai-problem">{problemText(now.problem, t, host, about)}</p>
      )}
    </div>
  );
}
