import type { SubsystemPageProps } from "@rbe/orgme-contract";
import { ErrorState, PageHead } from "@rbe/orgme-ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SettingsDraft, SettingsView } from "../shared/settings.ts";
import { readSettings, saveSettings } from "./api.ts";
import { CloudAppsCard } from "./CloudAppsCard.tsx";
import {
  initialLanguage,
  LANGUAGES,
  rememberLanguage,
  translator,
  type Language,
  type Translate,
} from "./language.ts";
import { problemText } from "./problem.ts";
import { draftOfView } from "./providerForm.ts";
import { ProviderCard } from "./ProviderCard.tsx";

const LANGUAGE_NAMES: Record<Language, string> = { de: "Deutsch", en: "English" };

function LanguageSwitch({
  language,
  choose,
  t,
}: {
  language: Language;
  choose: (language: Language) => void;
  t: Translate;
}) {
  return (
    <div className="orgme-ai-languages" role="group" aria-label={t("language")}>
      {LANGUAGES.map((code) => (
        <button
          key={code}
          type="button"
          lang={code}
          aria-pressed={code === language}
          onClick={() => choose(code)}
        >
          {LANGUAGE_NAMES[code]}
        </button>
      ))}
    </div>
  );
}

function draftOf(settings: SettingsView): SettingsDraft {
  return {
    local: draftOfView(settings.local),
    cloud: draftOfView(settings.cloud),
    cloudApps: settings.cloudApps,
  };
}

function SettingsCards({
  apiBase,
  first,
  t,
}: {
  apiBase: string;
  first: SettingsView;
  t: Translate;
}) {
  const [settings, setSettings] = useState(first);
  // Each card saves its own part. The other parts stay as they are stored now.
  const store = async (change: (now: SettingsDraft) => SettingsDraft) => {
    const now = draftOf(await readSettings(apiBase));
    const saved = await saveSettings(apiBase, change(now));
    setSettings(saved);
    return saved;
  };
  // One save after the other: a save of one card must read what the other stored.
  const last = useRef<Promise<unknown>>(Promise.resolve());
  const save = (change: (now: SettingsDraft) => SettingsDraft) => {
    const saved = last.current.then(() => store(change));
    last.current = saved.catch(() => undefined);
    return saved;
  };
  return (
    <>
      <p className="orgme-ai-hint">{t("savesItself")}</p>
      <ProviderCard
        apiBase={apiBase}
        place="local"
        stored={settings.local}
        save={async (local) => (await save((now) => ({ ...now, local }))).local}
        t={t}
      />
      <ProviderCard
        apiBase={apiBase}
        place="cloud"
        stored={settings.cloud}
        save={async (cloud) => (await save((now) => ({ ...now, cloud }))).cloud}
        t={t}
      />
      <CloudAppsCard
        settings={settings}
        save={async (app, isOn) => {
          await save((now) => ({ ...now, cloudApps: { ...now.cloudApps, [app]: isOn } }));
        }}
        t={t}
      />
    </>
  );
}

type Loaded = { settings: SettingsView } | { problem: unknown } | null;

function useSettings(apiBase: string) {
  const [loaded, setLoaded] = useState<Loaded>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let current = true;
    readSettings(apiBase).then(
      (settings) => current && setLoaded({ settings }),
      (problem: unknown) => current && setLoaded({ problem }),
    );
    return () => {
      current = false;
    };
  }, [apiBase, round]);
  const reload = useCallback(() => {
    setLoaded(null);
    setRound((value) => value + 1);
  }, []);
  return { loaded, reload };
}

/** The page where the owner sets the AI. OrgMe shows it, and the service alone shows it too. */
export function AiSettingsPage({ apiBase }: SubsystemPageProps) {
  const [language, setLanguage] = useState<Language>(initialLanguage);
  const t = useMemo(() => translator(language), [language]);
  const { loaded, reload } = useSettings(apiBase);
  const choose = (next: Language) => {
    rememberLanguage(next);
    setLanguage(next);
  };
  return (
    <div className="orgme-ai" lang={language}>
      <LanguageSwitch language={language} choose={choose} t={t} />
      <PageHead title={t("title")} sub={t("intro")} />
      {!loaded && <p role="status">{t("loading")}</p>}
      {loaded && "problem" in loaded && (
        <ErrorState onRetry={reload} retryLabel={t("reload")}>
          {problemText(loaded.problem, t)}
        </ErrorState>
      )}
      {loaded && "settings" in loaded && (
        <SettingsCards apiBase={apiBase} first={loaded.settings} t={t} />
      )}
    </div>
  );
}
