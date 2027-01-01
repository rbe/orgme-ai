import { Btn } from "@rbe/orgme-ui";
import type { McpServerView, ServerToolView, ToolsView } from "../shared/tools.ts";
import { ActionResult } from "./ActionResult.tsx";
import type { Translate } from "./language.ts";
import { hostOf } from "./providerForm.ts";
import { removeServer, setServerKey, switchServer } from "./toolsDraft.ts";
import { AppSwitches, ToolKeyField, ToolSource } from "./ToolSource.tsx";
import { useAction } from "./useAction.ts";
import { useSaving } from "./useSaving.ts";
import type { SaveTools } from "./useTools.ts";

function countText(count: number, t: Translate): string {
  return count === 1 ? t("serverOneTool") : t("serverToolCount", { count });
}

function ServerTools({ tools, t }: { tools: ServerToolView[]; t: Translate }) {
  if (tools.length === 0) return <p>{t("serverNoTools")}</p>;
  return (
    <details>
      <summary>{countText(tools.length, t)}</summary>
      <ul className="orgme-ai-tools">
        {tools.map(({ name, description, kind }) => (
          <li key={name}>
            <code>{name}</code> ({t(`kind_${kind}`)}){description && `: ${description}`}
          </li>
        ))}
      </ul>
    </details>
  );
}

/** One MCP server of the owner. */
export function ServerSource({
  server,
  save,
  load,
  focusAfterRemoval,
  t,
}: {
  server: McpServerView;
  save: SaveTools;
  load: (id: string) => Promise<ToolsView>;
  /** The pressed button goes away with the server, so the focus moves to a place that stays. */
  focusAfterRemoval: () => void;
  t: Translate;
}) {
  const { id, name, url, keySet, apps, tools } = server;
  const host = hostOf(url);
  const saving = useSaving();
  const loading = useAction<number>();
  const loadTools = async () => {
    const { servers } = await load(id);
    return servers.find((one) => one.id === id)?.tools?.length ?? 0;
  };
  return (
    <ToolSource title={name} saving={saving} host={host} t={t}>
      <p className="orgme-ai-hint">{url}</p>
      <ToolKeyField
        label={t("keyOptional")}
        stored={keySet}
        save={(key) => saving.run(async () => void (await save(setServerKey(id, key))))}
        t={t}
      />
      <div>
        <Btn variant="secondary" onClick={() => void loading.run(loadTools)}>
          {t("loadTools", { host })}
        </Btn>
        <ActionResult
          now={loading.now}
          running={t("loadingTools")}
          done={(count) => t(count > 0 ? "toolsLoaded" : "serverNoTools")}
          t={t}
          host={host}
          about="tool"
        />
      </div>
      {tools && <ServerTools tools={tools} t={t} />}
      <AppSwitches
        source={name}
        apps={apps}
        blocked={tools?.length ? null : t("loadToolsFirst")}
        saving={saving}
        set={(app, isOn) => save(switchServer(id, app, isOn))}
        t={t}
      />
      <div>
        <Btn
          variant="secondary"
          onClick={() =>
            void saving.run(async () => {
              await save(removeServer(id));
              focusAfterRemoval();
            })
          }
        >
          {t(keySet ? "removeServerAndKey" : "removeServer", { name })}
        </Btn>
      </div>
    </ToolSource>
  );
}
