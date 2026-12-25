import "@fontsource-variable/archivo/wdth.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-400.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-600.css";
import "@fontsource/ibm-plex-sans-arabic/arabic-700.css";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/components.css";
import "./styles/welcome.css";
import "./styles/market.css";
import "./styles/posts.css";
import "./styles/decisions.css";
// Catch the browser's install offer as early as possible.
import "./lib/install";
import "./styles/responsive.css";
import "./styles/theme.css";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "./App";
import { NetworkGate } from "./components/NetworkGate";
import { ApiRequestError } from "./api/client";
import { authConfigQuery } from "./api/easy-sign-in";
import { setPhotoCdn } from "./lib/photos";
import { SESSION_KEY } from "./api/session";
import { I18nProvider } from "./i18n";
import { applyStartTheme } from "./lib/theme";

// Light or dark before the first screen (no dark flash for light-theme users, ADR 0072).
applyStartTheme(location.pathname);

const queryClient: QueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      // Going back to a screen seen in the last 30 seconds shows it from memory, without asking
      // the server again. Your own changes refresh what they touch at once; live updates bring
      // new alerts and messages.
      staleTime: 30_000,
    },
  },
  mutationCache: new MutationCache({
    // A suspension starts or is in force: reload the session so the banner shows at once.
    onError: (error) => {
      if (!(error instanceof ApiRequestError)) return;
      const { code } = error.problem;
      if (code === "suspended" || (code === "content_blocked" && error.fields.action === "suspended")) {
        void queryClient.invalidateQueries({ queryKey: SESSION_KEY });
      }
    },
  }),
});

/**
 * Learn where photos load from before the first screen, so the first photos already skip the
 * Worker. Never waits more than a moment: without it, photos still load through the Worker.
 */
async function loadPhotoCdn() {
  const config = queryClient.fetchQuery(authConfigQuery).then((found) => setPhotoCdn(found.photoCdn ?? null));
  await Promise.race([config.catch(() => undefined), new Promise((done) => setTimeout(done, 800))]);
}

void loadPhotoCdn().then(() =>
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <I18nProvider>
          <BrowserRouter>
            <NetworkGate>
              <App />
            </NetworkGate>
          </BrowserRouter>
        </I18nProvider>
      </QueryClientProvider>
    </StrictMode>,
  ),
);

// Keeps the app and photos on the phone, so Revo opens and shows photos on a weak network
// (public/sw.js). Production builds only, so development always loads fresh files.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener(
    "load",
    () => void navigator.serviceWorker.register("/sw.js").catch(() => undefined),
  );
}
