import { AI_APPS, type AiApp } from "@rbe/orgme-contract";
import { Badge, Card } from "@rbe/orgme-ui";
import type { CloudApps, SettingsView } from "../shared/settings.ts";
import { ActionResult } from "./ActionResult.tsx";
import type { Translate } from "./language.ts";
import { hostOf } from "./providerForm.ts";
import { useAction } from "./useAction.ts";

function appTitle(app: AiApp): string {
  return app === "orgme" ? "OrgMe" : app;
}

function AppBadge({ app, settings, t }: { app: AiApp; settings: SettingsView; t: Translate }) {
  if (settings.cloudApps[app])
    return settings.cloud ? (
      <Badge tone="warn">{t("appExternal", { host: hostOf(settings.cloud.baseUrl) })}</Badge>
    ) : (
      <Badge>{t("appNone")}</Badge>
    );
  return <Badge>{t(settings.local ? "appLocal" : "appNone")}</Badge>;
}

/** One switch for each app: may it use the cloud AI. */
export function CloudAppsCard({
  settings,
  save,
  t,
}: {
  settings: SettingsView;
  save: (cloudApps: CloudApps) => Promise<void>;
  t: Translate;
}) {
  const saving = useAction<void>();
  const set = (app: AiApp, isOn: boolean) =>
    void saving.run(() => save({ ...settings.cloudApps, [app]: isOn }));
  return (
    <Card title={t("appsTitle")}>
      <p>{t("appsIntro")}</p>
      <p className="orgme-ai-hint">{t("appsTools")}</p>
      {!settings.cloud && <p>{t("appsNoCloud")}</p>}
      <ul className="orgme-ai-apps">
        {AI_APPS.map((app) => (
          <li key={app}>
            <label className="orgme-ai-check">
              <input
                type="checkbox"
                role="switch"
                checked={settings.cloudApps[app]}
                disabled={
                  saving.now.state === "running" || (!settings.cloud && !settings.cloudApps[app])
                }
                onChange={(event) => set(app, event.target.checked)}
              />
              {t("appCloud", { app: appTitle(app) })}
            </label>
            <AppBadge app={app} settings={settings} t={t} />
          </li>
        ))}
      </ul>
      <ActionResult now={saving.now} running={t("saving")} done={() => t("saved")} t={t} />
    </Card>
  );
}
