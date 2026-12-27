import { useRef, useState } from "react";
import type { ProviderDraft, ProviderView } from "../shared/settings.ts";
import {
  draftOfForm,
  formOf,
  hasChanges,
  isComplete,
  losesStoredKey,
  type FormState,
} from "./providerForm.ts";
import { useSaving } from "./useSaving.ts";

/** What a save writes for the provider that is stored now. "keep" writes nothing. */
export type ProviderChange = (now: ProviderView | null) => ProviderDraft | null | "keep";

/** Runs the change on the settings as they are stored now, and answers what is stored then. */
export type SaveProvider = (change: ProviderChange) => Promise<ProviderView | null>;

/** True for a form that is new and complete, and that deletes no stored key. */
function maySave(form: FormState, stored: ProviderView | null): boolean {
  return hasChanges(form, stored) && isComplete(form, stored) && !losesStoredKey(form, stored);
}

/** The form of one provider, which saves itself. */
export function useProviderForm(stored: ProviderView | null, save: SaveProvider) {
  const [form, setForm] = useState(() => formOf(stored));
  const [saves, setSaves] = useState(0);
  const saving = useSaving();
  const last = useRef<{ form: FormState; deletesKey: boolean } | null>(null);
  const isRunning = saving.now.state === "running";

  const store = (next: FormState, deletesKey: boolean) => {
    last.current = { form: next, deletesKey };
    const draft = draftOfForm(next);
    void saving.run(async () => {
      let isWritten = false;
      // The page can be behind the stored settings, so the check runs on what is stored now.
      const view = await save((now) => {
        isWritten = deletesKey || maySave(next, now);
        if (!isWritten) return "keep";
        return deletesKey && draft ? { ...draft, apiKey: null } : draft;
      });
      if (!isWritten) return;
      // What the owner typed during the save stays.
      setForm((now) => (now === next ? formOf(view) : now));
      setSaves((count) => count + 1);
    });
  };
  const saveNow = (next: FormState) => {
    // During a save nobody knows yet what will be stored, so the check waits in the queue.
    if (isRunning || maySave(next, stored)) store(next, false);
  };

  return {
    form,
    /** Counts the saves that wrote something. */
    saves,
    saving: saving.now,
    /** A letter in a text field. It waits until the owner leaves the field. */
    type: (part: Partial<FormState>) => {
      saving.reset();
      setForm((now) => ({ ...now, ...part }));
    },
    /** A choice, which is stored at once. */
    choose: (next: FormState) => {
      saving.reset();
      setForm(next);
      saveNow(next);
    },
    saveText: () => saveNow(form),
    leaveText: () => {
      const isSent = isRunning && last.current?.form === form;
      if (!isSent) saveNow(form);
    },
    /** Stores the form and deletes the stored key. Only a button calls this. */
    deleteKey: () => {
      const next = { ...form, key: "" };
      setForm(next);
      store(next, true);
    },
    retry: () => store(form, last.current?.form === form && last.current.deletesKey),
  };
}
