import { Btn } from "@rbe/orgme-ui";
import { useId, useState, type FormEvent, type Ref } from "react";
import { ActionResult } from "./ActionResult.tsx";
import { ApiProblem } from "./api.ts";
import type { Translate } from "./language.ts";
import { problemText } from "./problem.ts";
import { hostOf } from "./providerForm.ts";
import { addServer, isServerName, type NewServer } from "./toolsDraft.ts";
import { useAction, type ActionState } from "./useAction.ts";
import type { SaveTools } from "./useTools.ts";

const EMPTY: NewServer = { name: "", url: "", key: "" };

type Field = keyof NewServer;

/** The field that each refusal of the service is about. */
const FIELD_OF_CODE: Partial<Record<string, Field>> = {
  "name-wrong": "name",
  "name-taken": "name",
  "address-wrong": "url",
  "key-needs-https": "url",
  "key-wrong": "key",
};

type Problems = Partial<Record<Field, string>>;

/** What is wrong before the service is asked. */
function problemsOf({ name, url }: NewServer, t: Translate): Problems {
  return {
    ...(!isServerName(name) && { name: t("code_name-wrong") }),
    ...(!url.trim() && { url: t("serverAddressMissing") }),
  };
}

/** The refusal of the service as the problem of its field, or null for another failure. */
function refusedField(now: ActionState<string>, host: string, t: Translate): Problems | null {
  if (now.state !== "failed" || !(now.problem instanceof ApiProblem)) return null;
  const field = FIELD_OF_CODE[now.problem.code];
  return field ? { [field]: problemText(now.problem, t, host, "tool") } : null;
}

function ServerField({
  label,
  type,
  value,
  hint,
  problem,
  required = true,
  field,
  change,
}: {
  label: string;
  type: "text" | "url" | "password";
  value: string;
  hint?: string;
  problem?: string;
  required?: boolean;
  field?: Ref<HTMLInputElement>;
  change: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="orgme-ai-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        ref={field}
        type={type}
        value={value}
        required={required}
        autoComplete="off"
        autoCapitalize="none"
        aria-invalid={problem !== undefined}
        aria-describedby={`${id}-hint`}
        onChange={(event) => change(event.target.value)}
      />
      <div id={`${id}-hint`}>
        {hint && <p className="orgme-ai-hint">{hint}</p>}
        {problem && (
          <p className="orgme-ai-problem" role="alert">
            {problem}
          </p>
        )}
      </div>
    </div>
  );
}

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
  const [missing, setMissing] = useState<Problems>({});
  const adding = useAction<string>();
  const host = hostOf(form.url.trim());
  const refused = refusedField(adding.now, host, t);
  const problems = { ...refused, ...missing };
  const fieldOf = (name: Field) => ({
    value: form[name],
    problem: problems[name],
    change: (value: string) => {
      setForm({ ...form, [name]: value });
      setMissing({ ...missing, [name]: undefined });
      adding.reset();
    },
  });
  const add = (event: FormEvent) => {
    event.preventDefault();
    const found = problemsOf(form, t);
    setMissing(found);
    if (Object.keys(found).length > 0) return;
    void adding.run(async () => {
      await save(addServer(form));
      setForm(EMPTY);
      return form.name;
    });
  };
  return (
    <form className="orgme-ai-source" aria-labelledby={id} onSubmit={add} noValidate>
      <h3 id={id}>{t("addServerTitle")}</h3>
      <ServerField
        {...fieldOf("name")}
        label={t("serverName")}
        type="text"
        hint={t("serverNameHint")}
        field={nameField}
      />
      <ServerField
        {...fieldOf("url")}
        label={t("address")}
        type="url"
        hint={t("serverAddressHint")}
      />
      <ServerField {...fieldOf("key")} label={t("keyOptional")} type="password" required={false} />
      <div>
        <Btn type="submit" variant="secondary">
          {t("addServer")}
        </Btn>
      </div>
      <ActionResult
        now={refused ? { state: "idle" } : adding.now}
        running={t("saving")}
        done={(name) => t("serverAdded", { name })}
        t={t}
        host={host}
        about="tool"
      />
    </form>
  );
}
