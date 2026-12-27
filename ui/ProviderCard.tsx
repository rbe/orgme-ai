import { Badge, Btn, Card } from "@rbe/orgme-ui";
import { useId, useRef } from "react";
import type { Place, ProviderName, ProviderView, TestAnswer } from "../shared/settings.ts";
import { ActionResult } from "./ActionResult.tsx";
import { sendTestQuestion } from "./api.ts";
import type { Translate } from "./language.ts";
import { ModelField } from "./ModelField.tsx";
import {
  addressOf,
  draftOfForm,
  firstAddress,
  hasChanges,
  hostOf,
  keepsStoredKey,
  losesStoredKey,
  missingFields,
  PROVIDER_CHOICES,
  withProvider,
  type FormState,
} from "./providerForm.ts";
import { useAction } from "./useAction.ts";
import { useProviderForm, type SaveProvider } from "./useProviderForm.ts";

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

function KeyField({
  form,
  change,
  t,
  stored,
  remove,
}: FieldsProps & { stored: boolean; remove: () => void }) {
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
        onChange={(event) => change({ key: event.target.value })}
      />
      {stored && (
        <p id={`${id}-hint`} className="orgme-ai-hint">
          {t("keyStored")}
        </p>
      )}
      {stored && !needed && (
        <div>
          <Btn variant="secondary" onClick={remove}>
            {t("removeKey")}
          </Btn>
        </div>
      )}
    </div>
  );
}

/** Why a change is not saved yet, and the button that deletes a stored key. */
function NotSaved({
  form,
  stored,
  deleteKey,
  t,
}: {
  form: FormState;
  stored: ProviderView | null;
  deleteKey: () => void;
  t: Translate;
}) {
  const missing = missingFields(form, stored);
  const losesKey = missing.length === 0 && losesStoredKey(form, stored);
  const isRemoval = form.provider === "none";
  const host = stored ? hostOf(stored.baseUrl) : "";
  return (
    <div>
      <p role="status" className="orgme-ai-hint">
        {missing.length > 0 &&
          t("incomplete", { fields: missing.map((field) => t(field)).join(", ") })}
        {losesKey && t(isRemoval ? "removeProviderHint" : "keyOfOther", { host })}
      </p>
      {losesKey && (
        <Btn variant="secondary" onClick={deleteKey}>
          {t(isRemoval ? "removeProvider" : "withoutKey")}
        </Btn>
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
  save: SaveProvider;
  t: Translate;
}) {
  const { form, saves, saving, type, choose, saveText, leaveText, ...actions } = useProviderForm(
    stored,
    save,
  );
  const providerId = useId();
  const providerField = useRef<HTMLSelectElement>(null);
  const deleteKey = () => {
    // The pressed button goes away, so the focus moves to a field that stays.
    providerField.current?.focus();
    actions.deleteKey();
  };
  const draft = draftOfForm(form);
  const changed = hasChanges(form, stored);
  const fields = { form, change: type, t };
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
        // A browser submits no form of several fields without a submit button, so Enter saves here.
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
          event.preventDefault();
          saveText();
        }}
        onBlur={(event) => {
          if (event.target instanceof HTMLInputElement) leaveText();
        }}
      >
        <div className="orgme-ai-field">
          <label htmlFor={providerId}>{t("provider")}</label>
          <select
            id={providerId}
            ref={providerField}
            value={form.provider}
            onChange={(event) =>
              choose(withProvider(place, event.target.value as FormState["provider"]))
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
            <KeyField {...fields} stored={keepsStoredKey(form, stored)} remove={deleteKey} />
            <ModelField
              key={`${draft.provider} ${addressOf(draft.baseUrl)}`}
              apiBase={apiBase}
              question={{ ...draft, place }}
              model={form.model}
              type={(model) => type({ model })}
              choose={(model) => choose({ ...form, model })}
              t={t}
            />
          </>
        )}
        <NotSaved form={form} stored={stored} deleteKey={deleteKey} t={t} />
        <ActionResult
          // A text that the owner typed during the save is not saved yet.
          now={changed && saving.state === "done" ? { state: "idle" } : saving}
          running={t("saving")}
          done={() => t("saved")}
          t={t}
          host={hostOf(form.baseUrl)}
        />
        {saving.state === "failed" && (
          <div>
            <Btn variant="secondary" onClick={actions.retry}>
              {t("saveAgain")}
            </Btn>
          </div>
        )}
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
