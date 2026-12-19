import { useState } from "react";
import {
  SignInProblem,
  passkeysSupported,
  useAuthConfig,
  useConnectGoogle,
  useGoogleIdentity,
  useAddPasskey,
  usePasskeys,
  useRemovePasskey,
} from "../api/easy-sign-in";
import { useI18n } from "../i18n";
import { GoogleLogo } from "./GoogleLogo";
import { Icon } from "./Icon";

/** Me → Passkeys: add one for this device, see where they are, remove old ones. */
export function PasskeysPanel({ bare = false }: { bare?: boolean } = {}) {
  const { t, error, language } = useI18n();
  const passkeys = usePasskeys();
  const add = useAddPasskey();
  const remove = useRemovePasskey();
  const [confirming, setConfirming] = useState<string | null>(null);
  const date = new Intl.DateTimeFormat(language === "ar" ? "ar-JO-u-nu-latn" : "en", { dateStyle: "medium" });
  const problem = add.error instanceof SignInProblem ? add.error.code : null;

  return (
    <section
      aria-labelledby={bare ? undefined : "passkeys-heading"}
      className={bare ? "stack" : "panel stack"}
    >
      {!bare && (
        <h3 id="passkeys-heading" className="panel__title">
          {t("passkeys.title")}
        </h3>
      )}
      <p className="field__hint">{t("passkeys.text")}</p>
      {problem && !problem.endsWith("cancelled") && (
        <p className="notice" role="alert">
          {error(problem)}
        </p>
      )}
      {add.isSuccess && (
        <p role="status" className="saved">
          {t("passkeys.added")}
        </p>
      )}
      {passkeys.data && passkeys.data.length > 0 && (
        <ul className="passkeys">
          {passkeys.data.map((passkey) => (
            <li key={passkey.id} className="passkey">
              <Icon name="key" size={20} />
              <span className="passkey__text">
                <strong>{passkey.name}</strong>
                <span>
                  {t("passkeys.addedOn")} {date.format(new Date(passkey.createdAt))}
                  {passkey.synced && ` · ${t("passkeys.synced")}`}
                </span>
              </span>
              {confirming === passkey.id ? (
                <span className="row">
                  <button
                    type="button"
                    className="button button--danger button--small"
                    disabled={remove.isPending}
                    onClick={() => remove.mutate(passkey.id, { onSettled: () => setConfirming(null) })}
                  >
                    {t("passkeys.removeYes")}
                  </button>
                  <button type="button" className="button button--small" onClick={() => setConfirming(null)}>
                    {t("app.cancel")}
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  className="button button--quiet button--small"
                  onClick={() => setConfirming(passkey.id)}
                  aria-label={`${t("passkeys.remove")}: ${passkey.name}`}
                >
                  {t("passkeys.remove")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {passkeysSupported() ? (
        <button
          type="button"
          className="button button--block"
          disabled={add.isPending}
          onClick={() => add.mutate()}
        >
          <Icon name="key" size={20} />
          {add.isPending ? t("easy.working") : t("passkeys.add")}
        </button>
      ) : (
        <p className="field__hint">{t("passkeys.unsupported")}</p>
      )}
      <GoogleConnection />
    </section>
  );
}

/** Google as another way into this account: shows the connected Google email, or connects one. */
function GoogleConnection() {
  const { t, error } = useI18n();
  const config = useAuthConfig();
  const identity = useGoogleIdentity();
  const connect = useConnectGoogle();
  if (!config.data?.google || !identity.data) return null;
  const problem = connect.error instanceof SignInProblem ? connect.error.code : null;

  return (
    <div className="stack stack--tight google-connection">
      <h4 className="field__label">{t("google.title")}</h4>
      {identity.data.google ? (
        <p className="passkey">
          <GoogleLogo />
          <span className="passkey__text">
            <strong>{t("google.connected")}</strong>
            <span dir="ltr">{identity.data.google.email}</span>
          </span>
        </p>
      ) : (
        <>
          <p className="field__hint">{t("google.connectText")}</p>
          {problem && !problem.endsWith("cancelled") && (
            <p className="notice" role="alert">
              {error(problem)}
            </p>
          )}
          <button
            type="button"
            className="button button--google button--block"
            disabled={connect.isPending}
            onClick={() => connect.mutate()}
          >
            <GoogleLogo />
            <span>{connect.isPending ? t("easy.working") : t("google.connect")}</span>
          </button>
        </>
      )}
    </div>
  );
}

/** After sign-up: a one-time, skippable offer on Home to add a passkey. */
export function PasskeyNudge() {
  const { t } = useI18n();
  const passkeys = usePasskeys();
  const add = useAddPasskey();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem("revo.passkeyNudge") === "done";
    } catch {
      return false;
    }
  });
  const close = () => {
    setDismissed(true);
    try {
      localStorage.setItem("revo.passkeyNudge", "done");
    } catch {
      // only hidden for this visit
    }
  };

  if (dismissed || !passkeysSupported() || !passkeys.data || passkeys.data.length > 0) return null;

  return (
    <aside className="nudge" aria-labelledby="nudge-title">
      <Icon name="key" size={28} />
      <div className="stack stack--tight">
        <h2 id="nudge-title" className="nudge__title">
          {t("nudge.title")}
        </h2>
        <p>{t("nudge.text")}</p>
        <div className="row">
          <button
            type="button"
            className="button button--primary button--small"
            disabled={add.isPending}
            onClick={() => add.mutate(undefined, { onSuccess: close })}
          >
            {add.isPending ? t("easy.working") : t("passkeys.add")}
          </button>
          <button type="button" className="button button--quiet button--small" onClick={close}>
            {t("nudge.later")}
          </button>
        </div>
      </div>
    </aside>
  );
}
