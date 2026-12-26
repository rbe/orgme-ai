import "@rbe/orgme-ui/styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AiSettingsPage } from "../ui/index.ts";
import "./page.css";

// The settings page of a service that runs alone. It has one page, so it has
// no navigation.
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <main className="page">
      <AiSettingsPage apiBase="" />
    </main>
  </StrictMode>,
);
