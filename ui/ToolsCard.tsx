import { Card, ErrorState } from "@rbe/orgme-ui";
import { useRef } from "react";
import { BRAVE_HOST, type ToolsView } from "../shared/tools.ts";
import { AddServer } from "./AddServer.tsx";
import type { Translate } from "./language.ts";
import { problemText } from "./problem.ts";
import { ServerSource } from "./ServerSource.tsx";
import { setBraveKey, switchBuiltIn } from "./toolsDraft.ts";
import { AppSwitches, ToolKeyField, ToolSource } from "./ToolSource.tsx";
import { useSaving } from "./useSaving.ts";
import { useTools, type SaveTools } from "./useTools.ts";

interface SourceProps {
  tools: ToolsView;
  save: SaveTools;
  t: Translate;
}

function WebFetch({ tools, save, t }: SourceProps) {
  const saving = useSaving();
  return (
    <ToolSource title={t("webFetchTitle")} saving={saving} t={t}>
      <p>{t("webFetchIntro")}</p>
      <AppSwitches
        source={t("webFetchTitle")}
        apps={tools.webFetch.apps}
        blocked={null}
        saving={saving}
        set={(app, isOn) => save(switchBuiltIn("webFetch", app, isOn))}
        t={t}
      />
    </ToolSource>
  );
}

function BraveSearch({ tools, save, t }: SourceProps) {
  const saving = useSaving();
  const { keySet, apps } = tools.braveSearch;
  return (
    <ToolSource title="Brave Search" saving={saving} host={BRAVE_HOST} t={t}>
      <p>{t("braveIntro", { host: BRAVE_HOST })}</p>
      <ToolKeyField
        label={t("braveKey")}
        stored={keySet}
        save={(key) => saving.run(async () => void (await save(setBraveKey(key))))}
        t={t}
      />
      <AppSwitches
        source="Brave Search"
        apps={apps}
        blocked={keySet ? null : t("braveNeedsKey")}
        saving={saving}
        set={(app, isOn) => save(switchBuiltIn("braveSearch", app, isOn))}
        t={t}
      />
    </ToolSource>
  );
}

function Memory({ tools, save, t }: SourceProps) {
  const saving = useSaving();
  return (
    <ToolSource title={t("memoryTitle")} saving={saving} t={t}>
      <p>{t("memoryIntro")}</p>
      <AppSwitches
        source={t("memoryTitle")}
        apps={tools.memory.apps}
        blocked={tools.memory.available ? null : t("memoryNoFolder")}
        saving={saving}
        set={(app, isOn) => save(switchBuiltIn("memory", app, isOn))}
        t={t}
      />
    </ToolSource>
  );
}

/** The tools that a model can use: three built-in ones, and the MCP servers of the owner. */
export function ToolsCard({ apiBase, t }: { apiBase: string; t: Translate }) {
  const { loaded, reload, save, load } = useTools(apiBase);
  const nameField = useRef<HTMLInputElement>(null);
  return (
    <Card title={t("toolsTitle")}>
      <p>{t("toolsIntro")}</p>
      {!loaded && <p role="status">{t("loading")}</p>}
      {loaded && "problem" in loaded && (
        <ErrorState onRetry={reload} retryLabel={t("reload")}>
          {problemText(loaded.problem, t, "", "tool")}
        </ErrorState>
      )}
      {loaded && "tools" in loaded && (
        <>
          <WebFetch tools={loaded.tools} save={save} t={t} />
          <BraveSearch tools={loaded.tools} save={save} t={t} />
          <Memory tools={loaded.tools} save={save} t={t} />
          {loaded.tools.servers.map((server) => (
            <ServerSource
              key={server.id}
              server={server}
              save={save}
              load={load}
              focusAfterRemoval={() => nameField.current?.focus()}
              t={t}
            />
          ))}
          <AddServer save={save} nameField={nameField} t={t} />
        </>
      )}
    </Card>
  );
}
