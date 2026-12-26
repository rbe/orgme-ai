import { AI_ERROR_STATUS, type AiErrorCode } from "@rbe/orgme-contract";
import type { SettingsErrorCode } from "../shared/settings.ts";

type ErrorCode = AiErrorCode | SettingsErrorCode;

/** An answer with a status of 400 or more. The message is a text for a person. */
export class RequestError extends Error {
  readonly status: number;
  readonly code: ErrorCode | undefined;
  /** The code of Node for the cause, such as ECONNREFUSED. Only the log has it. */
  readonly cause: string | undefined;

  constructor(status: number, message: string, code?: ErrorCode, cause?: string) {
    super(message);
    this.name = "RequestError";
    this.status = status;
    this.code = code;
    this.cause = cause;
  }
}

const AI_ERROR_TEXT: Record<AiErrorCode, string> = {
  "not-set-up": "No AI is set up for this app. Open the settings page of the AI service.",
  "owner-action-missing": "A cloud AI answers only a request that the owner started.",
  unreachable: "The AI provider does not answer. Check that it runs and that its address is right.",
  "rejected-key": "The AI provider refused the key.",
  "not-found": "The AI provider does not have this model or this address.",
  "rate-limited": "The AI provider takes no more requests now. Try again later.",
  "provider-error": "The AI provider answered with an error.",
};

/** One of the failures of rule 18 of the contract. It holds no text of the provider. */
export function aiError(code: AiErrorCode, cause?: string): RequestError {
  return new RequestError(AI_ERROR_STATUS[code], AI_ERROR_TEXT[code], code, cause);
}

/** The JSON body of an answer with a status of 400 or more. */
export function errorBody(error: RequestError): { error: string; code?: ErrorCode } {
  return error.code ? { error: error.message, code: error.code } : { error: error.message };
}
