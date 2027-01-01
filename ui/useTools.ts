import { useCallback, useEffect, useRef, useState } from "react";
import type { ToolsView } from "../shared/tools.ts";
import { loadServerTools, readTools, saveTools } from "./api.ts";
import { draftOfTools, type ToolsChange } from "./toolsDraft.ts";

type Loaded = { tools: ToolsView } | { problem: unknown } | null;

/** Saves a change of the tools, and answers what is stored then. */
export type SaveTools = (change: ToolsChange) => Promise<ToolsView>;

/** The tools of the owner. One request after the other, so each save reads what the last stored. */
export function useTools(apiBase: string) {
  const [loaded, setLoaded] = useState<Loaded>(null);
  const last = useRef<Promise<unknown>>(Promise.resolve());
  const inTurn = useCallback((work: () => Promise<ToolsView>) => {
    const done = last.current.then(work).then((tools) => {
      setLoaded({ tools });
      return tools;
    });
    last.current = done.catch(() => undefined);
    return done;
  }, []);
  const reload = useCallback(() => {
    inTurn(() => readTools(apiBase)).catch((problem: unknown) => setLoaded({ problem }));
  }, [apiBase, inTurn]);
  useEffect(reload, [reload]);
  const save: SaveTools = (change) =>
    inTurn(async () => saveTools(apiBase, change(draftOfTools(await readTools(apiBase)))));
  // A server can need some seconds to answer, so the other changes do not wait for it.
  const load = async (id: string) => {
    await loadServerTools(apiBase, id);
    return inTurn(() => readTools(apiBase));
  };
  return { loaded, reload, save, load };
}
