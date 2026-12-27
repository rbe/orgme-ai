import { useCallback, useRef, useState } from "react";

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

/**
 * One action that a button starts, with its result or its problem. A second
 * press while it runs does nothing, so the button stays enabled and keeps the focus.
 */
export function useAction<T>(): Action<T> {
  const [now, setNow] = useState<ActionState<T>>({ state: "idle" });
  const running = useRef(false);
  const run = useCallback(async (work: () => Promise<T>) => {
    if (running.current) return;
    running.current = true;
    setNow({ state: "running" });
    try {
      setNow({ state: "done", result: await work() });
    } catch (problem) {
      setNow({ state: "failed", problem });
    } finally {
      running.current = false;
    }
  }, []);
  const reset = useCallback(() => {
    if (!running.current) setNow({ state: "idle" });
  }, []);
  return { now, run, reset };
}
