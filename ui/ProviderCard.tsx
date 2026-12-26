import { Badge, Btn, Card } from "@rbe/orgme-ui";
import { useId, useState } from "react";
import type {
  Place,
  ProviderDraft,
  ProviderName,
  ProviderView,
  TestAnswer,
} from "../shared/settings.ts";
import { ActionResult } from "./ActionResult.tsx";
import { sendTestQuestion } from "./api.ts";
import type { Translate } from "./language.ts";
import { ModelField } from "./ModelField.tsx";
import {
  draftOfForm,
  firstAddress,
  formOf,
  hasChanges,
  hostOf,
  keepsStoredKey,
  PROVIDER_CHOICES,
  withProvider,
  type FormState,
} from "./providerForm.ts";
import { useAction } from "./useAction.ts";

interface FieldsProps {
  form: FormState;
  change: (part: Partial<FormState>) => void;
  t: Translate;
}

function AddressField({
  form,
  change,
  t,
  place,
  provider,
}: FieldsProps & { place: Place; provider: ProviderName }) {
  const id = useId();
  return (
    <div className="orgme-ai-field">
      <label htmlFor={id}>{t("address")}</label>
      <input
        id={id}
        type="url"
        required
        value={form.baseUrl}
        aria-describedby={place === "local" ? `${id}-hint` : undefined}
        onChange={(event) => change({ baseUrl: event.target.value })}
      />
      {place === "local" && (
        <p id={`${id}-hint`} className="orgme-ai-hint">
          {t("addressLocalHint", { address: firstAddress(place, provider) })}{" "}
          {provider === "openai-compat" && t("localCompatHint")}
        </p>
      )}
    </div>
  );
}

function KeyField({ form, change, t, stored }: FieldsProps & { stored: boolean }) {
  const id = useId();
  const needed = form.provider === "anthropic";
  return (
    <div className="orgme-ai-field">
      <label htmlFor={id}>{t(needed ? "key" : "keyOptional")}</label>
      <input
        id={id}
        type="password"
        autoComplete="off"
        required={needed && !stored}
        value={form.key}
        aria-describedby={stored ? `${id}-hint` : undefined}
        onChange={(event) => change({ key: event.target.value, removeKey: false })}
      />
      {stored && (
        <p id={`${id}-hint`} className="orgme-ai-hint">
          {t("keyStored")}
        </p>
      )}
      {stored && !needed && (
        <label className="orgme-ai-check">
          <input
            type="checkbox"
            checked={form.removeKey}
            onChange={(event) => change({ removeKey: event.target.checked, key: "" })}
          />
          {t("removeKey")}
        </label>
      )}
    </div>
  );
}

function TestButton({
  apiBase,
  place,
  stored,
  blocked,
  t,
}: {
  apiBase: string;
  place: Place;
  stored: ProviderView;
  blocked: boolean;
  t: Translate;
}) {
  const test = useAction<TestAnswer>();
  const host = hostOf(stored.baseUrl);
  const text = ({ model, answer }: TestAnswer) =>
    answer ? t("testWorks", { model, answer }) : t("testEmpty", { model });
  return (
    <div>
      <Btn
        variant="secondary"
        disabled={blocked}
        onClick={() => void test.run(() => sendTestQuestion(apiBase, place))}
      >
        {place === "cloud" ? t("testTo", { host }) : t("test")}
      </Btn>
      {blocked ? (
        <p className="orgme-ai-hint">{t("saveFirst")}</p>
      ) : (
        <ActionResult now={test.now} running={t("testing")} done={text} t={t} host={host} />
      )}
    </div>
  );
}

/** The form of the local or of the cloud provider. */
export function ProviderCard({
  apiBase,
  place,
  stored,
  save,
  t,
}: {
  apiBase: string;
  place: Place;
  stored: ProviderView | null;
  /** Stores this provider and answers what is stored then. */
  save: (draft: ProviderDraft | null) => Promise<ProviderView | null>;
  t: Translate;
}) {
  const [form, setForm] = useState(() => formOf(stored));
  // A test result belongs to what was stored then, so each save drops it.
  const [saves, setSaves] = useState(0);
  const saving = useAction<void>();
  const providerId = useId();
  const change = (part: Partial<FormState>) => {
    saving.reset();
    setForm((now) => ({ ...now, ...part }));
  };
  const store = async () => {
    const saved = formOf(await save(draftOfForm(form)));
    // What the owner typed during the save stays.
    setForm((now) => (now === form ? saved : now));
    setSaves((count) => count + 1);
  };
  const draft = draftOfForm(form);
  const changed = hasChanges(form, stored);
  const fields = { form, change, t };
  return (
    <Card title={t(place === "local" ? "localTitle" : "cloudTitle")}>
      <p>{t(place === "local" ? "localIntro" : "cloudIntro")}</p>
      <p>
        <Badge tone={stored ? "ok" : "neutral"}>
          {stored ? t("isSet", { model: stored.model, host: hostOf(stored.baseUrl) }) : t("notSet")}
        </Badge>
      </p>
      <form
        className="orgme-ai-form"
        onSubmit={(event) => {
          event.preventDefault();
          void saving.run(store);
        }}
      >
        <div className="orgme-ai-field">
          <label htmlFor={providerId}>{t("provider")}</label>
          <select
            id={providerId}
            value={form.provider}
            onChange={(event) =>
              change(withProvider(place, event.target.value as FormState["provider"]))
            }
          >
            <option value="none">{t("provider_none")}</option>
            {PROVIDER_CHOICES[place].map((name) => (
              <option key={name} value={name}>
                {t(`provider_${name}`)}
              </option>
            ))}
          </select>
        </div>
        {draft && (
          <>
            {draft.provider !== "anthropic" && (
              <AddressField {...fields} place={place} provider={draft.provider} />
            )}
            <KeyField {...fields} stored={keepsStoredKey(form, stored)} />
            <ModelField
              key={`${draft.provider} ${draft.baseUrl}`}
              apiBase={apiBase}
              question={{ ...draft, place }}
              model={form.model}
              choose={(model) => change({ model })}
              t={t}
            />
          </>
        )}
        <div>
          <Btn type="submit">{t("save")}</Btn>
          <ActionResult
            now={saving.now}
            running={t("saving")}
            done={() => t("saved")}
            t={t}
            host={hostOf(form.baseUrl)}
          />
        </div>
      </form>
      {stored && (
        <TestButton
          key={saves}
          apiBase={apiBase}
          place={place}
          stored={stored}
          blocked={changed}
          t={t}
        />
      )}
    </Card>
  );
}
