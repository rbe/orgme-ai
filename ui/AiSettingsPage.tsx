import type { SubsystemPageProps } from "@rbe/orgme-contract";
import { ErrorState, PageHead } from "@rbe/orgme-ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Place, SettingsDraft, SettingsView } from "../shared/settings.ts";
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
import { SignedOutNotice, SignOutLink } from "./Login.tsx";
import { problemText } from "./problem.ts";
import { draftOfView } from "./providerForm.ts";
import { ProviderCard } from "./ProviderCard.tsx";
import { ToolsCard } from "./ToolsCard.tsx";
import type { ProviderChange } from "./useProviderForm.ts";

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
  const store = async (change: (now: SettingsView) => Partial<SettingsDraft> | "keep") => {
    const now = await readSettings(apiBase);
    const part = change(now);
    const saved = part === "keep" ? now : await saveSettings(apiBase, { ...draftOf(now), ...part });
    setSettings(saved);
    return saved;
  };
  // One save after the other: a save of one card must read what the other stored.
  const last = useRef<Promise<unknown>>(Promise.resolve());
  const save = (change: Parameters<typeof store>[0]) => {
    const saved = last.current.then(() => store(change));
    last.current = saved.catch(() => undefined);
    return saved;
  };
  const saveProvider = async (place: Place, change: ProviderChange) => {
    const saved = await save((now) => {
      const draft = change(now[place]);
      return draft === "keep" ? draft : { [place]: draft };
    });
    return saved[place];
  };
  return (
    <>
      <p className="orgme-ai-hint">{t("savesItself")}</p>
      <ProviderCard
        apiBase={apiBase}
        place="local"
        stored={settings.local}
        save={(change) => saveProvider("local", change)}
        t={t}
      />
      <ProviderCard
        apiBase={apiBase}
        place="cloud"
        stored={settings.cloud}
        save={(change) => saveProvider("cloud", change)}
        t={t}
      />
      <CloudAppsCard
        settings={settings}
        save={async (app, isOn) => {
          await save((now) => ({ cloudApps: { ...now.cloudApps, [app]: isOn } }));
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

export interface AiSettingsPageProps extends SubsystemPageProps {
  /** Set by a shell that has its own switch. The page follows it and shows no switch. */
  language?: Language;
}

/** The page where the owner sets the AI. OrgMe shows it, and the service alone shows it too. */
export function AiSettingsPage({ apiBase, language: ofShell }: AiSettingsPageProps) {
  const [chosen, setChosen] = useState<Language>(initialLanguage);
  const language = ofShell ?? chosen;
  const t = useMemo(() => translator(language), [language]);
  const { loaded, reload } = useSettings(apiBase);
  const choose = (next: Language) => {
    rememberLanguage(next);
    setChosen(next);
  };
  return (
    <div className="orgme-ai" lang={language}>
      {!ofShell && (
        <div className="orgme-ai-top">
          <SignOutLink t={t} />
          <LanguageSwitch language={language} choose={choose} t={t} />
        </div>
      )}
      {!ofShell && <SignedOutNotice t={t} />}
      <PageHead title={t("title")} sub={t("intro")} />
      {!loaded && <p role="status">{t("loading")}</p>}
      {loaded && "problem" in loaded && (
        <ErrorState onRetry={reload} retryLabel={t("reload")}>
          {problemText(loaded.problem, t)}
        </ErrorState>
      )}
      {loaded && "settings" in loaded && (
        <>
          <SettingsCards apiBase={apiBase} first={loaded.settings} t={t} />
          <ToolsCard apiBase={apiBase} t={t} />
        </>
      )}
    </div>
  );
}
