import type {
  ModelsQuestion,
  Place,
  SettingsDraft,
  SettingsView,
  TestAnswer,
} from "../shared/settings.ts";
import type { LoadQuestion, ToolsDraft, ToolsView } from "../shared/tools.ts";

// The calls of the page to the AI service (shared/openapi.json).

/** An answer with a status of 400 or more, or no answer (status 0). */
export class ApiProblem extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, message: string, code: string) {
    super(message);
    this.name = "ApiProblem";
    this.status = status;
    this.code = code;
  }
}

/** The service alone hears this event when the sign-in ended. */
export const SIGNED_OUT_EVENT = "orgme-ai-signed-out";

/** An answer without an error shows that the browser is signed in. */
export const ANSWERED_EVENT = "orgme-ai-answered";

function problemOf(status: number, body: unknown): ApiProblem {
  const { error, code } = (body ?? {}) as { error?: unknown; code?: unknown };
  return new ApiProblem(
    status,
    typeof error === "string" ? error : "",
    typeof code === "string" ? code : "",
  );
}

async function call<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: { accept: "application/json", "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiProblem(0, "", "");
  }
  const answer: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const problem = problemOf(response.status, answer);
    if (problem.code === "signed-out") window.dispatchEvent(new Event(SIGNED_OUT_EVENT));
    throw problem;
  }
  window.dispatchEvent(new Event(ANSWERED_EVENT));
  return answer as T;
}

export const readSettings = (apiBase: string) => call<SettingsView>(`${apiBase}/settings`);

export const saveSettings = (apiBase: string, draft: SettingsDraft) =>
  call<SettingsView>(`${apiBase}/settings`, "PUT", draft);

export const listModels = (apiBase: string, question: ModelsQuestion) =>
  call<{ models: string[] }>(`${apiBase}/settings/models`, "POST", question).then(
    (answer) => answer.models,
  );

export const sendTestQuestion = (apiBase: string, place: Place) =>
  call<TestAnswer>(`${apiBase}/settings/test`, "POST", { place });

export const readTools = (apiBase: string) => call<ToolsView>(`${apiBase}/settings/tools`);

export const saveTools = (apiBase: string, draft: ToolsDraft) =>
  call<ToolsView>(`${apiBase}/settings/tools`, "PUT", draft);

export const loadServerTools = (apiBase: string, id: string) =>
  call<ToolsView>(`${apiBase}/settings/tools/load`, "POST", { id } satisfies LoadQuestion);
