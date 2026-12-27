import { Btn } from "@rbe/orgme-ui";
import { useId } from "react";
import type { ModelsQuestion } from "../shared/settings.ts";
import { ActionResult } from "./ActionResult.tsx";
import { listModels } from "./api.ts";
import type { Translate } from "./language.ts";
import { hostOf } from "./providerForm.ts";
import { useAction } from "./useAction.ts";

function modelsFound(count: number, t: Translate): string {
  if (count === 0) return t("noModels");
  return count === 1 ? t("oneModel") : t("modelCount", { count });
}

/** The model: a text field, and a list that the provider gives after a press on the button. */
export function ModelField({
  apiBase,
  question,
  model,
  type,
  choose,
  t,
}: {
  apiBase: string;
  question: ModelsQuestion;
  model: string;
  /** A letter in the text field. */
  type: (model: string) => void;
  /** A model of the list, which is stored at once. */
  choose: (model: string) => void;
  t: Translate;
}) {
  const id = useId();
  const models = useAction<string[]>();
  const host = hostOf(question.baseUrl);
  const found = models.now.state === "done" ? models.now.result : [];
  return (
    <div className="orgme-ai-field">
      <label htmlFor={id}>{t("model")}</label>
      <div className="orgme-ai-row">
        <input
          id={id}
          value={model}
          required
          autoComplete="off"
          aria-describedby={`${id}-hint`}
          onChange={(event) => type(event.target.value)}
        />
        <Btn
          variant="secondary"
          onClick={() => void models.run(() => listModels(apiBase, question))}
        >
          {question.place === "cloud" ? t("loadModelsFrom", { host }) : t("loadModels")}
        </Btn>
      </div>
      {found.length > 0 && (
        <select
          aria-label={t("chooseModel")}
          value={found.includes(model) ? model : ""}
          onChange={(event) => choose(event.target.value)}
        >
          <option value="" disabled>
            {t("chooseModel")}
          </option>
          {found.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      )}
      <p id={`${id}-hint`} className="orgme-ai-hint">
        {t("modelHint")}
      </p>
      <ActionResult
        now={models.now}
        running={t("loadingModels")}
        done={(names) => modelsFound(names.length, t)}
        t={t}
        host={host}
      />
    </div>
  );
}
