import { useCallback, useRef, useState } from "react";
import type { Action, ActionState } from "./useAction.ts";

/**
 * Saves that no button starts. A save that comes while another one runs waits
 * for it, so no change is lost. The state is the one of the last save.
 */
export function useSaving(): Action<void> {
  const [now, setNow] = useState<ActionState<void>>({ state: "idle" });
  const last = useRef(Promise.resolve());
  const waiting = useRef(0);
  const run = useCallback((work: () => Promise<void>) => {
    waiting.current += 1;
    setNow({ state: "running" });
    const finish = (state: ActionState<void>) => {
      waiting.current -= 1;
      if (waiting.current === 0) setNow(state);
    };
    last.current = last.current.then(work).then(
      (result) => finish({ state: "done", result }),
      (problem: unknown) => finish({ state: "failed", problem }),
    );
    return last.current;
  }, []);
  const reset = useCallback(() => {
    if (waiting.current === 0) setNow({ state: "idle" });
  }, []);
  return { now, run, reset };
}
