import { useCallback, useRef, useState } from "react";
import type { Action, ActionState } from "./useAction.ts";

/**
 * Saves that no button starts. A save that comes while another one runs waits
 * for it, so no change is lost. When all are done, the state is the one of the
 * last save, because a later save of a form replaces an earlier one. With
 * keepsFailure, a failure stays, because each save changes another value.
 */
export function useSaving({ keepsFailure = false } = {}): Action<void> {
  const [now, setNow] = useState<ActionState<void>>({ state: "idle" });
  const last = useRef(Promise.resolve());
  const waiting = useRef(0);
  const failure = useRef<ActionState<void> | null>(null);
  const run = useCallback(
    (work: () => Promise<void>) => {
      if (waiting.current === 0) failure.current = null;
      waiting.current += 1;
      setNow({ state: "running" });
      const finish = (state: ActionState<void>) => {
        if (keepsFailure && state.state === "failed") failure.current ??= state;
        waiting.current -= 1;
        if (waiting.current === 0) setNow(failure.current ?? state);
      };
      last.current = last.current.then(work).then(
        (result) => finish({ state: "done", result }),
        (problem: unknown) => finish({ state: "failed", problem }),
      );
      return last.current;
    },
    [keepsFailure],
  );
  const reset = useCallback(() => {
    if (waiting.current === 0) setNow({ state: "idle" });
  }, []);
  return { now, run, reset };
}
