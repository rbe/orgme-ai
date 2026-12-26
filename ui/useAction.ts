import { useCallback, useState } from "react";

export type ActionState<T> =
  | { state: "idle" }
  | { state: "running" }
  | { state: "done"; result: T }
  | { state: "failed"; problem: unknown };

export interface Action<T> {
  now: ActionState<T>;
  run: (work: () => Promise<T>) => Promise<void>;
  reset: () => void;
}

/** One action that a button starts, with its result or its problem. */
export function useAction<T>(): Action<T> {
  const [now, setNow] = useState<ActionState<T>>({ state: "idle" });
  const run = useCallback(async (work: () => Promise<T>) => {
    setNow({ state: "running" });
    try {
      setNow({ state: "done", result: await work() });
    } catch (problem) {
      setNow({ state: "failed", problem });
    }
  }, []);
  const reset = useCallback(() => setNow({ state: "idle" }), []);
  return { now, run, reset };
}
