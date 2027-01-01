import { Btn } from "@rbe/orgme-ui";
import { useId, useState, type FormEvent, type Ref } from "react";
import { ActionResult } from "./ActionResult.tsx";
import type { Translate } from "./language.ts";
import { hostOf } from "./providerForm.ts";
import { addServer, isServerName, type NewServer } from "./toolsDraft.ts";
import { useAction } from "./useAction.ts";
import type { SaveTools } from "./useTools.ts";

const EMPTY: NewServer = { name: "", url: "", key: "" };

/** The form for a new MCP server. It saves with its button, because it needs two fields. */
export function AddServer({
  save,
  nameField,
  t,
}: {
  save: SaveTools;
  nameField: Ref<HTMLInputElement>;
  t: Translate;
}) {
  const id = useId();
  const [form, setForm] = useState(EMPTY);
  const [isChecked, setIsChecked] = useState(false);
  const adding = useAction<string>();
  const nameIsWrong = isChecked && !isServerName(form.name);
  const urlIsMissing = isChecked && !form.url.trim();
  const change = (part: Partial<NewServer>) => setForm({ ...form, ...part });
  const add = (event: FormEvent) => {
    event.preventDefault();
    setIsChecked(true);
    if (!isServerName(form.name) || !form.url.trim()) return;
    void adding.run(async () => {
      await save(addServer(form));
      setForm(EMPTY);
      setIsChecked(false);
      return form.name;
    });
  };
  return (
    <form className="orgme-ai-source" aria-labelledby={id} onSubmit={add} noValidate>
      <h3 id={id}>{t("addServerTitle")}</h3>
      <div className="orgme-ai-field">
        <label htmlFor={`${id}-name`}>{t("serverName")}</label>
        <input
          id={`${id}-name`}
          ref={nameField}
          value={form.name}
          required
          autoComplete="off"
          autoCapitalize="none"
          aria-invalid={nameIsWrong}
          aria-describedby={`${id}-name-hint`}
          onChange={(event) => change({ name: event.target.value })}
        />
        <p
          id={`${id}-name-hint`}
          className={nameIsWrong ? "orgme-ai-hint orgme-ai-problem" : "orgme-ai-hint"}
        >
          {t(nameIsWrong ? "code_name-wrong" : "serverNameHint")}
        </p>
      </div>
      <div className="orgme-ai-field">
        <label htmlFor={`${id}-url`}>{t("address")}</label>
        <input
          id={`${id}-url`}
          type="url"
          value={form.url}
          required
          aria-invalid={urlIsMissing}
          aria-describedby={`${id}-url-hint`}
          onChange={(event) => change({ url: event.target.value })}
        />
        <p
          id={`${id}-url-hint`}
          className={urlIsMissing ? "orgme-ai-hint orgme-ai-problem" : "orgme-ai-hint"}
        >
          {t(urlIsMissing ? "serverAddressMissing" : "serverAddressHint")}
        </p>
      </div>
      <div className="orgme-ai-field">
        <label htmlFor={`${id}-key`}>{t("keyOptional")}</label>
        <input
          id={`${id}-key`}
          type="password"
          autoComplete="off"
          value={form.key}
          onChange={(event) => change({ key: event.target.value })}
        />
      </div>
      <div>
        <Btn type="submit" variant="secondary">
          {t("addServer")}
        </Btn>
      </div>
      <ActionResult
        now={adding.now}
        running={t("saving")}
        done={(name) => t("serverAdded", { name })}
        t={t}
        host={hostOf(form.url.trim())}
        about="tool"
      />
    </form>
  );
}
