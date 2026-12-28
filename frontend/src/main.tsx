import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { ConfigurationError } from "./app/ConfigurationError";
import { Providers } from "./app/Providers";
import { parsePublicEnv } from "./lib/env";
import { createSupabaseBrowserClient } from "./lib/supabase";
import "@fontsource-variable/inter";
import "./styles.css";

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("The frontend root element is missing.");

const root = createRoot(rootElement);

function renderApp() {
  // Read each variable by name: passing import.meta.env as a whole would inline
  // every VITE_* variable into the public bundle, including the Vercel system
  // variables (commit author, message, repository).
  const envResult = parsePublicEnv({
    VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
    VITE_SUPABASE_PUBLISHABLE_KEY: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
    VITE_APP_URL: import.meta.env.VITE_APP_URL,
    VITE_APP_ENV: import.meta.env.VITE_APP_ENV,
  }, import.meta.env.MODE);
  if (!envResult.success) {
    root.render(
      <StrictMode>
        <ConfigurationError errors={envResult.errors} />
      </StrictMode>,
    );
    return;
  }
  const supabase = createSupabaseBrowserClient(envResult.data);
  root.render(
    <StrictMode>
      <Providers supabase={supabase} appUrl={envResult.data.appUrl}>
        <App />
      </Providers>
    </StrictMode>,
  );
}

if (import.meta.env.MODE === "demo") {
  // Synthetic fixtures and no backend. Vite removes this branch from every
  // non-demo build, so production bundles never contain demo data.
  void import("./demo/DemoRoot").then(({ DemoRoot }) => {
    root.render(
      <StrictMode>
        <DemoRoot />
      </StrictMode>,
    );
  });
} else {
  renderApp();
}
