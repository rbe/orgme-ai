import { useEffect, useState } from "react";
import { LOGIN_ADDRESS_NAME } from "../shared/login.ts";
import { ANSWERED_EVENT, SIGNED_OUT_EVENT } from "./api.ts";
import type { Translate } from "./language.ts";

// What the page shows when a login service signs the browser in
// (docs/adr/ADR-2026-12-26-dst.md rule 7). OrgMe has its own sign-in.

/** The address of the login service. The server writes it into the page when it uses one. */
function loginService(): string | null {
  const meta = document.querySelector<HTMLMetaElement>(`meta[name="${LOGIN_ADDRESS_NAME}"]`);
  return meta?.content ?? null;
}

/** The link to the page where the owner signs out of this browser or of all browsers. */
export function SignOutLink({ t }: { t: Translate }) {
  const address = loginService();
  return address ? <a href={address}>{t("signOut")}</a> : null;
}

/** Says that the sign-in ended while the page is open, so that no input gets lost. */
export function SignedOutNotice({ t }: { t: Translate }) {
  const [signedOut, setSignedOut] = useState(false);
  useEffect(() => {
    const show = () => setSignedOut(true);
    const hide = () => setSignedOut(false);
    window.addEventListener(SIGNED_OUT_EVENT, show);
    window.addEventListener(ANSWERED_EVENT, hide);
    return () => {
      window.removeEventListener(SIGNED_OUT_EVENT, show);
      window.removeEventListener(ANSWERED_EVENT, hide);
    };
  }, []);
  if (!signedOut || !loginService()) return null;
  return (
    <p role="alert" className="orgme-ai-signed-out">
      {t("signInEnded")}{" "}
      <a href="/login" target="_blank" rel="noopener">
        {t("signInAgain")}
      </a>
      {". "}
      {t("afterSignIn")}
    </p>
  );
}
