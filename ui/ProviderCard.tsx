import { Badge, Btn, Card } from "@rbe/orgme-ui";
import { useId, useRef, useState } from "react";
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
  isComplete,
  keepsStoredKey,
  losesStoredKey,
  plainAddress,
  PROVIDER_CHOICES,
  withProvider,
  type FormState,
} from "./providerForm.ts";
import { useAction } from "./useAction.ts";
import { useSaving } from "./useSaving.ts";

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
  drop,
  t,
}: {
  form: FormState;
  stored: ProviderView | null;
  drop: () => void;
  t: Translate;
}) {
  if (!isComplete(form, stored)) return <p className="orgme-ai-hint">{t("incomplete")}</p>;
  if (!stored || !losesStoredKey(form, stored)) return null;
  const isRemoval = form.provider === "none";
  return (
    <div>
      <p className="orgme-ai-hint">
        {t(isRemoval ? "removeProviderHint" : "keyOfOther", { host: hostOf(stored.baseUrl) })}
      </p>
      <Btn variant="secondary" onClick={drop}>
        {t(isRemoval ? "removeProvider" : "withoutKey")}
      </Btn>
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
  const saving = useSaving();
  const lastSent = useRef<FormState | null>(null);
  const providerId = useId();
  const providerField = useRef<HTMLSelectElement>(null);
  const change = (part: Partial<FormState>) => {
    saving.reset();
    setForm((now) => ({ ...now, ...part }));
  };
  const store = (next: FormState, draft: ProviderDraft | null) => {
    lastSent.current = next;
    void saving.run(async () => {
      const saved = formOf(await save(draft));
      // What the owner typed during the save stays.
      setForm((now) => (now === next ? saved : now));
      setSaves((count) => count + 1);
    });
  };
  /** Stores a form that is complete and new, and that deletes no stored key. */
  const saveNow = (next: FormState) => {
    if (!hasChanges(next, stored)) return;
    if (isComplete(next, stored) && !losesStoredKey(next, stored)) store(next, draftOfForm(next));
  };
  /** A choice is stored at once. A text waits until the owner leaves its field. */
  const choose = (next: FormState) => {
    saving.reset();
    setForm(next);
    saveNow(next);
  };
  const dropKey = () => {
    const next = { ...form, key: "" };
    const draft = draftOfForm(next);
    setForm(next);
    // The pressed button goes away, so the focus moves to a field that stays.
    providerField.current?.focus();
    store(next, draft && { ...draft, apiKey: null });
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
        // A browser submits no form of several fields without a submit button, so Enter saves here.
        onKeyDown={(event) => {
          if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return;
          event.preventDefault();
          saveNow(form);
        }}
        onBlur={(event) => {
          const isText = event.target instanceof HTMLInputElement;
          if (isText && lastSent.current !== form) saveNow(form);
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
            <KeyField {...fields} stored={keepsStoredKey(form, stored)} remove={dropKey} />
            <ModelField
              key={`${draft.provider} ${plainAddress(draft.baseUrl)}`}
              apiBase={apiBase}
              question={{ ...draft, place }}
              model={form.model}
              type={(model) => change({ model })}
              choose={(model) => choose({ ...form, model })}
              t={t}
            />
          </>
        )}
        {changed && <NotSaved form={form} stored={stored} drop={dropKey} t={t} />}
        <ActionResult
          now={saving.now}
          running={t("saving")}
          done={() => t("saved")}
          t={t}
          host={hostOf(form.baseUrl)}
        />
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
