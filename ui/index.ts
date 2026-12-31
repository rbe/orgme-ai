// The UI package of the AI service (rule 9 of the contract of
// rbe/orgme-contract). The consumer provides react, react-dom,
// @rbe/orgme-contract, and @rbe/orgme-ui with its style sheet.
import type { SubsystemNavGroup, SubsystemRoute } from "@rbe/orgme-contract";
import { AiSettingsPage } from "./AiSettingsPage.tsx";
import "./styles.css";

export { AiSettingsPage };
export type { AiSettingsPageProps } from "./AiSettingsPage.tsx";

/** The pages. Each path is relative to the mount place. */
export const routes: SubsystemRoute[] = [{ path: "", Page: AiSettingsPage }];

/** The group for the sidebar. Each href is relative to the mount place. */
export const navGroup: SubsystemNavGroup = {
  id: "ai",
  title: "KI",
  items: [{ id: "ai-settings", label: "KI-Einstellungen", href: "" }],
};
