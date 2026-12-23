import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useI18n } from "../i18n";
import { checkConnection, useOnline } from "../lib/network";
import { Icon } from "./Icon";

/**
 * With no connection, a full screen says so and offers "Try again" (it checks the server, then
 * reloads what was waiting). With a connection, the app as usual.
 */
export function NetworkGate({ children }: { children: ReactNode }) {
  const online = useOnline();
  const queryClient = useQueryClient();
  const { t } = useI18n();
  const [checking, setChecking] = useState(false);
  const [stillOffline, setStillOffline] = useState(false);

  if (online) return <>{children}</>;
  const retry = async () => {
    setChecking(true);
    const ok = await checkConnection();
    setChecking(false);
    setStillOffline(!ok);
    if (ok) {
      void queryClient.resumePausedMutations();
      void queryClient.refetchQueries({ type: "active" });
    }
  };
  return (
    <main className="offline" role="alert" aria-live="assertive">
      <Icon name="globe" size={48} />
      <h1>{t("offline.title")}</h1>
      <p>{t("offline.text")}</p>
      <button type="button" className="button button--signal" onClick={retry} disabled={checking}>
        {checking ? t("offline.checking") : t("offline.retry")}
      </button>
      {stillOffline && <p className="field__hint">{t("offline.still")}</p>}
    </main>
  );
}
