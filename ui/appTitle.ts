import type { AiApp } from "@rbe/orgme-contract";

export function appTitle(app: AiApp): string {
  return app === "orgme" ? "OrgMe" : app;
}
