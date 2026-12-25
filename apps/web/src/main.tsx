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
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "./App";
import { NetworkGate } from "./components/NetworkGate";
import { ApiRequestError } from "./api/client";
import { authConfigQuery } from "./api/easy-sign-in";
import { setPhotoCdn } from "./lib/photos";
import { SESSION_KEY } from "./api/session";
import { idbStore } from "./api/idb";
import { onQueryError } from "./api/live-cache";
import { persistCache, restoreCache } from "./api/persist";
import { I18nProvider } from "./i18n";
import { applyStartTheme } from "./lib/theme";

// Light or dark before the first screen (no dark flash for light-theme users, ADR 0072).
applyStartTheme(location.pathname);

const queryClient: QueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      // Coming back to the app refreshes what is on screen if it is older than 30 seconds. Cheap:
      // the server answers "not changed" (304) when nothing changed (ADR 0069).
      refetchOnWindowFocus: true,
      // Going back to a screen seen in the last 30 seconds shows it from memory, without asking
      // the server again. Your own changes refresh what they touch at once; live updates bring
      // new alerts and messages.
      staleTime: 30_000,
    },
  },
  // A deleted or taken-down post leaves every list as soon as any request says "not found".
  queryCache: new QueryCache({ onError: (error, query) => onQueryError(queryClient, query.queryKey, error) }),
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
 * Before the first screen: put back the data saved on this phone (ADR 0069), so the last feed
 * shows at once while the app asks for the new one. Never waits more than a moment.
 */
async function restoreSaved() {
  const restored = restoreCache(queryClient, idbStore, { buster: __REVO_DATA__ }).catch(() => false);
  await Promise.race([restored, new Promise((done) => setTimeout(done, 400))]);
  persistCache(queryClient, idbStore, { buster: __REVO_DATA__ });
}

/**
 * Learn where photos load from before the first screen, so the first photos already skip the
 * Worker. From the saved data when there is some (no wait); otherwise never waits more than a
 * moment: without it, photos still load through the Worker.
 */
async function loadPhotoCdn() {
  const saved = queryClient.getQueryData<{ photoCdn?: string | null }>(authConfigQuery.queryKey);
  if (saved) {
    setPhotoCdn(saved.photoCdn ?? null);
    void queryClient.prefetchQuery(authConfigQuery);
    return;
  }
  const config = queryClient.fetchQuery(authConfigQuery).then((found) => setPhotoCdn(found.photoCdn ?? null));
  await Promise.race([config.catch(() => undefined), new Promise((done) => setTimeout(done, 800))]);
}

void restoreSaved()
  .then(loadPhotoCdn)
  .then(() =>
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
