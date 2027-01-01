import type { AiApp } from "@rbe/orgme-contract";
import { Btn } from "@rbe/orgme-ui";
import { useId, useRef, useState, type ReactNode } from "react";
import { TOOL_APPS } from "../shared/tools.ts";
import { ActionResult } from "./ActionResult.tsx";
import { appTitle } from "./appTitle.ts";
import type { Translate } from "./language.ts";
import type { Action } from "./useAction.ts";

/** One switch for each app that gives tools to a model. */
export function AppSwitches({
  source,
  apps,
  blocked,
  saving,
  set,
  t,
}: {
  /** The name of the source, as the person reads it. */
  source: string;
  apps: readonly AiApp[];
  /** Why no switch can be turned on now, or null. */
  blocked: string | null;
  saving: Action<void>;
  set: (app: AiApp, isOn: boolean) => Promise<unknown>;
  t: Translate;
}) {
  const id = useId();
  // During a save, a switch shows what the owner chose. A failure turns it back.
  const [chosen, setChosen] = useState<Partial<Record<AiApp, boolean>>>({});
  const waiting = saving.now.state === "running" ? chosen : {};
  const isOn = (app: AiApp) => waiting[app] ?? apps.includes(app);
  const choose = (app: AiApp, value: boolean) => {
    setChosen({ ...waiting, [app]: value });
    void saving.run(async () => void (await set(app, value)));
  };
  return (
    <div>
      {TOOL_APPS.map((app) => (
        <label key={app} className="orgme-ai-check">
          <input
            type="checkbox"
            role="switch"
            checked={isOn(app)}
            disabled={blocked !== null && !isOn(app)}
            aria-describedby={blocked ? id : undefined}
            onChange={(event) => choose(app, event.target.checked)}
          />
          {t("toolSwitch", { app: appTitle(app), source })}
        </label>
      ))}
      {blocked && (
        <p id={id} className="orgme-ai-hint">
          {blocked}
        </p>
      )}
    </div>
  );
}

/** The key of a source. It saves itself when the owner leaves the field. */
export function ToolKeyField({
  label,
  stored,
  saving,
  save,
  t,
}: {
  label: string;
  stored: boolean;
  saving: Action<void>;
  /** null removes the key. */
  save: (key: string | null) => Promise<unknown>;
  t: Translate;
}) {
  const id = useId();
  const [key, setKey] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const store = () => {
    const typed = key.trim();
    if (!typed) return;
    void saving.run(async () => {
      await save(typed);
      // What the owner typed during the save stays, and so does a key that was not saved.
      setKey((now) => (now === key ? "" : now));
    });
  };
  const remove = () => {
    // The pressed button goes away, so the focus moves to a field that stays.
    field.current?.focus();
    void saving.run(async () => void (await save(null)));
  };
  return (
    <div className="orgme-ai-field">
      <label htmlFor={id}>{label}</label>
      <div className="orgme-ai-row">
        <input
          id={id}
          ref={field}
          type="password"
          autoComplete="off"
          value={key}
          aria-describedby={stored ? `${id}-hint` : undefined}
          onChange={(event) => setKey(event.target.value)}
          onBlur={store}
          onKeyDown={(event) => {
            if (event.key === "Enter") store();
          }}
        />
        {stored && (
          <Btn variant="secondary" onClick={remove}>
            {t("removeKey")}
          </Btn>
        )}
      </div>
      {stored && (
        <p id={`${id}-hint`} className="orgme-ai-hint">
          {t("keyStored")}
        </p>
      )}
    </div>
  );
}

/** One source of tools with its heading and the result of its last save. */
export function ToolSource({
  title,
  saving,
  host,
  children,
  t,
}: {
  title: string;
  saving: Action<void>;
  host?: string;
  children: ReactNode;
  t: Translate;
}) {
  const id = useId();
  return (
    <section className="orgme-ai-source" aria-labelledby={id}>
      <h3 id={id}>{title}</h3>
      {children}
      <ActionResult
        now={saving.now}
        running={t("saving")}
        done={() => t("saved")}
        t={t}
        host={host}
        about="tool"
      />
    </section>
  );
}
